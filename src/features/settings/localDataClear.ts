import {
  publishLocalDataInvalidation,
  type LocalDataInvalidationDelivery
} from "@/features/settings/localDataInvalidation";
import {
  localPreferenceKeys,
  type LocalDataInvalidationKind
} from "@/features/settings/localDataInventory";
import { readLocalDataRecordInventory, type LocalDataRecordInventory, type ReviewedLocalData } from "@/features/settings/localDataRecordInventory";
import { AppStorageConflictError, appStoreNames, type AppStorage } from "@/lib/storage/appStorageTypes";

type LocalPreferenceKey = (typeof localPreferenceKeys)[number];
type PreferenceStorage = Pick<Storage, "getItem" | "removeItem">;
type InvalidationPublisher = (
  kind: LocalDataInvalidationKind
) => LocalDataInvalidationDelivery | Promise<LocalDataInvalidationDelivery>;

export interface ClearAllSavedAppDataOptions {
  reviewed: ClearAllSavedAppDataPreview;
  preferenceStorage?: PreferenceStorage | null;
  publishInvalidation?: InvalidationPublisher;
}

export interface ClearAllSavedAppDataPreview extends ReviewedLocalData {
  indexedDbRecords: number;
  installedPacks: number;
  personalItems: number;
  preferenceCount: number;
  preferenceValues: readonly (string | null)[] | undefined;
  preferencesAvailable: boolean;
}

export interface ClearAllSavedAppDataResult {
  database: "cleared";
  invalidation: {
    delivery?: LocalDataInvalidationDelivery;
    status: "failed" | "not_published" | "published" | "unavailable";
  };
  preferences: {
    failedKeys: LocalPreferenceKey[];
    status: "cleared" | "partial";
  };
  status: "complete" | "partial";
}

export async function previewAllSavedAppData(
  storage: AppStorage,
  options: Pick<ClearAllSavedAppDataOptions, "preferenceStorage"> = {}
): Promise<ClearAllSavedAppDataPreview> {
  return createAllSavedAppDataPreview(await readLocalDataRecordInventory(storage), options);
}

export function createAllSavedAppDataPreview(
  inventory: LocalDataRecordInventory,
  options: Pick<ClearAllSavedAppDataOptions, "preferenceStorage"> = {}
): ClearAllSavedAppDataPreview {
  const preferenceStorage = options.preferenceStorage === undefined
    ? getLocalStorage()
    : options.preferenceStorage ?? undefined;

  const preferenceValues = readPreferences(preferenceStorage);
  return {
    generation: inventory.generation,
    revision: inventory.revision,
    indexedDbRecords: inventory.indexedDbRecords,
    installedPacks: inventory.installedPacks,
    personalItems: inventory.personal.totalItems,
    preferenceCount: preferenceValues?.filter((value) => value !== null).length ?? 0,
    preferenceValues,
    preferencesAvailable: preferenceValues !== undefined
  };
}

export async function clearAllSavedAppData(
  storage: AppStorage,
  options: ClearAllSavedAppDataOptions
): Promise<ClearAllSavedAppDataResult> {
  const { reviewed } = options;
  const preferenceStorage = options.preferenceStorage === undefined
    ? getLocalStorage()
    : options.preferenceStorage ?? undefined;
  await storage.atomic({
    stores: appStoreNames, advanceGeneration: true,
    expectedGeneration: reviewed.generation, expectedRevision: reviewed.revision
  }, () => {
    const current = readPreferences(preferenceStorage);
    if (localPreferenceKeys.some((_, index) => current?.[index] !== reviewed.preferenceValues?.[index])) {
      throw new AppStorageConflictError("revision");
    }
    return { operations: appStoreNames.map((storeName) => ({ storeName, type: "clear" })), result: undefined };
  });

  const failedKeys: LocalPreferenceKey[] = [];

  // localStorage cannot join IndexedDB's transaction. Keep changes made while it committed.
  for (const [index, key] of localPreferenceKeys.entries()) {
    try {
      if (preferenceStorage === undefined || preferenceStorage.getItem(key) !== reviewed.preferenceValues?.[index]) {
        failedKeys.push(key);
        continue;
      }
      preferenceStorage.removeItem(key);
    } catch {
      failedKeys.push(key);
    }
  }

  try {
    const delivery = options.publishInvalidation
      ? await options.publishInvalidation("all_data_cleared")
      : publishLocalDataInvalidation("all_data_cleared", { failedPreferenceKeys: failedKeys });
    return {
      database: "cleared",
      invalidation: {
        delivery,
        status: delivery === "unavailable" ? "unavailable" : "published"
      },
      preferences: { failedKeys, status: failedKeys.length > 0 ? "partial" : "cleared" },
      status: delivery === "unavailable" || failedKeys.length > 0 ? "partial" : "complete"
    };
  } catch {
    return {
      database: "cleared",
      invalidation: { status: "failed" },
      preferences: { failedKeys, status: failedKeys.length > 0 ? "partial" : "cleared" },
      status: "partial"
    };
  }
}

function readPreferences(storage: PreferenceStorage | undefined): (string | null)[] | undefined {
  try {
    if (storage !== undefined) return localPreferenceKeys.map((key) => storage.getItem(key));
  } catch {
    // Report preferences as unavailable and skip their removal if they cannot be reviewed.
  }
}

function getLocalStorage(): PreferenceStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
