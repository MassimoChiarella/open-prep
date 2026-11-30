import type { ErrorType, SkillCategory, SkillTag } from "@/lib/domain";
import type { PracticeRecord } from "@/features/case-practice/practiceTypes";
import { isStandardComparisonEligible } from "@/features/timing/timingAccommodation";
import { compareAbsoluteTimestamps } from "@/lib/storage/storedTimestamps";
import { responseIdentity, responsesByIdentity, storedResponseId } from "@/features/drills/responseIdentity";
import {
  appStoreIndexNames,
  type AppStorage,
  type BenchmarkResultRecord,
  type ExhibitAttemptRecord,
  type MarketSizingAttemptRecord,
  type MistakeNotebookRecord,
  type RetryScheduleRecord,
  type StoredDrillSession,
  type StoredUserResponse
} from "@/lib/storage/appStorageTypes";

import { localDateKey, shiftLocalDateKey } from "@/features/progress/localCalendar";
import { createPersonalBestRecords, type PersonalBestRecord } from "@/features/progress/personalBests";
import {
  createWholeProductActivityAccumulator,
  createWholeProductActivitySummary,
  type WholeProductActivitySummary
} from "@/features/progress/wholeProductActivity";

export interface CreateProgressSummaryOptions {
  benchmarkResults?: readonly BenchmarkResultRecord[];
  exhibitAttempts?: readonly ExhibitAttemptRecord[];
  marketSizingAttempts?: readonly MarketSizingAttemptRecord[];
  mistakeNotebook?: readonly MistakeNotebookRecord[];
  now?: string;
  practiceRecords?: Iterable<PracticeRecord>;
  recentSessionLimit?: number;
  responses?: readonly StoredUserResponse[];
  retrySchedules?: readonly RetryScheduleRecord[];
  sessions: readonly StoredDrillSession[];
  timeZone?: string;
  wholeProductActivity?: WholeProductActivitySummary;
}

export interface ProgressDashboardSummary {
  averageTimeSeconds: number;
  currentStreakDays: number;
  lastSession?: RecentSessionSummary;
  overallAccuracy: number;
  totalCorrect: number;
  totalIncorrect: number;
  totalQuestionsAnswered: number;
  totalSessions: number;
}

export interface ProgressPerformanceSummary {
  accuracy: number;
  averageTimeSeconds: number;
  correctCount: number;
  questionCount: number;
}

export interface CategoryProgressSummary extends ProgressPerformanceSummary {
  category: SkillCategory;
}

export interface SkillProgressSummary extends ProgressPerformanceSummary {
  id: string;
  tag: SkillTag;
}

export interface ErrorProgressSummary {
  count: number;
  errorType: ErrorType;
}

export interface RecentSessionSummary {
  accuracy: number;
  averageTimeSeconds: number;
  categories: SkillCategory[];
  correctCount: number;
  endedAt?: string;
  id: string;
  incorrectCount: number;
  questionCount: number;
  startedAt: string;
  totalScore: number;
}

export interface ReviewQueueSummary {
  dueCount: number;
  nextDueAt?: string;
  scheduledCount: number;
}

export interface PracticeAttemptSummary {
  attemptCount: number;
  averageScorePercent?: number;
  completedCount: number;
  scoredCount: number;
}

export interface AdditionalPracticeSummary {
  exhibits: PracticeAttemptSummary;
  marketSizing: PracticeAttemptSummary;
}

export interface ProgressSummary {
  additionalPractice?: AdditionalPracticeSummary;
  categoryPerformance: CategoryProgressSummary[];
  dashboard: ProgressDashboardSummary;
  errorBreakdown: ErrorProgressSummary[];
  isEmpty: boolean;
  magnitudeErrorCount: number;
  mistakeNotebook: MistakeNotebookRecord[];
  personalBests?: PersonalBestRecord[];
  recentSessions: RecentSessionSummary[];
  reviewQueue?: ReviewQueueSummary;
  skillPerformance: SkillProgressSummary[];
  unitErrorCount: number;
  wholeProductActivity: WholeProductActivitySummary;
}

const defaultRecentSessionLimit = 5;
const benchmarkScanPageSize = 500;

