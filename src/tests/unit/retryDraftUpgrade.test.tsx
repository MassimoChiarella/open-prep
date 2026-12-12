import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocalDrillSessionLoader } from "@/features/drills/AdaptiveDrillSession";
import { submitAnswer } from "@/features/drills/answerSubmission";
import { createDailyWorkoutSession } from "@/features/drills/dailyWorkout";
import { buildDrillDraftKey, persistInProgressDrillSession } from "@/features/drills/drillPersistence";
import { createReviewDrillSession, createRetryMissedDrillSession } from "@/features/drills/mistakeRetry";
import {
  buildQuestionPackPoolDraftScope,
  writeQuestionPackPoolPreference
} from "@/features/question-packs/questionPackPoolPreference";
import type { MistakeNotebookRecord, RetryScheduleRecord } from "@/lib/storage/appStorageTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

const route = window.location.pathname + window.location.search;
const targets = ["a", "b", "c"];
const missedAt = "2025-01-01T12:00:00.000Z";

function mistake(id: string): MistakeNotebookRecord {
  return {
    answer: { value: 25 }, category: "arithmetic", difficulty: "beginner",
    errorTypes: ["arithmetic_error"], explanation: { short: "Add.", steps: ["Add."] },
    id, missedAt, prompt: `Retry question ${id}`, rawInput: "20", retryCount: 0,
    sourceQuestionId: `source-${id}`, sourceType: "drill", status: "unresolved", tags: ["addition"]
  };
}

function schedule(sourceId: string): RetryScheduleRecord {
  return {
    attemptCount: 0, createdAt: missedAt, dueAt: missedAt, id: `schedule-${sourceId}`,
    intervalDays: 1, sourceId, sourceType: "mistake_notebook", updatedAt: missedAt
  };
}

async function seed(mode: "retry_missed" | "review_queue", oldIds = targets, reverseOrder = false) {
  const storage = new MemoryAppStorage();
  for (const id of targets) {
    await storage.put("mistake_notebook", mistake(id));
    await storage.put("retry_schedules", schedule(id));
  }
  const options = { questionCount: 3, sessionId: "pre-upgrade" };
  const created = mode === "retry_missed"
    ? createRetryMissedDrillSession(oldIds.map(mistake), options)
    : createReviewDrillSession(oldIds.map(mistake), { ...options, retrySchedules: oldIds.map(schedule) });
  const preference = { mode: "built_in_and_selected" as const, selectedPackIds: ["optional-pack"] };
  writeQuestionPackPoolPreference(preference);
  const pool = mode === "review_queue" ? buildQuestionPackPoolDraftScope(preference, []) : undefined;
  const legacyKey = buildDrillDraftKey(route, created.session.settings, pool);
  const scopedKey = buildDrillDraftKey(route, created.session.settings, JSON.stringify([targets, pool]));
  // Storage order can differ from the actual play order in session.questionIds.
  if (reverseOrder) created.session.questionIds.reverse();
  const first = submitAnswer({
    session: created.session, question: created.questions[reverseOrder ? 2 : 0],
    rawInput: "25", timeTakenSeconds: 1
  });
  const token = await persistInProgressDrillSession({
    draftKey: legacyKey, questions: created.questions, session: first.session, storage
  });
  return { storage, legacyKey, scopedKey, token, first, questions: created.questions };
}

