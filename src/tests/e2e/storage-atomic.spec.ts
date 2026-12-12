import { resolve } from "node:path";
import { build } from "esbuild";
import { expect, test, type Page } from "@playwright/test";
import type * as StorageTestApi from "../fixtures/storageAtomicEntry";
import { appDatabaseName, appDatabaseVersion, appStoreNames, type AppStoreName, type BenchmarkResultRecord } from "../../lib/storage/appStorageTypes";

declare global { interface Window { storageTestApi: typeof StorageTestApi } }

let bundle: string;
test.beforeAll(async () => {
  // Exercise the production adapter directly in real engines, without a test API in the app bundle.
  const result = await build({
    entryPoints: [resolve("src/tests/fixtures/storageAtomicEntry.ts")], bundle: true, write: false,
    format: "iife", globalName: "storageTestApi", platform: "browser", tsconfig: resolve("tsconfig.json")
  });
  bundle = result.outputFiles[0].text;
});

async function prepare(page: Page) {
  await page.route("**/storage-atomic-test", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Storage transaction test</title>" }));
  await page.goto("/storage-atomic-test");
  await page.addScriptTag({ content: bundle });
}

async function seedHistoricalStorage(page: Page, stores: Partial<Record<AppStoreName, unknown[]>>, version = 10) {
  await page.evaluate(async ({ databaseName, storeNames, stores, version }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(databaseName, version);
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore("_coordination", { keyPath: "id" }).put(version === 13
        ? { id: "lifecycle", generation: 3, personalRevision: 4 }
        : { id: "lifecycle", generation: 0 });
      for (const name of storeNames) database.createObjectStore(name, { keyPath: "id" });
      for (const [name, field, index] of [
        ["drill_sessions", "updatedAt", "updated_at_id"], ["responses", "submittedAt", "submitted_at_id"],
        ["benchmark_results", "completedAt", "completed_at_id"], ["question_packs", "importedAt", "imported_at_id"]
      ]) request.transaction!.objectStore(name).createIndex(index, [field, "id"]);
      if (version >= 12) {
        const practice = request.transaction!.objectStore("practice_records");
        practice.createIndex("kind", "kind");
        practice.createIndex("kind_module", ["kind", "module"]);
      }
      if (version >= 13) request.transaction!.objectStore("drill_sessions").createIndex("draft_key", "draftKey");
      for (const [name, records] of Object.entries(stores)) {
        for (const record of records ?? []) request.transaction!.objectStore(name).put(record);
      }
    };
    request.onsuccess = () => { request.result.close(); resolve(); };
    request.onerror = () => reject(request.error);
  }), { databaseName: appDatabaseName, storeNames: appStoreNames, stores, version });
}

function chronologyBenchmark(id: string, completedAt: string): BenchmarkResultRecord {
  return { id, completedAt, benchmarkId: "beginner", difficulty: "beginner", sessionId: id,
    score: { accuracy: 1, averageTimeSeconds: 1, categoryBreakdown: [], correctCount: 1, errorBreakdown: [], incorrectCount: 0, totalScore: 100 } };
}

test("@browser-smoke native shared revision upgrades v13 data and guards replacement without rescanning records", async ({ page }) => {
  await prepare(page);
  const record = chronologyBenchmark("saved", "2026-11-30T12:00:00.000Z");
  await seedHistoricalStorage(page, { benchmark_results: [record] }, 13);
  const outcome = await page.evaluate(async () => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    const editor = api.createIndexedDbAppStorage();
    try {
      const initial = await storage.atomic({ stores: [] }, ({ generation, revision, personalRevision }) => ({
        operations: [], result: { generation, revision, personalRevision }
      }));
      const [saved] = await storage.getAll("benchmark_results");
      await editor.put("benchmark_results", { ...saved, benchmarkId: "updated" });
      let reason;
      try { await storage.replaceSnapshot({ benchmark_results: [] }, { expectedRevision: initial.revision }); }
      catch (error) { reason = (error as { reason?: string }).reason; }
      const retained = await storage.get("benchmark_results", saved.id);
      const revision = await storage.getRevision();
      await storage.replaceSnapshot({ benchmark_results: [] }, { expectedRevision: revision });
      const renewed = await storage.getRevision();
      const current = await editor.getCurrentVersion();
      const writerGeneration = await editor.getGeneration();
      const remaining = await storage.count("benchmark_results");
      const olderWriter = await new Promise<string>((resolve) => {
        const open = indexedDB.open(api.appDatabaseName, 13);
        open.onerror = () => resolve(open.error?.name ?? "UnknownError");
        open.onsuccess = () => { open.result.close(); resolve("unexpected success"); };
      });
      return { initial, saved, reason, retained, revision, renewed, remaining, olderWriter, current, writerGeneration };
    } finally { storage.close(); editor.close(); }
  });
  expect(outcome).toEqual({
    initial: { generation: 3, revision: 0, personalRevision: 4 },
    saved: record, reason: "revision", retained: { ...record, benchmarkId: "updated" },
    revision: 1, renewed: 2, remaining: 0, olderWriter: "VersionError",
    current: { generation: 4, revision: 2 }, writerGeneration: 3
  });
});