export async function loadProgressSummary(
  storage: AppStorage,
  options: Pick<CreateProgressSummaryOptions, "now" | "recentSessionLimit" | "timeZone"> = {}
): Promise<ProgressSummary> {
  const activity = createWholeProductActivityAccumulator({ timeZone: options.timeZone });
  const [
    sessions,
    responses,
    mistakeNotebook,
    benchmarkResults,
    retrySchedules,
    exhibitAttempts,
    marketSizingAttempts
  ] = await Promise.all([
    // Exact lifetime metrics intentionally read all drill records; routine practice loaders use
    // the chronological indexes and bounded pages instead.
    storage.getAll("drill_sessions"),
    storage.getAll("responses"),
    storage.getAll("mistake_notebook"),
    loadBenchmarkPersonalBestResults(storage, (result) => activity.addBenchmarkResult(result)),
    storage.getAll("retry_schedules"),
    storage.getAll("exhibit_attempts"),
    storage.getAll("market_sizing_attempts"),
    storage.scan("practice_records", (record) => activity.addPracticeRecord(record))
  ]);

  for (const session of sessions) activity.addDrillSession(session);
  for (const attempt of exhibitAttempts) activity.addExhibitAttempt(attempt);
  for (const attempt of marketSizingAttempts) activity.addMarketSizingAttempt(attempt);
  for (const mistake of mistakeNotebook) activity.addMistakeNotebookRecord(mistake);
  for (const schedule of retrySchedules) activity.addRetrySchedule(schedule);

  return createProgressSummary({
    ...options,
    benchmarkResults,
    exhibitAttempts,
    marketSizingAttempts,
    mistakeNotebook,
    responses,
    retrySchedules,
    sessions,
    wholeProductActivity: activity.finalize()
  });
}

async function loadBenchmarkPersonalBestResults(
  storage: AppStorage,
  visit?: (result: BenchmarkResultRecord) => void
): Promise<BenchmarkResultRecord[]> {
  const bestByBenchmark = new Map<string, BenchmarkResultRecord>();
  let afterKey: IDBValidKey | undefined;

  do {
    const page = await storage.getPage(
      "benchmark_results",
      appStoreIndexNames.benchmark_results,
      {
        ...(afterKey === undefined ? {} : { afterKey }),
        direction: "prev",
        limit: benchmarkScanPageSize
      }
    );

    for (const result of page.values) {
      visit?.(result);
      if (!isStandardComparisonEligible(result.timingAccommodation)) continue;

      const current = bestByBenchmark.get(result.benchmarkId);

      if (current === undefined || isBetterBenchmarkScore(result, current)) {
        bestByBenchmark.set(result.benchmarkId, result);
      }
    }

    afterKey = page.continuationKey;
  } while (afterKey !== undefined);

  return Array.from(bestByBenchmark.values());
}

function isBetterBenchmarkScore(
  candidate: BenchmarkResultRecord,
  current: BenchmarkResultRecord
): boolean {
  const chronology = compareAbsoluteTimestamps(candidate.completedAt, current.completedAt);
  return (
    candidate.score.totalScore > current.score.totalScore ||
    (candidate.score.totalScore === current.score.totalScore &&
      (chronology > 0 || (chronology === 0 && candidate.id < current.id)))
  );
}

export function createProgressSummary(options: CreateProgressSummaryOptions): ProgressSummary {
  const sessions = options.sessions.filter((session) => session.score !== undefined);
  const responses = collectStoredResponses(sessions, options.responses ?? []);
  const totalQuestionsAnswered = responses.length;
  let totalCorrect = 0;
  let totalTimeSeconds = 0;

  for (const response of responses) {
    totalCorrect += response.isCorrect ? 1 : 0;
    totalTimeSeconds += response.timeTakenSeconds;
  }

  const totalIncorrect = totalQuestionsAnswered - totalCorrect;
  const recentSessions = createRecentSessionSummaries(sessions, options.recentSessionLimit ?? defaultRecentSessionLimit);
  const errorBreakdown = createErrorBreakdown(responses);
  const mistakeNotebook = [...(options.mistakeNotebook ?? [])].sort(sortMistakes);
  const reviewQueue = createReviewQueueSummary(options.retrySchedules ?? [], mistakeNotebook, options.now ?? new Date().toISOString());
  const additionalPractice = {
    exhibits: summarizePracticeAttempts(options.exhibitAttempts ?? [], (attempt) => attempt.score),
    marketSizing: summarizePracticeAttempts(options.marketSizingAttempts ?? [], (attempt) =>
      attempt.score === undefined || attempt.maxScore === undefined || attempt.maxScore <= 0
        ? undefined
        : (attempt.score / attempt.maxScore) * 100
    )
  };
  const wholeProductActivity = options.wholeProductActivity ?? createWholeProductActivitySummary({
    benchmarkResults: options.benchmarkResults,
    exhibitAttempts: options.exhibitAttempts,
    marketSizingAttempts: options.marketSizingAttempts,
    mistakeNotebook: options.mistakeNotebook,
    practiceRecords: options.practiceRecords,
    retrySchedules: options.retrySchedules,
    sessions,
    timeZone: options.timeZone
  });

  return {
    additionalPractice,
    categoryPerformance: createCategoryPerformance(responses),
    dashboard: {
      averageTimeSeconds: totalQuestionsAnswered === 0 ? 0 : totalTimeSeconds / totalQuestionsAnswered,
      currentStreakDays: calculateCurrentStreakDays(
        wholeProductActivity.activityDates,
        options.now ?? new Date().toISOString(),
        options.timeZone
      ),
      lastSession: recentSessions[0],
      overallAccuracy: totalQuestionsAnswered === 0 ? 0 : totalCorrect / totalQuestionsAnswered,
      totalCorrect,
      totalIncorrect,
      totalQuestionsAnswered,
      totalSessions: sessions.length
    },
    errorBreakdown,
    isEmpty: wholeProductActivity.isEmpty,
    magnitudeErrorCount: countError(errorBreakdown, "magnitude_error"),
    mistakeNotebook,
    personalBests: createPersonalBestRecords({
      benchmarkResults: options.benchmarkResults,
      responses,
      sessions,
      timeZone: options.timeZone
    }),
    recentSessions,
    reviewQueue,
    skillPerformance: createSkillPerformance(responses),
    unitErrorCount: countError(errorBreakdown, "unit_error"),
    wholeProductActivity
  };
}

