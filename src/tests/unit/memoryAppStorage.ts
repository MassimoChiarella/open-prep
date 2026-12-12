import {
  appStoreNames,
  appStoreIndexNames,
  type AppDatabaseSchema,
  type AppStorage,
  type AppStorageAtomicOptions,
  type AppStorageAtomicView,
  type AppStorageAtomicDecision,
  type AppStorageMutation,
  type AppStorageMutationOptions,
  type AppStoragePage,
  type AppStoragePageOptions,
  type AppStorageReplacement,
  type AppStorageReplacementOptions,
  type AppStorageSnapshot,
  type AppIndexedStoreName,
  type AppStoreIndexName,
  type AppStoreKey,
  type AppStoreName,
  type AppStoreValue,
} from "@/lib/storage/appStorageTypes";
import { AppStorageConflictError } from "@/lib/storage/appStorageTypes";
import { affectsPersonalData, createAtomicView, isPrivateDraftKey } from "@/lib/storage/storageCoordination";
import { assertPersistableRecord, maxStoredPackDepth } from "@/lib/validation/inputLimits";
import { normalizeStoredTimestamps } from "@/lib/storage/storedTimestamps";
import type { PracticeModuleId, PracticeRecord } from "@/features/case-practice/practiceTypes";
import { compareTimestampIndexKeys } from "@/lib/storage/storageChronology";

export class MemoryAppStorage implements AppStorage {
  private readonly stores = new Map<AppStoreName, Map<IDBValidKey, AppDatabaseSchema[AppStoreName]>>();
  private readonly coordination = { generation: 0, revision: 0, personalRevision: 0, revisions: new Map<string, number>(), practiceRevisions: new Map<string, number>() };

  constructor(private readonly failMutationAt?: number) {
    for (const storeName of appStoreNames) {
      this.stores.set(storeName, new Map());
    }
  }

  async getGeneration(): Promise<number> { return this.coordination.generation; }
  async getCurrentVersion() {
    return { generation: this.coordination.generation, revision: this.coordination.revision };
  }
  async getRevision(): Promise<number> { return this.coordination.revision; }

  async getDrillSession(id: string) {
    const value = this.getStore("drill_sessions").get(id);
    const session = value === undefined ? undefined : structuredClone(value);
    return { session, token: {
      generation: this.coordination.generation, revision: this.coordination.revisions.get(id) ?? 0,
      exists: session !== undefined
    } };
  }

  async getLatestDrillDraft(draftKey: string): Promise<import("@/lib/storage/appStorageTypes").StoredDrillSession | undefined> {
    let latest: import("@/lib/storage/appStorageTypes").StoredDrillSession | undefined;
    for (const record of this.getStore("drill_sessions").values()) {
      if (record.draftKey !== draftKey || record.updatedAt === undefined || record.score !== undefined || !Array.isArray(record.questions) || record.questions.length === 0) continue;
      if (latest === undefined || compareTimestampIndexKeys([record.updatedAt, record.id], [latest.updatedAt, latest.id], compareKeys) > 0) latest = record;
    }
    return latest === undefined ? undefined : structuredClone(latest);
  }

  async atomic<TResult>(options: AppStorageAtomicOptions, decide: (view: AppStorageAtomicView) => AppStorageAtomicDecision<TResult>): Promise<TResult> {
    if (options.expectedGeneration !== undefined && options.expectedGeneration !== this.coordination.generation) {
      throw new AppStorageConflictError("generation");
    }
    if (options.expectedRevision !== undefined && options.expectedRevision !== this.coordination.revision) {
      throw new AppStorageConflictError("revision");
    }
    const reads = options.reads ?? {};
    const records: AppStorageReplacement = {};
    for (const storeName of Object.keys(reads) as AppStoreName[]) {
      const keys = reads[storeName]!;
      (records as Record<string, unknown[]>)[storeName] = this.peekAll(storeName).filter((record) => keys === "all" || keys.includes(record.id as never));
    }
    const decision = decide(createAtomicView(records, reads, this.coordination, this.coordination.revisions, this.coordination.practiceRevisions));
    if (typeof (decision as unknown as { then?: unknown }).then === "function") throw new Error("Atomic decisions must be synchronous.");
    for (const operation of decision.operations) {
      if (!options.stores.includes(operation.storeName)) throw new Error(`Atomic write store was not declared: ${operation.storeName}.`);
    }
    this.applyOperations(decision.operations, options.advanceGeneration === true);
    if (options.advanceGeneration || decision.operations.length > 0) this.coordination.revision += 1;
    if (options.advanceGeneration) {
      this.coordination.generation += 1;
      this.coordination.personalRevision = 0;
    } else if (decision.operations.some(affectsPersonalData)) this.coordination.personalRevision += 1;
    return decision.result;
  }

  async get<TStore extends AppStoreName>(
    storeName: TStore,
    key: AppStoreKey<TStore>
  ): Promise<AppStoreValue<TStore> | undefined> {
    const value = this.getStore(storeName).get(key);

    return value === undefined ? undefined : structuredClone(value);
  }

