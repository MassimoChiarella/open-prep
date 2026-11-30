import type { BenchmarkId } from "@/features/benchmarks/benchmarkTypes";
import { isStandardComparisonEligible } from "@/features/timing/timingAccommodation";
import type { Difficulty, DrillSettings, SkillCategory, SkillTag } from "@/lib/domain";
import { formatLabel } from "@/lib/format";
import { responseIdentity, responsesByIdentity, storedResponseId } from "@/features/drills/responseIdentity";
import type { BenchmarkResultRecord, StoredDrillSession, StoredUserResponse } from "@/lib/storage/appStorageTypes";
import { compareAbsoluteTimestamps } from "@/lib/storage/storedTimestamps";

import { localDateKey, shiftLocalDateKey } from "@/features/progress/localCalendar";

export type PersonalBestMetric = "accuracy" | "average_time" | "score" | "streak";
export type PersonalBestTimeMode = DrillSettings["timeMode"];

interface BasePersonalBestRecord {
  achievedAt: string;
  id: string;
  label: string;
  metric: PersonalBestMetric;
  sourceId: string;
  value: number;
}

export type PersonalBestRecord = BasePersonalBestRecord &
  (
    | {
        category: SkillCategory;
        difficulty: Difficulty;
        scope: "drill_category";
        timeMode: PersonalBestTimeMode;
      }
    | {
        difficulty: Difficulty;
        scope: "drill_skill";
        tag: SkillTag;
        timeMode: PersonalBestTimeMode;
      }
    | {
        benchmarkId: BenchmarkId;
        difficulty: Difficulty;
        scope: "benchmark";
      }
    | {
        difficulty: Difficulty;
        scope: "drill_streak";
        timeMode: PersonalBestTimeMode;
      }
  );

export interface CreatePersonalBestRecordsOptions {
  benchmarkResults?: readonly BenchmarkResultRecord[];
  responses?: readonly StoredUserResponse[];
  sessions: readonly StoredDrillSession[];
  timeZone?: string;
}

export function createPersonalBestRecords(options: CreatePersonalBestRecordsOptions): PersonalBestRecord[] {
  const bests = new Map<string, PersonalBestRecord>();
  const responsesById = responsesByIdentity(options.responses ?? []);
  const completedSessions = options.sessions.filter(
    (session) => session.score !== undefined && isStandardComparisonEligible(session.settings.timingAccommodation)
  );
  const comparisonSessions: StoredDrillSession[] = [];

  for (const session of completedSessions) {
    const difficultyByQuestionId = new Map((session.questions ?? []).map((question) => [question.id, question.difficulty]));
    const responsesByDifficulty = new Map<Difficulty, StoredUserResponse[]>();
    for (const response of collectSessionResponses(session, responsesById)) {
      const difficulty = difficultyByQuestionId.get(response.questionId) ?? session.settings.difficulty;
      const group = responsesByDifficulty.get(difficulty) ?? [];
      group.push(response);
      responsesByDifficulty.set(difficulty, group);
    }
    if (responsesByDifficulty.size === 0) comparisonSessions.push(session);
    for (const [difficulty, responses] of responsesByDifficulty) {
      // Comparison-only scopes preserve the difficulty of answered question snapshots.
      const scope = { ...session, settings: { ...session.settings, difficulty } };
      comparisonSessions.push(scope);
      addDrillBests(bests, scope, responses);
    }
  }

  for (const best of createStreakBests(comparisonSessions, options.timeZone)) {
    addBest(bests, best);
  }

  for (const result of options.benchmarkResults ?? []) {
    if (!isStandardComparisonEligible(result.timingAccommodation)) continue;

    addBest(bests, {
      achievedAt: result.completedAt,
      benchmarkId: result.benchmarkId as BenchmarkId,
      difficulty: result.difficulty,
      id: `benchmark:${result.benchmarkId}:score`,
      label: "Best benchmark score",
      metric: "score",
      scope: "benchmark",
      sourceId: result.id,
      value: result.score.totalScore
    });
  }

  return Array.from(bests.values()).sort((first, second) => first.id.localeCompare(second.id));
}

export function findSourcePersonalBests(
  records: readonly PersonalBestRecord[],
  sourceIds: string | readonly string[]
): PersonalBestRecord[] {
  const ids = new Set(Array.isArray(sourceIds) ? sourceIds : [sourceIds]);

  return records.filter((record) => ids.has(record.sourceId));
}

function addDrillBests(
  bests: Map<string, PersonalBestRecord>,
  session: StoredDrillSession,
  responses: readonly StoredUserResponse[]
): void {
  for (const category of unique(responses.flatMap((response) => response.category ?? []))) {
    const categoryResponses = responses.filter((response) => response.category === category);

    addPerformanceBests(bests, categoryResponses, {
      achievedAt: completedAt(session),
      category,
      difficulty: session.settings.difficulty,
      idPrefix: `drill_category:${category}:${session.settings.difficulty}:${session.settings.timeMode}`,
      label: formatLabel(category),
      scope: "drill_category",
      sourceId: session.id,
      timeMode: session.settings.timeMode
    });
  }

  for (const tag of unique(responses.flatMap((response) => response.tags ?? []))) {
    const tagResponses = responses.filter((response) => response.tags?.includes(tag));

    addPerformanceBests(bests, tagResponses, {
      achievedAt: completedAt(session),
      difficulty: session.settings.difficulty,
      idPrefix: `drill_skill:${tag}:${session.settings.difficulty}:${session.settings.timeMode}`,
      label: formatLabel(tag),
      scope: "drill_skill",
      sourceId: session.id,
      tag,
      timeMode: session.settings.timeMode
    });
  }
}

