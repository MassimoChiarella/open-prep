import { describe, expect, it } from "vitest";

import type { AnswerSpec } from "@/lib/domain";
import { validateAnswer } from "@/lib/validation/validateAnswer";

describe("validateAnswer", () => {
  it.each([1_381_050_000_000_000, 9_007_199_254_740_990, -9_007_199_254_740_990])(
    "compares whole percentages before converting adjacent values to ratios (%s)", (points) => {
      const value = points / 100;
      for (const tolerance of [
        undefined, { type: "absolute", value: 0 }, { type: "percentage", value: 0 },
        { type: "range", min: value, max: value }
      ] satisfies AnswerSpec["tolerance"][]) {
        const answer: AnswerSpec = { value, unit: "percentage", tolerance };
        for (const delta of [-1, 0, 1]) {
          const entered = String(points + delta);
          expect(validateAnswer(`${entered}%`, answer).isCorrect).toBe(delta === 0);
          expect(validateAnswer(entered, answer, { selectedUnit: "percentage" }).isCorrect).toBe(delta === 0);
        }
      }
    }
  );

  it("keeps authored and interview tolerances in effect for large percentages", () => {
    const value = 13_810_500_000_000;
    for (const tolerance of [
      { type: "absolute", value: 0.01 },
      { type: "range", min: value - 0.01, max: value + 0.01 }
    ] satisfies AnswerSpec["tolerance"][]) {
      const answer: AnswerSpec = { value, unit: "percentage", tolerance };
      expect(validateAnswer("1381050000000001%", answer).isCorrect).toBe(true);
      expect(validateAnswer("1381050000000002%", answer).isCorrect).toBe(false);
      expect(validateAnswer("1381050000000002%", answer, { acceptWithinTenPercent: true }).isCorrect).toBe(true);
    }
  });

  it("does not add magnitude-dependent slack to exact safe integers", () => {
    const value = 1552 ** 5;
    for (const tolerance of [
      undefined, { type: "absolute", value: 0 }, { type: "percentage", value: 0 },
      { type: "range", min: value, max: value }
    ] satisfies AnswerSpec["tolerance"][]) {
      expect(validateAnswer(String(value), { value, tolerance }).isCorrect).toBe(true);
      for (const offset of [-7, -1, 1, 7]) {
        expect(validateAnswer(String(value + offset), { value, tolerance }).isCorrect).toBe(false);
      }
    }
    const absolute = { value, tolerance: { type: "absolute" as const, value: 1 } };
    expect(validateAnswer(String(value + 1), absolute).isCorrect).toBe(true);
    expect(validateAnswer(String(value + 2), absolute).isCorrect).toBe(false);
    expect(validateAnswer("129", { value: 100, tolerance: { type: "percentage", value: 0.29 } }).isCorrect).toBe(true);
  });

  it.each([1e-9, 1e-10, 1e-12, -1e-10, 1e-300, -1e-300, Number.MIN_VALUE, -Number.MIN_VALUE])(
    "keeps an exact nonzero answer distinct from zero at magnitude %s", (value) => {
      const raw = new Intl.NumberFormat("en-US", { useGrouping: false, maximumSignificantDigits: 21 }).format(value);
      for (const tolerance of [
        undefined, { type: "absolute", value: 0 }, { type: "percentage", value: 0 },
        { type: "range", min: value, max: value }
      ] satisfies AnswerSpec["tolerance"][]) {
        const answer = { value, tolerance };
        expect(validateAnswer("0", answer).isCorrect).toBe(false);
        expect(validateAnswer(raw, answer).isCorrect).toBe(true);
      }
    }
  );

  it.each([
    [{ type: "absolute", value: 1e-12 }, "0.000000000099", "0.0000000000989"],
    [{ type: "percentage", value: 0.1 }, "0.00000000009", "0.0000000000899"],
    [{ type: "range", min: 9e-11, max: 1.1e-10 }, "0.00000000009", "0.0000000000899"]
  ] satisfies Array<[AnswerSpec["tolerance"], string, string]>)(
    "respects small authored tolerances %j without an absolute slack floor", (tolerance, boundary, outside) => {
      const answer = { value: 1e-10, tolerance };
      expect(validateAnswer(boundary, answer).isCorrect).toBe(true);
      expect(validateAnswer(outside, answer).isCorrect).toBe(false);
      expect(validateAnswer("0", answer).isCorrect).toBe(false);
    }
  );

  it("allows representational roundoff without widening exact zero or overflowing large tolerances", () => {
    expect(validateAnswer("0.3", { value: 0.1 + 0.2, tolerance: { type: "absolute", value: 0 } }).isCorrect).toBe(true);
    expect(validateAnswer("0.0000000001", { value: 0 }).isCorrect).toBe(false);
    const raw = new Intl.NumberFormat("en-US", { useGrouping: false, maximumSignificantDigits: 21 }).format(-Number.MAX_VALUE);
    for (const tolerance of [{ type: "absolute", value: Number.MAX_VALUE }, { type: "percentage", value: 1 }] as const) {
      expect(validateAnswer(raw, { value: Number.MAX_VALUE, tolerance }).isCorrect).toBe(false);
    }
  });

  it("distinguishes explicit no-unit answers from omitted and conflicting units", () => {
    const answer: AnswerSpec = { value: 5, unit: "none" };
    expect(validateAnswer("5", answer, { selectedUnit: "none" })).toMatchObject({
      isCorrect: true, unitStatus: "compatible", errorTypes: ["none"]
    });
    expect(validateAnswer("5", answer).unitStatus).toBe("omitted");
    expect(validateAnswer("$5", answer, { selectedUnit: "none" })).toMatchObject({
      isCorrect: false, unitStatus: "incompatible", errorTypes: ["unit_error"]
    });
    for (const unit of ["m", "currency", "percentage"] as const) {
      expect(validateAnswer("5", { value: 5, unit }, { selectedUnit: "none" }).unitStatus).toBe("omitted");
    }
  });

  it("accepts exact numeric matches and equivalent parsed formats", () => {
    const answer: AnswerSpec = { value: 1_000_000, unit: "currency" };

    expect(validateAnswer("$1M", answer)).toMatchObject({
      isCorrect: true,
      normalizedUserValue: 1_000_000,
      errorTypes: ["none"]
    });

    expect(validateAnswer("1000000", answer)).toMatchObject({
      isCorrect: true,
      normalizedUserValue: 1_000_000,
      errorTypes: ["none"]
    });
  });

  it("accepts answers within absolute tolerance", () => {
    const answer: AnswerSpec = {
      value: 97.2,
      tolerance: { type: "absolute", value: 2.8 }
    };

    expect(validateAnswer("100", answer).isCorrect).toBe(true);
    expect(validateAnswer("101", answer).isCorrect).toBe(false);
  });

  it("accepts answers within percentage tolerance", () => {
    const answer: AnswerSpec = {
      value: 200,
      tolerance: { type: "percentage", value: 0.05 }
    };

    expect(validateAnswer("190", answer).isCorrect).toBe(true);
    expect(validateAnswer("189.9", answer).isCorrect).toBe(false);
  });

  it("optionally accepts answers within 10% without narrowing authored tolerances", () => {
    const exactAnswer = { value: 100, tolerance: { type: "absolute" as const, value: 0 } };

    expect(validateAnswer("109", exactAnswer).isCorrect).toBe(false);
    expect(validateAnswer("110", exactAnswer, { acceptWithinTenPercent: true }).isCorrect).toBe(true);
    expect(validateAnswer("110.01", exactAnswer, { acceptWithinTenPercent: true }).isCorrect).toBe(false);
    expect(validateAnswer("-90", { ...exactAnswer, value: -100 }, { acceptWithinTenPercent: true }).isCorrect).toBe(true);
    expect(validateAnswer("0.01", { ...exactAnswer, value: 0 }, { acceptWithinTenPercent: true }).isCorrect).toBe(false);
  });

  it("accepts answers within a range tolerance", () => {
    const answer: AnswerSpec = {
      value: 97.2,
      tolerance: { type: "range", min: 95, max: 100 }
    };

    expect(validateAnswer("95", answer).isCorrect).toBe(true);
    expect(validateAnswer("100", answer).isCorrect).toBe(true);
    expect(validateAnswer("94.9", answer).isCorrect).toBe(false);
  });

  it("classifies explicit unit errors", () => {
    const answer: AnswerSpec = { value: 0.15, unit: "percentage" };

    expect(validateAnswer("$0.15", answer)).toMatchObject({
      isCorrect: false,
      normalizedUserValue: 0.15,
      errorTypes: ["unit_error"]
    });
  });

  it.each<AnswerSpec["tolerance"]>([
    { type: "absolute", value: 5 },
    { type: "percentage", value: 0.05 },
    { type: "range", min: 95, max: 105 }
  ])("does not classify an accepted number as a numeric error with tolerance %j", (tolerance) => {
    const answer: AnswerSpec = { value: 100, unit: "users", tolerance };
    expect(validateAnswer("102 years", answer, { selectedUnit: "users" })).toMatchObject({
      isCorrect: false,
      numericMatch: true,
      errorTypes: ["unit_error"],
      feedbackMessage: "The number is correct, but the unit does not match."
    });
    expect(validateAnswer("106 years", answer, { selectedUnit: "users" })).toMatchObject({
      numericMatch: false,
      errorTypes: ["unit_error", "arithmetic_error"]
    });
  });

  it("does not apply overlapping numeric checks to tolerated values with wrong units", () => {
    const answer: AnswerSpec = {
      value: 100,
      unit: "users",
      tolerance: { type: "range", min: 10, max: 105 },
      errorChecks: { percentagePointValue: 10, roundingTolerance: { type: "absolute", value: 95 } }
    };
    expect(validateAnswer("10 years", answer).errorTypes).toEqual(["unit_error"]);
    expect(validateAnswer("103 years", { ...answer, tolerance: undefined }, { acceptWithinTenPercent: true }).errorTypes)
      .toEqual(["unit_error"]);
    expect(validateAnswer("103%", { value: 1, unit: "currency", tolerance: { type: "percentage", value: 0.05 } }))
      .toMatchObject({ numericMatch: true, errorTypes: ["unit_error"] });
  });

  it("normalizes a selected percentage unit for a unitless numeric entry", () => {
    expect(validateAnswer("15", { value: 0.15, unit: "percentage" }, { selectedUnit: "percentage" })).toMatchObject({
      isCorrect: true,
      normalizedUserValue: 0.15
    });
  });

  it("accepts canonical and legacy percent-value answers without changing magnitude", () => {
    const canonical: AnswerSpec = { value: 0.2, unit: "percentage" };
    const legacy: AnswerSpec = { value: 20, unit: "none", legacyWholePercent: true };

    expect(validateAnswer("20%", canonical)).toMatchObject({ isCorrect: true, normalizedUserValue: 0.2 });
    expect(validateAnswer("20", canonical, { selectedUnit: "percentage" })).toMatchObject({ isCorrect: true, normalizedUserValue: 0.2 });
    expect(validateAnswer("20%", legacy)).toMatchObject({ isCorrect: true, normalizedUserValue: 20 });
    expect(validateAnswer("20", legacy, { selectedUnit: "percentage" })).toMatchObject({ isCorrect: true, normalizedUserValue: 20 });
    expect(validateAnswer("2000%", legacy).isCorrect).toBe(false);
    expect(validateAnswer("20%", legacy, { selectedUnit: "years" }).isCorrect).toBe(false);
    expect(validateAnswer("20", legacy)).toMatchObject({ isCorrect: true, normalizedUserValue: 20 });
    expect(validateAnswer("200%", canonical).isCorrect).toBe(false);
  });

  it("rejects percentage units on ordinary calculations without hiding numeric credit", () => {
    for (const unit of ["none", undefined] as const) {
      const answer = { value: 1365, unit };
      expect(validateAnswer("1365", answer).isCorrect).toBe(true);
      expect(validateAnswer("1365%", answer)).toMatchObject({
        isCorrect: false, numericMatch: true, unitStatus: "incompatible", errorTypes: ["unit_error"]
      });
      expect(validateAnswer("136500%", answer, { acceptWithinTenPercent: true })).toMatchObject({
        isCorrect: false, numericMatch: false, unitStatus: "incompatible"
      });
    }
  });

  it("keeps typed and selected scale semantics coherent", () => {
    const answer: AnswerSpec = { value: 12, unit: "m" };

    expect(validateAnswer("12M", answer, { selectedUnit: "m" })).toMatchObject({
      isCorrect: true,
      normalizedUserValue: 12,
      unitStatus: "compatible"
    });
    expect(validateAnswer("12", answer, { selectedUnit: "m" })).toMatchObject({ isCorrect: true });
    expect(validateAnswer("0.012K", answer, { selectedUnit: "m" })).toMatchObject({
      isCorrect: false,
      unitStatus: "incompatible"
    });
  });

  it("reports explicit, omitted, and incompatible unit states independently from numeric accuracy", () => {
    const answer: AnswerSpec = { value: 1_000_000, unit: "currency" };

    expect(validateAnswer("$1M", answer).unitStatus).toBe("compatible");
    expect(validateAnswer("1M", answer).unitStatus).toBe("omitted");
    expect(validateAnswer("1M", answer, { selectedUnit: "percentage" }).unitStatus).toBe("incompatible");
    expect(validateAnswer("$1000000", answer, { selectedUnit: "percentage" })).toMatchObject({
      isCorrect: false,
      numericMatch: true,
      unitStatus: "incompatible"
    });
  });

  it("accepts currency symbols only for explicitly monetary scaled answers", () => {
    for (const unit of ["k", "m", "b"] as const) {
      const answer = { value: 50, unit, currency: true };
      expect(validateAnswer(`$50${unit}`, answer, { selectedUnit: unit }).isCorrect).toBe(true);
      expect(validateAnswer(`50${unit}`, answer).isCorrect).toBe(true);
      expect(validateAnswer(`$50${unit}`, { value: 50, unit }).unitStatus).toBe("incompatible");
      expect(validateAnswer(`$50${unit}`, answer, { selectedUnit: "percentage" }).unitStatus).toBe("incompatible");
      expect(validateAnswer("50%", answer, { selectedUnit: unit }).isCorrect).toBe(false);
    }
    expect(validateAnswer("$50K", { value: 0.05, unit: "m", currency: true }, { selectedUnit: "m" }).isCorrect).toBe(false);
  });

  it("passes locale separator policy through validation", () => {
    expect(validateAnswer("1.234", { value: 1_234 }, { locale: "de" }).isCorrect).toBe(true);
    expect(validateAnswer("1.234", { value: 1_234 }, { locale: "en" }).isCorrect).toBe(false);
  });

  it("classifies magnitude errors", () => {
    const answer: AnswerSpec = { value: 120_000_000, unit: "currency" };

    expect(validateAnswer("$12M", answer)).toMatchObject({
      isCorrect: false,
      normalizedUserValue: 12_000_000,
      errorTypes: ["magnitude_error"]
    });
  });

  it("classifies percentage-point confusion from a deterministic alternate value", () => {
    const answer: AnswerSpec = {
      value: 0.25,
      unit: "percentage",
      errorChecks: {
        percentagePointValue: 0.05
      }
    };

    expect(validateAnswer("5%", answer)).toMatchObject({
      isCorrect: false,
      normalizedUserValue: 0.05,
      errorTypes: ["percentage_point_error"],
      feedbackMessage: "This looks like a percentage-point answer; the question asks for the relative percentage change."
    });
  });

  it("classifies rounding errors inside a broader near-miss tolerance", () => {
    const answer: AnswerSpec = {
      value: 97.2,
      tolerance: { type: "range", min: 95, max: 100 },
      errorChecks: {
        roundingTolerance: { type: "range", min: 94, max: 101 }
      }
    };

    expect(validateAnswer("94.5", answer)).toMatchObject({
      isCorrect: false,
      normalizedUserValue: 94.5,
      errorTypes: ["rounding_error"],
      feedbackMessage: "The method is close, but the rounding is outside the accepted range."
    });

    expect(validateAnswer("93.9", answer)).toMatchObject({
      isCorrect: false,
      errorTypes: ["arithmetic_error"]
    });
  });

  it("returns timeout and parse-error results deterministically", () => {
    const answer: AnswerSpec = { value: 42 };

    expect(validateAnswer("", answer)).toMatchObject({
      isCorrect: false,
      errorTypes: ["arithmetic_error"],
      feedbackMessage: "Enter a number."
    });

    expect(validateAnswer("", answer, { timedOut: true })).toMatchObject({
      isCorrect: false,
      errorTypes: ["timeout"]
    });
  });
});
