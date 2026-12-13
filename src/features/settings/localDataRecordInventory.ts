import { previewPersonalDataClear, type ReviewedPersonalData } from "@/features/settings/personalDataClear";
import { appStoreNames, type AppStorage } from "@/lib/storage/appStorageTypes";

export interface ReviewedLocalData {
  generation: number;
  revision: number;
}

export interface LocalDataRecordInventory extends ReviewedLocalData {
  indexedDbRecords: number;
  installedPacks: number;
  personal: ReviewedPersonalData;
}

/** A market-sizing note is redacted in place, but private-only practice records are omitted entirely. */
export function reviewedProgressCount(inventory: LocalDataRecordInventory, includePrivate: boolean): number {
  const { fitStories, fullCaseDrafts, preparationProfiles } = inventory.personal;
  const preservedRecords = includePrivate ? 0 : fitStories + fullCaseDrafts + preparationProfiles;
  return Math.max(0, inventory.indexedDbRecords - inventory.installedPacks - preservedRecords);
}

/** Native counts do not clone history; private records are visited one at a time. */
export async function readLocalDataRecordInventory(storage: AppStorage): Promise<LocalDataRecordInventory> {
  // Read the revision first so a write racing either scan also requires a fresh review.
  const { generation, revision, personalRevision } = await storage.atomic({ stores: [] }, ({ generation, revision, personalRevision }) => ({
    operations: [], result: { generation, revision, personalRevision }
  }));
  const [counts, personal] = await Promise.all([
    Promise.all(appStoreNames.map((storeName) => storage.count(storeName))),
    previewPersonalDataClear(storage)
  ]);
  return {
    generation, revision,
    indexedDbRecords: counts.reduce((total, count) => total + count, 0),
    installedPacks: counts[appStoreNames.indexOf("question_packs")],
    personal: { ...personal, generation, personalRevision }
  };
}
