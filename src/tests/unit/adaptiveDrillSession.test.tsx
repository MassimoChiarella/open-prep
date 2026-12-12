import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocalDrillSessionLoader } from "@/features/drills/AdaptiveDrillSession";
import {
  writeQuestionPackPoolPreference
} from "@/features/question-packs/questionPackPoolPreference";
import type { Question, QuestionTemplate, SkillCategory, SkillTag } from "@/lib/domain";
import type {
  FixedNumericQuestionPackRecord,
  MistakeNotebookRecord,
  RetryScheduleRecord,
  StoredUserResponse
} from "@/lib/storage/appStorageTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

vi.mock("@/features/drills/ActiveDrillSession", () => ({
  ActiveDrillSession: ({
    questions,
    similarQuestionTemplates
  }: {
    questions: Question[];
    similarQuestionTemplates?: readonly QuestionTemplate[];
  }) => (
    <div
      data-question-ids={JSON.stringify(questions.map((question) => question.id))}
      data-similar-template-count={similarQuestionTemplates?.length ?? "default"}
      data-testid="adaptive-session"
    />
  )
}));

afterEach(() => window.localStorage.clear());

describe("LocalDrillSessionLoader question pool", () => {
  it.each(["daily_workout", "weakness_mode"] as const)("finds advanced-only practice for %s", async (mode) => {
    const storage = new MemoryAppStorage();
    const pack = fixedPack("advanced-only", "advanced");
    pack.questions = Array.from({ length: 10 }, (_, index) => ({
      ...pack.questions[0], difficulty: "advanced", tags: ["multiplication"], id: `advanced-${index}`
    }));
    await storage.put("question_packs", pack);
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: [pack.id] });
    if (mode === "weakness_mode") {
      for (let index = 0; index < 10; index++) {
        await storage.put("responses", response(`selected-${index}`, "arithmetic", ["multiplication"]));
      }
    }
    render(<LocalDrillSessionLoader mode={mode} questionCount={10} storageFactory={() => storage} />);
    const ids = questionIds(await screen.findByTestId("adaptive-session"));
    expect(new Set(ids)).toEqual(new Set(pack.questions.map((item) => `question-pack:${pack.id}:${item.id}`)));
  });

  it("uses available workout categories even outside the default balanced set", async () => {
    const storage = new MemoryAppStorage();
    const pack = fixedPack("growth-only", "growth");
    pack.questions[0] = { ...pack.questions[0], category: "growth_compounding", difficulty: "expert", tags: ["cagr"] };
    await storage.put("question_packs", pack);
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: [pack.id] });
    render(<LocalDrillSessionLoader mode="daily_workout" questionCount={10} storageFactory={() => storage} />);
    expect(questionIds(await screen.findByTestId("adaptive-session"))).toEqual(["question-pack:growth-only:growth"]);
  });

  it("uses the strongest available weakness when the overall weakest category is absent", async () => {
    const storage = new MemoryAppStorage();
    await storage.put("question_packs", fixedPack("selected", "addition"));
    for (let index = 0; index < 10; index++) {
      await storage.put("responses", { ...response(`weakest-${index}`, "percentages", ["percentage_change"]), timeTakenSeconds: 90 });
      await storage.put("responses", response(`available-${index}`));
    }
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: ["selected"] });
    render(<LocalDrillSessionLoader mode="weakness_mode" questionCount={5} storageFactory={() => storage} />);
    expect(questionIds(await screen.findByTestId("adaptive-session"))).toEqual(["question-pack:selected:addition"]);
  });

  it("starts Retry Missed without relying on response or retry-schedule reads", async () => {
    const storage = new MemoryAppStorage();
    await storage.put("mistake_notebook", mistake("recent-miss"));
    const responseRead = vi.spyOn(storage, "getPage").mockRejectedValue(new Error("Response history unavailable"));
    const readAll = vi.spyOn(storage, "getAll");

    render(<LocalDrillSessionLoader mode="retry_missed" questionCount={3} storageFactory={() => storage} />);

    expect(questionIds(await screen.findByTestId("adaptive-session"))).toContain("retry-recent-miss");
    expect(responseRead).not.toHaveBeenCalled();
    expect(readAll.mock.calls.map(([storeName]) => storeName)).toEqual(["mistake_notebook"]);
  });

  it("preserves built-in-only Daily Workout behavior without loading packs", async () => {
    const storage = new MemoryAppStorage();
    const get = vi.spyOn(storage, "get");

    render(
      <LocalDrillSessionLoader
        mode="daily_workout"
        questionCount={10}
        storageFactory={() => storage}
      />
    );

    const session = await screen.findByTestId("adaptive-session");
    expect(questionIds(session)).toHaveLength(10);
    expect(session).toHaveAttribute("data-similar-template-count", "default");
    expect(get.mock.calls.some(([storeName]) => storeName === "question_packs")).toBe(false);
  });

  it("keeps due Daily Workout history and fills selected-only from the selected numeric pack", async () => {
    const storage = new MemoryAppStorage();
    await storage.put("question_packs", fixedPack("selected-pack", "selected-question"));
    await storage.put("question_packs", fixedPack("unselected-pack", "unselected-question"));
    await storage.put("mistake_notebook", mistake("daily-due"));
    await storage.put("retry_schedules", schedule("daily-due"));
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: ["selected-pack"] });
    const get = vi.spyOn(storage, "get");

    render(
      <LocalDrillSessionLoader
        mode="daily_workout"
        questionCount={10}
        storageFactory={() => storage}
      />
    );

    const session = await screen.findByTestId("adaptive-session");
    expect(questionIds(session)).toEqual([
      "retry-daily-due",
      "question-pack:selected-pack:selected-question"
    ]);
    expect(session).toHaveAttribute("data-similar-template-count", "0");
    expect(get.mock.calls.filter(([storeName]) => storeName === "question_packs").map(([, id]) => id))
      .toEqual(["selected-pack"]);
  });

  it("keeps due Review Queue history and replaces only its generated fill", async () => {
    const storage = new MemoryAppStorage();
    await storage.put("question_packs", fixedPack("review-pack", "review-fill"));
    await storage.put("mistake_notebook", mistake("review-due"));
    await storage.put("retry_schedules", schedule("review-due"));
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: ["review-pack"] });

    render(
      <LocalDrillSessionLoader
        mode="review_queue"
        questionCount={3}
        storageFactory={() => storage}
      />
    );

    expect(questionIds(await screen.findByTestId("adaptive-session"))).toEqual([
      "retry-review-due",
      "question-pack:review-pack:review-fill"
    ]);
  });

  it("does not broaden a due review to unrelated selected categories", async () => {
    const storage = new MemoryAppStorage();
    const pack = fixedPack("other", "growth");
    pack.questions[0] = { ...pack.questions[0], category: "growth_compounding", tags: ["cagr"] };
    await storage.put("question_packs", pack);
    await storage.put("mistake_notebook", mistake("review-due"));
    await storage.put("retry_schedules", schedule("review-due"));
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: [pack.id] });
    render(<LocalDrillSessionLoader mode="review_queue" questionCount={3} storageFactory={() => storage} />);
    expect(await screen.findByText(/Selected packs only is active/)).toBeInTheDocument();
    expect(screen.queryByTestId("adaptive-session")).not.toBeInTheDocument();
  });

  it("uses the selected numeric pool for the whole Weakness Mode session", async () => {
    const storage = new MemoryAppStorage();
    const getPage = vi.spyOn(storage, "getPage");
    await storage.put("question_packs", fixedPack("weakness-pack", "weakness-question"));
    await Promise.all(Array.from({ length: 10 }, (_, index) =>
      storage.put("responses", response(`weakness-${index}`))
    ));
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: ["weakness-pack"] });

    render(
      <LocalDrillSessionLoader
        mode="weakness_mode"
        questionCount={3}
        storageFactory={() => storage}
      />
    );

    expect(questionIds(await screen.findByTestId("adaptive-session"))).toEqual([
      "question-pack:weakness-pack:weakness-question"
    ]);
    expect(getPage).toHaveBeenCalledWith("responses", "submitted_at_id", {
      direction: "prev",
      limit: 500
    });
  });

  it("keeps Retry Missed historical-only even when selected-only is active", async () => {
    const storage = new MemoryAppStorage();
    await storage.put("question_packs", fixedPack("ignored-pack", "ignored-question"));
    await storage.put("mistake_notebook", mistake("retry-only"));
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: ["ignored-pack"] });
    const get = vi.spyOn(storage, "get");

    render(
      <LocalDrillSessionLoader
        mode="retry_missed"
        questionCount={1}
        storageFactory={() => storage}
      />
    );

    const session = await screen.findByTestId("adaptive-session");
    expect(questionIds(session)).toEqual(["retry-retry-only"]);
    expect(session).toHaveAttribute("data-similar-template-count", "default");
    expect(get.mock.calls.some(([storeName]) => storeName === "question_packs")).toBe(false);
  });

  it.each(["daily_workout", "weakness_mode"] as const)("links empty %s pools to Question Pool Settings", async (mode) => {
    const storage = new MemoryAppStorage();
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: [] });
    await Promise.all(Array.from({ length: 10 }, (_, index) => storage.put("responses", response(`empty-${index}`))));

    render(
      <LocalDrillSessionLoader
        mode={mode}
        questionCount={10}
        storageFactory={() => storage}
      />
    );

    expect(await screen.findByText(/Selected packs only is active/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Question Pool Settings" })).toHaveAttribute(
      "href",
      "/settings#question-pool-settings"
    );
  });
});