  async getAll<TStore extends AppStoreName>(storeName: TStore): Promise<AppStoreValue<TStore>[]> {
    return this.peekAll(storeName);
  }

  async queryPracticeRecords<TKind extends PracticeRecord["kind"]>(kind: TKind, module?: PracticeModuleId): Promise<Extract<PracticeRecord, { kind: TKind }>[]> {
    return Array.from(this.getStore("practice_records").values())
      .filter((record): record is Extract<PracticeRecord, { kind: TKind }> => record.kind === kind &&
        (module === undefined || ("module" in record && record.module === module)))
      .map((record) => structuredClone(record));
  }

  async scan<TStore extends AppStoreName>(
    storeName: TStore,
    visit: (value: AppStoreValue<TStore>) => void
  ): Promise<void> {
    for (const value of this.getStore(storeName).values()) visit(structuredClone(value));
  }

  async count<TStore extends AppStoreName>(storeName: TStore): Promise<number> {
    return this.getStore(storeName).size;
  }

  async getSnapshot<const TStores extends readonly AppStoreName[]>(
    storeNames: TStores
  ): Promise<AppStorageSnapshot<TStores>> {
    if (new Set(storeNames).size !== storeNames.length) {
      throw new Error("Storage snapshot store names must be unique.");
    }
    return Object.fromEntries(
      storeNames.map((storeName) => [storeName, this.peekAll(storeName)])
    ) as AppStorageSnapshot<TStores>;
  }

  async getPage<TStore extends AppIndexedStoreName>(
    storeName: TStore,
    indexName: AppStoreIndexName<TStore>,
    options: AppStoragePageOptions
  ): Promise<AppStoragePage<AppStoreValue<TStore>>> {
    if (!Number.isInteger(options.limit) || options.limit <= 0) {
      throw new Error("IndexedDB pages require a positive whole-number limit.");
    }

    const direction = options.direction ?? "next";
    const records = this.peekAll(storeName)
      .map((value) => ({ key: indexKey(storeName, indexName, value), value }))
      .sort((first, second) => compareTimestampIndexKeys(first.key, second.key, compareKeys) * (direction === "prev" ? -1 : 1))
      .filter(({ key }) => options.afterKey === undefined || (
        direction === "prev"
          ? compareTimestampIndexKeys(key, options.afterKey, compareKeys) < 0
          : compareTimestampIndexKeys(key, options.afterKey, compareKeys) > 0
      ));
    const selected = records.slice(0, options.limit);

    return {
      ...(records.length > selected.length && selected.length > 0
        ? { continuationKey: structuredClone(selected[selected.length - 1].key) }
        : {}),
      values: selected.map(({ value }) => structuredClone(value))
    };
  }

  async put<TStore extends AppStoreName>(storeName: TStore, value: AppStoreValue<TStore>): Promise<void> {
    // Direct writes also seed fault-injection fixtures before a failing multi-write transaction.
    assertPersistableRecord(value, storeName === "question_packs" ? { maxDepth: maxStoredPackDepth } : {});
    this.seedLegacy(storeName, normalizeStoredTimestamps(storeName, value));
    if (affectsPersonalData({ type: "put", storeName, value } as AppStorageMutation)) this.coordination.personalRevision += 1;
  }

  /** Represents an older app or an external database edit, bypassing today's write validation. */
  seedLegacy<TStore extends AppStoreName>(storeName: TStore, value: AppStoreValue<TStore>): void {
    this.getStore(storeName).set(value.id, structuredClone(value));
    this.coordination.revision += 1;
    if (storeName === "drill_sessions") this.coordination.revisions.set(value.id, (this.coordination.revisions.get(value.id) ?? 0) + 1);
    if (storeName === "practice_records" && (isPrivateDraftKey(value.id) || (value as AppDatabaseSchema["practice_records"]).kind === "fit_story")) this.coordination.practiceRevisions.set(value.id, (this.coordination.practiceRevisions.get(value.id) ?? 0) + 1);
  }

  async delete<TStore extends AppStoreName>(storeName: TStore, key: AppStoreKey<TStore>): Promise<void> {
    await this.mutate([{ storeName, type: "delete", key } as AppStorageMutation]);
  }

  async clear<TStore extends AppStoreName>(storeName: TStore): Promise<void> {
    await this.mutate([{ storeName, type: "clear" }]);
  }

  async mutate(operations: readonly AppStorageMutation[], options: AppStorageMutationOptions = {}): Promise<void> {
    await this.atomic({ ...options, stores: [...new Set(operations.map(({ storeName }) => storeName))] }, () => ({ operations, result: undefined }));
  }

