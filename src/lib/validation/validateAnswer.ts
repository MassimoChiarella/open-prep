import type { AnswerSpec, ErrorType, ToleranceSpec, UnitType } from "@/lib/domain";
import { parseAnswer, type ParsedAnswer } from "@/lib/parser/parseAnswer";

export interface ValidateAnswerOptions {
  acceptWithinTenPercent?: boolean;
  /** Interview Math awards numeric credit separately from units. */
  separateUnitCredit?: boolean;
  locale?: string;
  selectedUnit?: UnitType;
  timedOut?: boolean;
}

export type UnitValidationStatus = "compatible" | "incompatible" | "malformed" | "omitted";

export interface ValidationResult {
  isCorrect: boolean;
  numericMatch?: boolean;
  normalizedUserValue?: number;
  correctValue: number;
  errorTypes: ErrorType[];
  feedbackMessage: string;
  unitStatus?: UnitValidationStatus;
}

const errorMatchEpsilon = 1e-9;
const magnitudeFactors = [10, 100, 1_000];

export function validateAnswer(
  rawInput: string,
  answer: AnswerSpec,
  options: ValidateAnswerOptions = {}
): ValidationResult {
  if (options.timedOut) {
    return {
      isCorrect: false,
      numericMatch: false,
      correctValue: answer.value,
      errorTypes: ["timeout"],
      feedbackMessage: "No answer was submitted before time ran out.",
      unitStatus: "omitted"
    };
  }

  const parsedAnswer = parseAnswer(rawInput, { locale: options.locale });
  if (parsedAnswer.parseError || parsedAnswer.value === null) {
    return {
      isCorrect: false,
      numericMatch: false,
      correctValue: answer.value,
      errorTypes: ["arithmetic_error"],
      feedbackMessage: parsedAnswer.parseError ?? "Enter a valid number.",
      unitStatus: "malformed"
    };
  }

  const percentageValue = parsedAnswer.percentageValue ?? (
    options.selectedUnit === "percentage" && parsedAnswer.unitHint === undefined && parsedAnswer.scaleHint === undefined
      ? parsedAnswer.value : undefined
  );
  const normalizedUserValue = normalizeValue(parsedAnswer, answer.unit, percentageValue, options.separateUnitCredit);
  const numericMatch =
    (answer.unit === "percentage" && percentageValue !== undefined
      ? matchesPercentage(percentageValue, answer)
      : isWithinTolerance(normalizedUserValue, answer.value, answer.tolerance)) ||
    (options.acceptWithinTenPercent === true && isWithinPercentageTolerance(normalizedUserValue, answer.value, 0.1));
  const unitStatus = getUnitStatus(answer, parsedAnswer, options.selectedUnit);
  const unitError = unitStatus === "incompatible";
  const isCorrect = numericMatch && !unitError;

  return {
    isCorrect,
    numericMatch,
    normalizedUserValue,
    correctValue: answer.value,
    errorTypes: isCorrect ? ["none"] : classifyErrors(normalizedUserValue, answer, unitError, numericMatch),
    feedbackMessage: buildFeedbackMessage(isCorrect, numericMatch, unitError, normalizedUserValue, answer),
    unitStatus
  };
}

function normalizeValue(
  parsedAnswer: ParsedAnswer,
  expectedUnit: UnitType | undefined,
  percentageValue: number | undefined,
  separateUnitCredit = false
): number {
  // A wrong percentage unit cannot multiply or divide an independently graded calculation.
  if (percentageValue !== undefined && expectedUnit !== "percentage" &&
      (separateUnitCredit || (expectedUnit ?? "none") === "none")) return percentageValue;
  let value = percentageValue === undefined ? parsedAnswer.value as number : percentageValue / 100;
  if (isScaleUnit(expectedUnit) && parsedAnswer.scaleHint !== undefined) {
    // A typed scale applies the parser's multiplier. Strip that same multiplier
    // when the scale earns its own points, just like a separate unit selector.
    value /= scaleMultiplier(separateUnitCredit ? parsedAnswer.scaleHint : expectedUnit);
  }

  return value;
}

// Compare in the entered unit. Dividing a large whole percentage by 100
// before grading can turn adjacent integers into indistinguishable ratios.
function matchesPercentage(entered: number, { value, tolerance }: AnswerSpec): boolean {
  const expected = percentagePoints(value);
  if (!Number.isFinite(expected)) return isWithinTolerance(entered / 100, value, tolerance);
  if (tolerance?.type === "absolute") {
    return isWithinDelta(entered, expected, percentagePoints(tolerance.value ?? 0));
  }
  if (tolerance?.type === "range") {
    return isWithinTolerance(entered, expected, {
      type: "range",
      min: tolerance.min === undefined ? undefined : percentagePoints(tolerance.min),
      max: tolerance.max === undefined ? undefined : percentagePoints(tolerance.max)
    });
  }
  return isWithinTolerance(entered, expected, tolerance);
}

function percentagePoints(ratio: number): number {
  const [coefficient, exponent = "0"] = String(ratio).split("e");
  return Number(`${coefficient}e${Number(exponent) + 2}`);
}

export function isWithinTolerance(userValue: number, correctValue: number, tolerance?: ToleranceSpec): boolean {
  if (!tolerance) {
    return isWithinDelta(userValue, correctValue, 0);
  }

  if (tolerance.type === "absolute") {
    return isWithinDelta(userValue, correctValue, tolerance.value ?? 0);
  }

  if (tolerance.type === "percentage") {
    return isWithinPercentageTolerance(userValue, correctValue, tolerance.value ?? 0);
  }

  const min = tolerance.min ?? Number.NEGATIVE_INFINITY;
  const max = tolerance.max ?? Number.POSITIVE_INFINITY;
  return (userValue >= min || min - userValue <= comparisonSlack(userValue, min)) &&
    (userValue <= max || userValue - max <= comparisonSlack(userValue, max));
}