function summarizePracticeAttempts<TAttempt extends { completedAt?: string }>(
  attempts: readonly TAttempt[],
  scorePercent: (attempt: TAttempt) => number | undefined
): PracticeAttemptSummary {
  const completed = attempts.filter((attempt) => attempt.completedAt !== undefined);
  const scores = completed.map(scorePercent).filter((score): score is number => Number.isFinite(score));

  return {
    attemptCount: attempts.length,
    ...(scores.length === 0 ? {} : { averageScorePercent: sum(scores) / scores.length }),
    completedCount: completed.length,
    scoredCount: scores.length
  };
}

function collectStoredResponses(
  sessions: readonly StoredDrillSession[],
  storedResponses: readonly StoredUserResponse[]
): StoredUserResponse[] {
  const responsesByKey = new Map<string, StoredUserResponse>();
  const storedByPair = responsesByIdentity(storedResponses);
  const idsByPair = new Map<string, string[]>();

  for (const response of storedResponses) {
    responsesByKey.set(`stored:${response.id}`, response);
    const key = responseIdentity(response.sessionId, response.questionId);
    const ids = idsByPair.get(key) ?? [];
    ids.push(response.id);
    idsByPair.set(key, ids);
  }

  for (const session of sessions) {
    const questionById = new Map((session.questions ?? []).map((question) => [question.id, question]));

    for (const response of session.responses) {
      const key = responseIdentity(session.id, response.questionId);
      const question = questionById.get(response.questionId);
      const existing = storedByPair.get(key);
      for (const id of idsByPair.get(key) ?? []) responsesByKey.delete(`stored:${id}`);

      responsesByKey.set(`embedded:${key}`, {
        ...response,
        ...existing,
        id: existing?.id ?? storedResponseId(session.id, response.questionId),
        sessionId: session.id,
        category: existing?.category ?? question?.category,
        tags: existing?.tags ?? question?.tags
      });
    }
  }

  // Keep storage IDs intact; aggregation identity must also work for opaque legacy keys.
  return Array.from(responsesByKey.values());
}

function createCategoryPerformance(responses: readonly StoredUserResponse[]): CategoryProgressSummary[] {
  const stats = new Map<SkillCategory, MutablePerformanceStats>();

  for (const response of responses) {
    if (response.category === undefined) {
      continue;
    }

    addResponseToStats(stats, response.category, response);
  }

  return Array.from(stats.entries())
    .map(([category, item]) => ({
      category,
      ...finalizePerformanceStats(item)
    }))
    .sort((first, second) => second.questionCount - first.questionCount || first.category.localeCompare(second.category));
}

function createSkillPerformance(responses: readonly StoredUserResponse[]): SkillProgressSummary[] {
  const stats = new Map<SkillTag, MutablePerformanceStats>();

  for (const response of responses) {
    for (const tag of response.tags ?? []) {
      addResponseToStats(stats, tag, response);
    }
  }

  return Array.from(stats.entries())
    .map(([tag, item]) => ({
      id: tag,
      tag,
      ...finalizePerformanceStats(item)
    }))
    .sort((first, second) => second.questionCount - first.questionCount || first.tag.localeCompare(second.tag));
}

