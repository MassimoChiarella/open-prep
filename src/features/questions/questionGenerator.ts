import type { CaseStyleSpec, Difficulty, DrillSettings, ExplanationSpec, Question, QuestionTemplate } from "@/lib/domain";
import { displayAnswerValue } from "@/lib/answerFormatting";
import { evaluateFormulaExpression, FormulaDomainError } from "@/lib/math/formulaEvaluator";
import { rangeStepCount } from "@/lib/math/steppedRange";
import { createSeededRandom, type SeededRandom } from "@/lib/random/seededRandom";

import { getEligibleQuestionTemplates } from "@/features/questions/templateSelection";
import {
  generateCustomArithmeticQuestion,
  hasCustomArithmeticSettings
} from "@/features/questions/arithmeticQuestionGenerator";
import { renderTemplateText, type TemplateRenderValues } from "@/features/questions/templateRenderer";
import { resolveTemplateVariables } from "@/features/questions/variableResolver";

export const generatedAnswerDefaultTolerance = 0.005;
export const generatedPercentageAnswerDefaultTolerance = 0.00005;

export interface GenerateQuestionOptions {
  difficulty: Difficulty;
  random: SeededRandom;
  settings?: DrillSettings;
}

export function getQuestionGenerationCapacity(
  templates: readonly QuestionTemplate[],
  settings: DrillSettings,
  maximum = 50
): number {
  const boundedMaximum = Number.isFinite(maximum)
    ? Math.max(0, Math.floor(maximum))
    : 0;

  if (boundedMaximum === 0) {
    return 0;
  }

  const eligibleTemplates = getEligibleQuestionTemplates(templates, settings);
  if (eligibleTemplates.length === 0) {
    return 0;
  }

  const usesCustomArithmetic =
    hasCustomArithmeticSettings(settings) &&
    eligibleTemplates.some((template) => template.category === "arithmetic");

  if (!usesCustomArithmetic) {
    return countTemplateVariants(eligibleTemplates, boundedMaximum);
  }

  try {
    return generateQuestionsFromTemplates(
      eligibleTemplates,
      { ...settings, questionCount: boundedMaximum },
      `capacity:${JSON.stringify({ ...settings, questionCount: boundedMaximum })}`,
      true
    ).length;
  } catch {
    return 0;
  }
}

export function generateQuestionFromTemplate(
  template: QuestionTemplate,
  options: GenerateQuestionOptions
): Question {
  if (!template.difficulty.includes(options.difficulty)) {
    throw new Error(`Template "${template.id}" does not support difficulty "${options.difficulty}".`);
  }

  if (
    template.category === "arithmetic" &&
    !template.id.startsWith("question-pack:") &&
    options.settings !== undefined &&
    hasCustomArithmeticSettings(options.settings)
  ) {
    return generateCustomArithmeticQuestion(template, options.settings, options.random);
  }

  const variables = resolveTemplateVariables(template.variables, options.random);
  const answerValue = evaluateFormulaExpression(template.formula.expression, variables);
  const tolerance = template.tolerance ?? {
    type: "absolute" as const,
    value: template.answerUnit === "percentage"
      ? generatedPercentageAnswerDefaultTolerance
      : generatedAnswerDefaultTolerance
  };
  const renderValues = buildRenderValues(variables, displayAnswerValue(answerValue, tolerance), template.formula.outputVariable);
  const caseStyle = renderCaseStyle(template.caseStyle, renderValues, options.random);

  return {
    id: buildGeneratedQuestionId(template.id, variables),
    type: "numeric",
    category: template.category,
    tags: template.tags,
    difficulty: options.difficulty,
    prompt: renderTemplateText(template.promptTemplate, renderValues),
    answer: {
      value: answerValue,
      unit: template.answerUnit,
      ...(template.answerCurrency === undefined ? {} : { currency: template.answerCurrency }),
      tolerance,
      ...(template.roundingRule === undefined ? {} : { roundingRule: template.roundingRule })
    },
    explanation: renderExplanation(template, renderValues),
    metadata: {
      ...(caseStyle === undefined ? {} : { caseStyle }),
      variables,
      sourceType: "generated"
    }
  };
}

export function generateQuestionsFromTemplates(
  templates: readonly QuestionTemplate[],
  settings: DrillSettings,
  seed: string | number,
  allowFewerQuestions = false
): Question[] {
  const eligibleTemplates = getEligibleQuestionTemplates(templates, settings);
  if (eligibleTemplates.length === 0) {
    throw new Error("No question templates match the requested drill settings.");
  }
  const random = createSeededRandom(seed);
  const questions: Question[] = [];
  const usedQuestionIds = new Set<string>();
  const maxAttempts = Math.max(settings.questionCount * 25, 25);
  let invalidDraw: FormulaDomainError | undefined;

  for (let attempts = 0; questions.length < settings.questionCount && attempts < maxAttempts; attempts += 1) {
    const template = random.pick(eligibleTemplates);
    let question: Question;
    try {
      question = generateQuestionFromTemplate(template, { difficulty: settings.difficulty, random, settings });
    } catch (error) {
      // Only numeric domain failures are draw-specific. Keep syntax and configuration errors visible.
      if (!(error instanceof FormulaDomainError)) throw error;
      invalidDraw = error;
      continue;
    }

    if (usedQuestionIds.has(question.id)) {
      continue;
    }

    usedQuestionIds.add(question.id);
    questions.push(question);
  }

  if (questions.length === 0 && invalidDraw !== undefined) throw invalidDraw;
  if (questions.length === 0 || (!allowFewerQuestions && questions.length < settings.questionCount)) {
    throw new Error("Unable to generate enough unique questions for the requested settings.");
  }

  return questions;
}