test("@browser-smoke native v13 draft-key index backfills v12 history and avoids unrelated session reads", async ({ page }) => {
  await prepare(page);
  const original = await page.evaluate(() => {
    const created = window.storageTestApi.createDrillSession({ seed: "indexed-draft", startedAt: "2026-11-30T12:00:00.000Z", settings: { questionCount: 1, tags: ["addition"] } });
    return { ...created.session, questions: created.questions, draftKey: "requested", updatedAt: "2026-11-30T12:00:00.000Z" };
  });
  const matching = [
    { ...original, id: "offset", updatedAt: "2026-11-30T10:00:00-04:00" },
    { ...original, id: "older", updatedAt: "2026-11-30T13:00:00Z" },
    { ...original, id: "tie_Z", updatedAt: "+010000-01-01T00:00:00.000Z" },
    { ...original, id: "tie_a", updatedAt: "+010000-01-01T00:00:00.000Z" },
    { ...original, id: "empty", updatedAt: "+020000-01-01T00:00:00.000Z", questions: [] },
    { ...original, id: "completed", updatedAt: "+020000-01-01T00:00:00.000Z", score: chronologyBenchmark("unused", original.updatedAt).score }
  ];
  await seedHistoricalStorage(page, { drill_sessions: [...matching,
    ...Array.from({ length: 1200 }, (_, index) => ({ ...original, id: `unrelated-${index}`, draftKey: "other" }))
  ] }, 12);
  const outcome = await page.evaluate(async () => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    await storage.getGeneration();
    const originalGetAll = IDBObjectStore.prototype.getAll;
    const originalStoreCursor = IDBObjectStore.prototype.openCursor;
    const originalIndexCursor = IDBIndex.prototype.openCursor;
    const queries: Array<{ name: string; count: number }> = [];
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === "drill_sessions") throw new Error("Unexpected full session read");
      return originalGetAll.apply(this, args);
    };
    IDBObjectStore.prototype.openCursor = function (...args) {
      if (this.name === "drill_sessions") throw new Error("Unexpected full session cursor");
      return originalStoreCursor.apply(this, args);
    };
    IDBIndex.prototype.openCursor = function (...args) {
      const request = originalIndexCursor.apply(this, args);
      if (this.objectStore.name === "drill_sessions") {
        const query = { name: this.name, count: 0 };
        queries.push(query);
        request.addEventListener("success", () => { if (request.result !== null) query.count += 1; });
      }
      return request;
    };
    try {
      const first = await storage.getLatestDrillDraft("requested");
      const missing = await storage.getLatestDrillDraft("missing");
      const getCurrent = storage.getDrillSession.bind(storage);
      storage.getDrillSession = async (id) => {
        await storage.put("drill_sessions", { ...first!, activeQuestionStartedAt: "2026-11-30T12:01:00.000Z" });
        return getCurrent(id);
      };
      const resumed = await api.loadInProgressDrillSession(storage, "requested");
      const originalContinue = IDBCursor.prototype.continue;
      let cursorError;
      IDBCursor.prototype.continue = function () { throw new DOMException("Synthetic draft cursor fault", "UnknownError"); };
      try { await storage.getLatestDrillDraft("requested"); }
      catch (error) { cursorError = (error as Error).name; }
      finally { IDBCursor.prototype.continue = originalContinue; }
      const metadata = await new Promise<{ version: number; indexes: string[] }>((resolve, reject) => {
        const request = indexedDB.open(api.appDatabaseName);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction("drill_sessions");
          const indexes = Array.from(transaction.objectStore("drill_sessions").indexNames);
          transaction.oncomplete = () => { database.close(); resolve({ version: database.version, indexes }); };
          transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
        };
      });
      return { firstId: first?.id, missing: missing?.id, resumed, queries, cursorError, metadata, count: await storage.count("drill_sessions") };
    } finally {
      IDBObjectStore.prototype.getAll = originalGetAll;
      IDBObjectStore.prototype.openCursor = originalStoreCursor;
      IDBIndex.prototype.openCursor = originalIndexCursor;
      storage.close();
    }
  });
  expect(outcome.firstId).toBe("tie_a");
  expect(outcome.missing).toBeUndefined();
  expect(outcome.resumed).toMatchObject({ session: { id: "tie_a" }, token: { generation: 0, revision: 1, exists: true }, questionStartedAtMs: Date.parse("2026-11-30T12:01:00.000Z") });
  expect(outcome.queries).toEqual([{ name: "draft_key", count: 6 }, { name: "draft_key", count: 0 }, { name: "draft_key", count: 6 }, { name: "draft_key", count: 1 }]);
  expect(outcome.cursorError).toBe("UnknownError");
  expect(outcome.metadata).toEqual({ version: appDatabaseVersion, indexes: ["draft_key", "updated_at_id"] });
  expect(outcome.count).toBe(1206);
});

