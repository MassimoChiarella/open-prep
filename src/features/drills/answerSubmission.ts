import type { DrillSession, Question, UnitType, UserResponse } from "@/lib/domain";
import { assertNumericInput } from "@/lib/validation/inputLimits";
import {
  evaluateInterviewMath,
  type InterviewMathSubmission
} from "@/features/drills/interviewMathEvaluation";
import { validateAnswer, type ValidationResult } from "@/lib/validation/validateAnswer";

export interface SubmitAnswerInput {
  locale?: string;
  session: DrillSession;
  question: Question;
  rawInput: string;
  timeTakenSeconds: number;
  submittedAt?: string;
  selectedUnit?: UnitType;
  interviewMath?: InterviewMathSubmission;
  skipped?: true;
  timedOut?: boolean;
}

export interface SubmitAnswerResult {
  session: DrillSession;
  response: UserResponse;
  validation: ValidationResult;
}

export function submitAnswer(input: SubmitAnswerInput): SubmitAnswerResult {
  validateSubmissionInput(input);

  const interviewEvaluation =
    input.interviewMath === undefined
      ? undefined
      : evaluateInterviewMath({
          ...input.interviewMath,
          ...(input.skipped ? { equationOptionId: undefined, interpretationOptionId: undefined } : {}),
          question: input.question,
          rawInput: input.rawInput,
          acceptWithinTenPercent: input.session.settings.acceptWithinTenPercent,
          locale: input.locale,
          selectedUnit: input.selectedUnit,
          timedOut: input.timedOut
        });
  const validation =
    interviewEvaluation?.validation ??
    validateAnswer(input.rawInput, input.question.answer, {
      acceptWithinTenPercent: input.session.settings.acceptWithinTenPercent,
      locale: input.locale,
      selectedUnit: input.selectedUnit,
      timedOut: input.timedOut
    });

  const response: UserResponse = {
    questionId: input.question.id,
    ...(input.skipped ? { skipped: true as const } : {}),
    rawInput: input.rawInput,
    normalizedValue: validation.normalizedUserValue,
    selectedUnit: input.selectedUnit,
    ...(interviewEvaluation === undefined ? {} : { interviewMath: interviewEvaluation.interviewMath }),
    isCorrect: validation.isCorrect,
    errorTypes: validation.errorTypes,
    timeTakenSeconds: input.timeTakenSeconds,
    submittedAt: input.submittedAt ?? new Date().toISOString()
  };

  const { retryQuestionId: _usedRetry, ...recordedSession } = input.session;
  return {
    response,
    validation,
    session: {
      ...recordedSession,
      responses: [...input.session.responses, response]
    }
  };
}

function validateSubmissionInput(input: SubmitAnswerInput): void {
  assertNumericInput(input.rawInput);
  if (input.skipped && (input.rawInput !== "" || input.timedOut)) {
    throw new Error("Only an unanswered, untimed-out submission can be skipped.");
  }
  if (!input.session.questionIds.includes(input.question.id)) {
    throw new Error(`Question "${input.question.id}" does not belong to session "${input.session.id}".`);
  }

  if (input.session.responses.some((response) => response.questionId === input.question.id)) {
    throw new Error(`Question "${input.question.id}" already has an answer in session "${input.session.id}".`);
  }

  if (!Number.isFinite(input.timeTakenSeconds) || input.timeTakenSeconds < 0) {
    throw new Error("Answer submission requires a non-negative finite timeTakenSeconds value.");
  }
}
