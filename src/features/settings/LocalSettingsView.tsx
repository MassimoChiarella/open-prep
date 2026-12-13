"use client";

import Link from "next/link";
import { type ChangeEvent, useEffect, useRef, useState } from "react";

import { LocalSaveNotice } from "@/components/LocalSaveNotice";
import { PageHeader } from "@/components/PageHeader";
import { LocalRecordRecoveryPanel } from "@/features/settings/LocalRecordRecoveryPanel";
import { IncompatibleStoredRecordError } from "@/features/settings/recordDiagnostics";
import { getCurrentConnectionState } from "@/features/offline/OfflineStatusIndicator";
import { prepareCompleteBackup } from "@/features/settings/completeBackupPreparation";
import { prepareCompleteRestore, type PreparedCompleteRestore } from "@/features/settings/completeBackupRestorePreparation";
import { prepareStandardProgressExport } from "@/features/settings/standardProgressPreparation";
import { useI18n } from "@/features/i18n/I18nProvider";
import { QuestionPackPoolSettings } from "@/features/question-packs/QuestionPackPoolSettings";
import {
  completeBackupSetLimits
} from "@/features/settings/completeBackupSet";
import {
  type CompleteBackupSummary,
  type PreparedCompleteBackup
} from "@/features/settings/completeBackupStorage";
import {
  clearAllSavedAppData,
  createAllSavedAppDataPreview,
  type ClearAllSavedAppDataPreview
} from "@/features/settings/localDataClear";
import { reviewedProgressCount, type ReviewedLocalData } from "@/features/settings/localDataRecordInventory";
import { prepareLocalDataInventory } from "@/features/settings/localDataInventoryPreparation";
import { publishLocalDataInvalidation, subscribeToLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import {
  completeBackupLimits,
  localPreferenceKeys,
  preferenceLabelByStorageKey,
  type CompleteBackupOptionalScope
} from "@/features/settings/localDataInventory";
import {
  createLocalProgressImportSummary,
  localProgressImportLimits,
  replaceLocalProgressWithImport,
  validateLocalProgressImportPayload,
  type LocalProgressExport,
  type LocalProgressImportSummary
} from "@/features/settings/localProgressExport";
import {
  clearPersonalData,
  type PersonalDataClearPreview,
  type ReviewedPersonalData
} from "@/features/settings/personalDataClear";
import { loadUserDrillSettings, resetLocalData } from "@/features/settings/settingsPersistence";
import {
  queryStoragePersistence,
  requestStoragePersistence,
  type StoragePersistenceStatus
} from "@/features/settings/storagePersistence";
import { ThemePreferenceSelect } from "@/features/theme/ThemePreferenceSelect";
import type { DrillSettings } from "@/lib/domain";
import { AppStorageConflictError, progressStoreNames, type AppStorage } from "@/lib/storage/appStorageTypes";
import { createIndexedDbAppStorage } from "@/lib/storage/indexedDbAppStorage";

type SettingsStatus = "error" | "loading" | "ready" | "reset" | "resetting";
type ExportStatus = "error" | "exported" | "exporting" | "idle";
type ImportStatus = "checking" | "error" | "idle" | "imported" | "importing" | "invalid" | "ready";
type CompleteExportStatus = "downloaded" | "error" | "idle" | "prepared" | "preparing";
type CompleteRestoreStatus = "checking" | "error" | "idle" | "invalid" | "partial" | "ready" | "restored" | "restoring";
type PersistenceUiStatus = "checking" | "requesting" | StoragePersistenceStatus;
type PersonalClearStatus = "cleared" | "clearing" | "error" | "loading" | "partial" | "ready";
type AllClearStatus = "cleared" | "clearing" | "error" | "loading" | "partial_invalidation" | "partial_preferences" | "ready";
type ConnectionState = ReturnType<typeof getCurrentConnectionState>;

const settingsPanelClass =
  "min-w-0 border border-ink/15 border-t-2 border-t-coral bg-white p-5 sm:p-6";
const settingsDetailsClass = `${settingsPanelClass} group grid gap-4`;
const settingsSummaryClass =
  "-m-2 flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 p-2 transition-colors marker:content-none hover:bg-paper/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal";
const uiSectionTitleClass = "text-lg font-semibold text-ink";
const confirmationLabelClass =
  "flex min-h-11 items-start gap-3 rounded-md border border-ink/15 px-3 py-2 text-sm font-medium leading-6 text-ink has-[:checked]:border-coral has-[:checked]:bg-coral/10";
const fileInputClass =
  "block min-h-11 w-full text-sm text-ink file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-white file:px-3 file:text-sm file:font-semibold file:text-ink";
const confirmationButtonClass =
  "inline-flex min-h-11 w-fit items-center justify-center rounded-md border border-coral bg-ink px-4 text-sm font-semibold text-paper enabled:hover:bg-teal disabled:cursor-not-allowed disabled:border-ink/30 disabled:bg-paper disabled:text-ink/70";

export function LocalSettingsView({
  storageFactory = createIndexedDbAppStorage
}: {
  storageFactory?: () => AppStorage;
} = {}) {
  const { formatNumber, t } = useI18n();
  const [allClearConfirmed, setAllClearConfirmed] = useState(false);
  const [allClearFailedPreferences, setAllClearFailedPreferences] = useState<string[]>([]);
  const [allClearPreview, setAllClearPreview] = useState<ClearAllSavedAppDataPreview>();
  const [allClearStatus, setAllClearStatus] = useState<AllClearStatus>("loading");
  const [completeExportConfirmed, setCompleteExportConfirmed] = useState(false);
  const [completeExportStatus, setCompleteExportStatus] = useState<CompleteExportStatus>("idle");
  const [completeRestoreConfirmed, setCompleteRestoreConfirmed] = useState(false);
  const [completeRestoreErrors, setCompleteRestoreErrors] = useState<string[]>([]);
  const [completeRestoreStatus, setCompleteRestoreStatus] = useState<CompleteRestoreStatus>("idle");
  const [connectionState, setConnectionState] = useState<ConnectionState>("online");
  const [exportStatus, setExportStatus] = useState<ExportStatus>("idle");
  const [exportError, setExportError] = useState<string>();
  const [exportNeedsRecovery, setExportNeedsRecovery] = useState(false);
  const [importConfirmed, setImportConfirmed] = useState(false);
  const [includeBackupPacks, setIncludeBackupPacks] = useState(false);
  const [includeBackupPreferences, setIncludeBackupPreferences] = useState(false);
  const [includeBackupPrivateText, setIncludeBackupPrivateText] = useState(false);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importSummary, setImportSummary] = useState<LocalProgressImportSummary | undefined>();
  const [importStatus, setImportStatus] = useState<ImportStatus>("idle");
  const [pendingImport, setPendingImport] = useState<{
    data: LocalProgressExport;
    reviewed: ReviewedLocalData;
    current: number;
    incoming: number;
  }>();
  const [pendingCompleteRestore, setPendingCompleteRestore] = useState<PreparedCompleteRestore>();
  const [personalClearConfirmed, setPersonalClearConfirmed] = useState(false);
  const [personalClearPreview, setPersonalClearPreview] = useState<ReviewedPersonalData>();
  const [changedReview, setChangedReview] = useState<"personal" | "reset" | "all">();
  const [personalClearStatus, setPersonalClearStatus] = useState<PersonalClearStatus>("loading");
  const [persistenceStatus, setPersistenceStatus] = useState<PersistenceUiStatus>("checking");
  const [preferenceRestoreFailures, setPreferenceRestoreFailures] = useState<string[]>([]);
  const [preparedCompleteBackup, setPreparedCompleteBackup] = useState<PreparedCompleteBackup>();
  const [downloadedBackupParts, setDownloadedBackupParts] = useState<number[]>([]);
  const [completeExportError, setCompleteExportError] = useState<string>();
  const [questionPackPoolOpened, setQuestionPackPoolOpened] = useState(false);
  const [questionPackPoolRevision, setQuestionPackPoolRevision] = useState(0);
  const [savedSettings, setSavedSettings] = useState<DrillSettings | undefined>();
  const [resetConfirmed, setResetConfirmed] = useState(false);
  const [status, setStatus] = useState<SettingsStatus>("loading");
  const importRequest = useRef(0);
  const importAbort = useRef<AbortController>();
  const restoreRequest = useRef(0);
  const restoreAbort = useRef<AbortController>();
  const exportRequest = useRef(0);
  const exportAbort = useRef<AbortController>();
  const preparationRequest = useRef(0);
  const preparationAbort = useRef<AbortController>();
  const [inventoryRevision, setInventoryRevision] = useState(0);
  const [localDataOpened, setLocalDataOpened] = useState(false);
  const [resetOpened, setResetOpened] = useState(false);
  const inventoryOpened = localDataOpened || resetOpened;

  useEffect(() => {
    const unsubscribe = subscribeToLocalDataInvalidation(() => {
      exportRequest.current += 1;
      exportAbort.current?.abort();
      setExportStatus("idle");
      preparationRequest.current += 1;
      preparationAbort.current?.abort();
      setPreparedCompleteBackup(undefined);
      setCompleteExportConfirmed(false);
      setCompleteExportStatus("idle");
    });
    return () => {
      unsubscribe();
      importRequest.current += 1;
      importAbort.current?.abort();
      restoreRequest.current += 1;
      restoreAbort.current?.abort();
      exportRequest.current += 1;
      exportAbort.current?.abort();
      preparationRequest.current += 1;
      preparationAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    const openSettingsDisclosure = () => {
      if (window.location.hash === "#record-recovery") {
        const recovery = document.getElementById("record-recovery");
        if (recovery instanceof HTMLDetailsElement) {
          recovery.open = true;
          const localData = recovery.parentElement?.closest("details");
          if (localData instanceof HTMLDetailsElement) localData.open = true;
          setLocalDataOpened(true);
        }
        return;
      }
      if (window.location.hash !== "#question-pool-settings") return;

      const disclosure = document.getElementById("question-pool-settings");
      if (disclosure instanceof HTMLDetailsElement) disclosure.open = true;
      setQuestionPackPoolOpened(true);
    };

    openSettingsDisclosure();
    window.addEventListener("hashchange", openSettingsDisclosure);

    return () => window.removeEventListener("hashchange", openSettingsDisclosure);
  }, []);

  useEffect(() => {
    const updateConnectionState = () => setConnectionState(getCurrentConnectionState());

    updateConnectionState();
    window.addEventListener("online", updateConnectionState);
    window.addEventListener("offline", updateConnectionState);

    return () => {
      window.removeEventListener("online", updateConnectionState);
      window.removeEventListener("offline", updateConnectionState);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    void queryStoragePersistence().then((nextStatus) => {
      if (!cancelled) setPersistenceStatus(nextStatus);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    try {
      const storage = storageFactory();

      void loadUserDrillSettings(storage)
        .then((settings) => {
          if (cancelled) {
            return;
          }

          setSavedSettings(settings);
          setStatus("ready");
        })
        .catch(() => {
          if (!cancelled) {
            setStatus("error");
          }
        })
        .finally(() => storage.close());
    } catch {
      void Promise.resolve().then(() => {
        if (!cancelled) {
          setStatus("error");
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [storageFactory]);

  useEffect(() => {
    if (!inventoryOpened) return;
    let cancelled = false;
    const controller = new AbortController();
    void prepareLocalDataInventory(storageFactory, controller.signal)
      .then((inventory) => {
        if (cancelled) return;
        setAllClearPreview(createAllSavedAppDataPreview(inventory));
        setAllClearStatus("ready");
        setPersonalClearPreview(inventory.personal);
        setPersonalClearStatus("ready");
      }).catch(() => {
        if (!cancelled) { setAllClearStatus("error"); setPersonalClearStatus("error"); }
      });
    return () => { cancelled = true; controller.abort(); };
  }, [storageFactory, inventoryRevision, inventoryOpened]);

  function toggleInventoryDisclosure(section: "local" | "reset", opened: boolean) {
    if (opened && !inventoryOpened) {
      setChangedReview(undefined);
      setResetConfirmed(false);
      setAllClearConfirmed(false);
      setPersonalClearConfirmed(false);
      setAllClearPreview(undefined);
      setPersonalClearPreview(undefined);
      setAllClearStatus("loading");
      setPersonalClearStatus("loading");
    }
    if (section === "local") setLocalDataOpened(opened);
    else setResetOpened(opened);
  }

  function refreshInventory(changed?: "personal" | "reset" | "all") {
    setChangedReview(changed);
    setResetConfirmed(false);
    setAllClearConfirmed(false);
    setPersonalClearConfirmed(false);
    setAllClearStatus("loading");
    setPersonalClearStatus("loading");
    setAllClearPreview(undefined);
    setPersonalClearPreview(undefined);
    preparationRequest.current += 1;
    preparationAbort.current?.abort();
    setPreparedCompleteBackup(undefined);
    setCompleteExportConfirmed(false);
    setCompleteExportStatus("idle");
    setCompleteExportError(undefined);
    setInventoryRevision((current) => current + 1);
  }

  async function handleReset() {
    if (!resetConfirmed || allClearPreview === undefined) return;
    setStatus("resetting");
    let storage: AppStorage | undefined;

    try {
      storage = storageFactory();
      await resetLocalData(storage, allClearPreview);
      setSavedSettings(undefined);
      setStatus("reset");
      refreshInventory();
    } catch (error) {
      if (error instanceof AppStorageConflictError) {
        setStatus("ready");
        refreshInventory("reset");
      } else setStatus("error");
    } finally {
      storage?.close();
    }
  }

  async function handleExport() {
    exportAbort.current?.abort();
    const controller = new AbortController();
    exportAbort.current = controller;
    const request = ++exportRequest.current;
    setExportStatus("exporting");
    setExportError(undefined);
    setExportNeedsRecovery(false);

    try {
      const exported = await prepareStandardProgressExport(storageFactory, controller.signal);
      if (request !== exportRequest.current) return;
      downloadBlob(exported.blob, exported.fileName);
      setExportStatus("exported");
    } catch (error) {
      if (request !== exportRequest.current) return;
      setExportStatus("error");
      setExportNeedsRecovery(error instanceof IncompatibleStoredRecordError);
      setExportError(error instanceof IncompatibleStoredRecordError
        ? "Some saved records are incompatible with backups. Review the affected records below."
        : error instanceof Error ? error.message : undefined);
    }
  }

  async function handleProtectLocalData() {
    setPersistenceStatus("requesting");
    setPersistenceStatus(await requestStoragePersistence());
  }

  function selectedCompleteBackupScopes(): CompleteBackupOptionalScope[] {
    return [
      ...(includeBackupPrivateText ? ["private_text" as const] : []),
      ...(includeBackupPacks ? ["packs" as const] : []),
      ...(includeBackupPreferences ? ["preferences" as const] : [])
    ];
  }

  function updateCompleteBackupScope(update: () => void): void {
    cancelCompleteBackupPreparation();
    update();
  }

  function cancelCompleteBackupPreparation(): void {
    preparationRequest.current += 1;
    preparationAbort.current?.abort();
    setCompleteExportConfirmed(false);
    setCompleteExportStatus("idle");
    setCompleteExportError(undefined);
    setPreparedCompleteBackup(undefined);
  }

  async function handlePrepareCompleteBackup() {
    preparationAbort.current?.abort();
    const controller = new AbortController();
    preparationAbort.current = controller;
    const request = ++preparationRequest.current;
    setCompleteExportConfirmed(false);
    setCompleteExportStatus("preparing");
    setCompleteExportError(undefined);
    setDownloadedBackupParts([]);
    setPreparedCompleteBackup(undefined);
    try {
      const backup = await prepareCompleteBackup(storageFactory, selectedCompleteBackupScopes(), controller.signal);
      if (request !== preparationRequest.current) return;
      setPreparedCompleteBackup(backup);
      setCompleteExportStatus("prepared");
    } catch (error) {
      if (request === preparationRequest.current) {
        setCompleteExportStatus("error");
        setCompleteExportError(error instanceof Error ? error.message : undefined);
      }
    }
  }

  function handleDownloadCompleteBackup(index: number) {
    if (preparedCompleteBackup === undefined || !completeExportConfirmed) return;

    const file = preparedCompleteBackup.files[index];
    if (file === undefined) return;
    try { downloadBlob(file.blob, file.fileName); }
    catch {
      setCompleteExportStatus("error");
      return;
    }
    const downloaded = [...new Set([...downloadedBackupParts, index])];
    setDownloadedBackupParts(downloaded);
    if (downloaded.length === preparedCompleteBackup.files.length) setCompleteExportStatus("downloaded");
  }

  async function handleCompleteBackupFile(event: ChangeEvent<HTMLInputElement>) {
    if (completeRestoreStatus === "restoring") return;
    restoreAbort.current?.abort();
    const request = ++restoreRequest.current;
    const files = Array.from(event.currentTarget.files ?? []);
    // A stale preview requires selecting the same file again.
    event.currentTarget.value = "";

    setCompleteRestoreConfirmed(false);
    setCompleteRestoreErrors([]);
    setPendingCompleteRestore(undefined);
    setPreferenceRestoreFailures([]);
    setCompleteRestoreStatus("idle");

    if (files.length === 0) {
      setCompleteRestoreStatus("idle");
      return;
    }
    if (files.some((file) => file.size > completeBackupLimits.maxFileBytes) ||
      files.length > completeBackupSetLimits.maxParts ||
      files.reduce((bytes, file) => bytes + file.size, 0) > completeBackupSetLimits.maxBytes) {
      setCompleteRestoreErrors(["Select at most 64 backup files, no larger than 40 MiB each or 128 MiB together."]);
      setCompleteRestoreStatus("invalid");
      return;
    }

    try {
      const controller = new AbortController();
      restoreAbort.current = controller;
      setCompleteRestoreStatus("checking");
      const validation = await prepareCompleteRestore(files, storageFactory, controller.signal);
      if (request !== restoreRequest.current) return;

      if (validation.status === "invalid") {
        setCompleteRestoreErrors(validation.errors);
        setCompleteRestoreStatus("invalid");
        return;
      }

      setPendingCompleteRestore(validation.prepared);
      setCompleteRestoreStatus("ready");
    } catch (error) {
      if (request !== restoreRequest.current) return;
      setCompleteRestoreErrors([error instanceof Error ? error.message : "Complete backup must contain valid JSON."]);
      setCompleteRestoreStatus("invalid");
    }
  }

  useEffect(() => {
    if (!pendingCompleteRestore || completeRestoreStatus !== "ready") return;
    const recheckPreferences = () => {
      if (!pendingCompleteRestore.preferencesChanged()) return;
      pendingCompleteRestore.dispose();
      setPendingCompleteRestore(undefined);
      setCompleteRestoreConfirmed(false);
      setCompleteRestoreErrors(["Saved data changed. Select the backup again to review the new counts."]);
      setCompleteRestoreStatus("invalid");
    };
    window.addEventListener("storage", recheckPreferences);
    return () => window.removeEventListener("storage", recheckPreferences);
  }, [pendingCompleteRestore, completeRestoreStatus]);

  function cancelRestore() {
    restoreAbort.current?.abort();
    setPendingCompleteRestore(undefined);
    setCompleteRestoreConfirmed(false);
    setCompleteRestoreStatus("idle");
  }

  async function handleCompleteRestore() {
    if (pendingCompleteRestore === undefined || !completeRestoreConfirmed) return;

    setCompleteRestoreStatus("restoring");
    setPreferenceRestoreFailures([]);
    try {
      const result = await pendingCompleteRestore.restore();
      setSavedSettings(result.savedSettings);
      setPendingCompleteRestore(undefined);
      setCompleteRestoreConfirmed(false);
      setPreferenceRestoreFailures(result.preferenceResult.failedKeys);
      setCompleteRestoreStatus(result.preferenceResult.status === "partial" ? "partial" : "restored");
      refreshInventory();

      if (
        result.preferences !== undefined ||
        result.selectedScopes.includes("packs")
      ) {
        setQuestionPackPoolRevision((current) => current + 1);
      }
      if (result.preferences !== undefined) {
        for (const key of localPreferenceKeys) {
          if (!result.preferenceResult.failedKeys.includes(key)) {
            window.dispatchEvent(new StorageEvent("storage", {
              key,
              newValue: result.preferences[key]
            }));
          }
        }
      }
    } catch (error) {
      if (error instanceof AppStorageConflictError) {
        pendingCompleteRestore.dispose();
        setPendingCompleteRestore(undefined);
        setCompleteRestoreConfirmed(false);
        setCompleteRestoreErrors(["Saved data changed. Select the backup again to review the new counts."]);
        setCompleteRestoreStatus("invalid");
      } else setCompleteRestoreStatus("error");
    }
  }

  async function handlePersonalDataClear() {
    if (!personalClearConfirmed || personalClearPreview === undefined) return;

    setPersonalClearStatus("clearing");
    let storage: AppStorage | undefined;

    try {
      storage = storageFactory();
      const cleared = await clearPersonalData(storage, personalClearPreview);
      const delivery = publishLocalDataInvalidation("personal_data_cleared");
      setResetConfirmed(false);
      setAllClearConfirmed(false);
      setPersonalClearConfirmed(false);
      setPersonalClearPreview(undefined);
      setPersonalClearStatus(delivery === "unavailable" ? "partial" : "cleared");
      setAllClearPreview((current) => current === undefined ? current : {
        ...current,
        indexedDbRecords: Math.max(
          0,
          current.indexedDbRecords - cleared.fitStories - cleared.fullCaseDrafts - cleared.preparationProfiles
        ),
        personalItems: 0
      });
    } catch (error) {
      if (error instanceof AppStorageConflictError) {
        refreshInventory("personal");
      } else setPersonalClearStatus("error");
    } finally {
      storage?.close();
    }
  }

  async function handleAllDataClear() {
    if (!allClearConfirmed || allClearPreview === undefined) return;

    setAllClearFailedPreferences([]);
    setAllClearStatus("clearing");
    let storage: AppStorage | undefined;

    try {
      storage = storageFactory();
      const result = await clearAllSavedAppData(storage, { reviewed: allClearPreview });
      setResetConfirmed(false);
      setAllClearConfirmed(false);
      setAllClearFailedPreferences(result.preferences.failedKeys);
      setAllClearPreview(undefined);
      setPersonalClearConfirmed(false);
      setPersonalClearPreview(undefined);
      setPersonalClearStatus("ready");
      setPreparedCompleteBackup(undefined);
      setQuestionPackPoolRevision((current) => current + 1);
      setSavedSettings(undefined);
      setAllClearStatus(
        result.status === "complete"
          ? "cleared"
          : result.preferences.status === "partial"
            ? "partial_preferences"
            : "partial_invalidation"
      );
    } catch (error) {
      if (error instanceof AppStorageConflictError) refreshInventory("all");
      else setAllClearStatus("error");
    } finally {
      storage?.close();
    }
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    if (importStatus === "importing") return;
    importAbort.current?.abort();
    const request = ++importRequest.current;
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";

    setImportConfirmed(false);
    setImportErrors([]);
    setImportSummary(undefined);
    setPendingImport(undefined);
    setImportStatus("idle");

    if (file === undefined) {
      setImportStatus("idle");
      return;
    }

    if (file.size > localProgressImportLimits.maxFileBytes) {
      setImportErrors([`Import file must be ${localProgressImportLimits.maxFileBytes} bytes or smaller.`]);
      setImportStatus("invalid");
      return;
    }

    setImportStatus("checking");
    try {
      const text = await file.text();
      if (request !== importRequest.current) return;
      const parsed: unknown = JSON.parse(text);
      const validation = validateLocalProgressImportPayload(parsed, { sourceBytes: file.size });

      if (validation.status === "invalid") {
        setImportErrors(validation.errors);
        setImportStatus("invalid");
        return;
      }

      const controller = new AbortController();
      importAbort.current = controller;
      const data = validation.exportData;
      try {
        const inventory = await prepareLocalDataInventory(storageFactory, controller.signal);
        if (request !== importRequest.current) return;
        setPendingImport({
          data,
          reviewed: { generation: inventory.generation, revision: inventory.revision },
          current: reviewedProgressCount(inventory, data.privacyScope === "complete"),
          incoming: progressStoreNames.reduce((total, name) => total + data.stores[name].length, 0)
        });
        setImportStatus("ready");
      } catch {
        if (request !== importRequest.current) return;
        setImportErrors(["Local settings are unavailable."]);
        setImportStatus("invalid");
      }
    } catch {
      if (request !== importRequest.current) return;
      setImportErrors(["Import file must contain valid JSON."]);
      setImportStatus("invalid");
    }
  }

  async function handleImport() {
    if (pendingImport === undefined || !importConfirmed) {
      return;
    }

    setImportStatus("importing");

    let storage: AppStorage | undefined;

    try {
      storage = storageFactory();
      await replaceLocalProgressWithImport(storage, pendingImport.data, pendingImport.reviewed);
      setImportConfirmed(false);
      setImportSummary(createLocalProgressImportSummary(pendingImport.data));
      setPendingImport(undefined);
      setSavedSettings(pendingImport.data.stores.user_settings[0]?.settings);
      setStatus("ready");
      setImportStatus("imported");
      refreshInventory();
    } catch (error) {
      setImportConfirmed(false);
      if (error instanceof AppStorageConflictError) {
        setPendingImport(undefined);
        setImportErrors(["Saved data changed. Select the backup again to review the new counts."]);
        setImportStatus("invalid");
        refreshInventory();
      } else setImportStatus("error");
    } finally {
      storage?.close();
    }
  }

  const preparedBackupSummary = preparedCompleteBackup?.summary;
  const restoreBackupSummary = pendingCompleteRestore?.summary;
  const allClearHasData = allClearPreview !== undefined && (
    allClearPreview.indexedDbRecords > 0 ||
    allClearPreview.preferenceCount > 0 ||
    !allClearPreview.preferencesAvailable
  );
  const clearing = status === "resetting" || personalClearStatus === "clearing" || allClearStatus === "clearing";
  const reviewNotice = changedReview && allClearStatus === "ready" ? (
    <LocalSaveNotice label={t(changedReview === "reset" ? "Practice Reset" : "Clear All Saved App Data")} tone="error"
      detail={t("Saved data changed. Review the updated counts and confirm again.")} />
  ) : null;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        description={t("Review saved defaults and manage data stored in this browser. Drill setup changes affect one launch unless you explicitly save them as defaults.")}
        eyebrow={t("System")}
        title={t("Local App Settings")}
      />

      <section className={`${settingsPanelClass} grid gap-4`} data-testid="settings-appearance">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-coral">{t("Preferences")}</p>
          <h2 className="mt-2 text-xl font-semibold text-ink">{t("Appearance")}</h2>
        </div>
        <ThemePreferenceSelect />
      </section>

      <section className={`${settingsPanelClass} grid gap-4`} data-testid="settings-preferences">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-coral">{t("Drill defaults")}</p>
            <h2 className="mt-2 text-xl font-semibold text-ink">{t("Saved Drill Defaults")}</h2>
          </div>
          <Link
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-ink/15 bg-white px-4 text-sm font-semibold text-ink transition hover:border-teal hover:text-teal"
            href="/drills"
          >
            {t("Open Drill Setup")}
          </Link>
        </div>

        {savedSettings === undefined ? (
          <LocalSaveNotice
            detail={
              status === "loading"
                ? t("Loading saved drill defaults...")
                : t("Built-in defaults initialize Drill Selection. Setup changes affect one launch unless you choose Save as my defaults.")
            }
            label={t("Drill defaults")}
            tone="neutral"
          />
        ) : (
          <div className="grid gap-3">
            <LocalSaveNotice
              detail={t("These saved defaults initialize Drill Selection. Changing a drill affects only that launch until you choose Save as my defaults.")}
              label={t("Drill defaults")}
            />
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SettingsStat label={t("Questions")} value={formatNumber(savedSettings.questionCount)} />
              <SettingsStat label={t("Difficulty")} value={t(savedSettings.difficulty)} />
              <SettingsStat label={t("Timing")} value={t(savedSettings.timeMode.replace("_", " "))} />
              <SettingsStat label={t("Feedback")} value={t(savedSettings.feedbackMode.replaceAll("_", " "))} />
            </dl>
          </div>
        )}

        <StatusMessage status={status} />
        <LocalSaveNotice
          detail={t(
            "Menus, controls, and guidance use the selected language. Bundled practice questions, case materials, and imported packs may remain in their source language."
          )}
          label={t("Language coverage")}
          tone="neutral"
        />
      </section>

      <details className={settingsDetailsClass} data-testid="settings-local-data" onToggle={(event) => toggleInventoryDisclosure("local", event.currentTarget.open)}>
        <summary className={settingsSummaryClass}>
          <span>
            <span className="block text-sm font-semibold uppercase tracking-wide text-coral">{t("Local Data")}</span>
            <span className="mt-1 block text-lg font-semibold text-ink">{t("Export or replace local progress")}</span>
          </span>
          <span aria-hidden="true" className="text-2xl leading-none text-teal transition motion-reduce:transition-none group-open:rotate-45">
            +
          </span>
        </summary>
        <div className="grid gap-6 border-t border-ink/10 pt-4">
          <p className="text-sm leading-6 text-ink/65">
            {t("No progress is sent to a server. Clearing browser storage or using reset removes local practice history.")}
          </p>
          <Link className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-teal underline underline-offset-4" href="/privacy/">
            {t("Privacy and analytics (English)")}
          </Link>
          <section aria-labelledby="storage-durability-heading" className="grid gap-3 border-t border-ink/10 pt-5">
            <div>
              <h3 className={uiSectionTitleClass} id="storage-durability-heading">{t("Storage durability")}</h3>
              <p className="mt-1 text-sm leading-6 text-ink/65">
                {t("Persistence reduces eviction risk but cannot protect against clearing site data, another person using this browser profile, device access, or data loss.")}
              </p>
            </div>
            <PersistenceStatusMessage status={persistenceStatus} />
            {persistenceStatus === "best_effort" || persistenceStatus === "error" ? (
              <button
                className="inline-flex min-h-11 w-fit items-center justify-center rounded-md bg-teal px-4 text-sm font-semibold text-white transition hover:bg-ink disabled:cursor-not-allowed disabled:bg-ink/30"
                onClick={() => void handleProtectLocalData()}
                type="button"
              >
                {t("Protect Local Data")}
              </button>
            ) : null}
          </section>

          <section aria-labelledby="standard-progress-export-heading" className="grid gap-3 border-t border-ink/10 pt-5">
            <div>
              <h3 className={uiSectionTitleClass} id="standard-progress-export-heading">{t("Standard Progress Export")}</h3>
              <p className="mt-1 text-sm leading-6 text-ink/65">
                {t("Exports practice progress only. Private stories, preparation profiles, full-case drafts, notes, preferences, and installed packs are excluded.")}
              </p>
            </div>
            <button
              className="inline-flex min-h-11 w-fit items-center justify-center rounded-md bg-teal px-4 text-sm font-semibold text-white transition hover:bg-ink disabled:cursor-not-allowed disabled:bg-ink/30"
              disabled={exportStatus === "exporting"}
              onClick={() => void handleExport()}
              type="button"
            >
              {t(exportStatus === "exporting" ? "Exporting..." : "Export Local Progress")}
            </button>
            <ExportStatusMessage status={exportStatus} />
            {exportError === undefined ? null : <p role="alert">{t(exportError)}</p>}
            {exportNeedsRecovery ? <a className="inline-flex min-h-11 items-center font-semibold text-teal underline" href="#record-recovery" onClick={() => {
              const panel = document.getElementById("record-recovery");
              if (panel instanceof HTMLDetailsElement) panel.open = true;
            }}>{t("Review incompatible records")}</a> : null}
          </section>

          <LocalRecordRecoveryPanel storageFactory={storageFactory} onRecovered={refreshInventory} />

          <section aria-labelledby="complete-backup-heading" className="grid gap-4 border-t border-ink/10 pt-5">
            <div>
              <h3 className={uiSectionTitleClass} id="complete-backup-heading">{t("Complete Backup")}</h3>
              <p className="mt-1 text-sm leading-6 text-ink/65">
                {t("Choose optional scopes, prepare a local preview, then confirm the cleartext download.")}
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <BackupScopeCheckbox
                checked={includeBackupPrivateText}
                label="Include private stories, preparation profile, full-case drafts, and notes"
                onChange={(checked) => updateCompleteBackupScope(() => setIncludeBackupPrivateText(checked))}
              />
              <BackupScopeCheckbox
                checked={includeBackupPacks}
                label="Include installed content packs"
                onChange={(checked) => updateCompleteBackupScope(() => setIncludeBackupPacks(checked))}
              />
              <BackupScopeCheckbox
                checked={includeBackupPreferences}
                label="Include locale, theme, timing, and question-pool preferences"
                onChange={(checked) => updateCompleteBackupScope(() => setIncludeBackupPreferences(checked))}
              />
            </div>
            <button
              className="inline-flex min-h-11 w-fit items-center justify-center rounded-md border border-teal px-4 text-sm font-semibold text-teal transition hover:bg-teal hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              disabled={completeExportStatus === "preparing"}
              onClick={() => void handlePrepareCompleteBackup()}
              type="button"
            >
              {t(completeExportStatus === "preparing" ? "Preparing backup..." : "Prepare Complete Backup")}
            </button>
            {completeExportStatus === "preparing" ? <button
              className="min-h-11 w-fit rounded-md border border-ink/30 px-4 text-sm font-semibold text-ink"
              onClick={cancelCompleteBackupPreparation}
              type="button"
            >{t("Cancel")}</button> : null}
            {preparedBackupSummary === undefined ? null : (
              <div className="grid gap-4 border-s-2 border-teal bg-teal/5 px-3 py-3" data-testid="complete-backup-export-preview">
                <h4 className="text-sm font-semibold text-ink">{t("Complete backup preview")}</h4>
                <BackupSummary summary={preparedBackupSummary} />
                <p className="text-sm leading-6 text-ink/75">
                  {t("This JSON backup is cleartext. Anyone with the file can read the selected data.")}
                </p>
                <label className={confirmationLabelClass}>
                  <input
                    checked={completeExportConfirmed}
                    className="h-4 w-4 shrink-0 accent-coral"
                    onChange={(event) => setCompleteExportConfirmed(event.currentTarget.checked)}
                    type="checkbox"
                  />
                  {t("I understand this download contains the selected cleartext data.")}
                </label>
                {preparedCompleteBackup!.files.length > 1 ? <p className="text-sm leading-6 text-ink/75">{t("Download every numbered part. Select all parts together when restoring this backup.")}</p> : null}
                {preparedCompleteBackup!.files.map((_, index) => <button
                  key={index}
                  className="inline-flex min-h-11 w-fit items-center justify-center rounded-md bg-ink px-4 text-sm font-semibold text-white transition hover:bg-teal disabled:cursor-not-allowed disabled:bg-ink/30"
                  disabled={!completeExportConfirmed}
                  onClick={() => handleDownloadCompleteBackup(index)}
                  type="button"
                >
                  {preparedCompleteBackup!.files.length === 1 ? t("Download Complete Backup") : t("Download Part {part} of {count}", { part: index + 1, count: preparedCompleteBackup!.files.length })}
                  {downloadedBackupParts.includes(index) ? ` — ${t("Downloaded")}` : ""}
                </button>)}
              </div>
            )}
            <CompleteExportStatusMessage error={completeExportError} status={completeExportStatus} />
            {completeExportStatus === "error" && completeExportError === "Saved data is incompatible with backups. Review individual records in recovery." ? <a
              className="inline-flex min-h-11 items-center font-semibold text-teal underline"
              href="#record-recovery"
              onClick={() => {
                const panel = document.getElementById("record-recovery");
                if (panel instanceof HTMLDetailsElement) panel.open = true;
              }}
            >{t("Review incompatible records")}</a> : null}
            <p className="text-sm leading-6 text-ink/65">{t("Large backups use numbered files. A complete set supports up to 64 files and 128 MiB.")}</p>
          </section>

          <section aria-labelledby="restore-complete-backup-heading" className="grid gap-4 border-t border-ink/10 pt-5">
            <div>
              <h3 className={uiSectionTitleClass} id="restore-complete-backup-heading">{t("Restore Complete Backup")}</h3>
              <p className="mt-1 text-sm leading-6 text-ink/65">
                {t("This backup will replace selected sections. Sections not included in the file stay unchanged.")}
              </p>
              <p className="mt-1 text-sm leading-6 text-ink/65">
                {t("Repository review claims in backups are not verified. Restored packs are unreviewed; install them from the catalog to verify their review status.")}
              </p>
            </div>
            <label className="grid gap-2 text-sm font-semibold text-ink/75">
              {t("Choose a complete backup file")}
              <input
                accept="application/json,.json"
                className={fileInputClass}
                disabled={completeRestoreStatus === "restoring"}
                multiple
                onChange={(event) => void handleCompleteBackupFile(event)}
                type="file"
              />
            </label>
            <p className="text-sm leading-6 text-ink/65">{t("For a numbered backup, select every part together. Nothing is replaced until the entire set is valid.")}</p>
            {restoreBackupSummary === undefined ? null : (
              <div className="grid gap-4 border-s-2 border-coral bg-coral/5 px-3 py-3" data-testid="complete-backup-restore-preview">
                <LocalSaveNotice
                  detail={t("Complete backup file is valid. Review its scopes and confirm replacement.")}
                  label={t("Compatible app and schema")}
                  tone="neutral"
                />
                <BackupSummary summary={restoreBackupSummary} current={restoreBackupSummary.current} />
                {restoreBackupSummary.preferencesUnavailable ? (
                  <p role="alert" className="text-sm leading-6 text-ink">
                    {t("Preferences cannot be read and will stay unchanged. Check your question pool after restoring.")}
                  </p>
                ) : restoreBackupSummary.poolUnavailable ? (
                  <p role="alert" className="text-sm leading-6 text-ink">
                    {t(restoreBackupSummary.preferencesIncluded
                      ? "Some selected packs are missing. Your current question pool preference will be kept."
                      : "This will remove selected packs. Choose other packs or built-in content.")}{" "}
                    <a className="font-semibold text-teal underline" href="#question-pool-settings">{t("Question Pool Settings")}</a>
                  </p>
                ) : null}
                <OtherTabsWarning />
                <label className={confirmationLabelClass}>
                  <input
                    checked={completeRestoreConfirmed}
                    className="h-4 w-4 shrink-0 accent-coral"
                    onChange={(event) => setCompleteRestoreConfirmed(event.currentTarget.checked)}
                    type="checkbox"
                  />
                  {t("I understand the selected sections will be replaced on this device.")}
                </label>
                <button
                  className={confirmationButtonClass}
                  disabled={!completeRestoreConfirmed || completeRestoreStatus === "restoring"}
                  onClick={() => void handleCompleteRestore()}
                  type="button"
                >
                  {t(completeRestoreStatus === "restoring" ? "Restoring backup..." : "Restore Selected Sections")}
                </button>
                <button className="min-h-11 w-fit px-4 text-sm font-semibold text-teal underline"
                  disabled={completeRestoreStatus === "restoring"} onClick={cancelRestore} type="button">
                  {t("Cancel")}
                </button>
              </div>
            )}
            <CompleteRestoreStatusMessage
              errors={completeRestoreErrors}
              failedPreferenceKeys={preferenceRestoreFailures}
              status={completeRestoreStatus}
            />
          </section>

          <section aria-labelledby="import-progress-heading" className="grid gap-3 border-t border-ink/10 pt-5">
            <p className="text-sm leading-6 text-ink/65">{t("If Standard Progress Export exceeds its limits, use Complete Backup to export the full history in numbered files.")}</p>
            <label className="grid gap-2 text-sm font-semibold text-ink/75">
              <span className={uiSectionTitleClass} id="import-progress-heading">{t("Import Local Progress")}</span>
              <input
                accept="application/json,.json"
                className={fileInputClass}
                disabled={importStatus === "importing"}
                onChange={(event) => void handleImportFile(event)}
                type="file"
              />
            </label>
            {pendingImport ? (
              <>
                <dl><SettingsStat label={t("Progress records")} value={t("On device {current} · In backup {incoming}", {
                  current: formatNumber(pendingImport.current), incoming: formatNumber(pendingImport.incoming)
                })} /></dl>
                <OtherTabsWarning />
              </>
            ) : null}
            {pendingImport?.data.privacyScope === "complete" ? <LocalSaveNotice
              detail={t("Importing this file replaces all saved private data and progress. Private records absent from this file will be removed.")}
              label={t("Private data")}
              tone="neutral"
            /> : null}
            <label className="flex min-h-11 items-center gap-3 rounded-md border border-ink/10 px-3 py-2 text-sm font-medium text-ink has-[:checked]:border-coral has-[:checked]:bg-coral/10">
              <input
                checked={importConfirmed}
                className="h-4 w-4 accent-coral"
                disabled={pendingImport === undefined}
                onChange={(event) => setImportConfirmed(event.currentTarget.checked)}
                type="checkbox"
              />
              {t("I understand this replaces local progress on this device.")}
            </label>
            <button
              className={confirmationButtonClass}
              disabled={pendingImport === undefined || !importConfirmed || importStatus === "importing"}
              onClick={() => void handleImport()}
              type="button"
            >
              {t(importStatus === "importing" ? "Importing..." : "Import And Replace")}
            </button>
            <ImportStatusMessage errors={importErrors} status={importStatus} summary={importSummary} />
          </section>
        </div>
      </details>

      <details
        className={settingsDetailsClass}
        data-testid="settings-content-packs"
        id="question-pool-settings"
        onToggle={(event) => {
          if (event.currentTarget.open) setQuestionPackPoolOpened(true);
        }}
      >
        <summary className={settingsSummaryClass}>
          <span>
            <span className="block text-sm font-semibold uppercase tracking-wide text-coral">{t("Content Packs")}</span>
            <span className="mt-1 block text-lg font-semibold text-ink">{t("Manage optional local question packs")}</span>
          </span>
          <span aria-hidden="true" className="text-2xl leading-none text-teal transition motion-reduce:transition-none group-open:rotate-45">
            +
          </span>
        </summary>
        <div className="grid justify-items-start gap-3 border-t border-ink/10 pt-4">
          <p className="max-w-2xl text-sm leading-6 text-ink/70">
            {t("Discover, create, import, and manage local content packs in the dedicated Content Packs workspace.")}
          </p>
          {questionPackPoolOpened ? (
            <QuestionPackPoolSettings
              key={questionPackPoolRevision}
              storageFactory={storageFactory}
            />
          ) : null}
          <Link
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-ink/15 bg-white px-4 text-sm font-semibold text-ink transition hover:border-teal hover:text-teal"
            href="/content-packs/?view=installed"
          >
            {t("Open Content Packs")}
          </Link>
        </div>
      </details>

      <details className={settingsDetailsClass} data-testid="settings-offline">
        <summary className={settingsSummaryClass}>
          <span>
            <span className="block text-sm font-semibold uppercase tracking-wide text-coral">{t("Offline")}</span>
            <span className="mt-1 block text-lg font-semibold text-ink">{t("Understand local and offline use")}</span>
          </span>
          <span aria-hidden="true" className="text-2xl leading-none text-teal transition motion-reduce:transition-none group-open:rotate-45">
            +
          </span>
        </summary>
        <div className="grid gap-4 border-t border-ink/10 pt-4">
          <dl className="grid gap-3 sm:grid-cols-3">
            <SettingsStat label="Browser" value={connectionState} />
            <SettingsStat label="Practice Content" value="Built in + local packs" />
            <SettingsStat label="Progress Sync" value="None" />
          </dl>
          <div className="grid gap-3 sm:grid-cols-3" data-testid="settings-offline-explanation">
            <OfflineNote
              label="Keep Practicing"
              text="Built-in practice content and installed question packs work without a content service."
            />
            <OfflineNote
              label="Open Once First"
              text="Visit a practice area while online before relying on it without a connection."
            />
            <OfflineNote
              label="Saved Here"
              text="Completed attempts and settings stay in this browser until you clear or reset local data."
            />
          </div>
        </div>
      </details>

      <details className={settingsDetailsClass} data-testid="settings-reset" onToggle={(event) => toggleInventoryDisclosure("reset", event.currentTarget.open)}>
        <summary className={settingsSummaryClass}>
          <span>
            <span className="block text-sm font-semibold uppercase tracking-wide text-coral">{t("Reset")}</span>
            <span className="mt-1 block text-lg font-semibold text-ink">{t("Reset local data")}</span>
          </span>
          <span aria-hidden="true" className="text-2xl leading-none text-coral transition motion-reduce:transition-none group-open:rotate-45">
            +
          </span>
        </summary>
        <div className="grid gap-6 border-t border-coral/20 pt-4">
          <OtherTabsWarning />
          <section aria-labelledby="personal-data-clear-heading" className="grid gap-4" data-testid="settings-personal-clear">
            <div>
              <h3 className={uiSectionTitleClass} id="personal-data-clear-heading">{t("Personal Data")}</h3>
              <p className="mt-1 text-sm leading-6 text-ink/65">
                {t("This removes saved Fit/PEI stories, preparation profiles, full-case drafts, and market-sizing note text. Practice attempts, scores, installed packs, and preferences remain.")}
                {" "}{t("Older market-sizing attempts do not identify note fields, so their text assumptions are treated as private too.")}
              </p>
            </div>
            {personalClearPreview === undefined ? null : (
              <dl className="grid gap-3 sm:grid-cols-3">
                <SettingsStat label={t("Fit stories")} value={formatNumber(personalClearPreview.fitStories)} />
                <SettingsStat label={t("Preparation profiles")} value={formatNumber(personalClearPreview.preparationProfiles)} />
                <SettingsStat label={t("Full-case drafts")} value={formatNumber(personalClearPreview.fullCaseDrafts)} />
                <SettingsStat label={t("Saved notes")} value={formatNumber(personalClearPreview.marketSizingNotes)} />
              </dl>
            )}
            <a className="w-fit text-sm font-semibold text-teal underline underline-offset-2" href="#complete-backup-heading">
              {t("Review Complete Backup options")}
            </a>
            <label className={confirmationLabelClass}>
              <input
                checked={personalClearConfirmed}
                className="h-4 w-4 shrink-0 accent-coral"
                disabled={personalClearStatus === "loading" || clearing || (personalClearPreview?.totalItems ?? 0) === 0}
                onChange={(event) => {
                  setChangedReview(undefined);
                  setPersonalClearConfirmed(event.currentTarget.checked);
                }}
                type="checkbox"
              />
              {t("I understand this removes only the personal text listed above.")}
            </label>
            <button
              className={confirmationButtonClass}
              disabled={!personalClearConfirmed || personalClearPreview === undefined || personalClearStatus === "loading" || clearing}
              onClick={() => void handlePersonalDataClear()}
              type="button"
            >
              {t(personalClearStatus === "clearing" ? "Clearing personal data..." : "Clear Personal Data")}
            </button>
            {changedReview === "personal" && personalClearStatus === "ready" ? (
              <LocalSaveNotice label={t("Personal Data")} tone="error" detail={t("Saved personal data changed. Review the updated counts and confirm again.")} />
            ) : null}
            <PersonalClearStatusMessage preview={personalClearPreview} status={personalClearStatus} />
          </section>

          <section aria-labelledby="practice-reset-heading" className="grid gap-4 border-t border-coral/20 pt-5">
            <div>
              <h3 className={uiSectionTitleClass} id="practice-reset-heading">{t("Practice Reset")}</h3>
              <p className="mt-1 text-sm leading-6 text-ink/65">
                {t("This clears drill defaults and presets, drill history, benchmark results, market sizing and exhibit attempts, mistake and review schedules, case-practice attempts, preparation profiles, and saved fit stories from this browser.")}
              </p>
            </div>

            <div className="grid gap-2 border-s-2 border-coral bg-coral/10 px-3 py-3" data-testid="settings-reset-warning">
              <p className="text-sm font-semibold text-ink">{t("Reset only affects this device.")}</p>
              <p className="text-sm leading-6 text-ink/70">
                {t("Drill defaults return to their initial values. Language, theme, timing preference, built-in content, and installed packs stay available.")}
              </p>
            </div>

            {allClearPreview === undefined ? null : (
              <dl className="grid gap-3 sm:grid-cols-2">
                <SettingsStat label={t("Progress records")} value={t("{count} records", { count: formatNumber(allClearPreview.indexedDbRecords - allClearPreview.installedPacks) })} />
                <SettingsStat label={t("Personal items")} value={t("{count} items", { count: formatNumber(allClearPreview.personalItems) })} />
              </dl>
            )}
            {changedReview === "reset" ? reviewNotice : null}
            <label className="flex min-h-11 items-center gap-3 rounded-md border border-ink/10 px-3 py-2 text-sm font-medium text-ink has-[:checked]:border-coral has-[:checked]:bg-coral/10">
              <input
                checked={resetConfirmed}
                className="h-4 w-4 accent-coral"
                disabled={allClearPreview === undefined || clearing}
                onChange={(event) => {
                  setChangedReview(undefined);
                  setResetConfirmed(event.currentTarget.checked);
                }}
                type="checkbox"
              />
              {t("I understand this clears local practice data on this device.")}
            </label>

            <button
              className={confirmationButtonClass}
              disabled={!resetConfirmed || allClearPreview === undefined || clearing}
              onClick={() => void handleReset()}
              type="button"
            >
              {t("Reset Local Data")}
            </button>
          </section>

          <section aria-labelledby="all-data-clear-heading" className="grid gap-4 border-t border-coral/20 pt-5" data-testid="settings-all-data-clear">
            <div>
              <h3 className={uiSectionTitleClass} id="all-data-clear-heading">{t("Clear All Saved App Data")}</h3>
              <p className="mt-1 text-sm leading-6 text-ink/65">
                {t("This removes every saved practice record, personal text item, installed content pack, and remembered preference from this browser. Built-in app files remain.")}
              </p>
            </div>
            {allClearPreview === undefined ? null : (
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <SettingsStat label={t("IndexedDB records")} value={t("{count} records", { count: formatNumber(allClearPreview.indexedDbRecords) })} />
                <SettingsStat label={t("Personal items")} value={t("{count} items", { count: formatNumber(allClearPreview.personalItems) })} />
                <SettingsStat label={t("Installed packs")} value={t("{count} items", { count: formatNumber(allClearPreview.installedPacks) })} />
                <SettingsStat
                  label={t("Saved preferences")}
                  value={allClearPreview.preferencesAvailable
                    ? t("{count} items", { count: formatNumber(allClearPreview.preferenceCount) })
                    : t("Unavailable")}
                />
              </dl>
            )}
            <a className="w-fit text-sm font-semibold text-teal underline underline-offset-2" href="#complete-backup-heading">
              {t("Review Complete Backup before clearing")}
            </a>
            {changedReview === "all" ? reviewNotice : null}
            <label className={confirmationLabelClass}>
              <input
                checked={allClearConfirmed}
                className="h-4 w-4 shrink-0 accent-coral"
                disabled={!allClearHasData || allClearStatus === "loading" || clearing}
                onChange={(event) => {
                  setChangedReview(undefined);
                  setAllClearConfirmed(event.currentTarget.checked);
                }}
                type="checkbox"
              />
              {t("I understand this clears all saved app data from this browser.")}
            </label>
            <button
              className={confirmationButtonClass}
              disabled={!allClearConfirmed || allClearPreview === undefined || allClearStatus === "loading" || clearing}
              onClick={() => void handleAllDataClear()}
              type="button"
            >
              {t(allClearStatus === "clearing" ? "Clearing all saved app data..." : "Clear All Saved App Data")}
            </button>
            <AllClearStatusMessage failedPreferenceKeys={allClearFailedPreferences} hasData={allClearHasData} status={allClearStatus} />
          </section>
        </div>
      </details>
    </main>
  );
}

function BackupScopeCheckbox({
  checked,
  label,
  onChange
}: {
  checked: boolean;
  label: string;
  onChange(checked: boolean): void;
}) {
  const { t } = useI18n();

  return (
    <label className="flex min-h-11 items-start gap-3 rounded-md border border-ink/15 px-3 py-2 text-sm font-medium leading-6 text-ink has-[:checked]:border-teal has-[:checked]:bg-teal/10">
      <input
        checked={checked}
        className="mt-1 h-4 w-4 shrink-0 accent-teal"
        onChange={(event) => onChange(event.currentTarget.checked)}
        type="checkbox"
      />
      {t(label)}
    </label>
  );
}

function BackupSummary({ summary, current }: {
  summary: CompleteBackupSummary;
  current?: PreparedCompleteRestore["summary"]["current"];
}) {
  const { formatNumber, t } = useI18n();
  const scope = (included: boolean, incoming: number, existing?: number) => {
    if (existing === undefined) return included ? t("{count} items", { count: formatNumber(incoming) }) : t("Not included");
    if (!included) return t("Kept on this device ({count})", { count: formatNumber(existing) });
    if (incoming === 0 && existing > 0) return t("Will delete all current entries ({count})", { count: formatNumber(existing) });
    return t("On device {current} · In backup {incoming}", { current: formatNumber(existing), incoming: formatNumber(incoming) });
  };

  return (
    <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <SettingsStat label={t("Progress records")} value={current === undefined
        ? t("{count} records", { count: formatNumber(summary.progressRecordCount) })
        : t("On device {current} · In backup {incoming}", { current: formatNumber(current.progress), incoming: formatNumber(summary.progressRecordCount) })} />
      <SettingsStat label={t("Private records and notes")} value={scope(summary.privateTextIncluded, summary.privateEntryCount, current?.privateEntries)} />
      <SettingsStat label={t("Installed packs")} value={scope(summary.packsIncluded, summary.packCount, current?.packs)} />
      <SettingsStat label={t("Preferences included")} value={t(summary.preferencesIncluded ? "Included" : "Not included")} />
      <SettingsStat label={t("File size")} value={t("{count} bytes", { count: formatNumber(summary.fileBytes) })} />
      <SettingsStat label={t("Schema version")} value={formatNumber(summary.schemaVersion)} />
    </dl>
  );
}

function PersistenceStatusMessage({ status }: { status: PersistenceUiStatus }) {
  const { t } = useI18n();
  const content: Record<PersistenceUiStatus, { detail: string; label: string; tone: "error" | "neutral" | "success" }> = {
    best_effort: {
      detail: "This browser may still evict local data. Protect Local Data asks for stronger retention.",
      label: "Best-effort storage",
      tone: "neutral"
    },
    checking: { detail: "Checking storage protection...", label: "Storage durability", tone: "neutral" },
    error: {
      detail: "Storage protection could not be checked.",
      label: "Storage protection unavailable",
      tone: "error"
    },
    persistent: {
      detail: "This browser reports persistent storage for this site.",
      label: "Persistent storage",
      tone: "success"
    },
    requesting: { detail: "Requesting protection...", label: "Storage durability", tone: "neutral" },
    unsupported: {
      detail: "This browser does not expose persistent-storage controls.",
      label: "Storage protection unsupported",
      tone: "neutral"
    }
  };
  const current = content[status];

  return <LocalSaveNotice detail={t(current.detail)} label={t(current.label)} tone={current.tone} />;
}

function OtherTabsWarning() {
  const { t } = useI18n();
  return (
    <p className="border-s-2 border-coral px-3 py-2 text-sm font-medium leading-6 text-ink">
      {t("Save your work in every OpenPrep tab before continuing. All tabs will return home and lose unsaved changes.")}
    </p>
  );
}

function CompleteExportStatusMessage({ status, error }: { status: CompleteExportStatus; error?: string }) {
  const { t } = useI18n();
  if (status === "preparing") return <LocalSaveNotice detail={t("Preparing backup...")} label={t("Complete Backup")} tone="neutral" />;
  if (status !== "downloaded" && status !== "error") return null;

  return (
    <LocalSaveNotice
      detail={t(status === "downloaded" ? "Complete backup downloaded." : error ?? "Complete backup creation failed.")}
      label={t("Complete Backup")}
      tone={status === "error" ? "error" : "success"}
    />
  );
}

function CompleteRestoreStatusMessage({
  errors,
  failedPreferenceKeys,
  status
}: {
  errors: string[];
  failedPreferenceKeys: string[];
  status: CompleteRestoreStatus;
}) {
  const { t } = useI18n();

  if (status === "checking") return <LocalSaveNotice detail={t("Checking backup files...")} label={t("Restore Complete Backup")} tone="neutral" />;
  if (status === "idle" || status === "ready" || status === "restoring") return null;
  if (status === "invalid") {
    return (
      <LocalSaveNotice
        detail={errors.map((error) => t(error)).join(" ")}
        label={t("Incompatible or invalid backup")}
        tone="error"
      />
    );
  }

  const preferenceNames = failedPreferenceKeys.map((key) =>
    t(preferenceLabelByStorageKey[key] ?? "Preference")
  ).join(", ");
  const detail = status === "partial"
    ? t("Progress restored, but these preferences could not be saved: {keys}.", { keys: preferenceNames })
    : t(status === "restored" ? "Complete backup restored." : "Complete backup restore failed.");

  return (
    <LocalSaveNotice
      detail={detail}
      label={t("Restore Complete Backup")}
      tone={status === "error" || status === "partial" ? "error" : "success"}
    />
  );
}

function PersonalClearStatusMessage({
  preview,
  status
}: {
  preview: PersonalDataClearPreview | undefined;
  status: PersonalClearStatus;
}) {
  const { t } = useI18n();

  if (status === "ready" && (preview?.totalItems ?? 0) > 0) return null;
  const content = {
    cleared: { detail: "Personal data cleared.", tone: "success" as const },
    clearing: { detail: "Clearing personal data...", tone: "neutral" as const },
    error: { detail: "Personal data clear failed.", tone: "error" as const },
    loading: { detail: "Checking saved personal data...", tone: "neutral" as const },
    partial: { detail: "Personal data was cleared here, but other open tabs could not be notified. Close or reload them before continuing.", tone: "error" as const },
    ready: { detail: "No saved personal text was found.", tone: "neutral" as const }
  }[status];

  return <LocalSaveNotice detail={t(content.detail)} label={t("Personal Data")} tone={content.tone} />;
}

function AllClearStatusMessage({
  failedPreferenceKeys,
  hasData,
  status
}: {
  failedPreferenceKeys: string[];
  hasData: boolean;
  status: AllClearStatus;
}) {
  const { t } = useI18n();

  if (status === "ready" && hasData) return null;
  if (status === "partial_preferences") {
    const names = failedPreferenceKeys.map((key) =>
      t(preferenceLabelByStorageKey[key] ?? "Preference")
    ).join(", ");

    return (
      <LocalSaveNotice
        detail={t("Saved records were cleared, but these preferences could not be removed: {keys}.", { keys: names })}
        label={t("Clear All Saved App Data")}
        tone="error"
      />
    );
  }

  const content = {
    cleared: { detail: "All saved app data cleared.", tone: "success" as const },
    clearing: { detail: "Clearing all saved app data...", tone: "neutral" as const },
    error: { detail: "Clear all saved app data failed.", tone: "error" as const },
    loading: { detail: "Checking all saved app data...", tone: "neutral" as const },
    partial_invalidation: { detail: "Saved app data was cleared, but other open tabs could not be notified. Close or reload them before continuing.", tone: "error" as const },
    ready: { detail: "No saved app data was found.", tone: "neutral" as const }
  }[status];

  return <LocalSaveNotice detail={t(content.detail)} label={t("Clear All Saved App Data")} tone={content.tone} />;
}

function SettingsStat({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  return (
    <div className="border-s-2 border-ink/15 bg-paper px-3 py-2">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink/65">{t(label)}</dt>
      <dd className="mt-1 capitalize text-ink">{t(value)}</dd>
    </div>
  );
}

function OfflineNote({ label, text }: { label: string; text: string }) {
  const { t } = useI18n();
  return (
    <div className="border border-ink/15 px-3 py-3">
      <p className="text-sm font-semibold text-ink">{t(label)}</p>
      <p className="mt-1 text-sm leading-6 text-ink/65">{t(text)}</p>
    </div>
  );
}

function StatusMessage({ status }: { status: SettingsStatus }) {
  const { t } = useI18n();
  if (!["error", "reset", "resetting"].includes(status)) {
    return null;
  }

  const text = {
    error: "Local settings are unavailable.",
    loading: "",
    ready: "",
    reset: "Local data reset. Default preferences are active again.",
    resetting: "Resetting local data..."
  }[status];

  return <LocalSaveNotice detail={t(text)} label={t("Local data")} tone={status === "error" ? "error" : "success"} />;
}

function ExportStatusMessage({ status }: { status: ExportStatus }) {
  const { t } = useI18n();
  if (status === "idle" || status === "exporting") {
    return null;
  }

  return (
    <LocalSaveNotice
      detail={t(status === "exported" ? "Local progress export downloaded." : "Local progress export failed.")}
      label={t("Export")}
      tone={status === "error" ? "error" : "success"}
    />
  );
}

function ImportStatusMessage({
  errors,
  status,
  summary
}: {
  errors: string[];
  status: ImportStatus;
  summary?: LocalProgressImportSummary;
}) {
  const { t } = useI18n();
  if (status === "checking") return <LocalSaveNotice detail={t("Checking backup files...")} label={t("Import")} tone="neutral" />;
  if (status === "idle" || status === "importing") {
    return null;
  }

  if (status === "invalid") {
    return <LocalSaveNotice detail={errors.map((error) => t(error)).join(" ")} label={t("Import")} tone="error" />;
  }

  const detail = {
    error: "Local progress import failed.",
    imported: "Local progress import replaced data on this device.",
    ready: "Import file is valid. Confirm replacement to continue."
  }[status];

  return (
    <div className="grid gap-3">
      <LocalSaveNotice detail={t(detail)} label={t("Import")} tone={status === "error" ? "error" : "success"} />
      {status === "imported" && summary !== undefined ? <ImportSummary summary={summary} /> : null}
    </div>
  );
}

function ImportSummary({ summary }: { summary: LocalProgressImportSummary }) {
  const { formatNumber, t } = useI18n();
  return (
    <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <SettingsStat label={t("Sessions")} value={formatNumber(summary.sessions)} />
      <SettingsStat label={t("Responses")} value={formatNumber(summary.responses)} />
      <SettingsStat label={t("Benchmarks")} value={formatNumber(summary.benchmarks)} />
      <SettingsStat label={t("Market Sizing")} value={formatNumber(summary.marketSizingAttempts)} />
      <SettingsStat label={t("Exhibits")} value={formatNumber(summary.exhibitAttempts)} />
      <SettingsStat label={t("Case Practice")} value={formatNumber(summary.practiceRecords)} />
      <SettingsStat label={t("Settings")} value={formatNumber(summary.settings)} />
      <SettingsStat label={t("Skill Scores")} value={formatNumber(summary.skillScores)} />
    </dl>
  );
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}