test("@browser-smoke native generation-advancing clear removes private revision IDs and preserves stale-token safety", async ({ page }) => {
  await prepare(page);
  const outcome = await page.evaluate(async () => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    const story = api.createFitStoryRecord({ title: "Launch", competency: "leadership", situation: "Delay", task: "Recover", action: "Plan", result: "Delivered", reflection: "Align" }, "2026-11-30T12:00:00.000Z", "private arbitrary imported ID");
    const readMetadata = () => new Promise<Array<{ id: string; revision?: number; generation?: number }>>((resolve, reject) => {
      const request = indexedDB.open(api.appDatabaseName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("_coordination");
        const rows = transaction.objectStore("_coordination").getAll();
        transaction.oncomplete = () => { database.close(); resolve(rows.result); };
        transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
      };
    });
    try {
      const first = await api.saveFitStory(storage, story);
      const deleted = await api.deleteFitStory(storage, story.id, first);
      const ordinaryDelete = await readMetadata();
      await api.saveFitStory(storage, story, deleted);
      await storage.clear("practice_records");
      const ordinaryClear = await readMetadata();
      const beforeFailure = await readMetadata();
      const originalPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === "practice_records") throw new DOMException("Synthetic replacement fault", "QuotaExceededError");
        return originalPut.apply(this, args);
      };
      let rollbackError;
      try { await storage.replaceSnapshot({ practice_records: [story] }); }
      catch (error) { rollbackError = (error as Error).name; }
      finally { IDBObjectStore.prototype.put = originalPut; }
      const afterFailure = await readMetadata();
      await storage.clearAll();
      const cleared = await readMetadata();
      let staleReason;
      try { await api.saveFitStory(storage, story, first); }
      catch (error) { staleReason = (error as { reason?: string }).reason; }
      const fresh = await api.saveFitStory(storage, story, { generation: 1, revision: 0, exists: false });
      await storage.mutate([{ storeName: "practice_records", type: "put", value: { ...story, id: "ephemeral private ID" } }, { storeName: "practice_records", type: "clear" }, { storeName: "practice_records", type: "put", value: story }], { advanceGeneration: true, expectedGeneration: 1 });
      const replaced = await readMetadata();
      return { id: story.id, ordinaryDelete, ordinaryClear, beforeFailure, afterFailure, rollbackError, cleared, staleReason, fresh, replaced, saved: await storage.get("practice_records", story.id) };
    } finally { storage.close(); }
  });
  expect(outcome.ordinaryDelete).toContainEqual({ id: `practice:${outcome.id}`, revision: 2 });
  expect(outcome.ordinaryClear).toContainEqual({ id: `practice:${outcome.id}`, revision: 3 });
  expect(outcome.rollbackError).toBe("QuotaExceededError");
  expect(outcome.afterFailure).toEqual(outcome.beforeFailure);
  expect(outcome.cleared).toEqual([{ id: "lifecycle", generation: 1, revision: 5, personalRevision: 0 }]);
  expect(outcome.staleReason).toBe("generation");
  expect(outcome.fresh).toEqual({ generation: 1, revision: 1, exists: true });
  expect(outcome.replaced).toEqual([{ id: "lifecycle", generation: 2, revision: 7, personalRevision: 0 }, { id: `practice:${outcome.id}`, revision: 1 }]);
  expect(outcome.saved?.id).toBe(outcome.id);
});

test("native replacement of 7,000 attempts never scans cleared records and retains individual Fit revision checks", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  const result = await page.evaluate(async () => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    const completedAt = "2026-12-01T12:00:00.000Z";
    const attempt = (id: string) => ({
      id, completedAt, itemId: "practice", kind: "attempt" as const, module: "structuring" as const, maxScore: 10, score: 7
    });
    const story = api.createFitStoryRecord({
      title: "Launch", competency: "leadership", situation: "Delay", task: "Recover", action: "Plan", result: "Delivered", reflection: "Align"
    }, completedAt, "old-0");
    const token = (expectedGeneration: number) => storage.atomic({
      stores: [], reads: { practice_records: [story.id] }, expectedGeneration
    }, (view) => ({ operations: [], result: view.practiceRecordToken(story.id) }));
    try {
      await api.saveFitStory(storage, story);
      await storage.atomic({ stores: ["practice_records"], reads: { practice_records: [story.id] } }, () => ({
        operations: [{ storeName: "practice_records", type: "put", value: attempt(story.id) }], result: undefined
      }));
      const overwritten = await token(0);
      await storage.mutate(Array.from({ length: 6_999 }, (_, index) => ({
        storeName: "practice_records", type: "put", value: attempt("old-" + (index + 1))
      })));
      const replacement = { practice_records: Array.from({ length: 7_000 }, (_, index) => attempt("new-" + index)) };
      let previousCount = 0;
      let oldIdReads = 0;
      await storage.replaceSnapshot(replacement, {
        readStores: ["practice_records"],
        preserve(current) {
          const previous = current.practice_records!;
          previousCount = previous.length;
          // A per-row search would read this first key once for every new attempt.
          const id = previous[0].id;
          Object.defineProperty(previous[0], "id", { get() { oldIdReads += 1; return id; } });
          return replacement;
        }
      });
      return {
        overwritten, previousCount, oldIdReads, retired: await token(1), count: await storage.count("practice_records"),
        last: (await storage.get("practice_records", "new-6999"))?.kind
      };
    } finally { storage.close(); }
  });
  expect(result).toEqual({
    overwritten: { exists: true, generation: 0, revision: 2 },
    previousCount: 7_000, oldIdReads: 0, retired: { exists: false, generation: 1, revision: 0 }, count: 7_000, last: "attempt"
  });
});