type PerformanceBestBase = {
  achievedAt: string;
  difficulty: Difficulty;
  idPrefix: string;
  label: string;
  sourceId: string;
  timeMode: PersonalBestTimeMode;
} & (
  | { category: SkillCategory; scope: "drill_category" }
  | { scope: "drill_skill"; tag: SkillTag }
);

function addPerformanceBests(
  bests: Map<string, PersonalBestRecord>,
  responses: readonly StoredUserResponse[],
  base: PerformanceBestBase
): void {
  const correctResponses = responses.filter((response) => response.isCorrect);

  addBest(bests, {
    ...base,
    id: `${base.idPrefix}:accuracy`,
    label: `${base.label} accuracy`,
    metric: "accuracy",
    value: responses.length === 0 ? 0 : correctResponses.length / responses.length
  });

  if (correctResponses.length > 0) {
    addBest(bests, {
      ...base,
      id: `${base.idPrefix}:average_time`,
      label: `${base.label} fastest correct pace`,
      metric: "average_time",
      value: average(correctResponses.map((response) => response.timeTakenSeconds))
    });
  }
}

function createStreakBests(
  sessions: readonly StoredDrillSession[],
  timeZone: string | undefined
): PersonalBestRecord[] {
  const sessionsByScope = new Map<string, StoredDrillSession[]>();

  for (const session of sessions) {
    const key = `${session.settings.difficulty}:${session.settings.timeMode}`;
    const scopeSessions = sessionsByScope.get(key) ?? [];
    scopeSessions.push(session);
    sessionsByScope.set(key, scopeSessions);
  }

  return Array.from(sessionsByScope.values()).flatMap((scopeSessions) => {
    const best = longestStreak(scopeSessions, timeZone);

    if (best === undefined) {
      return [];
    }

    return [
      {
        achievedAt: completedAt(best.session),
        difficulty: best.session.settings.difficulty,
        id: `drill_streak:${best.session.settings.difficulty}:${best.session.settings.timeMode}:streak`,
        label: "Longest practice streak",
        metric: "streak",
        scope: "drill_streak",
        sourceId: best.session.id,
        timeMode: best.session.settings.timeMode,
        value: best.days
      }
    ];
  });
}

function collectSessionResponses(
  session: StoredDrillSession,
  responsesById: Map<string, StoredUserResponse>
): StoredUserResponse[] {
  const questionById = new Map((session.questions ?? []).map((question) => [question.id, question]));

  return session.responses.map((response) => {
    const stored = responsesById.get(responseIdentity(session.id, response.questionId));
    const question = questionById.get(response.questionId);

    return {
      ...response,
      ...stored,
      category: stored?.category ?? question?.category,
      id: stored?.id ?? storedResponseId(session.id, response.questionId),
      sessionId: session.id,
      tags: stored?.tags ?? question?.tags
    };
  });
}

function addBest(bests: Map<string, PersonalBestRecord>, candidate: PersonalBestRecord): void {
  const current = bests.get(candidate.id);

  if (current === undefined || isBetterBest(candidate, current)) {
    bests.set(candidate.id, candidate);
  }
}

function isBetterBest(candidate: PersonalBestRecord, current: PersonalBestRecord): boolean {
  if (candidate.value !== current.value) {
    return candidate.metric === "average_time" ? candidate.value < current.value : candidate.value > current.value;
  }
  const chronology = compareAbsoluteTimestamps(candidate.achievedAt, current.achievedAt);
  return (candidate.metric === "average_time" ? chronology < 0 : chronology > 0) ||
    (chronology === 0 && candidate.sourceId < current.sourceId);
}

function longestStreak(
  sessions: readonly StoredDrillSession[],
  timeZone: string | undefined
): { days: number; session: StoredDrillSession } | undefined {
  const latestSessionByDate = new Map<string, StoredDrillSession>();

  for (const session of sessions) {
    const key = localDateKey(completedAt(session), timeZone);
    const current = key === undefined ? undefined : latestSessionByDate.get(key);

    if (key !== undefined && (current === undefined || isLaterSessionTieBreaker(session, current))) {
      latestSessionByDate.set(key, session);
    }
  }

  const dates = Array.from(latestSessionByDate.keys()).sort(compareAbsoluteTimestamps);
  let best: { days: number; session: StoredDrillSession } | undefined;
  let currentDays = 0;

  for (let index = 0; index < dates.length; index += 1) {
    const previous = dates[index - 1];
    const current = dates[index];

    currentDays = previous !== undefined && shiftLocalDateKey(previous, 1) === current ? currentDays + 1 : 1;

    const session = latestSessionByDate.get(dates[index]);

    if (
      session !== undefined &&
      (best === undefined ||
        currentDays > best.days ||
        (currentDays === best.days && isLaterSessionTieBreaker(session, best.session)))
    ) {
      best = { days: currentDays, session };
    }
  }

  return best;
}

function isLaterSessionTieBreaker(candidate: StoredDrillSession, current: StoredDrillSession): boolean {
  const chronology = compareAbsoluteTimestamps(completedAt(candidate), completedAt(current));
  return chronology > 0 || (chronology === 0 && candidate.id < current.id);
}

function completedAt(session: StoredDrillSession): string {
  return session.endedAt ?? session.updatedAt ?? session.startedAt;
}

function average(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function unique<TValue extends string>(values: readonly TValue[]): TValue[] {
  return Array.from(new Set(values));
}
