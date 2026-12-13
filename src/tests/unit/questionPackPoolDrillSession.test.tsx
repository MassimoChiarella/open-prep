import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createDrillSettings } from "@/features/drills/drillSettings";
import { QuestionPackPoolDrillSession } from "@/features/question-packs/QuestionPackPoolDrillSession";
import { writeQuestionPackPoolPreference } from "@/features/question-packs/questionPackPoolPreference";
import type { QuestionPackRecord } from "@/lib/storage/appStorageTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

afterEach(() => window.localStorage.clear());

describe("QuestionPackPoolDrillSession", () => {
  it("launches the audited summary focus at an available built-in difficulty", async () => {
    render(<QuestionPackPoolDrillSession interviewMathMode={false} weaknessGuidance seed="summary-focus"
      settings={createDrillSettings({ categories: ["weighted_averages"], difficulty: "beginner", tags: ["revenue"], questionCount: 5 })}
      storageFactory={() => new MemoryAppStorage()} />);
    expect(await screen.findByTestId("active-question-prompt")).toHaveTextContent("Premium users pay");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("honors selected-only guidance and falls back to setup if that pool lacks the category", async () => {
    const storage = new MemoryAppStorage();
    await storage.put("question_packs", fixedPack("selected-pack", "Selected pool question"));
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: ["selected-pack"] });
    render(<QuestionPackPoolDrillSession interviewMathMode={false} weaknessGuidance seed="unavailable-focus"
      settings={createDrillSettings({ categories: ["weighted_averages"], difficulty: "beginner", tags: ["revenue"], questionCount: 5 })}
      storageFactory={() => storage} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("no questions in this focus area");
    expect(screen.queryByTestId("active-question-prompt")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change Settings" })).toHaveAttribute("href", "/drills");
  });

  it("finds an available selected-only difficulty and tag without adding built-in content", async () => {
    const storage = new MemoryAppStorage();
    const pack = fixedPack("selected-pack", "Only selected advanced question");
    if (pack.kind !== "fixed_numeric") throw new Error("Expected fixed pack");
    pack.questions[0].difficulty = "advanced";
    await storage.put("question_packs", pack);
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: ["selected-pack"] });
    render(<QuestionPackPoolDrillSession interviewMathMode={false} weaknessGuidance seed="selected-focus"
      settings={createDrillSettings({ categories: ["arithmetic"], difficulty: "beginner", tags: ["subtraction"], questionCount: 5 })}
      storageFactory={() => storage} />);
    expect(await screen.findByTestId("active-question-prompt")).toHaveTextContent("Only selected advanced question");
    expect(screen.getByTestId("active-session-progress")).toHaveTextContent("Question 1 of 1");
  });

  it("loads only selected installed numeric packs in selected-only mode", async () => {
    const storage = new MemoryAppStorage();
    await storage.put("question_packs", fixedPack("selected-pack", "Selected pool question"));
    writeQuestionPackPoolPreference({
      mode: "selected_only",
      selectedPackIds: ["selected-pack"]
    });

    render(
      <QuestionPackPoolDrillSession
        interviewMathMode={false}
        seed="selected-only-session"
        settings={createDrillSettings({
          categories: ["arithmetic"],
          difficulty: "beginner",
          questionCount: 1,
          tags: ["addition"]
        })}
        storageFactory={() => storage}
      />
    );

    expect(await screen.findByTestId("active-question-prompt")).toHaveTextContent("Selected pool question");
    expect(screen.queryByText(/What is 20 \+ 10/)).not.toBeInTheDocument();
  });

  it("fails closed with a Settings repair link when exclusive selection has no usable pack", async () => {
    writeQuestionPackPoolPreference({
      mode: "selected_only",
      selectedPackIds: ["missing-pack"]
    });

    render(
      <QuestionPackPoolDrillSession
        interviewMathMode={false}
        seed="missing-selection"
        settings={createDrillSettings({ questionCount: 1 })}
        storageFactory={() => new MemoryAppStorage()}
      />
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Selected packs only is active");
    expect(screen.getByRole("link", { name: "Question Pool Settings" })).toHaveAttribute(
      "href",
      "/settings#question-pool-settings"
    );
  });

  it("runs selected fixed case-math questions as ordinary numeric practice when Interview Math was only inferred", async () => {
    const storage = new MemoryAppStorage();
    await storage.put(
      "question_packs",
      fixedPack("case-pack", "Authored case calculation", "case_math", ["profit"])
    );
    writeQuestionPackPoolPreference({ mode: "selected_only", selectedPackIds: ["case-pack"] });

    render(
      <QuestionPackPoolDrillSession
        interviewMathMode
        interviewMathRequested={false}
        seed="fixed-case-math"
        settings={createDrillSettings({
          categories: ["case_math"],
          difficulty: "beginner",
          questionCount: 1,
          tags: ["profit"]
        })}
        storageFactory={() => storage}
      />
    );

    expect(await screen.findByTestId("active-question-prompt")).toHaveTextContent("Authored case calculation");
    expect(screen.queryByText(/Equation setup/)).not.toBeInTheDocument();
  });
});

function fixedPack(
  id: string,
  prompt: string,
  category: "arithmetic" | "case_math" = "arithmetic",
  tags: Array<"addition" | "profit"> = ["addition"]
): QuestionPackRecord {
  return {
    format: "math-drill-question-pack",
    id,
    importedAt: "2026-08-31T12:00:00.000Z",
    kind: "fixed_numeric",
    packVersion: "1.0.0",
    questions: [{
      answer: { unit: "none", value: 10 },
      category,
      difficulty: "beginner",
      explanation: { short: "Add.", steps: ["Add the values."] },
      id: "question-1",
      prompt,
      tags,
      type: "numeric"
    }],
    schemaVersion: 2,
    title: "Selected Pack"
  };
}