test("@browser-smoke native version11 migrates offsets without changing private dates and keeps ordinary paging indexed", async ({ page }) => {
  await prepare(page);
  await seedHistoricalStorage(page, {
    benchmark_results: [chronologyBenchmark("newer", "2026-10-17T10:00:00-04:00"), chronologyBenchmark("older", "2026-10-17T13:00:00Z"),
      ...Array.from({ length: 20 }, (_, index) => chronologyBenchmark(`baseline-${index}`, `2026-10-16T${String(index).padStart(2, "0")}:00:00Z`))],
    practice_records: [{ id: "prep-profile", kind: "prep_profile", interviewDate: "2026-11-17", targetFirms: ["Private firm"], updatedAt: "2026-10-17T10:00:00-04:00", weeklySessions: 5, experienceLevel: "intermediate" }],
    responses: [{ id: "invalid", sessionId: "session", questionId: "question", submittedAt: "broken", rawInput: "private raw input", isCorrect: false, timeTakenSeconds: 1, errorTypes: ["arithmetic_error"] }]
  });
  const outcome = await page.evaluate(async () => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    try {
      const benchmark = await storage.get("benchmark_results", "newer");
      const profile = await storage.get("practice_records", "prep-profile");
      const invalid = await storage.get("responses", "invalid");
      let indexContinues = 0;
      const original = IDBCursor.prototype.continue;
      IDBCursor.prototype.continue = function (...args) {
        if (this.source instanceof IDBIndex && this.source.objectStore.name === "benchmark_results") indexContinues += 1;
        return original.apply(this, args);
      };
      let first;
      try { first = await storage.getPage("benchmark_results", "completed_at_id", { direction: "prev", limit: 1 }); }
      finally { IDBCursor.prototype.continue = original; }
      const second = await storage.getPage("benchmark_results", "completed_at_id", { direction: "prev", limit: 1, afterKey: first.continuationKey });
      const metadata = await new Promise<{ version: number; flags: unknown[] }>((resolve, reject) => {
        const request = indexedDB.open(window.storageTestApi.appDatabaseName);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction("_coordination");
          const flags = transaction.objectStore("_coordination").getAll();
          transaction.oncomplete = () => { database.close(); resolve({ version: database.version, flags: flags.result }); };
          transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
        };
      });
      return { benchmark, profile, invalid, firstIds: first.values.map(({ id }) => id), secondIds: second.values.map(({ id }) => id), indexContinues, metadata };
    } finally { storage.close(); }
  });
  expect(outcome.benchmark?.completedAt).toBe("2026-10-17T14:00:00.000Z");
  expect(outcome.profile).toMatchObject({ interviewDate: "2026-11-17", updatedAt: "2026-10-17T14:00:00.000Z", targetFirms: ["Private firm"] });
  expect(outcome.invalid).toMatchObject({ submittedAt: "broken", rawInput: "private raw input" });
  expect(outcome.firstIds).toEqual(["newer"]);
  expect(outcome.secondIds).toEqual(["older"]);
  expect(outcome.indexContinues).toBe(1);
  expect(outcome.metadata.version).toBe(appDatabaseVersion);
  expect(outcome.metadata.flags).toContainEqual({ id: "chronology:responses", requiresScan: true });
  expect(outcome.metadata.flags).not.toContainEqual(expect.objectContaining({ id: "chronology:benchmark_results" }));
});