  private applyOperations(operations: readonly AppStorageMutation[], advanceGeneration: boolean): void {
    const staged = new Map<AppStoreName, Map<IDBValidKey, AppDatabaseSchema[AppStoreName]>>();
    const revisions = new Map(this.coordination.revisions);
    const practiceRevisions = new Map(this.coordination.practiceRevisions);

    for (const storeName of new Set(operations.map((operation) => operation.storeName))) {
      staged.set(storeName, new Map(this.getStore(storeName)));
    }

    for (const [index, operation] of operations.entries()) {
      if (index === this.failMutationAt) {
        throw new Error(`Injected atomic mutation failure at operation ${index}.`);
      }
      if (operation.storeName === "practice_records" && operation.type !== "clear") {
        const id = String(operation.type === "put" ? operation.value.id : operation.key);
        const previous = staged.get("practice_records")?.get(id) as AppDatabaseSchema["practice_records"] | undefined;
        if (isPrivateDraftKey(id) || previous?.kind === "fit_story" || (operation.type === "put" && operation.value.kind === "fit_story")) practiceRevisions.set(id, (practiceRevisions.get(id) ?? 0) + 1);
      }

      const store = staged.get(operation.storeName);

      if (store === undefined) {
        throw new Error(`Unknown staged store "${operation.storeName}".`);
      }

      if (operation.type === "clear") {
        store.clear();
        if (operation.storeName === "drill_sessions") revisions.clear();
        if (operation.storeName === "practice_records" && advanceGeneration) practiceRevisions.clear();
      } else if (operation.type === "delete") {
        store.delete(operation.key);
        if (operation.storeName === "drill_sessions") revisions.delete(String(operation.key));
      } else {
        assertPersistableRecord(operation.value, operation.storeName === "question_packs" ? { maxDepth: maxStoredPackDepth } : {});
        store.set(operation.value.id, structuredClone(normalizeStoredTimestamps(operation.storeName, operation.value)));
        if (operation.storeName === "drill_sessions") revisions.set(operation.value.id, (revisions.get(operation.value.id) ?? 0) + 1);
      }
    }

    for (const [storeName, store] of staged) {
      this.stores.set(storeName, store);
    }
    this.coordination.revisions = revisions;
    this.coordination.practiceRevisions = practiceRevisions;
  }

  async replaceSnapshot(snapshot: AppStorageReplacement, options: AppStorageReplacementOptions = {}): Promise<void> {
    const storeNames = Object.keys(snapshot) as AppStoreName[];
    const readStores = options.readStores ?? [];
    await this.atomic({ stores: storeNames, advanceGeneration: true, expectedGeneration: options.expectedGeneration, expectedRevision: options.expectedRevision,
      reads: Object.fromEntries(readStores.map((name) => [name, "all" as const]))
    }, (view) => {
      const current = Object.fromEntries(readStores.map((name) => [name, view.getAll(name)])) as AppStorageReplacement;
      const replacement = options.preserve?.(current) ?? snapshot;
      const operations: AppStorageMutation[] = [];
      for (const storeName of storeNames) {
        operations.push({ storeName, type: "clear" });
        for (const value of replacement[storeName] ?? []) operations.push({ storeName, type: "put", value } as AppStorageMutation);
      }
      return { operations, result: undefined };
    });
  }

  async clearAll(): Promise<void> {
    await this.mutate(appStoreNames.map((storeName) => ({ storeName, type: "clear" })), { advanceGeneration: true });
  }

  close(): void {
    return undefined;
  }

  peekAll<TStore extends AppStoreName>(storeName: TStore): AppStoreValue<TStore>[] {
    return Array.from(this.getStore(storeName).values(), (value) => structuredClone(value));
  }

  private getStore<TStore extends AppStoreName>(storeName: TStore): Map<IDBValidKey, AppStoreValue<TStore>> {
    const store = this.stores.get(storeName);

    if (store === undefined) {
      throw new Error(`Unknown store "${storeName}".`);
    }

    return store as Map<IDBValidKey, AppStoreValue<TStore>>;
  }
}

function indexKey<TStore extends AppIndexedStoreName>(
  storeName: TStore,
  indexName: AppStoreIndexName<TStore>,
  value: AppStoreValue<TStore>
): IDBValidKey {
  if (storeName === "benchmark_results" && indexName === appStoreIndexNames.benchmark_results) {
    const result = value as AppStoreValue<"benchmark_results">;
    return [result.completedAt, result.id];
  }
  if (storeName === "drill_sessions" && indexName === appStoreIndexNames.drill_sessions) {
    const session = value as AppStoreValue<"drill_sessions">;
    return [session.updatedAt, session.id];
  }
  if (storeName === "responses" && indexName === appStoreIndexNames.responses) {
    const response = value as AppStoreValue<"responses">;
    return [response.submittedAt, response.id];
  }
  if (storeName === "question_packs" && indexName === appStoreIndexNames.question_packs) {
    const pack = value as AppStoreValue<"question_packs">;
    return [pack.importedAt, pack.id];
  }
  throw new Error(`Unknown index "${String(indexName)}" for store "${storeName}".`);
}

function compareKeys(first: IDBValidKey, second: IDBValidKey): number {
  if (Array.isArray(first) && Array.isArray(second)) {
    for (let index = 0; index < Math.min(first.length, second.length); index += 1) {
      const compared = compareKeys(first[index], second[index]);
      if (compared !== 0) return compared;
    }
    return first.length - second.length;
  }
  if (typeof first === "number" && typeof second === "number") return first - second;
  const firstText = String(first);
  const secondText = String(second);
  return firstText < secondText ? -1 : firstText > secondText ? 1 : 0;
}
