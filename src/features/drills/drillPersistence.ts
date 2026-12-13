import { createSessionSummarySnapshot, type SessionSummarySnapshot } from "@/features/drills/sessionSummary";
import { createBenchmarkResult } from "@/features/benchmarks/benchmarkPersistence";
import type { BenchmarkId } from "@/features/benchmarks/benchmarkTypes";
import { normalizeTimingAccommodation } from "@/features/timing/timingAccommodation";
import { assertSessionToken } from "@/lib/storage/storageCoordination";
import { storedResponseId } from "@/features/drills/responseIdentity";
import { sessionReferenceIssue } from "@/features/drills/sessionReferences";
import type { DrillSession, DrillSettings, Question } from "@/lib/domain";
import type {
  AppStorage,
  AppStorageMutation,
  AppStoreValue,
  DrillSessionWriteToken,
  MistakeNotebookRecord,
  MistakeNotebookSourceType,
  RetryScheduleRecord,
  StoredDrillSession,
  StoredUserResponse,
} from "@/lib/storage/appStorageTypes";
import { appStoreIndexNames, AppStorageConflictError } from "@/lib/storage/appStorageTypes";

export const retryScheduleIntervalsDays = [1, 3, 7] as const;
const historyPageSize = 500;

export interface PersistCompletedDrillSessionOptions {
  benchmarkId?: BenchmarkId;
  expectedToken?: DrillSessionWriteToken;
  questions: readonly Question[];
  session: DrillSession;
  storage: AppStorage;
  updatedAt?: string;
}

export interface PersistInProgressDrillSessionOptions {
  expectedToken?: DrillSessionWriteToken;
  draftKey: string;
  questionStartedAtMs?: number;
  questions: readonly Question[];
  session: DrillSession;
  storage: AppStorage;
  updatedAt?: string;
}

export function buildDrillDraftKey(
  route: string,
  settings: DrillSettings,
  scope?: string
): string {
  return `${route}${scope === undefined ? "" : `:${JSON.stringify(scope)}`}:${JSON.stringify(settings)}`;
}

export function orderedRetryTargets(session: DrillSession, questions: readonly Question[]): string[] {
  const byId = new Map(questions.map((question) => [question.id, question]));
  return session.questionIds.flatMap((id) => retryMistakeId(byId.get(id)) ?? []);
}

/** A prior question's clock and draft metadata must not leak into the next save. */
export function sessionFromStoredDrill(stored: StoredDrillSession): DrillSession {
  const { activeQuestionStartedAt: _clock, draftKey: _key, questions: _queue, updatedAt: _updated, ...session } = stored;
  return session;
}

export async function loadInProgressDrillSession(
  storage: AppStorage,
  draftKey: string,
  legacyRetryDraft?: { draftKey: string; targets: readonly string[] }
): Promise<{ questions: Question[]; session: DrillSession; questionStartedAtMs?: number; token: DrillSessionWriteToken } | undefined> {
  const candidate = await storage.getLatestDrillDraft(draftKey);

  if (candidate === undefined) {
    if (!legacyRetryDraft?.targets.length) return undefined;
    // Older retry keys identified only the settings and pool. Preserve the revision
    // token so the next ordinary save moves a matching draft to the scoped key.
    const legacy = await loadInProgressDrillSession(storage, legacyRetryDraft.draftKey);
    if (!legacy) return undefined;
    const saved = orderedRetryTargets(legacy.session, legacy.questions);
    const expected = legacyRetryDraft.targets;
    return saved.length === expected.length && saved.every((id, index) => id === expected[index])
      ? legacy
      : undefined;
  }

  const current = await storage.getDrillSession(candidate.id);
  if (current.session === undefined || current.session.score !== undefined || current.session.draftKey !== draftKey || !current.session.questions?.length) return undefined;
  const draft = current.session as StoredDrillSession & { questions: Question[] };
  // Leave malformed historical drafts intact for the individual-record recovery tools.
  if (sessionReferenceIssue(draft, draft.questions) !== undefined) return undefined;

  return {
    token: current.token,
    ...(draft.activeQuestionStartedAt === undefined ? {} : {
      questionStartedAtMs: Date.parse(draft.activeQuestionStartedAt)
    }),
    questions: draft.questions,
    session: sessionFromStoredDrill(draft)
  };
}

