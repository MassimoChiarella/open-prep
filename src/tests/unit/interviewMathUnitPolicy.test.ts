import { describe, expect, it } from "vitest";

import { caseStyleQuestionTemplates } from "@/data/questionTemplates/caseStyleTemplates";
import { submitAnswer } from "@/features/drills/answerSubmission";
import { evaluateInterviewMath } from "@/features/drills/interviewMathEvaluation";
import { createDrillSession } from "@/features/drills/sessionFactory";
import { generateQuestionFromTemplate } from "@/features/questions/questionGenerator";
import { scoreResponse } from "@/features/scoring/scoringEngine";
import { createSeededRandom } from "@/lib/random/seededRandom";

describe("Interview Math independent calculation and unit credit", () => {
  it("does not rescale calculations for a wrongly typed or selected percentage", () => {
    const question = monetaryQuestion();
    const options = { question, equationOptionId: "equation-correct", interpretationOptionId: "interpretation-correct" };
    for (const selectedUnit of ["percentage", "m"] as const) {
      const suffix = selectedUnit === "percentage" ? "" : "%";
      const score = (factor: number) => evaluateInterviewMath({
        ...options, selectedUnit, rawInput: `${question.answer.value * factor}${suffix}`
      }).interviewMath.score;
      expect(score(1)).toMatchObject({ calculationAccuracy: 30, unitsMagnitude: 0, total: 85 });
      expect(score(100)).toMatchObject({ calculationAccuracy: 0, unitsMagnitude: 0, total: 55 });
    }
  });

  it.each(["", "K"])("credits the same calculation with a selected wrong scale or typed suffix '%s'", (suffix) => {
    const question = monetaryQuestion();
    const score = (factor: number) => evaluateInterviewMath({
      question, equationOptionId: "equation-correct", interpretationOptionId: "interpretation-correct",
      selectedUnit: "k", rawInput: `${question.answer.value * factor}${suffix}`
    }).interviewMath.score;
    expect(score(1)).toMatchObject({ calculationAccuracy: 30, unitsMagnitude: 0, total: 85 });
    expect(score(1_000)).toMatchObject({ calculationAccuracy: 0, unitsMagnitude: 0, total: 55 });
  });

  it("gives zero credit for a skip even when retry choices were still checked", () => {
    const question = monetaryQuestion();
    const created = createDrillSession({ seed: "skip-retry", settings: { questionCount: 1, feedbackMode: "retry_first" } });
    const result = submitAnswer({
      question,
      session: { ...created.session, questionIds: [question.id], retryQuestionId: question.id },
      selectedUnit: "m",
      rawInput: "",
      timeTakenSeconds: 10,
      skipped: true,
      interviewMath: { equationOptionId: "equation-correct", interpretationOptionId: "interpretation-correct" }
    });
    expect(result.response.interviewMath?.score.total).toBe(0);
    expect(scoreResponse(result.response)).toBe(0);
    expect(result.session.retryQuestionId).toBeUndefined();
  });

  it.each(["typed", "selected", "omitted"] as const)("keeps calculation points with an accepted number and %s unit error", (kind) => {
    const question = monetaryQuestion();
    const rawInput = kind === "typed" ? `${question.answer.value} years` : String(question.answer.value);
    const selectedUnit = kind === "selected" ? "users" as const : kind === "omitted" ? undefined : "m" as const;
    const created = createDrillSession({ seed: "unit-policy-session", settings: { questionCount: 1 } });
    const submitted = submitAnswer({
      session: { ...created.session, questionIds: [question.id] },
      question,
      rawInput,
      selectedUnit,
      timeTakenSeconds: 5,
      interviewMath: { equationOptionId: "equation-correct", interpretationOptionId: "interpretation-correct" }
    });
    expect(submitted.validation).toMatchObject({ isCorrect: false, numericMatch: true, errorTypes: ["unit_error"] });
    expect(submitted.response.interviewMath?.score).toMatchObject({ calculationAccuracy: 30, unitsMagnitude: 0, total: 85 });
    expect(scoreResponse(submitted.response)).toBe(85);
  });

  it("keeps accepted tolerance credit but still deducts calculation points for numerical errors", () => {
    const question = monetaryQuestion();
    const common = { question, equationOptionId: "equation-correct", interpretationOptionId: "interpretation-correct", selectedUnit: "m" as const };
    const tolerated = evaluateInterviewMath({ ...common, rawInput: `${question.answer.value + 0.002} years` });
    expect(tolerated.validation).toMatchObject({ numericMatch: true, errorTypes: ["unit_error"] });
    expect(tolerated.interviewMath.score).toMatchObject({ calculationAccuracy: 30, unitsMagnitude: 0, total: 85 });
    const wrongNumber = evaluateInterviewMath({ ...common, rawInput: `${question.answer.value * 10}M` });
    expect(wrongNumber.validation.numericMatch).toBe(false);
    expect(wrongNumber.interviewMath.score).toMatchObject({ calculationAccuracy: 0, unitsMagnitude: 0, total: 55 });
    expect(wrongNumber.validation.errorTypes).toContain("magnitude_error");
    expect(evaluateInterviewMath({ ...common, rawInput: "invalid" }).interviewMath.score.calculationAccuracy).toBe(0);
    expect(evaluateInterviewMath({ ...common, rawInput: "", timedOut: true }).interviewMath.score.total).toBe(0);
  });
});

function monetaryQuestion() {
  const template = caseStyleQuestionTemplates[0];
  return generateQuestionFromTemplate(template, { difficulty: template.difficulty[0], random: createSeededRandom("unit-policy") });
}
