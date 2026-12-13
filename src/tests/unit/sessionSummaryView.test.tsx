import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { buildDrillSettingsQuery } from "@/features/drills/drillSettingsOptions";
import { SessionSummaryView } from "@/features/drills/SessionSummaryView";
import type { SessionSummarySnapshot } from "@/features/drills/sessionSummary";
import { renderWithStoredLocale, resetI18nTestState } from "@/tests/renderWithStoredLocale";
import type { AnswerSpec } from "@/lib/domain";
import { validateAnswer } from "@/lib/validation/validateAnswer";

afterEach(resetI18nTestState);

describe("SessionSummaryView", () => {
  it("keeps daily repeats in Daily Workout and preserves the advertised small-sample category", () => {
    const snapshot = summarySnapshot();
    snapshot.id = "daily-workout-test";
    snapshot.settings = { ...snapshot.settings, questionCount: 10, categories: ["percentages", "arithmetic"], questionPackId: undefined };
    snapshot.questionResults = [{ ...snapshot.questionResults[1], category: "percentages", tags: ["percentage_change"] }];
    render(<SessionSummaryView snapshot={snapshot} />);
    expect(screen.getByRole("link", { name: "Repeat Drill" })).toHaveAttribute(
      "href", "/drills/session?count=10&source=daily_workout&repeat=daily-workout-test"
    );
    const practice = screen.getByRole("link", { name: "Practice Percentages" });
    expect(new URL(practice.getAttribute("href")!, "http://localhost").searchParams.get("categories")).toBe("percentages");
    const adjust = screen.getByRole("link", { name: "Adjust Settings" });
    expect(new URL(adjust.getAttribute("href")!, "http://localhost").searchParams.get("categories")).toBe("percentages,arithmetic");
  });

  it("marks summary guidance for pool-aware resolution without changing repeat settings", () => {
    const snapshot = summarySnapshot();
    snapshot.settings = { ...snapshot.settings, categories: ["weighted_averages"], difficulty: "advanced" };
    snapshot.questionResults = Array.from({ length: 10 }, (_, index) => ({
      ...snapshot.questionResults[0], prompt: `Weighted mix ${index}`, category: "weighted_averages",
      tags: ["weighted_average", "revenue"], isCorrect: false
    }));
    render(<SessionSummaryView snapshot={snapshot} />);
    const recommended = new URL(screen.getByRole("link", { name: "Practice Weighted averages" }).getAttribute("href")!, "http://localhost");
    expect(recommended.searchParams.get("source")).toBe("session_weakness");
    expect(recommended.searchParams.get("categories")).toBe("weighted_averages");
    expect(recommended.searchParams.get("tags")).toBe("revenue");
    expect(screen.getByRole("link", { name: "Repeat Drill" }).getAttribute("href")).not.toContain("session_weakness");
  });

  it.each([
    ["de", "Übung ohne Zeitlimit"], ["ar", "تدريب دون حد زمني"]
  ] as const)("localizes the dynamic untimed heading in %s", async (locale, label) => {
    const snapshot = summarySnapshot();
    snapshot.settings.timeMode = "untimed";
    await renderWithStoredLocale(<SessionSummaryView snapshot={snapshot} />, locale).initialize();
    expect(within(screen.getByTestId("session-summary-timing")).getByText(label)).toBeInTheDocument();
    expect(screen.queryByText("Untimed drill")).not.toBeInTheDocument();
  });

  it.each(["en", "de", "fr", "ar", "hi"] as const)(
    "shows complete correct answers that can be re-entered in %s", async (locale) => {
      const answers: AnswerSpec[] = [
        { value: 252907.321234 }, { value: -0.000123456789, unit: "none" },
        { value: 1234567890123.125 }, { value: 42 },
        { value: 1234.567891, unit: "currency" },
        { value: 0.123456789123, unit: "percentage" }, { value: 1.234567891, unit: "m" },
        { value: 1e-13 }, { value: -1e-13 }, { value: 1.234567891234567 },
        { value: 1e-13, unit: "percentage" }, { value: 1e-13, unit: "currency" }
      ];
      const snapshot = summarySnapshot();
      snapshot.questionResults = answers.map((answer, index) => ({
        ...snapshot.questionResults[0], correctValue: answer.value, answerUnit: answer.unit,
        prompt: `Precision case ${index}`
      }));
      if (locale === "en") render(<SessionSummaryView snapshot={snapshot} />);
      else await renderWithStoredLocale(<SessionSummaryView snapshot={snapshot} />, locale).initialize();

      answers.forEach((answer, index) => {
        const card = screen.getByText(new RegExp(`Precision case ${index}$`)).closest("li")!;
        const displayed = card.querySelector("dl")!.querySelectorAll("dd")[1].textContent!;
        expect(validateAnswer(displayed, answer, { locale }).isCorrect, displayed).toBe(true);
        if (answer.value === 42) expect(displayed).toBe(new Intl.NumberFormat(locale).format(42));
      });
    }
  );

  it("localizes the core results handoff", async () => {
    const locale = renderWithStoredLocale(<SessionSummaryView snapshot={summarySnapshot()} />, "es");
    await locale.initialize();

    expect(screen.getByRole("heading", { name: "Resultados de la sesión" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Repetir ejercicio" })).toBeInTheDocument();
    expect(screen.getAllByText("Aritmética").length).toBeGreaterThan(0);
    expect(screen.getByText("1 de 2 respuestas fueron correctas en esta sesión.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Practicar Aritmética" })).toBeInTheDocument();
    expect(screen.queryByText(/answers were correct in this session/i)).not.toBeInTheDocument();
  });

  it.each([
    ["de", ["Genauigkeit: Arithmetik", "Schnellstes korrektes Tempo: Addition", "Längste Übungsserie", "Beste Benchmark-Punktzahl"]],
    ["ar", ["دقة الحساب", "أسرع وتيرة صحيحة في الجمع", "أطول سلسلة تدريب متواصلة", "أفضل نتيجة للاختبار المعياري"]]
  ] as const)("localizes generated personal-best notices in %s", async (locale, expected) => {
    await renderWithStoredLocale(<SessionSummaryView snapshot={summarySnapshot()} newBestLabels={[
      "Arithmetic accuracy", "Addition fastest correct pace", "Longest practice streak", "Best benchmark score", "Custom badge"
    ]} />, locale).initialize();
    const notice = screen.getByTestId("session-summary-new-bests");
    for (const label of expected) expect(notice).toHaveTextContent(label);
    expect(notice).toHaveTextContent("Custom badge");
    expect(notice).not.toHaveTextContent("Arithmetic accuracy");
    expect(notice).not.toHaveTextContent("fastest correct pace");
  });

  it("summarizes results, reviews misses, and repeats the same custom-pack drill", () => {
    const snapshot = summarySnapshot();

    render(<SessionSummaryView newBestLabels={["Arithmetic accuracy"]} snapshot={snapshot} />);

    expect(screen.getByRole("heading", { name: "Session Results" })).toBeInTheDocument();
    expect(screen.getByText("1 correct / 2 attempted")).toBeInTheDocument();
    expect(screen.getByTestId("session-summary-new-bests")).toHaveTextContent("Arithmetic accuracy");
    expect(screen.getByTestId("session-summary-score-panel")).toHaveTextContent("100 pts");
    expect(screen.getByTestId("session-summary-score-panel")).toHaveTextContent("50%");

    const review = screen.getByRole("heading", { name: "Question Review" }).parentElement;
    expect(review).not.toBeNull();
    expect(within(review as HTMLElement).getByText("Answer saved as correct.")).toBeInTheDocument();
    expect(within(review as HTMLElement).getByText("Answer saved for review after the final attempt.")).toBeInTheDocument();
    expect(within(review as HTMLElement).getByText("Errors: Calculation mistake")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Repeat Drill" })).toHaveAttribute(
      "href",
      `/drills/session?${buildDrillSettingsQuery(snapshot.settings)}&repeat=summary-view-test`
    );
  });

  it("labels the adjusted limit and suppresses standard bests for accommodated results", () => {
    const snapshot = summarySnapshot();
    snapshot.settings = {
      ...snapshot.settings,
      timeMode: "session",
      timingAccommodation: "time_and_a_half",
      totalSessionSeconds: 60
    };

    render(<SessionSummaryView newBestLabels={["Arithmetic accuracy"]} snapshot={snapshot} />);

    expect(screen.getByTestId("session-summary-timing")).toHaveTextContent("Time and a half");
    expect(screen.getByTestId("session-summary-timing")).toHaveTextContent(
      "The adjusted limit was 1m 30s; the standard limit was 1 min."
    );
    expect(screen.queryByTestId("session-summary-new-bests")).not.toBeInTheDocument();
    expect(new URL(
      screen.getByRole("link", { name: "Repeat Drill" }).getAttribute("href") ?? "",
      "http://localhost"
    ).searchParams.get("timingAccommodation")).toBe("time_and_a_half");
  });
});

function summarySnapshot(): SessionSummarySnapshot {
  return {
    endedAt: "2026-06-02T00:00:25.000Z",
    id: "summary-view-test",
    questionResults: [
      {
        category: "arithmetic",
        correctValue: 30,
        errorTypes: ["none"],
        explanation: {
          short: "Add the values.",
          steps: ["10 + 20 = 30."],
          shortcut: "Combine the tens."
        },
        isCorrect: true,
        prompt: "What is 10 + 20?",
        rawInput: "30",
        tags: ["addition"],
        timeTakenSeconds: 10
      },
      {
        category: "arithmetic",
        correctValue: 42,
        errorTypes: ["arithmetic_error"],
        explanation: { short: "Add the values.", steps: ["20 + 22 = 42."] },
        isCorrect: false,
        prompt: "What is 20 + 22?",
        rawInput: "41",
        tags: ["addition"],
        timeTakenSeconds: 15
      }
    ],
    score: {
      accuracy: 0.5,
      averageTimeSeconds: 12.5,
      categoryBreakdown: [
        {
          accuracy: 0.5,
          averageTimeSeconds: 12.5,
          category: "arithmetic",
          questionCount: 2
        }
      ],
      correctCount: 1,
      errorBreakdown: [{ count: 1, errorType: "arithmetic_error" }],
      incorrectCount: 1,
      totalScore: 100
    },
    settings: {
      categories: ["arithmetic"],
      difficulty: "intermediate",
      feedbackMode: "instant",
      questionCount: 2,
      questionPackId: "company-case-prep",
      timeMode: "untimed"
    },
    startedAt: "2026-06-02T00:00:00.000Z"
  };
}