export async function persistInProgressDrillSession(
  options: PersistInProgressDrillSessionOptions
): Promise<DrillSessionWriteToken> {
  if (options.session.score !== undefined) {
    throw new Error("Completed drill sessions must use completed-session persistence.");
  }

  const stored: StoredDrillSession = {
    ...options.session,
    draftKey: options.draftKey,
    ...(options.questionStartedAtMs === undefined ? {} : {
      activeQuestionStartedAt: new Date(options.questionStartedAtMs).toISOString()
    }),
    questions: options.questions.map((question) => ({ ...question })),
    updatedAt: options.updatedAt ?? new Date().toISOString()
  };
  const expected = options.expectedToken ?? { generation: await options.storage.getGeneration(), revision: 0, exists: false };
  return options.storage.atomic({
    stores: ["drill_sessions"], reads: { drill_sessions: [options.session.id] }, expectedGeneration: expected.generation
  }, (view) => {
    const actual = view.sessionToken(options.session.id);
    assertSessionToken(actual, expected);
    if (view.get("drill_sessions", options.session.id)?.score !== undefined) throw new AppStorageConflictError("session");
    return { operations: [{ storeName: "drill_sessions", type: "put", value: stored }], result: { ...actual, exists: true, revision: actual.revision + 1 } };
  });
}

