import type { ProgressSummary } from "@/features/progress/progressAggregation";
import { loadLiveBestLabels, loadStoredSessionSummaryDetail, type StoredSessionSummaryDetail, type StoredSessionSummarySnapshotListener } from "@/features/drills/storedSessionSummary";
import type { SessionSummarySnapshot } from "@/features/drills/sessionSummary";
import type { NotebookFilters } from "@/features/progress/notebookPage";
import { assertProgressGeneration, loadNotebookPage, loadProgressSnapshot, type NotebookCache, type ProgressFreshness, type ProgressLoadOptions } from "@/features/progress/progressSnapshot";
import { localDateKey } from "@/features/progress/localCalendar";
import { subscribeToLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import { createIndexedDbAppStorage } from "@/lib/storage/indexedDbAppStorage";
import { AppStorageConflictError, type AppStorage } from "@/lib/storage/appStorageTypes";

export type ProgressWorkerRequest = ProgressLoadOptions |
  { operation: "live_bests"; sessionId: string; generation: number } |
  { operation: "notebook"; filters: NotebookFilters; offset: number } | { operation: "stored_session"; sessionId?: string };

export class UnverifiedStoredSessionSummaryError extends Error {
  constructor() {
    super("Saved session results could not be verified.");
    this.name = "UnverifiedStoredSessionSummaryError";
  }
}

type ProgressWorkerResult<TResult> =
  | ({ status: "loaded"; generation: number } & TResult)
  | { status: "snapshot"; generation: number; snapshot: SessionSummarySnapshot }
  | { status: "error"; conflictReason?: AppStorageConflictError["reason"] };

/** Owned by one mounted dashboard. Never retain a history cache across navigation. */
export interface ProgressReader extends NotebookCache {
  idleWorker?: Worker;
  freshness?: ProgressFreshness;
}

export function clearProgressReader(reader: ProgressReader) {
  reader.idleWorker?.terminate();
  reader.idleWorker = undefined;
  reader.notebook = undefined;
  reader.freshness = undefined;
}

export async function isProgressCurrent(stamp: ProgressFreshness, now = new Date()) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (stamp.zone !== zone || now.getTime() < stamp.time || now.getTime() >= stamp.nextDue ||
    localDateKey(now.toISOString(), zone) !== stamp.day) return false;
  const storage = createIndexedDbAppStorage();
  try {
    return await storage.getRevision() === stamp.revision;
  } finally {
    storage.close();
  }
}

/** Keep history, question snapshots and response deduplication off the interface thread. */
export async function loadBrowserProgressSummary(
  options: ProgressLoadOptions = {},
  signal?: AbortSignal,
  reader?: ProgressReader
): Promise<ProgressSummary> {
  if (reader) reader.freshness = undefined;
  const result = await loadBrowserProgressResult(options, (storage) => loadProgressSnapshot(storage, options, reader),
    signal, createIndexedDbAppStorage, undefined, options.notebook === "preview" ? reader : undefined);
  if (reader && !signal?.aborted) reader.freshness = result.freshness;
  return result.summary;
}

export async function loadBrowserNotebookPage(filters: NotebookFilters, offset: number, signal: AbortSignal, reader?: ProgressReader) {
  return (await loadBrowserProgressResult({ operation: "notebook", filters, offset },
    (storage) => loadNotebookPage(storage, filters, offset, reader), signal, createIndexedDbAppStorage, undefined, reader)).page;
}

export async function loadBrowserLiveBestLabels(
  storageFactory: () => AppStorage, sessionId: string, generation: number, signal: AbortSignal
): Promise<string[]> {
  const result = await loadBrowserProgressResult({ operation: "live_bests", sessionId, generation },
    (storage) => loadLiveBestLabels(storage, sessionId, generation, signal), signal, storageFactory);
  return result.labels;
}

export async function loadBrowserStoredSessionSummary(
  storageFactory: () => AppStorage,
  sessionId?: string,
  signal?: AbortSignal,
  onSnapshot?: StoredSessionSummarySnapshotListener
): Promise<StoredSessionSummaryDetail> {
  return (await loadBrowserProgressResult({ operation: "stored_session", ...(sessionId === undefined ? {} : { sessionId }) },
    (storage, publishSnapshot) => loadStoredSessionSummaryDetail(storage, sessionId, signal, publishSnapshot), signal, storageFactory, onSnapshot)).detail;
}

