import { buildBenchmarkSelectionHref } from "@/features/benchmarks/benchmarkSession";
import { loadLatestStoredSessionSummarySnapshot, loadStoredDrillSessionHistory, loadStoredResponseHistory, loadStoredSessionSummarySnapshotById } from "@/features/drills/drillPersistence";
import type { SessionSummarySnapshot } from "@/features/drills/sessionSummary";
import { createPersonalBestRecords, findSourcePersonalBests } from "@/features/progress/personalBests";
import { assertProgressGeneration } from "@/features/progress/progressSnapshot";
import { isStandardPersonalBestEligible } from "@/features/timing/timingAccommodation";
import type { AppStorage } from "@/lib/storage/appStorageTypes";

export interface StoredSessionSummaryDetail {
  newBestLabels: string[];
  repeatHref?: string;
  snapshot?: SessionSummarySnapshot;
}

export type StoredSessionSummarySnapshotListener = (snapshot: SessionSummarySnapshot, generation: number) => void | Promise<void>;

/** Keep lifetime history inside the worker; return only this session's display data. */
export async function loadStoredSessionSummaryDetail(
  storage: AppStorage,
  sessionId?: string,
  signal?: AbortSignal,
  onSnapshot?: StoredSessionSummarySnapshotListener
): Promise<{ generation: number; detail: StoredSessionSummaryDetail }> {
  signal?.throwIfAborted();
  const generation = await storage.getGeneration();
  const snapshot = sessionId === undefined
    ? await loadLatestStoredSessionSummarySnapshot(storage)
    : await loadStoredSessionSummarySnapshotById(storage, sessionId);
  signal?.throwIfAborted();
  await assertProgressGeneration(storage, generation);
  signal?.throwIfAborted();
  if (snapshot === undefined) return { generation, detail: { newBestLabels: [] } };
  // Release the bounded session before the lifetime personal-best and benchmark scans.
  await onSnapshot?.(snapshot, generation);
  signal?.throwIfAborted();
  const eligible = snapshot.score.correctCount > 0 && isStandardPersonalBestEligible(snapshot.settings.timingAccommodation);
  const { labels, benchmarkResult } = await readPersonalBests(storage, snapshot.id, eligible, signal);
  await assertProgressGeneration(storage, generation);
  return { generation, detail: {
    newBestLabels: labels,
    ...(benchmarkResult === undefined ? {} : { repeatHref: buildBenchmarkSelectionHref(
      benchmarkResult.benchmarkId,
      /^question-pack:(?<packId>[^:]+):version:/.exec(benchmarkResult.benchmarkId)?.groups?.packId,
      snapshot.settings.timingAccommodation
    ) }),
    snapshot
  } };
}

/** The current drill already has a snapshot. Never send its answers back to the view. */
export async function loadLiveBestLabels(storage: AppStorage, sessionId: string, generation: number, signal?: AbortSignal) {
  await assertProgressGeneration(storage, generation);
  signal?.throwIfAborted();
  const { labels } = await readPersonalBests(storage, sessionId, true, signal);
  await assertProgressGeneration(storage, generation);
  return { generation, labels };
}

async function readPersonalBests(storage: AppStorage, sessionId: string, eligible: boolean, signal?: AbortSignal) {
  // Archived benchmark results still need their repeat link even without a best.
  const [sessions, responses, benchmarkResults] = await Promise.all([
    eligible ? loadStoredDrillSessionHistory(storage) : [],
    eligible ? loadStoredResponseHistory(storage) : [],
    storage.getAll("benchmark_results")
  ]);
  signal?.throwIfAborted();
  const matches = benchmarkResults.filter((result) => result.sessionId === sessionId);
  const sourceIds = [sessionId, ...matches.map((result) => result.id)];
  const bests = eligible ? findSourcePersonalBests(createPersonalBestRecords({ benchmarkResults, responses, sessions }), sourceIds) : [];
  return { labels: bests.map((best) => best.label), benchmarkResult: matches[0] };
}