function createErrorBreakdown(responses: readonly StoredUserResponse[]): ErrorProgressSummary[] {
  const counts = new Map<ErrorType, number>();

  for (const response of responses) {
    for (const errorType of response.errorTypes) {
      if (errorType === "none") {
        continue;
      }

      counts.set(errorType, (counts.get(errorType) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([errorType, count]) => ({
      count,
      errorType
    }))
    .sort((first, second) => second.count - first.count || first.errorType.localeCompare(second.errorType));
}

function createRecentSessionSummaries(
  sessions: readonly StoredDrillSession[],
  limit: number
): RecentSessionSummary[] {
  return [...sessions]
    .sort((first, second) => sortableSessionTime(second) - sortableSessionTime(first))
    .slice(0, Math.max(0, limit))
    .map((session) => ({
      accuracy: session.score?.accuracy ?? 0,
      averageTimeSeconds: session.score?.averageTimeSeconds ?? 0,
      categories: session.settings.categories,
      correctCount: session.score?.correctCount ?? 0,
      endedAt: session.endedAt,
      id: session.id,
      incorrectCount: session.score?.incorrectCount ?? 0,
      questionCount: session.responses.length,
      startedAt: session.startedAt,
      totalScore: session.score?.totalScore ?? 0
    }));
}

function calculateCurrentStreakDays(
  dates: Iterable<string>,
  now: string,
  timeZone: string | undefined
): number {
  const activityDates = new Set(dates);

  if (activityDates.size === 0) {
    return 0;
  }

  const today = localDateKey(now, timeZone);
  if (today === undefined) {
    return 0;
  }

  let cursor = activityDates.has(today) ? today : shiftLocalDateKey(today, -1);

  if (cursor === undefined || !activityDates.has(cursor)) {
    return 0;
  }

  let streak = 0;

  while (activityDates.has(cursor)) {
    streak += 1;
    const previous = shiftLocalDateKey(cursor, -1);

    if (previous === undefined) {
      break;
    }

    cursor = previous;
  }

  return streak;
}

interface MutablePerformanceStats {
  correctCount: number;
  questionCount: number;
  totalTimeSeconds: number;
}

function addResponseToStats<TKey>(stats: Map<TKey, MutablePerformanceStats>, key: TKey, response: StoredUserResponse): void {
  const current = stats.get(key) ?? {
    correctCount: 0,
    questionCount: 0,
    totalTimeSeconds: 0
  };

  current.correctCount += response.isCorrect ? 1 : 0;
  current.questionCount += 1;
  current.totalTimeSeconds += response.timeTakenSeconds;
  stats.set(key, current);
}

function finalizePerformanceStats(stats: MutablePerformanceStats): ProgressPerformanceSummary {
  return {
    accuracy: stats.questionCount === 0 ? 0 : stats.correctCount / stats.questionCount,
    averageTimeSeconds: stats.questionCount === 0 ? 0 : stats.totalTimeSeconds / stats.questionCount,
    correctCount: stats.correctCount,
    questionCount: stats.questionCount
  };
}

function countError(errorBreakdown: readonly ErrorProgressSummary[], errorType: ErrorType): number {
  return errorBreakdown.find((item) => item.errorType === errorType)?.count ?? 0;
}

function createReviewQueueSummary(
  retrySchedules: readonly RetryScheduleRecord[],
  mistakeNotebook: readonly MistakeNotebookRecord[],
  now: string
): ReviewQueueSummary {
  const unresolvedMistakeIds = new Set(
    mistakeNotebook.filter((mistake) => mistake.status === "unresolved").map((mistake) => mistake.id)
  );
  const nowTime = Date.parse(now);
  const activeSchedules = retrySchedules
    .filter((schedule) => schedule.sourceType !== "mistake_notebook" || unresolvedMistakeIds.has(schedule.sourceId))
    .filter((schedule) => !Number.isNaN(Date.parse(schedule.dueAt)))
    .sort((first, second) => Date.parse(first.dueAt) - Date.parse(second.dueAt) || first.id.localeCompare(second.id));

  return {
    dueCount: Number.isNaN(nowTime) ? 0 : activeSchedules.filter((schedule) => Date.parse(schedule.dueAt) <= nowTime).length,
    nextDueAt: activeSchedules[0]?.dueAt,
    scheduledCount: activeSchedules.length
  };
}

function sortableSessionTime(session: StoredDrillSession): number {
  return Date.parse(session.endedAt ?? session.updatedAt ?? session.startedAt);
}

function sortMistakes(first: MistakeNotebookRecord, second: MistakeNotebookRecord): number {
  if (first.status !== second.status) {
    return first.status === "unresolved" ? -1 : 1;
  }

  return compareAbsoluteTimestamps(second.missedAt, first.missedAt) || first.id.localeCompare(second.id);
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
