import { readFileText } from "@/features/settings/backupFileParsing";
import type { CompleteBackupPreferences, CompleteBackupScope } from "@/features/settings/completeBackup";
import { validateCompleteBackupSet } from "@/features/settings/completeBackupSet";
import { createCompleteBackupSummary, type CompleteBackupRestoreResult, type CompleteBackupSummary } from "@/features/settings/completeBackupStorage";
import { parseQuestionPackPoolPreference, questionPackPoolPreferenceStorageKey } from "@/features/question-packs/questionPackPoolPreference";
import type { DrillSettings } from "@/lib/domain";
import { readLocalDataRecordInventory, reviewedProgressCount } from "@/features/settings/localDataRecordInventory";
import type { AppStorage } from "@/lib/storage/appStorageTypes";

export type ValidatedCompleteBackupSet = Extract<Awaited<ReturnType<typeof validateCompleteBackupSet>>, { status: "valid" }>;
export type CompleteRestoreSummary = CompleteBackupSummary & {
  current: { progress: number; privateEntries: number; packs: number };
  poolUnavailable?: boolean;
  preferencesUnavailable?: boolean;
  replacementPackIds?: string[];
};
export type CompleteRestorePreview = { status: "valid"; summary: CompleteRestoreSummary } | { status: "invalid"; errors: string[] };

export async function reviewCompleteRestore(storage: AppStorage, validation: ValidatedCompleteBackupSet) {
  const inventory = await readLocalDataRecordInventory(storage);
  const incoming = summarizeCompleteRestore(validation);
  const replacementPackIds = incoming.packsIncluded
    ? validation.backups.flatMap(({ sections }) => sections.packs?.map(({ id }) => id) ?? [])
    : undefined;
  const summary: CompleteRestoreSummary = {
    ...incoming,
    current: {
      progress: reviewedProgressCount(inventory, incoming.privateTextIncluded),
      privateEntries: inventory.personal.totalItems,
      packs: inventory.installedPacks
    }
  };
  if (incoming.preferencesIncluded) {
    const pool = parseQuestionPackPoolPreference(validation.backups[0].sections.preferences?.[questionPackPoolPreferenceStorageKey] ?? null);
    if (pool.mode !== "built_in_only") {
      const installed = new Set(replacementPackIds);
      if (!replacementPackIds) await storage.scan("question_packs", ({ id }) => { installed.add(id); });
      summary.poolUnavailable = pool.selectedPackIds.some((id) => !installed.has(id)) ||
        (pool.mode === "selected_only" && pool.selectedPackIds.length === 0);
    }
  } else if (replacementPackIds) {
    // Only the main thread can compare replacement packs to a retained localStorage preference.
    summary.replacementPackIds = replacementPackIds;
  }
  return { summary, revision: inventory.revision };
}

export interface CompleteRestoreMetadata {
  preferences?: CompleteBackupPreferences;
  savedSettings?: DrillSettings;
  selectedScopes: CompleteBackupScope[];
}

export async function readAndValidateCompleteRestore(files: readonly File[], signal?: AbortSignal) {
  const payloads: unknown[] = [];
  for (const file of files) {
    signal?.throwIfAborted();
    try { payloads.push(JSON.parse(await readFileText(file))); }
    catch { throw new Error("Complete backup must contain valid JSON."); }
    signal?.throwIfAborted();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const validation = await validateCompleteBackupSet(payloads, files.map((file) => file.size));
  signal?.throwIfAborted();
  return validation;
}

export function summarizeCompleteRestore(validation: ValidatedCompleteBackupSet): CompleteBackupSummary {
  const parts = validation.backups.map((backup) => createCompleteBackupSummary(backup, 0));
  return parts.reduce((total, part) => ({
    ...total,
    packCount: total.packCount + part.packCount,
    privateEntryCount: total.privateEntryCount + part.privateEntryCount,
    progressRecordCount: total.progressRecordCount + part.progressRecordCount
  }), { ...parts[0], fileBytes: validation.sourceBytes, packCount: 0, privateEntryCount: 0, progressRecordCount: 0 });
}

export function completeRestoreMetadata(backup: CompleteBackupRestoreResult["backup"]): CompleteRestoreMetadata {
  return {
    selectedScopes: [...backup.selectedScopes],
    savedSettings: backup.sections.progress.stores.user_settings[0]?.settings,
    ...(backup.selectedScopes.includes("preferences") ? { preferences: backup.sections.preferences } : {})
  };
}