async function loadBrowserProgressResult<TResult extends object>(
  request: ProgressWorkerRequest,
  loadFallback: (storage: AppStorage, publishSnapshot: StoredSessionSummarySnapshotListener) => Promise<{ generation: number } & TResult>,
  signal?: AbortSignal,
  storageFactory: () => AppStorage = createIndexedDbAppStorage,
  onSnapshot?: StoredSessionSummarySnapshotListener,
  reader?: ProgressReader
): Promise<TResult> {
  if (signal?.aborted) throw new DOMException("Progress loading canceled.", "AbortError");
  const storage = storageFactory();
  let worker: Worker | undefined;
  try {
    if (storageFactory === createIndexedDbAppStorage && typeof Worker !== "undefined") {
      try {
        // Only a settled request can lend its worker to another page.
        worker = reader?.idleWorker ?? new Worker(new URL("./progressSummary.worker.ts", import.meta.url), { type: "module", name: "progress-summary" });
        if (reader) reader.idleWorker = undefined;
      } catch {
        // Retain local progress where browser policy disables background workers.
      }
    }
    return await new Promise<TResult>((resolve, reject) => {
      let settled = false;
      let snapshotGeneration: number | undefined;
      const cleanup = () => {
        signal?.removeEventListener("abort", abort);
        unsubscribe();
        worker?.terminate();
      };
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const failChecked = async (error: unknown) => {
        if (settled) return;
        if (snapshotGeneration !== undefined) {
          try {
            // Failed enrichment may race with a reset even when no invalidation message arrives.
            await assertProgressGeneration(storage, snapshotGeneration);
          } catch (verificationError) {
            fail(verificationError instanceof AppStorageConflictError ? verificationError : new UnverifiedStoredSessionSummaryError());
            return;
          }
        }
        fail(error);
      };
      const abort = () => fail(new DOMException("Progress loading canceled.", "AbortError"));
      const unsubscribe = subscribeToLocalDataInvalidation(abort);
      signal?.addEventListener("abort", abort, { once: true });
      const finish = async (result: ProgressWorkerResult<TResult>) => {
        if (settled) return;
        try {
          if (result.status === "error") {
            if (result.conflictReason !== undefined) throw new AppStorageConflictError(result.conflictReason);
            throw new Error("Local progress is unavailable.");
          }
          // A reset or restore must also invalidate a result when messaging is unavailable.
          await assertProgressGeneration(storage, result.generation);
          if (settled) return;
          if (result.status === "snapshot") {
            snapshotGeneration = result.generation;
            await onSnapshot?.(result.snapshot, result.generation);
            return;
          }
          if (worker && reader) {
            worker.onmessage = worker.onerror = worker.onmessageerror = null;
            reader.idleWorker?.terminate();
            reader.idleWorker = worker;
            worker = undefined;
          }
          settled = true;
          cleanup();
          resolve(result);
        } catch (error) {
          await failChecked(error);
        }
      };
      const fallback = () => {
        void loadFallback(storage, async (snapshot, generation) => {
          if (settled) throw new DOMException("Progress loading canceled.", "AbortError");
          await finish({ status: "snapshot", snapshot, generation });
          if (settled) throw new DOMException("Progress loading canceled.", "AbortError");
        })
          .then((result) => finish({ status: "loaded", ...result }), failChecked);
      };
      if (worker === undefined) {
        fallback();
      } else {
        // Generation checks are asynchronous; preserve the worker's snapshot-before-detail order.
        let messages = Promise.resolve();
        let received = false;
        worker.onmessage = (event: MessageEvent<ProgressWorkerResult<TResult>>) => {
          if (!worker || settled) return;
          received = true;
          messages = messages.then(() => finish(event.data));
        };
        const transportFailure = () => {
          if (settled || !worker) return;
          if (received) {
            void messages.then(() => failChecked(new Error("Local progress is unavailable.")));
            return;
          }
          worker.terminate();
          worker = undefined;
          fallback();
        };
        worker.onerror = (event) => { event?.preventDefault(); transportFailure(); };
        worker.onmessageerror = transportFailure;
        try {
          worker.postMessage(request);
        } catch {
          transportFailure();
        }
      }
    });
  } finally {
    worker?.terminate();
    storage.close();
  }
}