function questionIds(element: HTMLElement): string[] {
  return JSON.parse(element.getAttribute("data-question-ids") ?? "[]") as string[];
}

function fixedPack(id: string, questionId: string): FixedNumericQuestionPackRecord {
  return {
    format: "math-drill-question-pack",
    id,
    importedAt: "2026-08-31T12:00:00.000Z",
    kind: "fixed_numeric",
    packVersion: "1.0.0",
    questions: [{
      answer: { unit: "none", value: 42 },
      category: "arithmetic",
      difficulty: "beginner",
      explanation: { short: "Add the values.", steps: ["Calculate the sum."] },
      id: questionId,
      prompt: `${id} prompt`,
      tags: ["addition"],
      type: "numeric"
    }],
    schemaVersion: 2,
    title: id
  };
}

function mistake(id: string): MistakeNotebookRecord {
  return {
    answer: { value: 25 },
    category: "arithmetic",
    difficulty: "beginner",
    errorTypes: ["arithmetic_error"],
    explanation: { short: "Add the values.", steps: ["Calculate the sum."] },
    id,
    missedAt: "2026-08-01T12:00:00.000Z",
    prompt: "Historical missed prompt",
    rawInput: "20",
    retryCount: 0,
    sourceQuestionId: `${id}-source`,
    sourceType: "drill",
    status: "unresolved",
    tags: ["addition"]
  };
}

function schedule(sourceId: string): RetryScheduleRecord {
  return {
    attemptCount: 0,
    createdAt: "2026-08-01T12:00:00.000Z",
    dueAt: "2026-08-02T12:00:00.000Z",
    id: `${sourceId}-schedule`,
    intervalDays: 1,
    sourceId,
    sourceType: "mistake_notebook",
    updatedAt: "2026-08-01T12:00:00.000Z"
  };
}

function response(
  id: string,
  category: SkillCategory = "arithmetic",
  tags: SkillTag[] = ["addition"]
): StoredUserResponse {
  return {
    category,
    errorTypes: ["arithmetic_error"],
    id,
    isCorrect: false,
    questionId: id,
    rawInput: "9",
    sessionId: "weakness-history",
    submittedAt: "2026-08-31T12:00:00.000Z",
    tags,
    timeTakenSeconds: 30
  };
}