test("@browser-smoke native chronology pages signed years and ties in both directions and resets compatibility flags", async ({ page }) => {
  await prepare(page);
  const rows = [
    chronologyBenchmark("future", "+010000-01-01T00:00:00.000Z"), chronologyBenchmark("negative", "-000001-01-01T00:00:00.000Z"),
    chronologyBenchmark("tie_a", "2026-10-17T10:00:00-04:00"), chronologyBenchmark("tie_Z", "2026-10-17T14:00:00Z"),
    chronologyBenchmark("older", "2026-10-17T13:00:00Z"), chronologyBenchmark("invalid", "broken")
  ];
  await seedHistoricalStorage(page, { benchmark_results: rows });
  const outcome = await page.evaluate(async (rows) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    const readFlag = () => new Promise<boolean>((resolve, reject) => {
      const request = indexedDB.open(window.storageTestApi.appDatabaseName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("_coordination");
        const flag = transaction.objectStore("_coordination").get("chronology:benchmark_results");
        transaction.oncomplete = () => { database.close(); resolve(flag.result?.requiresScan === true); };
        transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
      };
    });
    try {
      await storage.getGeneration();
      const flags = [await readFlag()];
      const sequences: string[][] = [];
      for (const direction of ["next", "prev"] as const) {
        const ids: string[] = [];
        let afterKey: IDBValidKey | undefined;
        do {
          const result = await storage.getPage("benchmark_results", "completed_at_id", { direction, limit: 2, afterKey });
          for (const value of result.values) ids.push(value.id);
          afterKey = result.continuationKey;
        } while (afterKey !== undefined);
        sequences.push(ids);
      }
      const summary = await window.storageTestApi.loadBenchmarkHistorySnapshot(storage);
      await storage.clear("benchmark_results");
      flags.push(await readFlag());
      await storage.put("benchmark_results", rows[0]);
      flags.push(await readFlag());
      await storage.replaceSnapshot({ benchmark_results: [rows[2]] });
      flags.push(await readFlag());
      const normalizedWrite = await storage.get("benchmark_results", "tie_a");
      await storage.replaceSnapshot({ benchmark_results: [rows[1]] }, { expectedGeneration: 1 });
      flags.push(await readFlag());
      await storage.replaceSnapshot({ benchmark_results: [] }, { expectedGeneration: 2 });
      flags.push(await readFlag());
      return { sequences, summary: summary.aggregates[0], flags, normalizedWrite };
    } finally { storage.close(); }
  }, rows);
  expect(outcome.sequences).toEqual([
    ["invalid", "negative", "older", "tie_Z", "tie_a", "future"], ["future", "tie_a", "tie_Z", "older", "negative", "invalid"]
  ]);
  expect(outcome.summary).toMatchObject({ latest: { id: "future" }, previous: { id: "tie_a" }, best: { id: "future" }, bestScore: { id: "future" } });
  expect(outcome.flags).toEqual([true, false, true, false, true, false]);
  expect(outcome.normalizedWrite?.completedAt).toBe("2026-10-17T14:00:00.000Z");
});

test("@browser-smoke native chronology migration and cursor exceptions abort without partial changes", async ({ page }) => {
  await prepare(page);
  await seedHistoricalStorage(page, { benchmark_results: [chronologyBenchmark("offset", "2026-10-17T10:00:00-04:00")] });
  const outcome = await page.evaluate(async () => {
    const originalUpdate = IDBCursor.prototype.update;
    IDBCursor.prototype.update = function () { throw new DOMException("Synthetic migration fault", "QuotaExceededError"); };
    const failed = window.storageTestApi.createIndexedDbAppStorage();
    let migrationError;
    try { await failed.get("benchmark_results", "offset"); }
    catch (error) { migrationError = (error as Error).name; }
    finally { IDBCursor.prototype.update = originalUpdate; failed.close(); }
    const retained = await new Promise<{ version: number; completedAt: string }>((resolve, reject) => {
      const request = indexedDB.open(window.storageTestApi.appDatabaseName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("benchmark_results");
        const row = transaction.objectStore("benchmark_results").get("offset");
        transaction.oncomplete = () => { database.close(); resolve({ version: database.version, completedAt: row.result.completedAt }); };
        transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
      };
    });
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    try {
      const recovered = await storage.get("benchmark_results", "offset");
      const pageErrors = [];
      for (const completedAt of ["2026-10-17T14:00:00Z", "+010000-01-01T00:00:00.000Z"]) {
        await storage.put("benchmark_results", { ...recovered!, completedAt });
        const originalContinue = IDBCursor.prototype.continue;
        IDBCursor.prototype.continue = function () { throw new DOMException("Synthetic cursor fault", "UnknownError"); };
        try { await storage.getPage("benchmark_results", "completed_at_id", { direction: "prev", limit: 1 }); }
        catch (error) { pageErrors.push((error as Error).name); }
        finally { IDBCursor.prototype.continue = originalContinue; }
      }
      return { migrationError, retained, recovered: recovered?.completedAt, pageErrors };
    } finally { storage.close(); }
  });
  expect(outcome).toEqual({ migrationError: "QuotaExceededError", retained: { version: 10, completedAt: "2026-10-17T10:00:00-04:00" }, recovered: "2026-10-17T14:00:00.000Z", pageErrors: ["UnknownError", "UnknownError"] });
});