export async function persistCompletedDrillSession(options: PersistCompletedDrillSessionOptions): Promise<DrillSessionWriteToken> {
  const issue = sessionReferenceIssue(options.session, options.questions);
  if (issue !== undefined) throw new Error(`Completed drill session ${issue} are inconsistent.`);

  const persistedAt = options.updatedAt ?? options.session.endedAt ?? new Date().toISOString();
  const storedSession = createStoredDrillSession(options.session, options.questions, persistedAt);
  const storedResponses = createStoredUserResponses(options.session, options.questions);
  const mistakeRecords = createStoredMistakeNotebookRecords(options.session, options.questions);
  const questionById = new Map(options.questions.map((question) => [question.id, question]));
  const responseByQuestionId = new Map(storedResponses.map((response) => [response.questionId, response]));
  const skippedAt = options.session.endedAt ?? persistedAt;
  const reviews = [
    ...storedResponses.flatMap((response) => {
      const mistakeId = retryMistakeId(questionById.get(response.questionId));

      // A deliberate skip preserves the existing due date as well as both counters.
      return mistakeId === undefined || response.skipped
        ? []
        : [{ mistakeId, outcome: response.isCorrect ? "correct" as const : "incorrect" as const, reviewedAt: response.submittedAt }];
    }),
    ...options.questions.flatMap((question) => {
      const mistakeId = retryMistakeId(question);

      return mistakeId === undefined || responseByQuestionId.has(question.id)
        ? []
        : [{ mistakeId, outcome: "skipped" as const, reviewedAt: skippedAt }];
    })
  ];
  const benchmark = options.benchmarkId === undefined ? undefined : createBenchmarkResult({ benchmarkId: options.benchmarkId, session: options.session });
  const expected = options.expectedToken ?? { generation: await options.storage.getGeneration(), revision: 0, exists: false };
  const reviewedIds = new Set(reviews.map((review) => review.mistakeId));
  const scheduleKeys = [...reviewedIds, ...mistakeRecords.map((mistake) => mistake.id)].map(buildRetryScheduleId);
  const persist = (readLegacySchedules: boolean) => options.storage.atomic<DrillSessionWriteToken | undefined>({
    stores: ["drill_sessions", "responses", "mistake_notebook", "retry_schedules", "benchmark_results"],
    expectedGeneration: expected.generation,
    reads: {
      drill_sessions: [options.session.id],
      responses: storedResponses.map((response) => response.id),
      mistake_notebook: [...new Set([...reviews.map((review) => review.mistakeId), ...mistakeRecords.map((mistake) => mistake.id)])],
      retry_schedules: readLegacySchedules ? "all" : scheduleKeys,
      benchmark_results: benchmark === undefined ? [] : [benchmark.id]
    }
  }, (view) => {
    const actual = view.sessionToken(options.session.id);
    const current = view.get("drill_sessions", options.session.id);
    // Legacy stale-tab writes could leave a draft beside an acknowledged benchmark.
    const existingBenchmark = benchmark === undefined ? undefined : view.get("benchmark_results", benchmark.id);
    if (existingBenchmark !== undefined && !sameValue({
      ...existingBenchmark, timingAccommodation: normalizeTimingAccommodation(existingBenchmark.timingAccommodation)
    }, benchmark)) throw new AppStorageConflictError("session");
    if (current?.score !== undefined) {
      if (!sameCompletedSession(current, storedSession)) throw new AppStorageConflictError("session");
      return {
        operations: benchmark !== undefined && existingBenchmark === undefined ? [{ storeName: "benchmark_results", type: "put", value: benchmark }] : [],
        result: actual
      };
    }
    assertSessionToken(actual, expected);
    for (const response of storedResponses) {
      const existing = view.get("responses", response.id);
      if (existing !== undefined && (existing.sessionId !== response.sessionId || existing.questionId !== response.questionId)) {
        throw new AppStorageConflictError("session");
      }
    }
    for (const mistake of mistakeRecords) {
      const existing = view.get("mistake_notebook", mistake.id);
      const schedule = view.get("retry_schedules", buildRetryScheduleId(mistake.id));
      if ((existing !== undefined && (existing.sourceSessionId !== mistake.sourceSessionId ||
          existing.sourceQuestionId !== mistake.sourceQuestionId || existing.sourceResponseId !== mistake.sourceResponseId)) ||
          (schedule !== undefined && (schedule.sourceType !== "mistake_notebook" || schedule.sourceId !== mistake.id))) {
        throw new AppStorageConflictError("session");
      }
    }
    const byMistake = new Map<string, RetryScheduleRecord>();
    if (readLegacySchedules) {
      for (const schedule of view.getAll("retry_schedules")) {
        if (schedule.sourceType !== "mistake_notebook" || !reviewedIds.has(schedule.sourceId)) continue;
        if (byMistake.has(schedule.sourceId)) throw new AppStorageConflictError("session");
        byMistake.set(schedule.sourceId, schedule);
      }
    } else {
      for (const id of reviewedIds) {
        const schedule = view.get("retry_schedules", buildRetryScheduleId(id));
        // Opaque legacy IDs need an ownership lookup. Write nothing until the entire
        // decision can run again with those rows and a freshly checked session token.
        if (schedule?.sourceType !== "mistake_notebook" || schedule.sourceId !== id) return { operations: [], result: undefined };
        byMistake.set(id, schedule);
      }
    }
    const reviewRecords = reviews.map((review) => ({
      ...review,
      mistake: view.get("mistake_notebook", review.mistakeId),
      schedule: byMistake.get(review.mistakeId)
    }));
    const operations: AppStorageMutation[] = [
    { storeName: "drill_sessions", type: "put", value: storedSession },
    ...(benchmark === undefined || existingBenchmark !== undefined ? [] : [{ storeName: "benchmark_results" as const, type: "put" as const, value: benchmark }]),
    ...storedResponses.map((value) => ({ storeName: "responses" as const, type: "put" as const, value })),
    ...mistakeRecords.flatMap((mistake): AppStorageMutation[] => view.get("mistake_notebook", mistake.id) !== undefined ? [] : [
      { storeName: "mistake_notebook", type: "put", value: mistake },
      ...(view.get("retry_schedules", buildRetryScheduleId(mistake.id)) === undefined
        ? [{ storeName: "retry_schedules" as const, type: "put" as const, value: createRetryScheduleRecord(mistake) }]
        : [])
    ])
  ];

  for (const review of reviewRecords) {
    if (review.outcome === "skipped") {
      if (review.schedule !== undefined) {
        operations.push({
          storeName: "retry_schedules",
          type: "put",
          value: createReviewedRetrySchedule(review.schedule, review.outcome, review.reviewedAt)
        });
      }
      continue;
    }

    if (review.mistake === undefined) {
      continue;
    }

    operations.push({
      storeName: "mistake_notebook",
      type: "put",
      value: {
        ...review.mistake,
        lastRetriedAt: review.reviewedAt,
        resolvedAt: review.outcome === "correct" ? review.reviewedAt : review.mistake.resolvedAt,
        retryCount: review.mistake.retryCount + 1,
        status: review.outcome === "correct" ? "resolved" : review.mistake.status
      }
    });

    if (review.schedule !== undefined) {
      operations.push(
        review.outcome === "correct"
          ? { key: review.schedule.id, storeName: "retry_schedules", type: "delete" }
          : {
              storeName: "retry_schedules",
              type: "put",
              value: createReviewedRetrySchedule(review.schedule, review.outcome, review.reviewedAt)
            }
      );
    }
  }

    return { operations, result: { ...actual, exists: true, revision: actual.revision + 1 } };
  });
  const saved = await persist(false) ?? await persist(true);
  if (saved === undefined) throw new AppStorageConflictError("session");
  return saved;
}