export function generateSimilarQuestionFromTemplates(
  templates: readonly QuestionTemplate[],
  sourceQuestion: Question,
  settings: DrillSettings,
  seed: string | number,
  excludedQuestions: readonly Question[] = []
): Question | undefined {
  const variantSettings: DrillSettings = {
    ...settings,
    categories: [sourceQuestion.category],
    difficulty: sourceQuestion.difficulty,
    questionCount: 1,
    tags: sourceQuestion.tags.length > 0 ? [sourceQuestion.tags[0]] : undefined
  };
  const eligibleTemplates = getEligibleQuestionTemplates(templates, variantSettings);

  if (eligibleTemplates.length === 0) {
    return undefined;
  }

  const excluded = [sourceQuestion, ...excludedQuestions];
  const excludedIds = new Set(excluded.map((question) => question.id));

  for (let attempt = 0; attempt < 25; attempt += 1) {
    let candidate: Question;
    try {
      // Use a single draw per attempt so a failed variant cannot trigger nested retry loops.
      const random = createSeededRandom(`${seed}:${attempt}`);
      candidate = generateQuestionFromTemplate(random.pick(eligibleTemplates), {
        difficulty: variantSettings.difficulty, random, settings: variantSettings
      });
    } catch {
      // A sampled pack formula can fail for a particular draw. This optional
      // action must never interrupt the feedback for a recorded answer.
      continue;
    }

    if (!excludedIds.has(candidate.id) && excluded.every((question) => hasDifferentQuestionContent(question, candidate))) {
      return candidate;
    }
  }

  return undefined;
}

function hasDifferentQuestionContent(source: Question, candidate: Question): boolean {
  return (
    source.prompt !== candidate.prompt ||
    source.answer.value !== candidate.answer.value ||
    JSON.stringify(sortedVariableEntries(source.metadata?.variables ?? {})) !==
      JSON.stringify(sortedVariableEntries(candidate.metadata?.variables ?? {}))
  );
}

function countTemplateVariants(
  templates: readonly QuestionTemplate[],
  maximum: number
): number {
  let total = 0;

  for (const template of templates) {
    let variants = 1;

    for (const variable of Object.values(template.variables)) {
      const count = variable.values === undefined
        ? variable.min === undefined || variable.max === undefined
          ? 0
          : rangeStepCount(variable.min, variable.max, variable.step ?? (variable.type === "integer" ? 1 : 0.1)) + 1
        : new Set(variable.values).size;

      variants *= Math.max(0, count);
      if (variants >= maximum) {
        variants = maximum;
        break;
      }
    }

    total += variants;
    if (total >= maximum) {
      return maximum;
    }
  }

  return total;
}

function buildRenderValues(
  variables: Record<string, number>,
  answerValue: number,
  outputVariable: string | undefined
): TemplateRenderValues {
  return {
    ...variables,
    answer: answerValue,
    ...(outputVariable ? { [outputVariable]: answerValue } : {})
  };
}

function renderExplanation(template: QuestionTemplate, values: TemplateRenderValues): ExplanationSpec {
  const steps = template.explanationTemplate.steps.map((step) => renderTemplateText(step, values));

  return {
    short: steps[0] ?? "Use the given formula and calculate the answer.",
    steps,
    shortcut:
      template.explanationTemplate.shortcut !== undefined
        ? renderTemplateText(template.explanationTemplate.shortcut, values)
        : undefined
  };
}

function renderCaseStyle(
  caseStyle: CaseStyleSpec | undefined,
  values: TemplateRenderValues,
  random: SeededRandom
): CaseStyleSpec | undefined {
  if (caseStyle === undefined) {
    return undefined;
  }

  return {
    calculationStepCount: caseStyle.calculationStepCount,
    industry: caseStyle.industry,
    interviewMath: {
      expectedUnit: caseStyle.interviewMath.expectedUnit,
      equationOptions: random.shuffle(
        caseStyle.interviewMath.equationOptions.map((option) => ({
          ...option,
          label: renderTemplateText(option.label, values)
        }))
      ),
      interpretationOptions: random.shuffle(
        caseStyle.interviewMath.interpretationOptions.map((option) => ({
          ...option,
          label: renderTemplateText(option.label, values)
        }))
      )
    }
  };
}

function buildGeneratedQuestionId(templateId: string, variables: Record<string, number>): string {
  return `${templateId}:v2:${JSON.stringify(sortedVariableEntries(variables))}`;
}

function sortedVariableEntries(variables: Record<string, number | string>): [string, number | string][] {
  return Object.entries(variables).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
}