test("@browser-smoke native v12 practice queries migrate existing arbitrary IDs and avoid unrelated full-store reads", async ({ page }) => {
  await prepare(page);
  const updatedAt = "2026-10-17T12:00:00.000Z";
  const story = { id: "attempt-looking-private-import", kind: "fit_story", updatedAt, competency: "leadership", title: "Private story", situation: "Situation", task: "Task", action: "Action", result: "Result", reflection: "Reflection" };
  const attempt = { id: "arbitrary imported fit result", kind: "attempt", module: "fit", itemId: "fit-item", completedAt: updatedAt, score: 3, maxScore: 4 };
  await seedHistoricalStorage(page, { practice_records: [story, attempt,
    ...Array.from({ length: 250 }, (_, index) => ({ ...attempt, id: `fit-story-looking-unrelated-${index}`, module: "structuring" }))
  ] }, 11);
  const outcome = await page.evaluate(async () => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    let fullStoreReads = 0;
    const indexReads: { name: string; key: unknown }[] = [];
    const originalStoreGetAll = IDBObjectStore.prototype.getAll;
    const originalIndexGetAll = IDBIndex.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === "practice_records") fullStoreReads += 1;
      return originalStoreGetAll.apply(this, args);
    };
    IDBIndex.prototype.getAll = function (...args) {
      if (this.objectStore.name === "practice_records") indexReads.push({ name: this.name, key: args[0] });
      return originalIndexGetAll.apply(this, args);
    };
    try {
      const stories = await storage.queryPracticeRecords("fit_story");
      const fitAttempts = await storage.queryPracticeRecords("attempt", "fit");
      const attempts = await storage.queryPracticeRecords("attempt");
      stories[0].title = "Changed returned clone";
      const bank = await window.storageTestApi.loadFitStoryBank(storage);
      const metadata = await new Promise<{ version: number; indexes: string[] }>((resolve, reject) => {
        const request = indexedDB.open(window.storageTestApi.appDatabaseName);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction("practice_records");
          const indexes = Array.from(transaction.objectStore("practice_records").indexNames);
          transaction.oncomplete = () => { database.close(); resolve({ version: database.version, indexes }); };
          transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
        };
      });
      return { metadata, fullStoreReads, indexReads, storyIds: stories.map(({ id }) => id), fitAttemptIds: fitAttempts.map(({ id }) => id), attemptCount: attempts.length,
        bank: bank.map(({ story, token }) => ({ id: story.id, title: story.title, token })) };
    } finally {
      IDBObjectStore.prototype.getAll = originalStoreGetAll;
      IDBIndex.prototype.getAll = originalIndexGetAll;
      storage.close();
    }
  });
  expect(outcome.metadata).toEqual({ version: appDatabaseVersion, indexes: ["kind", "kind_module"] });
  expect(outcome.fullStoreReads).toBe(0);
  expect(outcome.indexReads).toEqual([
    { name: "kind", key: "fit_story" }, { name: "kind_module", key: ["attempt", "fit"] },
    { name: "kind", key: "attempt" }, { name: "kind", key: "fit_story" }
  ]);
  expect(outcome.storyIds).toEqual([story.id]);
  expect(outcome.fitAttemptIds).toEqual([attempt.id]);
  expect(outcome.attemptCount).toBe(251);
  expect(outcome.bank).toEqual([{ id: story.id, title: story.title, token: { exists: true, generation: 0, revision: 0 } }]);
});

test("@browser-smoke native Fit stories reject stale edits, deletes and deleted-story resurrection", async ({ context, page }) => {
  await prepare(page);
  const second = await context.newPage();
  await prepare(second);
  const first = await page.evaluate(async () => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    try {
      const story = api.createFitStoryRecord({ title: "Launch", competency: "leadership", situation: "Delay", task: "Recover", action: "Original", result: "Delivered", reflection: "Align" }, "2026-10-17T12:00:00Z", "imported-story-no-prefix");
      await api.saveFitStory(storage, story);
      return (await api.loadFitStoryBank(storage))[0];
    } finally { storage.close(); }
  });
  const stale = await second.evaluate(async () => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    try { return (await window.storageTestApi.loadFitStoryBank(storage))[0]; }
    finally { storage.close(); }
  });
  const saved = await page.evaluate(async ({ story, token }) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    try { return await window.storageTestApi.saveFitStory(storage, { ...story, action: "Newest" }, token); }
    finally { storage.close(); }
  }, first);
  const rejected = await second.evaluate(async ({ story, token }) => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    const reasons = [];
    try {
      for (const action of [() => api.saveFitStory(storage, story, token), () => api.deleteFitStory(storage, story.id, token)]) {
        try { await action(); reasons.push("unexpected success"); }
        catch (error) { reasons.push((error as { reason?: string }).reason); }
      }
      return { reasons, current: await storage.get("practice_records", story.id) };
    } finally { storage.close(); }
  }, stale);
  expect(rejected.reasons).toEqual(["practice", "practice"]);
  expect(rejected.current).toMatchObject({ action: "Newest" });
  await page.evaluate(async ({ id, token }) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    try { await window.storageTestApi.deleteFitStory(storage, id, token); }
    finally { storage.close(); }
  }, { id: first.story.id, token: saved });
  const outcome = await second.evaluate(async ({ story, token }) => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    try {
      let reason;
      try { await api.saveFitStory(storage, story, token); }
      catch (error) { reason = (error as { reason?: string }).reason; }
      return { reason, current: await storage.get("practice_records", story.id), generation: await storage.getGeneration() };
    } finally { storage.close(); }
  }, stale);
  expect(outcome).toEqual({ reason: "practice", current: undefined, generation: 0 });
});

