import { loadNotebookPage, loadProgressSnapshot, type NotebookCache } from "@/features/progress/progressSnapshot";
import type { ProgressWorkerRequest } from "@/features/progress/browserProgress";
import { createIndexedDbAppStorage } from "@/lib/storage/indexedDbAppStorage";
import { AppStorageConflictError, type AppStorage } from "@/lib/storage/appStorageTypes";

const cache: NotebookCache = {};
self.onmessage = async (event: MessageEvent<ProgressWorkerRequest>) => {
  let storage: AppStorage | undefined;
  try {
    storage = createIndexedDbAppStorage();
    if ("operation" in event.data && event.data.operation === "notebook") {
      const result = await loadNotebookPage(storage, event.data.filters, event.data.offset, cache);
      self.postMessage({ status: "loaded", ...result });
      return;
    }
    if ("operation" in event.data && event.data.operation === "live_bests") {
      const { loadLiveBestLabels } = await import("@/features/drills/storedSessionSummary");
      const result = await loadLiveBestLabels(storage, event.data.sessionId, event.data.generation);
      self.postMessage({ status: "loaded", ...result });
      return;
    }
    const result = "operation" in event.data
      ? await (await import("@/features/drills/storedSessionSummary")).loadStoredSessionSummaryDetail(
        storage, event.data.sessionId, undefined,
        (snapshot, generation) => self.postMessage({ status: "snapshot", generation, snapshot })
      )
      : await loadProgressSnapshot(storage, event.data, cache);
    self.postMessage({ status: "loaded", ...result });
  } catch (error) {
    self.postMessage({ status: "error", ...(error instanceof AppStorageConflictError ? { conflictReason: error.reason } : {}) });
  } finally {
    storage?.close();
  }
};