function isWithinPercentageTolerance(userValue: number, correctValue: number, tolerance: number): boolean {
  const allowedDelta = Math.abs(correctValue) * tolerance;
  return isWithinDelta(userValue, correctValue, allowedDelta);
}

function isWithinDelta(userValue: number, correctValue: number, allowedDelta: number): boolean {
  const difference = Math.abs(userValue - correctValue);
  if (difference <= allowedDelta) return true;
  const slack = Number.isSafeInteger(userValue) && Number.isSafeInteger(correctValue)
    ? comparisonSlack(difference, allowedDelta)
    : comparisonSlack(userValue, correctValue);
  return difference - allowedDelta <= slack;
}

function comparisonSlack(left: number, right: number): number {
  if (Number.isSafeInteger(left) && Number.isSafeInteger(right)) return 0;
  return Math.max(Math.abs(left), Math.abs(right)) * Number.EPSILON * 4;
}

function getUnitStatus(
  answer: AnswerSpec,
  parsedAnswer: ParsedAnswer,
  selectedUnit: UnitType | undefined
): UnitValidationStatus {
  const expected = answer.unit ?? "none";
  const selected = selectedUnit === "none" ? undefined : selectedUnit;
  const typedUnit = parsedAnswer.unitHint;
  const typedScale = parsedAnswer.scaleHint;
  const selectedScale = isScaleUnit(selected) ? selected : undefined;

  if (typedScale !== undefined && selectedScale !== undefined && typedScale !== selectedScale) {
    return "incompatible";
  }

  if (isScaleUnit(expected)) {
    if (
      (typedUnit !== undefined && !(typedUnit === "currency" && answer.currency === true)) ||
      (selected !== undefined && !isScaleUnit(selected))
    ) return "incompatible";
    if ((typedScale !== undefined && typedScale !== expected) || (selectedScale !== undefined && selectedScale !== expected)) {
      return "incompatible";
    }
    return typedScale === expected || selectedScale === expected ? "compatible" : "omitted";
  }

  if (selectedScale !== undefined) return "incompatible";
  if (expected === "none" && answer.legacyWholePercent === true && typedScale === undefined &&
      ((typedUnit === "percentage" && (selected === undefined || selected === "percentage")) ||
        (typedUnit === undefined && selected === "percentage"))) return "compatible";
  if (typedUnit !== undefined && typedUnit !== expected) return "incompatible";
  if (selected !== undefined && selected !== expected) return "incompatible";
  if (typedUnit === expected || selected === expected) return "compatible";
  if (expected === "none" && selectedUnit === "none") return "compatible";
  if (expected === "none" && typedScale !== undefined) return "compatible";
  return "omitted";
}

function isScaleUnit(unit: UnitType | undefined): unit is "k" | "m" | "b" {
  return unit === "k" || unit === "m" || unit === "b";
}

function scaleMultiplier(unit: "k" | "m" | "b"): number {
  if (unit === "k") {
    return 1_000;
  }
  return unit === "m" ? 1_000_000 : 1_000_000_000;
}

function classifyErrors(userValue: number, answer: AnswerSpec, unitError: boolean, numericMatch: boolean): ErrorType[] {
  const errors: ErrorType[] = [];

  if (unitError) {
    errors.push("unit_error");
  }

  if (numericMatch) {
    return errors;
  }

  if (isPercentagePointError(userValue, answer)) {
    errors.push("percentage_point_error");
  } else if (isRoundingError(userValue, answer)) {
    errors.push("rounding_error");
  } else if (isMagnitudeError(userValue, answer.value)) {
    errors.push("magnitude_error");
  } else {
    errors.push("arithmetic_error");
  }

  return errors.length > 0 ? errors : ["arithmetic_error"];
}

function isMagnitudeError(userValue: number, correctValue: number): boolean {
  if (userValue === 0 || correctValue === 0) {
    return false;
  }

  const ratio = Math.abs(userValue / correctValue);
  return magnitudeFactors.some(
    (factor) => Math.abs(ratio - factor) <= errorMatchEpsilon || Math.abs(ratio - 1 / factor) <= errorMatchEpsilon
  );
}

function isPercentagePointError(userValue: number, answer: AnswerSpec): boolean {
  const percentagePointValue = answer.errorChecks?.percentagePointValue;
  return percentagePointValue !== undefined && Math.abs(userValue - percentagePointValue) <= errorMatchEpsilon;
}

function isRoundingError(userValue: number, answer: AnswerSpec): boolean {
  const roundingTolerance = answer.errorChecks?.roundingTolerance;
  return roundingTolerance !== undefined && isWithinTolerance(userValue, answer.value, roundingTolerance);
}

function buildFeedbackMessage(
  isCorrect: boolean,
  numericMatch: boolean,
  unitError: boolean,
  userValue: number,
  answer: AnswerSpec
): string {
  if (isCorrect) {
    return "Correct.";
  }

  if (unitError && numericMatch) {
    return "The number is correct, but the unit does not match.";
  }

  if (unitError) {
    return "Check both the number and the unit.";
  }

  if (isPercentagePointError(userValue, answer)) {
    return "This looks like a percentage-point answer; the question asks for the relative percentage change.";
  }

  if (isRoundingError(userValue, answer)) {
    return "The method is close, but the rounding is outside the accepted range.";
  }

  return "Check the calculation and try again.";
}