function sameCompletedSession(first: StoredDrillSession, second: StoredDrillSession): boolean {
  const { updatedAt: _firstUpdated, draftKey: _firstDraft, activeQuestionStartedAt: _firstActive, ...firstCompletion } = first;
  const { updatedAt: _secondUpdated, draftKey: _secondDraft, activeQuestionStartedAt: _secondActive, ...secondCompletion } = second;
  return sameValue(firstCompletion, secondCompletion);
}

function sameValue(first: unknown, second: unknown): boolean {
  if (Object.is(first, second)) return true;
  if (typeof first !== "object" || first === null || typeof second !== "object" || second === null) return false;
  if (Array.isArray(first) || Array.isArray(second)) return Array.isArray(first) && Array.isArray(second) && first.length === second.length && first.every((value, index) => sameValue(value, second[index]));
  const left = first as Record<string, unknown>;
  const right = second as Record<string, unknown>;
  const keys = Object.keys(left).filter((key) => left[key] !== undefined).sort();
  const otherKeys = Object.keys(right).filter((key) => right[key] !== undefined).sort();
  return keys.length === otherKeys.length && keys.every((key, index) => key === otherKeys[index] && sameValue(left[key], right[key]));
}

export async function loadLatestStoredSessionSummarySnapshot(
  storage: AppStorage
): Promise<SessionSummarySnapshot | undefined> {
  let afterKey: IDBValidKey | undefined;

  do {
    const page = await storage.getPage("drill_sessions", appStoreIndexNames.drill_sessions, {
      ...(afterKey === undefined ? {} : { afterKey }),
      direction: "prev",
      limit: historyPageSize
    });
    for (const session of page.values) {
      if (!hasCompletedSessionData(session)) continue;
      try {
        return createSessionSummarySnapshot(session, session.questions);
      } catch {
        continue;
      }
    }
    afterKey = page.continuationKey;
  } while (afterKey !== undefined);

  return undefined;
}

export async function loadStoredDrillSessionHistory(storage: AppStorage): Promise<StoredDrillSession[]> {
  return loadIndexedHistory(storage, "drill_sessions", appStoreIndexNames.drill_sessions);
}

export async function loadStoredResponseHistory(
  storage: AppStorage,
  limit?: number
): Promise<StoredUserResponse[]> {
  return loadIndexedHistory(storage, "responses", appStoreIndexNames.responses, limit);
}

async function loadIndexedHistory<TStore extends "drill_sessions" | "responses">(
  storage: AppStorage,
  storeName: TStore,
  indexName: (typeof appStoreIndexNames)[TStore],
  limit?: number
): Promise<AppStoreValue<TStore>[]> {
  const values: AppStoreValue<TStore>[] = [];
  let afterKey: IDBValidKey | undefined;

  do {
    const page = await storage.getPage(storeName, indexName, {
      ...(afterKey === undefined ? {} : { afterKey }),
      direction: "prev",
      limit: Math.min(historyPageSize, (limit ?? Infinity) - values.length)
    });
    values.push(...page.values);
    afterKey = values.length >= (limit ?? Infinity) ? undefined : page.continuationKey;
  } while (afterKey !== undefined);

  return values;
}

export async function loadStoredSessionSummarySnapshotById(
  storage: AppStorage,
  sessionId: string
): Promise<SessionSummarySnapshot | undefined> {
  const session = await storage.get("drill_sessions", sessionId);

  if (!hasCompletedSessionData(session)) {
    return undefined;
  }

  try {
    return createSessionSummarySnapshot(session, session.questions);
  } catch {
    return undefined;
  }
}

export function createStoredDrillSession(
  session: DrillSession,
  questions: readonly Question[],
  updatedAt = session.endedAt ?? new Date().toISOString()
): StoredDrillSession {
  if (session.score === undefined) {
    throw new Error("Only completed drill sessions can be persisted.");
  }

  return {
    ...session,
    questions: questions.map((question) => ({ ...question })),
    updatedAt
  };
}

export function createStoredUserResponses(
  session: DrillSession,
  questions: readonly Question[]
): StoredUserResponse[] {
  const questionById = new Map(questions.map((question) => [question.id, question]));

  return session.responses.map((response) => {
    const question = questionById.get(response.questionId);

    return {
      ...response,
      id: storedResponseId(session.id, response.questionId),
      sessionId: session.id,
      category: question?.category,
      tags: question?.tags
    };
  });
}

