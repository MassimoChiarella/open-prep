import { starterQuestionTemplates } from "@/data/questionTemplates/starterTemplates";
import { createDrillSettings } from "@/features/drills/drillSettings";
import { validateDrillSettings } from "@/features/drills/sessionFactory";
import { generateQuestionsFromTemplates, getQuestionGenerationCapacity } from "@/features/questions/questionGenerator";
import { getEligibleQuestionTemplates } from "@/features/questions/templateSelection";
import { toQuestionPackQuestions } from "@/features/question-packs/questionPack";
import type { DrillSession, DrillSettings, Question, QuestionTemplate } from "@/lib/domain";
import { createSeededRandom } from "@/lib/random/seededRandom";
import type { QuestionPackRecord } from "@/lib/storage/appStorageTypes";

export interface CreatedQuestionPackPoolSession {
  questions: Question[];
  session: DrillSession;
  similarQuestionTemplates: QuestionTemplate[];
}

interface CreateQuestionPackPoolSessionOptions {
  includeBuiltIn: boolean;
  packs: readonly QuestionPackRecord[];
  requireInterviewMath?: boolean;
  seed: string | number;
  settings: Partial<DrillSettings>;
  startedAt?: string;
}

interface CustomTemplateSource {
  packId: string;
  prefix: string;
}

export function prepareQuestionPackPool(includeBuiltIn: boolean, packs: readonly QuestionPackRecord[]) {
  const numericPacks = packs
    .filter((pack) => pack.kind === "fixed_numeric" || pack.kind === "generated_template")
    .sort((left, right) => left.id.localeCompare(right.id) || left.packVersion.localeCompare(right.packVersion));
  const fixedQuestions = numericPacks.flatMap((pack) =>
    pack.kind === "fixed_numeric" ? toQuestionPackQuestions(pack) : []
  );
  const { sources, templates: customTemplates } = namespacePackTemplates(numericPacks);
  const templates = includeBuiltIn ? [...starterQuestionTemplates, ...customTemplates] : customTemplates;
  const categories = Array.from(new Set([
    ...fixedQuestions.map((question) => question.category),
    ...templates.map((template) => template.category)
  ]));
  return {
    categories, includeBuiltIn, numericPacks, fixedQuestions, sources, templates
  };
}

export type PreparedQuestionPackPool = ReturnType<typeof prepareQuestionPackPool>;

function poolTemplates(pool: PreparedQuestionPackPool, requireInterviewMath: boolean): QuestionTemplate[] {
  return requireInterviewMath ? pool.templates.filter((template) => template.caseStyle !== undefined) : pool.templates;
}

export function getQuestionPackPoolCapacity(
  pool: PreparedQuestionPackPool,
  settings: DrillSettings,
  requireInterviewMath = false
): number {
  let fixed = 0;
  for (const question of pool.fixedQuestions) {
    if (questionMatchesSettings(question, settings, requireInterviewMath)) fixed += 1;
    if (fixed === 50) return fixed;
  }
  return fixed + getQuestionGenerationCapacity(poolTemplates(pool, requireInterviewMath), settings, 50 - fixed);
}

export function resolveWeaknessPoolSettings(
  settings: DrillSettings,
  includeBuiltIn: boolean,
  packs: readonly QuestionPackRecord[],
  requireInterviewMath = false
): DrillSettings | undefined {
  const pool = prepareQuestionPackPool(includeBuiltIn, packs);
  return resolvePreparedPoolSettings(settings, pool, requireInterviewMath);
}

export function resolvePreparedPoolSettings(
  settings: DrillSettings,
  pool: PreparedQuestionPackPool,
  requireInterviewMath = false
): DrillSettings | undefined {
  const templates = poolTemplates(pool, requireInterviewMath);
  const difficulties = [...new Set([settings.difficulty, "beginner", "intermediate", "advanced", "expert"] as const)];
  const focused = difficulties.map((difficulty) => ({ ...settings, difficulty }));
  const candidates = [...focused, ...focused.map((candidate) => ({ ...candidate, tags: undefined }))];
  return candidates.find((candidate) =>
    pool.fixedQuestions.some((question) => questionMatchesSettings(question, candidate, requireInterviewMath)) ||
    getEligibleQuestionTemplates(templates, candidate).length > 0
  );
}

export function createQuestionPackPoolSession(options: CreateQuestionPackPoolSessionOptions): CreatedQuestionPackPoolSession {
  return createPreparedPoolSession(prepareQuestionPackPool(options.includeBuiltIn, options.packs), options);
}

