import { createBackupWorker, requestBackupWorker } from "@/features/settings/backupWorkerRequest";
import { completeRestoreMetadata, readAndValidateCompleteRestore, reviewCompleteRestore, type CompleteRestoreMetadata, type CompleteRestorePreview, type CompleteRestoreSummary } from "@/features/settings/completeBackupRestoreData";
import { parseQuestionPackPoolPreference, questionPackPoolPreferenceStorageKey } from "@/features/question-packs/questionPackPoolPreference";
import { localPreferenceKeys } from "@/features/settings/localDataInventory";
import { readBackupPreferences, replaceValidatedCompleteBackupSet, restoreCompleteBackupPreferences, type CompleteBackupRestoreResult } from "@/features/settings/completeBackupStorage";
import { publishLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import { AppStorageConflictError, type AppStorage } from "@/lib/storage/appStorageTypes";
import { createIndexedDbAppStorage } from "@/lib/storage/indexedDbAppStorage";

export interface PreparedCompleteRestore {
  summary: CompleteRestoreSummary;
  preferencesChanged(): boolean;
  restore(): Promise<CompleteRestoreMetadata & { preferenceResult: CompleteBackupRestoreResult["preferences"] }>;
  dispose(): void;
}

export async function prepareCompleteRestore(
  files: readonly File[],
  storageFactory: () => AppStorage,
  signal: AbortSignal
): Promise<{ status: "valid"; prepared: PreparedCompleteRestore } | { status: "invalid"; errors: string[] }> {
  signal.throwIfAborted();
  const storage = storageFactory();
  let worker: Worker | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    worker?.terminate();
    storage.close();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const expectedGeneration = await storage.getGeneration();
    signal.throwIfAborted();
    let summary: CompleteRestoreSummary;
    let apply: () => Promise<CompleteRestoreMetadata>;
    if (storageFactory !== createIndexedDbAppStorage || typeof Worker === "undefined") {
      const validation = await readAndValidateCompleteRestore(files, signal);
      if (validation.status === "invalid") { dispose(); return validation; }
      const reviewed = await reviewCompleteRestore(storage, validation);
      summary = reviewed.summary;
      apply = async () => completeRestoreMetadata(await replaceValidatedCompleteBackupSet(storage, validation, expectedGeneration, reviewed.revision));
    } else {
      worker = createBackupWorker("complete-backup-restore");
      const preview = await requestBackupWorker<CompleteRestorePreview>(worker, { id: 0, operation: "restore_prepare", files: [...files], expectedGeneration }, signal, "Complete backup validation failed.");
      if (preview.status === "invalid") { dispose(); return preview; }
      summary = preview.summary;
      const restoreWorker = worker;
      apply = () => requestBackupWorker<CompleteRestoreMetadata>(restoreWorker, { id: 1, operation: "restore_apply" }, signal, "Complete backup restore failed.");
    }
    await storage.atomic({ stores: [], expectedGeneration }, () => ({ operations: [], result: undefined }));
    signal.throwIfAborted();
    let review: { values: ReturnType<typeof readBackupPreferences>; poolUnavailable?: boolean } | undefined;
    let retainedPool: string | null | undefined;
    try {
      if (summary.preferencesIncluded) {
        review = { values: readBackupPreferences(), poolUnavailable: summary.poolUnavailable };
      } else if (summary.replacementPackIds) {
        retainedPool = localStorage.getItem(questionPackPoolPreferenceStorageKey);
        const pool = parseQuestionPackPoolPreference(retainedPool);
        const ids = new Set(summary.replacementPackIds);
        summary.poolUnavailable = pool.mode !== "built_in_only" && pool.selectedPackIds.some((id) => !ids.has(id));
      }
    } catch {
      // IndexedDB can still be restored. Never write preferences we couldn't review.
      summary.preferencesUnavailable = true;
    }
    function preferencesChanged() {
      try {
        if (!review) return retainedPool !== undefined && localStorage.getItem(questionPackPoolPreferenceStorageKey) !== retainedPool;
        const current = readBackupPreferences();
        const { values } = review;
        return localPreferenceKeys.some((key) => values[key] !== current[key]);
      } catch {
        return true;
      }
    }
    return { status: "valid", prepared: {
      summary, dispose, preferencesChanged,
      restore: async () => {
        signal.throwIfAborted();
        if (disposed) throw new Error("Select a backup before restoring.");
        if (preferencesChanged()) throw new AppStorageConflictError("revision");
        const metadata = await apply();
        const preferenceResult = summary.preferencesIncluded && !review
          ? { status: "partial" as const, failedKeys: [...localPreferenceKeys] }
          : restoreCompleteBackupPreferences(metadata.preferences, undefined, review);
        dispose();
        publishLocalDataInvalidation("progress_replaced", { failedPreferenceKeys: preferenceResult.failedKeys });
        return { ...metadata, preferenceResult };
      }
    } };
  } catch (error) {
    dispose();
    throw error;
  }
}