export function createStoredMistakeNotebookRecords(
  session: DrillSession,
  questions: readonly Question[]
): MistakeNotebookRecord[] {
  const questionById = new Map(questions.map((question) => [question.id, question]));

  return createStoredUserResponses(session, questions).flatMap((response) => {
    const question = questionById.get(response.questionId);

    if (response.isCorrect || question?.type !== "numeric" || retryMistakeId(question) !== undefined) {
      return [];
    }

    return [
      {
        id: buildMistakeNotebookId(response),
        sourceQuestionId: response.questionId,
        sourceResponseId: response.id,
        sourceSessionId: session.id,
        sourceType: mistakeSourceType(question),
        prompt: question.prompt,
        answer: { ...question.answer },
        category: question.category,
        tags: [...question.tags],
        difficulty: question.difficulty,
        explanation: {
          ...question.explanation,
          steps: [...question.explanation.steps]
        },
        ...(question.metadata === undefined ? {} : { metadata: cloneQuestionMetadata(question.metadata) }),
        rawInput: response.rawInput,
        normalizedValue: response.normalizedValue,
        errorTypes: [...response.errorTypes],
        missedAt: response.submittedAt,
        retryCount: 0,
        status: "unresolved"
      }
    ];
  });
}

function cloneQuestionMetadata(metadata: NonNullable<Question["metadata"]>): NonNullable<Question["metadata"]> {
  return {
    ...metadata,
    ...(metadata.variables === undefined ? {} : { variables: { ...metadata.variables } }),
    ...(metadata.caseStyle === undefined
      ? {}
      : {
          caseStyle: {
            ...metadata.caseStyle,
            interviewMath: {
              ...metadata.caseStyle.interviewMath,
              equationOptions: metadata.caseStyle.interviewMath.equationOptions.map((option) => ({ ...option })),
              interpretationOptions: metadata.caseStyle.interviewMath.interpretationOptions.map((option) => ({
                ...option
              }))
            }
          }
        })
  };
}

export function createRetryScheduleRecord(
  mistake: MistakeNotebookRecord,
  attemptCount = 0,
  scheduledAt = mistake.missedAt
): RetryScheduleRecord {
  const intervalDays = retryScheduleIntervalForAttempt(attemptCount);

  return {
    id: buildRetryScheduleId(mistake.id),
    sourceId: mistake.id,
    sourceType: "mistake_notebook",
    dueAt: addDays(scheduledAt, intervalDays),
    intervalDays,
    attemptCount,
    createdAt: mistake.missedAt,
    updatedAt: scheduledAt
  };
}

export function retryScheduleIntervalForAttempt(
  attemptCount: number
): (typeof retryScheduleIntervalsDays)[number] {
  const index = Math.max(0, Math.min(Math.floor(attemptCount), retryScheduleIntervalsDays.length - 1));

  return retryScheduleIntervalsDays[index];
}

function hasCompletedSessionData(session: StoredDrillSession | undefined): session is StoredDrillSession & {
  questions: Question[];
} {
  return session?.score !== undefined && Array.isArray(session.questions) && session.questions.length > 0;
}

function sortStoredSessionsDescending(first: StoredDrillSession, second: StoredDrillSession): number {
  return sortableTime(second) - sortableTime(first);
}

function sortableTime(session: StoredDrillSession): number {
  return Date.parse(session.endedAt ?? session.updatedAt ?? session.startedAt);
}

function buildMistakeNotebookId(response: StoredUserResponse): string {
  return `mistake:${JSON.stringify([response.id, response.submittedAt])}`;
}

function buildRetryScheduleId(mistakeId: string): string {
  return `retry-schedule-${mistakeId}`;
}

function createReviewedRetrySchedule(
  schedule: RetryScheduleRecord,
  outcome: "correct" | "incorrect" | "skipped",
  reviewedAt: string
): RetryScheduleRecord {
  const attemptCount = outcome === "incorrect" ? schedule.attemptCount + 1 : schedule.attemptCount;
  const intervalDays = retryScheduleIntervalForAttempt(attemptCount);

  return {
    ...schedule,
    attemptCount,
    dueAt: addDays(reviewedAt, intervalDays),
    intervalDays,
    lastReviewedAt: reviewedAt,
    updatedAt: reviewedAt
  };
}

function addDays(value: string, days: number): string {
  const date = new Date(value);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString();
}

function mistakeSourceType(question: Question): MistakeNotebookSourceType {
  return question.metadata?.sourceType === "benchmark" ? "benchmark" : "drill";
}

function retryMistakeId(question: Question | undefined): string | undefined {
  const value = question?.metadata?.variables?.mistakeId;

  return typeof value === "string" && value.length > 0 ? value : undefined;
}