export function createPreparedPoolSession(
  pool: PreparedQuestionPackPool,
  {
    requireInterviewMath = false,
    seed,
    settings: settingsInput,
    startedAt = new Date().toISOString()
  }: Omit<CreateQuestionPackPoolSessionOptions, "includeBuiltIn" | "packs">
): CreatedQuestionPackPoolSession {
  const settings = createDrillSettings(settingsInput);
  validateDrillSettings(settings);

  const { includeBuiltIn, numericPacks, sources } = pool;
  const fixedQuestions = pool.fixedQuestions.filter((question) => questionMatchesSettings(question, settings, requireInterviewMath));
  const templates = poolTemplates(pool, requireInterviewMath);
  const eligibleTemplates = getEligibleQuestionTemplates(templates, settings);
  const poolSeed = buildPoolSeed(seed, includeBuiltIn, numericPacks);
  const generatedQuestions = eligibleTemplates.length === 0
    ? []
    : generateQuestionsFromTemplates(
        eligibleTemplates,
        settings,
        `${poolSeed}:generated`,
        true
      ).map((question) => addPackProvenance(question, sources));
  const candidates = deduplicateQuestions([...fixedQuestions, ...generatedQuestions]);

  if (candidates.length === 0) {
    throw new Error(
      includeBuiltIn
        ? "No built-in or selected question-pack content matches these drill settings."
        : "Selected packs only is active, but no selected pack contains questions matching these drill settings."
    );
  }

  const questions = createSeededRandom(`${poolSeed}:selection`)
    .shuffle(candidates)
    .slice(0, settings.questionCount);
  const sessionSettings: DrillSettings = {
    ...settings,
    questionPackId: undefined,
    questionCount: questions.length
  };

  return {
    questions,
    session: {
      id: buildSessionId(poolSeed, startedAt),
      questionIds: questions.map((question) => question.id),
      responses: [],
      settings: sessionSettings,
      startedAt
    },
    similarQuestionTemplates: templates
  };
}

function namespacePackTemplates(packs: readonly QuestionPackRecord[]): {
  sources: CustomTemplateSource[];
  templates: QuestionTemplate[];
} {
  const sources: CustomTemplateSource[] = [];
  const templates: QuestionTemplate[] = [];

  for (const pack of packs) {
    if (pack.kind !== "generated_template") continue;
    const prefix = `question-pack:${pack.id}:`;
    sources.push({ packId: pack.id, prefix });
    templates.push(...pack.templates.map((template) => ({
      ...template,
      id: `${prefix}${template.id}`
    })));
  }

  return { sources, templates };
}

function addPackProvenance(question: Question, sources: readonly CustomTemplateSource[]): Question {
  const source = sources.find((candidate) => question.id.startsWith(candidate.prefix));
  if (source === undefined) return question;

  return {
    ...question,
    metadata: {
      ...question.metadata,
      sourcePackId: source.packId,
      sourceQuestionId: question.id.slice(source.prefix.length),
      sourceType: "generated"
    }
  };
}

function questionMatchesSettings(
  question: Question,
  settings: DrillSettings,
  requireInterviewMath: boolean
): boolean {
  return (
    (!requireInterviewMath || question.metadata?.caseStyle !== undefined) &&
    (question.category !== "case_math" || (
      (settings.caseIndustry === undefined || question.metadata?.caseStyle?.industry === settings.caseIndustry) &&
      (settings.caseCalculationStepCount === undefined ||
        question.metadata?.caseStyle?.calculationStepCount === settings.caseCalculationStepCount)
    )) &&
    question.difficulty === settings.difficulty &&
    settings.categories.includes(question.category) &&
    (settings.tags === undefined || settings.tags.some((tag) => question.tags.includes(tag)))
  );
}

function deduplicateQuestions(questions: readonly Question[]): Question[] {
  return [...new Map(questions.map((question) => [question.id, question])).values()];
}

function buildPoolSeed(
  seed: string | number,
  includeBuiltIn: boolean,
  packs: readonly QuestionPackRecord[]
): string {
  const packVersions = packs
    .map((pack) => `${pack.id}@${pack.packVersion}`)
    .sort()
    .join(",");

  return `${seed}:question-pool:${includeBuiltIn ? "with-built-in" : "selected-only"}:${packVersions}`;
}

function buildSessionId(seed: string, startedAt: string): string {
  const seedKey = createSeededRandom(seed).integer(0, 0x7fffffff).toString(36);
  const safeStartedAt = startedAt.replace(/[^A-Za-z0-9]/g, "");
  return `drill-pool-${seedKey}-${safeStartedAt}`;
}
