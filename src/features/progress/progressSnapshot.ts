import {
  createProgressSummary,
  type CreateProgressSummaryOptions,
  type ProgressSummary
} from "@/features/progress/progressAggregation";
import { createNotebookPage, sortMistakes, type NotebookFilters } from "@/features/progress/notebookPage";
import { localDateKey } from "@/features/progress/localCalendar";
import type { AppStorage, MistakeNotebookRecord } from "@/lib/storage/appStorageTypes";

export type ProgressLoadOptions = Pick<CreateProgressSummaryOptions, "now" | "recentSessionLimit" | "timeZone"> & {
  notebook?: "omit" | "preview";
};

export interface NotebookCache {
  notebook?: { generation: number; revision: number; records: MistakeNotebookRecord[] };
}

export type ProgressFreshness = {
  revision: number;
  time: number;
  nextDue: number;
  day?: string;
  zone: string;
};

export async function loadNotebookPage(storage: AppStorage, filters: NotebookFilters, offset: number, cache: NotebookCache = {}) {
  const { generation, revision } = await storage.getCurrentVersion();
  const previous = cache.notebook;
  const records = previous?.revision === revision && previous.generation === generation
    ? previous.records : (await storage.getAll("mistake_notebook")).sort(sortMistakes);
  const page = createNotebookPage(records, filters, offset);
  await assertProgressGeneration(storage, generation);
  cache.notebook = { generation, revision, records };
  return { generation, page };
}

/** Read one consistent lifetime snapshot; aggregation runs after its transaction closes. */
export async function loadProgressSnapshot(
  storage: AppStorage,
  options: ProgressLoadOptions = {},
  cache?: NotebookCache
): Promise<{ generation: number; summary: ProgressSummary; freshness: ProgressFreshness }> {
  // A concurrent write can only leave the stamp behind the data and force another read.
  const { generation, revision } = await storage.getCurrentVersion();
  const now = options.now ?? new Date().toISOString();
  const zone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const snapshot = await storage.getSnapshot([
    "drill_sessions", "responses", "mistake_notebook", "benchmark_results",
    "retry_schedules", "exhibit_attempts", "market_sizing_attempts", "practice_records"
  ]);
  const summary = createProgressSummary({
    ...options,
    now,
    sessions: snapshot.drill_sessions,
    responses: snapshot.responses,
    mistakeNotebook: snapshot.mistake_notebook,
    benchmarkResults: snapshot.benchmark_results,
    retrySchedules: snapshot.retry_schedules,
    exhibitAttempts: snapshot.exhibit_attempts,
    marketSizingAttempts: snapshot.market_sizing_attempts,
    practiceRecords: snapshot.practice_records
  });
  await assertProgressGeneration(storage, generation);
  if (options.notebook === "preview") {
    summary.notebookPage = createNotebookPage(summary.mistakeNotebook);
    if (cache) cache.notebook = { generation, revision, records: summary.mistakeNotebook };
  }
  if (options.notebook !== undefined) summary.mistakeNotebook = [];
  const time = Date.parse(now);
  let nextDue = Infinity;
  for (const schedule of snapshot.retry_schedules) {
    const due = Date.parse(schedule.dueAt);
    if (due > time && due < nextDue) nextDue = due;
  }
  return { generation, summary, freshness: { revision, time, nextDue, day: localDateKey(now, zone), zone } };
}

export async function assertProgressGeneration(storage: AppStorage, generation: number): Promise<void> {
  await storage.atomic({ stores: [], expectedGeneration: generation }, () => ({ operations: [], result: undefined }));
}