test("@browser-smoke native private drafts reject stale overwrite, deletion and delete/recreate ABA", async ({ context, page }) => {
  await prepare(page);
  const second = await context.newPage();
  await prepare(second);
  const fixture = await page.evaluate(async () => {
    const api = window.storageTestApi;
    const simulation = api.brightCartFullCase;
    const draft = {
      id: api.fullCaseDraftId(simulation.id), simulationId: simulation.id, kind: "full_case_draft" as const,
      contentKey: await api.fullCaseContentKey(simulation), updatedAt: "2026-10-04T00:00:00Z", startedAt: "2026-10-04T00:00:00Z",
      locale: "en", stage: 0, questions: [{ id: "question-1", text: "Original private text" }],
      includeQuestionRanking: false, hypothesisId: "", branchIds: [], calculationInput: "", ideaIds: [], priorityIdeaIds: [], synthesis: {}
    };
    const storage = api.createIndexedDbAppStorage();
    try {
      const absent = (await api.readFullCaseDraft(storage, simulation.id)).token;
      const shared = await api.writeFullCaseDraft(storage, simulation.id, absent, draft);
      return { draft, absent, shared };
    } finally { storage.close(); }
  });
  const captured = await second.evaluate(async ({ draft }) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    try { return await window.storageTestApi.readFullCaseDraft(storage, draft.simulationId); }
    finally { storage.close(); }
  }, fixture);
  expect(captured.token).toEqual(fixture.shared);
  const latest = await page.evaluate(async ({ draft, shared }) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    try { return await window.storageTestApi.writeFullCaseDraft(storage, draft.simulationId, shared, { ...draft, questions: [{ id: "question-1", text: "Newest private text" }] }); }
    finally { storage.close(); }
  }, fixture);
  const conflicts = await second.evaluate(async ({ draft, shared }) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    const reasons: unknown[] = [];
    try {
      for (const value of [draft, undefined]) {
        try { await window.storageTestApi.writeFullCaseDraft(storage, draft.simulationId, shared, value); reasons.push("unexpected success"); }
        catch (error) { reasons.push((error as { reason?: string }).reason); }
      }
      return { reasons, current: await window.storageTestApi.readFullCaseDraft(storage, draft.simulationId) };
    } finally { storage.close(); }
  }, fixture);
  expect(conflicts.reasons).toEqual(["practice", "practice"]);
  expect(conflicts.current.draft).toMatchObject({ questions: [{ id: "question-1", text: "Newest private text" }] });
  const deleted = await page.evaluate(async ({ draft, token }) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    try {
      const deleted = await window.storageTestApi.writeFullCaseDraft(storage, draft.simulationId, token);
      await storage.clear("drill_sessions");
      return deleted;
    } finally { storage.close(); }
  }, { draft: fixture.draft, token: latest });
  const outcome = await second.evaluate(async ({ draft, absent, shared }) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    const reasons: unknown[] = [];
    try {
      for (const token of [absent, shared]) {
        try { await window.storageTestApi.writeFullCaseDraft(storage, draft.simulationId, token, draft); reasons.push("unexpected success"); }
        catch (error) { reasons.push((error as { reason?: string }).reason); }
      }
      return { reasons, current: await window.storageTestApi.readFullCaseDraft(storage, draft.simulationId) };
    } finally { storage.close(); }
  }, fixture);
  expect(outcome.reasons).toEqual(["practice", "practice"]);
  expect(outcome.current).toEqual({ draft: undefined, token: deleted });
});

test("@browser-smoke rejects stale tabs and serializes completion in native IndexedDB", async ({ context, page }) => {
  await prepare(page);
  const second = await context.newPage();
  await prepare(second);
  const fixture = await page.evaluate(async () => {
    const api = window.storageTestApi;
    const created = api.createDrillSession({ seed: "atomic-browser", settings: { questionCount: 1 } });
    const storage = api.createIndexedDbAppStorage();
    const token = await api.persistInProgressDrillSession({ ...created, draftKey: "shared", storage });
    const answered = api.submitAnswer({ ...created, question: created.questions[0], rawInput: String(created.questions[0].answer.value), timeTakenSeconds: 1 });
    const complete = api.completeDrillSession({ session: answered.session, questions: created.questions });
    storage.close();
    return { created, complete, token };
  });
  await second.evaluate(async ({ created }) => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    await storage.getDrillSession(created.session.id);
    storage.close();
  }, fixture);
  const completions = await Promise.all([page, second].map((tab) => tab.evaluate(async ({ created, complete, token }) => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    try { return await api.persistCompletedDrillSession({ session: complete, questions: created.questions, expectedToken: token, benchmarkId: "baseline_beginner", storage }); }
    finally { storage.close(); }
  }, fixture)));
  expect(completions[0]).toEqual(completions[1]);
  const stale = await second.evaluate(async ({ created, token }) => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    try {
      await api.persistInProgressDrillSession({ ...created, draftKey: "shared", expectedToken: token, storage });
      return "unexpected success";
    } catch (error) { return (error as { reason?: string }).reason; }
    finally { storage.close(); }
  }, fixture);
  expect(stale).toBe("session");
  const saved = await page.evaluate(async () => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    const snapshot = await storage.getSnapshot(["drill_sessions", "responses", "benchmark_results"]);
    storage.close();
    return snapshot;
  });
  expect(saved.drill_sessions[0].score?.correctCount).toBe(1);
  expect(saved.responses).toHaveLength(1);
  expect(saved.benchmark_results).toHaveLength(1);
});

