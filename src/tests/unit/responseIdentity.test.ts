import { describe, expect, it } from "vitest";

import { completeDrillSession } from "@/features/drills/sessionCompletion";
import { createDrillSession } from "@/features/drills/sessionFactory";
import { submitAnswer } from "@/features/drills/answerSubmission";
import { createRetryScheduleRecord, createStoredDrillSession, createStoredMistakeNotebookRecords, createStoredUserResponses, persistCompletedDrillSession } from "@/features/drills/drillPersistence";
import { createProgressSummary } from "@/features/progress/progressAggregation";
import { createPersonalBestRecords } from "@/features/progress/personalBests";
import { replaceLocalProgressWithImport, validateLocalProgressImportPayload } from "@/features/settings/localProgressExport";
import { appDatabaseName, progressStoreNames, type StoredDrillSession, type StoredUserResponse } from "@/lib/storage/appStorageTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

function completed(id: string, questionId: string, wrong = false) {
  const created = createDrillSession({ sessionId: id, seed: id, startedAt: "2026-11-30T00:00:00.000Z", settings: { questionCount: 1, tags: ["addition"], timeMode: "untimed" } });
  const question = { ...created.questions[0], id: questionId };
  const draft = { ...created.session, questionIds: [questionId] };
  const submitted = submitAnswer({ session: draft, question, rawInput: wrong ? "wrong" : String(question.answer.value), timeTakenSeconds: 1, submittedAt: "2026-11-30T00:00:01.000Z" });
  return { session: completeDrillSession({ session: submitted.session, questions: [question], endedAt: "2026-11-30T00:00:02.000Z" }), questions: [question] };
}

async function importRecords(storage: MemoryAppStorage, sessions: StoredDrillSession[], responses: StoredUserResponse[] = []) {
  const validation = validateLocalProgressImportPayload({
    app: appDatabaseName, schemaVersion: 4, privacyScope: "standard", exportedAt: "2026-11-30T00:00:00.000Z",
    stores: Object.fromEntries(progressStoreNames.map(name => [name, name === "drill_sessions" ? sessions : name === "responses" ? responses : []]))
  });
  expect(validation.status).toBe("valid");
  if (validation.status !== "valid") throw new Error(validation.errors.join("\n"));
  await replaceLocalProgressWithImport(storage, validation.exportData);
}

describe("response identity and legacy record ownership", () => {
  it("deduplicates an accepted opaque response key by its pair without rewriting history", async () => {
    const storage = new MemoryAppStorage();
    const item = completed("one", "question");
    const session = createStoredDrillSession(item.session, item.questions);
    const response = { ...createStoredUserResponses(item.session, item.questions)[0], id: "legacy-response" };
    await importRecords(storage, [session], [response]);
    const before = await storage.getSnapshot(progressStoreNames);
    const summary = createProgressSummary({ sessions: before.drill_sessions, responses: before.responses });
    expect(summary.dashboard).toMatchObject({ totalSessions: 1, totalQuestionsAnswered: 1 });
    expect(summary.personalBests).toEqual(createPersonalBestRecords({ sessions: [session], responses: [response] }));
    expect(await storage.getSnapshot(progressStoreNames)).toEqual(before);
  });

  it("keeps accepted colon-ambiguous draft pairs and their mistakes/retries separate", async () => {
    const storage = new MemoryAppStorage();
    const items = [completed("s:q", "r", true), completed("s", "q:r", true)];
    await importRecords(storage, items.map(item => ({ ...createStoredDrillSession(item.session, item.questions), responses: [], score: undefined, endedAt: undefined, draftKey: "imported-draft" })));
    for (const item of items) {
      const { token } = await storage.getDrillSession(item.session.id);
      await persistCompletedDrillSession({ storage, ...item, expectedToken: token });
    }
    const snapshot = await storage.getSnapshot(["drill_sessions", "responses", "mistake_notebook", "retry_schedules"]);
    for (const records of Object.values(snapshot)) expect(records).toHaveLength(2);
    expect(new Set(snapshot.responses.map(response => response.id)).size).toBe(2);
    for (const mistake of snapshot.mistake_notebook) {
      const response = snapshot.responses.find(response => response.id === mistake.sourceResponseId);
      expect(response).toMatchObject({ sessionId: mistake.sourceSessionId, questionId: mistake.sourceQuestionId });
      expect(snapshot.retry_schedules.find(schedule => schedule.sourceId === mistake.id)).toBeDefined();
    }
    expect(createProgressSummary({ sessions: snapshot.drill_sessions, responses: snapshot.responses }).dashboard.totalQuestionsAnswered).toBe(2);
  });

  it("uses each embedded answer when legacy colliding keys left another pair's standalone row", () => {
    const correct = completed("s:q", "r");
    const wrong = completed("s", "q:r", true);
    const sessions = [correct, wrong].map(item => createStoredDrillSession(item.session, item.questions));
    const responses = [{ ...createStoredUserResponses(wrong.session, wrong.questions)[0], id: "s:q:r" }];
    const before = structuredClone({ sessions, responses });
    const summary = createProgressSummary({ sessions, responses });
    expect(summary.dashboard).toMatchObject({ totalQuestionsAnswered: 2, totalCorrect: 1, totalIncorrect: 1 });
    expect(summary.personalBests).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "accuracy", scope: "drill_category", value: 1, sourceId: "s:q" })
    ]));
    expect({ sessions, responses }).toEqual(before);
  });

  it.each(["response", "mistake", "schedule"] as const)("rejects an opaque legacy %s key owned by another attempt atomically", async (store) => {
    const storage = new MemoryAppStorage();
    const item = completed("new", "question", true);
    const response = createStoredUserResponses(item.session, item.questions)[0];
    const mistake = createStoredMistakeNotebookRecords(item.session, item.questions)[0];
    if (store === "response") await storage.put("responses", { ...response, sessionId: "foreign-session", questionId: "foreign-question" });
    else if (store === "mistake") await storage.put("mistake_notebook", { ...mistake, sourceSessionId: "foreign-session" });
    else await storage.put("retry_schedules", { ...createRetryScheduleRecord(mistake), sourceId: "foreign-mistake" });
    const before = await storage.getSnapshot(progressStoreNames);
    await expect(persistCompletedDrillSession({ storage, ...item })).rejects.toMatchObject({ reason: "session" });
    expect(await storage.getSnapshot(progressStoreNames)).toEqual(before);
  });

  it("preserves existing owned mistake resolution and schedule review history", async () => {
    const storage = new MemoryAppStorage();
    const item = completed("owned", "question", true);
    const mistake = { ...createStoredMistakeNotebookRecords(item.session, item.questions)[0], retryCount: 7, status: "resolved" as const, resolvedAt: "2026-11-30T00:00:03.000Z" };
    const schedule = createRetryScheduleRecord(mistake, 6);
    await storage.put("mistake_notebook", mistake);
    await storage.put("retry_schedules", schedule);
    await persistCompletedDrillSession({ storage, ...item });
    expect(await storage.get("mistake_notebook", mistake.id)).toEqual(mistake);
    expect(await storage.get("retry_schedules", schedule.id)).toEqual(schedule);
  });
});
