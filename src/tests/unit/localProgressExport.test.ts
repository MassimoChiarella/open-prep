import { describe, expect, it } from "vitest";

import {
  buildLocalProgressExportFileName,
  createLocalProgressExport,
  createLocalProgressImportSummary,
  localProgressExportAppId,
  localProgressExportSchemaVersion,
  localProgressExportStoreNames,
  localProgressImportLimits,
  replaceLocalProgressWithImport,
  serializeLocalProgressExport,
  validateLocalProgressImportPayload,
  type LocalProgressExportV1
} from "@/features/settings/localProgressExport";
import { createUserSettingsRecord } from "@/features/settings/settingsPersistence";
import { createDrillSettings } from "@/features/drills/drillSettings";
import { createDrillSession } from "@/features/drills/sessionFactory";
import { diagnoseLocalRecovery } from "@/features/settings/localRecordRecovery";
import { loadBenchmarkResultPage } from "@/features/benchmarks/benchmarkPersistence";
import {
  appDatabaseName,
  progressStoreNames,
  type QuestionPackRecord
} from "@/lib/storage/appStorageTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

describe("local progress export schema", () => {
  it("accepts only an active retry on its first unanswered question and an explicit legacy percentage", () => {
    const timestamp = "2026-12-13T00:00:00.000Z";
    const imported = emptyProgressExport(timestamp);
    const { questions, session } = createDrillSession({
      seed: "retry", settings: { questionCount: 2, feedbackMode: "retry_first", tags: ["addition"] }
    });
    const draft = { ...session, draftKey: "test", questions, updatedAt: timestamp, retryQuestionId: questions[0].id };
    imported.stores.drill_sessions.push(draft);
    questions[0].answer = { value: 20, unit: "none", legacyWholePercent: true };
    const status = () => validateLocalProgressImportPayload(imported).status;
    expect(status()).toBe("valid");
    draft.retryQuestionId = questions[1].id;
    expect(status()).toBe("invalid");
    draft.retryQuestionId = questions[0].id;
    draft.settings.feedbackMode = "instant";
    expect(status()).toBe("invalid");
    draft.settings.feedbackMode = "retry_first";
    Object.assign(questions[0].answer, { legacyWholePercent: "true" });
    expect(status()).toBe("invalid");
  });

  it("rejects a queue mismatch before replacement and identifies the draft in recovery", async () => {
    const storage = new MemoryAppStorage();
    const timestamp = "2026-12-12T00:00:00.000Z";
    const imported = emptyProgressExport(timestamp);
    const { questions, session } = createDrillSession({ seed: "draft", settings: { questionCount: 2 } });
    const draft = { ...session, draftKey: "test", questions, updatedAt: timestamp };
    imported.stores.drill_sessions.push(draft);
    expect(validateLocalProgressImportPayload(imported).status).toBe("valid");
    draft.questionIds = [questions[0].id, "missing-id"];
    await storage.put("user_settings", createUserSettingsRecord(createDrillSettings(), timestamp));
    await expect(replaceLocalProgressWithImport(storage, imported)).rejects.toThrow('Store "drill_sessions"');
    expect(await storage.count("user_settings")).toBe(1);
    expect(await storage.getGeneration()).toBe(0);
    storage.seedLegacy("drill_sessions", draft);
    expect(await diagnoseLocalRecovery(storage)).toEqual([expect.objectContaining({ recordId: session.id })]);
    draft.questionIds = [questions[0].id, questions[0].id];
    expect(validateLocalProgressImportPayload(imported).status).toBe("invalid");
  });

  it("protects reserved practice IDs and rejects ambiguous schedule owners", () => {
    const timestamp = "2026-12-12T00:00:00.000Z";
    const imported = emptyProgressExport(timestamp);
    imported.privacyScope = "complete";
    const story = {
      id: "story", kind: "fit_story", competency: "leadership", title: "Test", situation: "Test",
      task: "Test", action: "Test", result: "Test", reflection: "Test", updatedAt: timestamp
    } as const;
    imported.stores.practice_records.push(story);
    expect(validateLocalProgressImportPayload(imported).status).toBe("valid");
    for (const id of ["prep-profile", "full-case-draft:demo"]) {
      imported.stores.practice_records = [{ ...story, id }];
      expect(validateLocalProgressImportPayload(imported).status).toBe("invalid");
    }
    imported.stores.practice_records = [];
    const schedule = {
      id: "opaque", sourceId: "mistake", sourceType: "mistake_notebook", attemptCount: 0, intervalDays: 1,
      createdAt: timestamp, updatedAt: timestamp, dueAt: timestamp
    } as const;
    imported.stores.retry_schedules.push(schedule);
    expect(validateLocalProgressImportPayload(imported).status).toBe("valid");
    imported.stores.retry_schedules.push({ ...schedule, id: "different-id" });
    expect(validateLocalProgressImportPayload(imported).status).toBe("invalid");
  });

  it("accepts a skip only for blank, unsuccessful responses", () => {
    const imported = emptyProgressExport("2026-12-12T00:00:00.000Z");
    const response = {
      id: "response", sessionId: "session", questionId: "question", skipped: true as const, isCorrect: false,
      rawInput: "", submittedAt: imported.exportedAt, timeTakenSeconds: 0, errorTypes: []
    };
    imported.stores.responses.push(response);
    expect(validateLocalProgressImportPayload(imported).status).toBe("valid");
    response.isCorrect = true;
    expect(validateLocalProgressImportPayload(imported).status).toBe("invalid");
    response.isCorrect = false;
    response.rawInput = "123";
    expect(validateLocalProgressImportPayload(imported).status).toBe("invalid");
  });

  it("defines a versioned export payload for progress stores", () => {
    const exported = emptyProgressExport("2026-06-02T00:00:00.000Z");

    expect(localProgressExportAppId).toBe(appDatabaseName);
    expect(localProgressExportSchemaVersion).toBe(4);
    expect(localProgressExportStoreNames).toEqual(progressStoreNames);
    expect(exported).toEqual({
      app: "consulting_math_drill_tool",
      exportedAt: "2026-06-02T00:00:00.000Z",
      privacyScope: "standard",
      schemaVersion: 4,
      stores: Object.fromEntries(progressStoreNames.map((storeName) => [storeName, []]))
    });
  });

  it("exports progress records without question packs", async () => {
    const storage = new MemoryAppStorage();
    const settings = createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), "2026-06-02T00:00:00.000Z");

    await storage.put("user_settings", settings);
    await storage.put("question_packs", questionPackRecord());

    const exported = await createLocalProgressExport(storage, "2026-06-02T00:01:00.000Z");

    expect(Object.keys(exported.stores).sort()).toEqual([...progressStoreNames].sort());
    expect(exported.stores).not.toHaveProperty("question_packs");
    expect(exported.stores.user_settings).toEqual([settings]);
    expect(exported.stores.drill_sessions).toEqual([]);
    expect(serializeLocalProgressExport(exported)).toContain('"schemaVersion": 4');
    expect(buildLocalProgressExportFileName(exported.exportedAt)).toBe("open-prep-progress-2026-06-02.json");
  });

  it("excludes private stories, profile, and notes by default and includes them only in a complete export", async () => {
    const storage = new MemoryAppStorage();
    const story = {
      action: "I aligned the team.",
      competency: "leadership" as const,
      id: "fit-story-1",
      kind: "fit_story" as const,
      reflection: "I would delegate earlier.",
      result: "Delivery recovered.",
      situation: "A private client situation.",
      task: "Recover delivery.",
      title: "Private leadership story",
      updatedAt: "2026-06-02T00:00:00.000Z"
    };

    await storage.put("practice_records", story);
    await storage.put("practice_records", {
      experienceLevel: "intermediate",
      id: "prep-profile",
      kind: "prep_profile",
      targetFirms: ["Firm A"],
      updatedAt: "2026-06-02T00:00:00.000Z",
      weeklySessions: 4
    });
    await storage.put("market_sizing_attempts", {
      id: "market-1",
      note: "Private sizing note",
      startedAt: "2026-06-02T00:00:00.000Z",
      templateId: "market-template-1"
    });

    const standard = await createLocalProgressExport(storage, "2026-06-02T00:01:00.000Z");
    const complete = await createLocalProgressExport(storage, "2026-06-02T00:01:00.000Z", "complete");

    expect(standard.privacyScope).toBe("standard");
    expect(standard.stores.practice_records).toEqual([]);
    expect(standard.stores.market_sizing_attempts[0]).not.toHaveProperty("note");
    expect(serializeLocalProgressExport(standard)).not.toContain(story.situation);
    expect(serializeLocalProgressExport(standard)).not.toContain("Private sizing note");
    expect(complete.privacyScope).toBe("complete");
    expect(complete.stores.practice_records).toEqual([
      story,
      expect.objectContaining({ id: "prep-profile", kind: "prep_profile" })
    ]);
    expect(complete.stores.market_sizing_attempts[0]).toHaveProperty("note", "Private sizing note");
    expect(validateLocalProgressImportPayload(JSON.parse(serializeLocalProgressExport(complete)))).toEqual({
      exportData: complete,
      status: "valid"
    });
    await replaceLocalProgressWithImport(storage, standard);
    expect(await storage.get("practice_records", story.id)).toEqual(story);
    expect(await storage.get("practice_records", "prep-profile")).toMatchObject({ targetFirms: ["Firm A"] });
    expect(await storage.get("market_sizing_attempts", "market-1")).toHaveProperty("note", "Private sizing note");
  });

  it.each(["question_packs", "_coordination", "unexpected"])("rejects %s without clearing any data", async (extraKey) => {
    const storage = new MemoryAppStorage();
    const pack = questionPackRecord();
    await storage.put("question_packs", pack);
    const imported = emptyProgressExport("2026-12-12T00:00:00.000Z");
    Object.assign(imported.stores, { [extraKey]: [] });
    expect(validateLocalProgressImportPayload(imported).status).toBe("invalid");
    await expect(replaceLocalProgressWithImport(storage, imported)).rejects.toThrow("outside the progress export scope");
    expect(await storage.getAll("question_packs")).toEqual([pack]);
    expect(await storage.getGeneration()).toBe(0);
  });

  it("replaces existing local data with imported records", async () => {
    const storage = new MemoryAppStorage();
    const oldSettings = createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), "2026-06-02T00:00:00.000Z");
    const newSettings = createUserSettingsRecord(createDrillSettings({ questionCount: 8 }), "2026-06-03T00:00:00.000Z");
    const importData = emptyProgressExport("2026-06-03T00:01:00.000Z");
    const questionPack = questionPackRecord();

    importData.stores.user_settings = [newSettings];
    await storage.put("user_settings", oldSettings);
    await storage.put("question_packs", questionPack);

    await replaceLocalProgressWithImport(storage, importData);

    expect(await storage.getAll("user_settings")).toEqual([newSettings]);
    expect(await storage.getAll("drill_sessions")).toEqual([]);
    expect(await storage.getAll("question_packs")).toEqual([questionPack]);
  });

  it("canonicalizes event offsets only after import validation, preserving the original payload and private dates", async () => {
    const storage = new MemoryAppStorage();
    const imported = emptyProgressExport("2026-10-17T15:00:00Z");
    imported.privacyScope = "complete";
    imported.stores.practice_records = [{
      id: "prep-profile", kind: "prep_profile", experienceLevel: "intermediate", interviewDate: "2026-11-17",
      targetFirms: ["Private firm"], updatedAt: "2026-10-17T10:00:00-04:00", weeklySessions: 5
    }];
    imported.stores.market_sizing_attempts = [{
      id: "sizing", templateId: "template", startedAt: "2026-10-17T10:00:00-04:00", note: "2026-10-17T10:00:00-04:00"
    }];
    imported.stores.benchmark_results = ["2026-10-17T10:00:00-04:00", "2026-10-17T13:00:00Z"].map((completedAt, index) => ({
      id: `benchmark-${index}`, benchmarkId: "beginner", difficulty: "beginner", completedAt, sessionId: `session-${index}`,
      score: { accuracy: 1, averageTimeSeconds: 10, categoryBreakdown: [], correctCount: 1, errorBreakdown: [], incorrectCount: 0, totalScore: 100 }
    }));
    const original = JSON.stringify(imported);
    expect(validateLocalProgressImportPayload(imported)).toMatchObject({
      status: "valid", exportData: { stores: { benchmark_results: [{ completedAt: "2026-10-17T10:00:00-04:00" }, { completedAt: "2026-10-17T13:00:00Z" }] } }
    });

    await replaceLocalProgressWithImport(storage, imported);

    expect(JSON.stringify(imported)).toBe(original);
    expect(await loadBenchmarkResultPage(storage, undefined, 1)).toMatchObject({ results: [{ id: "benchmark-0", completedAt: "2026-10-17T14:00:00.000Z" }] });
    expect(await storage.get("practice_records", "prep-profile")).toMatchObject({
      interviewDate: "2026-11-17", targetFirms: ["Private firm"], updatedAt: "2026-10-17T14:00:00.000Z"
    });
    expect(await storage.get("market_sizing_attempts", "sizing")).toMatchObject({
      startedAt: "2026-10-17T14:00:00.000Z", note: "2026-10-17T10:00:00-04:00"
    });
  });

  it.each([0, 4, 9])("keeps existing progress when atomic replacement fails at operation %i", async (failAt) => {
    const storage = new MemoryAppStorage(failAt);
    const oldSettings = createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), "2026-06-02T00:00:00.000Z");
    const newSettings = createUserSettingsRecord(createDrillSettings({ questionCount: 8 }), "2026-06-03T00:00:00.000Z");
    const importData = emptyProgressExport("2026-06-03T00:01:00.000Z");

    importData.stores.user_settings = [newSettings];
    await storage.put("user_settings", oldSettings);

    await expect(replaceLocalProgressWithImport(storage, importData)).rejects.toThrow("Injected atomic mutation failure");
    expect(await storage.getAll("user_settings")).toEqual([oldSettings]);
    expect(await storage.getAll("responses")).toEqual([]);
  });

  it("summarizes imported local progress counts", () => {
    const imported = emptyProgressExport("2026-06-03T00:01:00.000Z");
    const settings = createUserSettingsRecord(createDrillSettings({ questionCount: 8 }), "2026-06-03T00:00:00.000Z");
    const score = {
      accuracy: 1,
      averageTimeSeconds: 10,
      categoryBreakdown: [],
      correctCount: 1,
      errorBreakdown: [],
      incorrectCount: 0,
      totalScore: 100
    };

    imported.stores.drill_sessions = [
      {
        id: "session-1",
        questionIds: ["question-1"],
        responses: [],
        settings: createDrillSettings({ questionCount: 1 }),
        startedAt: "2026-06-03T00:00:00.000Z",
        updatedAt: "2026-06-03T00:01:00.000Z"
      }
    ];
    imported.stores.responses = [
      {
        category: "business_math",
        errorTypes: ["none"],
        id: "session-1:question-1",
        isCorrect: true,
        questionId: "question-1",
        rawInput: "10",
        sessionId: "session-1",
        submittedAt: "2026-06-03T00:00:10.000Z",
        tags: ["margin", "revenue"],
        timeTakenSeconds: 10
      },
      {
        category: "business_math",
        errorTypes: ["arithmetic_error"],
        id: "session-1:question-2",
        isCorrect: false,
        questionId: "question-2",
        rawInput: "9",
        sessionId: "session-1",
        submittedAt: "2026-06-03T00:00:20.000Z",
        tags: ["margin"],
        timeTakenSeconds: 12
      }
    ];
    imported.stores.benchmark_results = [
      {
        benchmarkId: "baseline",
        completedAt: "2026-06-03T00:02:00.000Z",
        difficulty: "beginner",
        id: "benchmark-1",
        score,
        sessionId: "session-1"
      }
    ];
    imported.stores.market_sizing_attempts = [
      { id: "market-1", startedAt: "2026-06-03T00:00:00.000Z", templateId: "template-1" }
    ];
    imported.stores.exhibit_attempts = [
      { exhibitId: "exhibit-1", id: "exhibit-1", startedAt: "2026-06-03T00:00:00.000Z" }
    ];
    imported.stores.user_settings = [settings];

    expect(createLocalProgressImportSummary(imported)).toEqual({
      benchmarks: 1,
      exhibitAttempts: 1,
      marketSizingAttempts: 1,
      practiceRecords: 0,
      responses: 2,
      sessions: 1,
      settings: 1,
      skillScores: 2
    });
  });

  it("validates import payload app, schema, stores, and record ids", () => {
    const valid = emptyProgressExport("2026-06-02T00:00:00.000Z");

    expect(validateLocalProgressImportPayload(valid)).toEqual({ exportData: valid, status: "valid" });
    expect(validateLocalProgressImportPayload({ ...valid, app: "other" })).toEqual({
      errors: ["Import file was not created by this app."],
      status: "invalid"
    });
    expect(validateLocalProgressImportPayload({ ...valid, schemaVersion: 999 })).toEqual({
      errors: ["Import schema version must be 3 or 4."],
      status: "invalid"
    });
    expect(
      validateLocalProgressImportPayload({
        ...valid,
        stores: { ...valid.stores, user_settings: [{ updatedAt: "2026-06-02T00:00:00.000Z" }] }
      })
    ).toEqual({
      errors: ['Store "user_settings" record 1 must include an id.'],
      status: "invalid"
    });
    expect(validateLocalProgressImportPayload({ ...valid, stores: { ...valid.stores, responses: {} } })).toEqual({
      errors: ['Store "responses" must be an array.'],
      status: "invalid"
    });
  });

  it("rejects shallow response impostors and does not mutate existing progress", async () => {
    const storage = new MemoryAppStorage();
    const existing = createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), "2026-06-02T00:00:00.000Z");
    const malformed = {
      ...emptyProgressExport("2026-06-03T00:00:00.000Z"),
      stores: {
        ...emptyProgressExport("2026-06-03T00:00:00.000Z").stores,
        responses: [{ id: "bad" }]
      }
    };

    await storage.put("user_settings", existing);

    expect(validateLocalProgressImportPayload(malformed)).toEqual({
      errors: ['Store "responses" record 1 has invalid or missing fields.'],
      status: "invalid"
    });
    await expect(replaceLocalProgressWithImport(storage, malformed as LocalProgressExportV1)).rejects.toThrow(
      'Store "responses" record 1'
    );
    expect(await storage.getAll("user_settings")).toEqual([existing]);
  });

  it.each([
    { type: "absolute" },
    { type: "absolute", value: -1 },
    { type: "percentage", value: 1.1 },
    { max: 1, min: 2, type: "range" },
    { min: 0, type: "range" }
  ])("rejects an invalid stored answer tolerance: %o", (tolerance) => {
    const malformed = emptyProgressExport("2026-06-03T00:00:00.000Z");

    malformed.stores.drill_sessions = [{
      id: "session-with-invalid-tolerance",
      questionIds: ["question-1"],
      questions: [{
        answer: { tolerance, unit: "none", value: 1 },
        category: "arithmetic",
        difficulty: "beginner",
        explanation: { short: "Add the values.", steps: ["1 + 0 = 1"] },
        id: "question-1",
        prompt: "What is 1 + 0?",
        tags: ["addition"],
        type: "numeric"
      }],
      responses: [],
      settings: createDrillSettings({ questionCount: 1 }),
      startedAt: "2026-06-03T00:00:00.000Z",
      updatedAt: "2026-06-03T00:01:00.000Z"
    } as never];

    expect(validateLocalProgressImportPayload(malformed)).toEqual({
      errors: ['Store "drill_sessions" record 1 has invalid or missing fields.'],
      status: "invalid"
    });
  });

  it("deep-validates every progress store", () => {
    for (const storeName of progressStoreNames) {
      const valid = emptyProgressExport("2026-06-03T00:00:00.000Z");
      const malformed = {
        ...valid,
        stores: {
          ...valid.stores,
          [storeName]: [{ id: storeName === "user_settings" ? "default" : "bad" }]
        }
      };

      expect(validateLocalProgressImportPayload(malformed)).toEqual({
        errors: [`Store "${storeName}" record 1 has invalid or missing fields.`],
        status: "invalid"
      });
    }
  });

  it("enforces byte and nested-string limits at their boundaries", () => {
    const valid = emptyProgressExport("2026-06-02T00:00:00.000Z");
    const story = {
      action: "",
      competency: "impact",
      id: "fit-story-boundary",
      kind: "fit_story",
      reflection: "",
      result: "",
      situation: "x".repeat(localProgressImportLimits.maxStringLength),
      task: "",
      title: "",
      updatedAt: "2026-06-02T00:00:00.000Z"
    };
    const atStringLimit = { ...valid, privacyScope: "complete", stores: { ...valid.stores, practice_records: [story] } };

    expect(validateLocalProgressImportPayload(valid, { sourceBytes: localProgressImportLimits.maxFileBytes }).status).toBe("valid");
    expect(
      validateLocalProgressImportPayload(valid, { sourceBytes: localProgressImportLimits.maxFileBytes + 1 })
    ).toEqual({
      errors: [`Import file must be ${localProgressImportLimits.maxFileBytes} bytes or smaller.`],
      status: "invalid"
    });
    expect(validateLocalProgressImportPayload(atStringLimit).status).toBe("valid");
    expect(
      validateLocalProgressImportPayload({
        ...atStringLimit,
        stores: {
          ...atStringLimit.stores,
          practice_records: [{ ...story, situation: `${story.situation}x` }]
        }
      })
    ).toEqual({
      errors: [`Import file strings must be ${localProgressImportLimits.maxStringLength} characters or shorter.`],
      status: "invalid"
    });
  });

  it("accepts count limits exactly and rejects one additional record", () => {
    const valid = emptyProgressExport("2026-06-02T00:00:00.000Z");
    const attempts = Array.from({ length: localProgressImportLimits.maxRecordsPerStore }, (_, index) => ({
      completedAt: "2026-06-02T00:00:00.000Z",
      id: `attempt-${index}`,
      itemId: "item",
      kind: "attempt",
      maxScore: 10,
      module: "questioning",
      score: 5
    }));
    const exhibits = Array.from({ length: localProgressImportLimits.maxRecordsPerStore }, (_, index) => ({
      exhibitId: "exhibit",
      id: `exhibit-${index}`,
      startedAt: "2026-06-02T00:00:00.000Z"
    }));
    const atLimits = {
      ...valid,
      stores: { ...valid.stores, exhibit_attempts: exhibits, practice_records: attempts }
    };

    expect(validateLocalProgressImportPayload(atLimits).status).toBe("valid");

    const oneOverTotal = {
      ...atLimits,
      stores: {
        ...atLimits.stores,
        market_sizing_attempts: [
          { id: "market-over", startedAt: "2026-06-02T00:00:00.000Z", templateId: "template" }
        ]
      }
    };
    const totalResult = validateLocalProgressImportPayload(oneOverTotal);

    expect(totalResult.status).toBe("invalid");
    expect(totalResult).toMatchObject({
      errors: expect.arrayContaining([
        `Import file must contain ${localProgressImportLimits.maxTotalRecords} records or fewer.`
      ])
    });

    const oneOverStore = {
      ...valid,
      stores: {
        ...valid.stores,
        practice_records: [
          ...attempts,
          {
            completedAt: "2026-06-02T00:00:00.000Z",
            id: "attempt-over",
            itemId: "item",
            kind: "attempt",
            maxScore: 10,
            module: "questioning",
            score: 5
          }
        ]
      }
    };
    const storeResult = validateLocalProgressImportPayload(oneOverStore);

    expect(storeResult.status).toBe("invalid");
    expect(storeResult).toMatchObject({
      errors: expect.arrayContaining([
        `Store "practice_records" must contain ${localProgressImportLimits.maxRecordsPerStore} records or fewer.`
      ])
    });
  });

  it("normalizes supported legacy schema 3 exports as complete exports", () => {
    const current = emptyProgressExport("2026-06-02T00:00:00.000Z");
    const legacy = { ...current, privacyScope: undefined, schemaVersion: 3 };

    expect(validateLocalProgressImportPayload(legacy)).toEqual({
      exportData: { ...current, privacyScope: "complete" },
      status: "valid"
    });
  });
});

function emptyProgressExport(exportedAt: string): LocalProgressExportV1 {
  return {
    app: localProgressExportAppId,
    exportedAt,
    privacyScope: "standard",
    schemaVersion: localProgressExportSchemaVersion,
    stores: Object.fromEntries(
      progressStoreNames.map((storeName) => [storeName, []])
    ) as unknown as LocalProgressExportV1["stores"]
  };
}

function questionPackRecord(): QuestionPackRecord {
  return {
    id: "pack-1",
    format: "math-drill-question-pack",
    schemaVersion: 2,
    kind: "fixed_numeric",
    packVersion: "1.0.0",
    title: "Custom arithmetic",
    questions: [],
    importedAt: "2026-06-02T00:00:00.000Z"
  };
}