test("@browser-smoke a reset blocks fresh stale-page adapters without notifications and permits explicit recovery", async ({ context, page }) => {
  await prepare(page);
  const second = await context.newPage();
  await prepare(second);
  const originalGeneration = await second.evaluate(async () => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    const generation = await storage.getGeneration();
    storage.close();
    return generation;
  });
  expect(originalGeneration).toBe(0);
  // Closing every adapter must not let garbage collection forget the document generation.
  await second.requestGC();
  await page.evaluate(async () => { const storage = window.storageTestApi.createIndexedDbAppStorage(); await storage.clearAll(); storage.close(); });
  const outcome = await second.evaluate(async () => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    const created = api.createDrillSession({ seed: "explicit-fork", settings: { questionCount: 1 } });
    let blocked: string | undefined;
    try { await api.persistInProgressDrillSession({ ...created, draftKey: "old-work", storage }); }
    catch (error) { blocked = (error as { reason?: string }).reason; }
    const freshToken = (await storage.getDrillSession(created.session.id)).token;
    const savedToken = await api.persistInProgressDrillSession({ ...created, draftKey: "explicit-fork", expectedToken: freshToken, storage });
    const defaultGeneration = await storage.getGeneration();
    storage.close();
    return { blocked, defaultGeneration, savedToken };
  });
  expect(outcome.blocked, JSON.stringify(outcome)).toBe("generation");
  expect(outcome.defaultGeneration).toBe(0);
  expect(outcome.savedToken).toEqual({ generation: 1, revision: 1, exists: true });
});

test("@browser-smoke native atomic callback failures roll back writes and generation", async ({ page }) => {
  await prepare(page);
  const outcome = await page.evaluate(async () => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    let rejected = false;
    try {
      await storage.atomic({ stores: ["market_sizing_attempts"], advanceGeneration: true }, () => ({
        operations: [
          { storeName: "market_sizing_attempts", type: "put", value: { id: "must-roll-back", templateId: "template", startedAt: new Date().toISOString() } },
          // A later undeclared store must abort the already-enqueued first put.
          { storeName: "responses", type: "clear" }
        ], result: undefined
      }));
    } catch { rejected = true; }
    const rows = await storage.getAll("market_sizing_attempts");
    const token = (await storage.getDrillSession("missing")).token;
    storage.close();
    return { rejected, rows, token };
  });
  expect(outcome).toEqual({ rejected: true, rows: [], token: { generation: 0, revision: 0, exists: false } });
});

test("@browser-smoke generation checks and recovery reads need no writes under a quota fault", async ({ page }) => {
  await prepare(page);
  const outcome = await page.evaluate(async () => {
    const storage = window.storageTestApi.createIndexedDbAppStorage();
    const generation = await storage.getGeneration();
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => { throw new DOMException("Synthetic write quota fault", "QuotaExceededError"); };
    try {
      const records = await storage.atomic({ stores: [], reads: { drill_sessions: "all" }, expectedGeneration: generation }, (view) => ({ operations: [], result: view.getAll("drill_sessions").length }));
      let writeRejected = false;
      try { await storage.put("market_sizing_attempts", { id: "quota-write", templateId: "sizing", startedAt: new Date().toISOString() }); }
      catch { writeRejected = true; }
      return { records, writeRejected, generation: (await storage.getDrillSession("missing")).token.generation };
    } finally { IDBObjectStore.prototype.put = original; storage.close(); }
  });
  expect(outcome).toEqual({ records: 0, writeRejected: true, generation: 0 });
});

test("large native atomic snapshots and Recovery exceed the function argument limit safely", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Chromium capacity boundary; normal atomic coverage runs in every engine.");
  test.setTimeout(60_000);
  await prepare(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const outcome = await page.evaluate(async () => {
    const api = window.storageTestApi;
    const storage = api.createIndexedDbAppStorage();
    try {
      await storage.getGeneration();
      const created = api.createDrillSession({ seed: "large-atomic", settings: { questionCount: 1 } });
      const response = api.submitAnswer({ ...created, question: created.questions[0], rawInput: String(created.questions[0].answer.value), timeTakenSeconds: 1 }).response;
      const rows = 150_000;
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(api.appDatabaseName);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("responses", "readwrite");
          const store = tx.objectStore("responses");
          let index = 0;
          const enqueue = () => {
            let last: IDBRequest | undefined;
            const end = Math.min(index + 250, rows);
            for (; index < end; index++) last = store.put({ ...response, id: `capacity-${index}`, sessionId: created.session.id });
            if (index < rows && last !== undefined) last.onsuccess = enqueue;
          };
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
          enqueue();
        };
      });
      return {
        count: await storage.count("responses"),
        atomic: await storage.atomic({ stores: [], reads: { responses: "all" } }, (view) => ({ operations: [], result: view.getAll("responses").length })),
        incompatible: (await api.diagnoseLocalRecovery(storage)).length
      };
    } finally { storage.close(); }
  });
  expect(outcome).toEqual({ count: 150_000, atomic: 150_000, incompatible: 0 });
  expect(errors).toEqual([]);
});