describe("retry draft upgrade", () => {
  it.each(["retry_missed", "review_queue"] as const)("resumes and updates the same %s attempt under its new key", async (mode) => {
    const { storage, legacyKey, scopedKey, token, first } = await seed(mode);
    render(<LocalDrillSessionLoader mode={mode} questionCount={3} storageFactory={() => storage} />);
    await waitFor(() => expect(screen.getByLabelText("Answer")).toBeEnabled());
    expect(screen.getByTestId("active-question-prompt")).toHaveTextContent("Retry question b");
    await waitFor(async () => expect((await storage.getLatestDrillDraft(scopedKey))?.id).toBe(first.session.id));
    expect(await storage.getLatestDrillDraft(legacyKey)).toBeUndefined();
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(async () => {
      const updated = await storage.getDrillSession(first.session.id);
      expect(updated.token.revision).toBeGreaterThan(token.revision);
      expect(updated.session?.responses).toEqual([first.response, expect.objectContaining({ questionId: "retry-b" })]);
    });
    expect(await storage.getAll("drill_sessions")).toHaveLength(1);
  });

  it.each([
    { change: "reordered", ids: targets, reverse: true },
    { change: "replaced", ids: ["a", "b", "resolved"], reverse: false }
  ])("leaves a $change legacy queue untouched", async ({ ids, reverse }) => {
    const { storage, legacyKey, scopedKey, token, first } = await seed("retry_missed", ids, reverse);
    render(<LocalDrillSessionLoader mode="retry_missed" questionCount={3} storageFactory={() => storage} />);
    await waitFor(() => expect(screen.getByLabelText("Answer")).toBeEnabled());
    expect(screen.getByTestId("active-question-prompt")).toHaveTextContent("Retry question a");
    await waitFor(async () => expect((await storage.getLatestDrillDraft(scopedKey))?.responses).toEqual([]));
    expect((await storage.getLatestDrillDraft(legacyKey))?.id).toBe(first.session.id);
    expect((await storage.getDrillSession(first.session.id)).token).toEqual(token);
  });

  it("prefers the scoped attempt even when the old targets still match", async () => {
    const { storage, scopedKey, first, questions, token } = await seed("retry_missed");
    await persistInProgressDrillSession({
      draftKey: scopedKey, questions, session: { ...first.session, id: "scoped", responses: [] }, storage
    });
    render(<LocalDrillSessionLoader mode="retry_missed" questionCount={3} storageFactory={() => storage} />);
    await waitFor(() => expect(screen.getByLabelText("Answer")).toBeEnabled());
    expect(screen.getByTestId("active-question-prompt")).toHaveTextContent("Retry question a");
    expect((await storage.getDrillSession(first.session.id)).token).toEqual(token);
  });
});

describe("daily workout drafts", () => {
  it.each(["day", "resolved", "reordered"])("resumes the same queue until its %s changes", async (change) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const storage = new MemoryAppStorage();
    for (const id of "abcdefghijk") {
      await storage.put("mistake_notebook", mistake(id));
      await storage.put("retry_schedules", schedule(id));
    }
    const launch = async (time: Date) => {
      vi.setSystemTime(time);
      const view = render(<LocalDrillSessionLoader mode="daily_workout" questionCount={10} storageFactory={() => storage} />);
      await waitFor(() => expect(screen.getByLabelText("Answer")).toBeEnabled());
      return view;
    };
    const first = await launch(new Date(2026, 11, 12, 23, 55));
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(storage.peekAll("drill_sessions")[0]?.responses).toHaveLength(1));
    first.unmount();
    const resumed = await launch(new Date(2026, 11, 12, 23, 56));
    expect(screen.getByTestId("active-session-progress")).toHaveTextContent("Question 2 of 10");
    expect(screen.getByTestId("active-question-prompt")).toHaveTextContent("Retry question b");
    resumed.unmount();
    if (change === "resolved") await storage.put("mistake_notebook", { ...mistake("a"), status: "resolved" });
    if (change === "reordered") await storage.put("retry_schedules", { ...schedule("c"), attemptCount: 1 });
    await launch(change === "day" ? new Date(2026, 11, 13, 0, 1) : new Date(2026, 11, 12, 23, 57));
    expect(screen.getByTestId("active-session-progress")).toHaveTextContent("Question 1 of 10");
    const expected = change === "day" ? "a" : change === "resolved" ? "b" : "c";
    expect(screen.getByTestId("active-question-prompt")).toHaveTextContent(`Retry question ${expected}`);
    await waitFor(() => expect(storage.peekAll("drill_sessions")).toHaveLength(2));
  });

  it("leaves a legacy workout untouched even when its due targets and settings still match", async () => {
    const storage = new MemoryAppStorage();
    const mistakes = Array.from("abcdefghij", mistake);
    const retrySchedules = Array.from("abcdefghij", schedule);
    for (const record of mistakes) await storage.put("mistake_notebook", record);
    for (const record of retrySchedules) await storage.put("retry_schedules", record);
    const created = createDailyWorkoutSession({ mistakes, retrySchedules, responses: [] }, { sessionId: "legacy-workout" });
    const draftKey = buildDrillDraftKey(route, created.session.settings);
    const token = await persistInProgressDrillSession({ ...created, draftKey, storage });
    render(<LocalDrillSessionLoader mode="daily_workout" questionCount={10} storageFactory={() => storage} />);
    await waitFor(() => expect(storage.peekAll("drill_sessions")).toHaveLength(2));
    expect((await storage.getDrillSession(created.session.id)).token).toEqual(token);
  });
});
