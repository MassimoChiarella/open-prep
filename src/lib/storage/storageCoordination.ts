import type {
  AppStorageAtomicView, AppStorageMutation, AppStorageReads, AppStorageReplacement, AppStoreKey, AppStoreName,
  AppStoreValue, DrillSessionWriteToken
} from "@/lib/storage/appStorageTypes";
import { AppStorageConflictError } from "@/lib/storage/appStorageTypes";

export const lifecycleMetadataKey = "lifecycle";
export const sessionRevisionKey = (id: string): string => `session:${id}`;
export const practiceRevisionKey = (id: string): string => `practice:${id}`;
export const isPrivateDraftKey = (id: string): boolean => id.startsWith("full-case-draft:");

// Writes to private-bearing records invalidate a reviewed clear, even when counts do not change.
export function affectsPersonalData(operation: AppStorageMutation): boolean {
  return operation.storeName === "market_sizing_attempts" ||
    (operation.storeName === "practice_records" && (operation.type !== "put" || operation.value.kind !== "attempt"));
}

export function createAtomicView(
  records: AppStorageReplacement,
  reads: AppStorageReads,
  lifecycle: Pick<AppStorageAtomicView, "generation" | "revision" | "personalRevision">,
  revisions: ReadonlyMap<string, number>,
  practiceRevisions: ReadonlyMap<string, number>
): AppStorageAtomicView {
  const { generation, revision, personalRevision } = lifecycle;
  function get<TStore extends AppStoreName>(storeName: TStore, key: AppStoreKey<TStore>): AppStoreValue<TStore> | undefined {
    const requested = reads[storeName];
    if (requested !== "all" && !requested?.includes(key as never)) {
      throw new Error(`Atomic read was not declared: ${storeName}.`);
    }
    return (records[storeName] as AppStoreValue<TStore>[] | undefined)?.find((record) => record.id === key);
  }
  return {
    generation,
    revision,
    personalRevision,
    get,
    getAll: <TStore extends AppStoreName>(storeName: TStore): AppStoreValue<TStore>[] => {
      if (reads[storeName] !== "all") throw new Error(`Atomic full-store read was not declared: ${storeName}.`);
      return (records[storeName] ?? []) as AppStoreValue<TStore>[];
    },
    sessionToken: (id) => ({ generation, revision: revisions.get(id) ?? 0, exists: get("drill_sessions", id) !== undefined }),
    practiceRecordToken: (id) => ({ generation, revision: practiceRevisions.get(id) ?? 0, exists: get("practice_records", id) !== undefined })
  };
}

export function assertSessionToken(actual: DrillSessionWriteToken, expected: DrillSessionWriteToken): void {
  if (actual.generation !== expected.generation) throw new AppStorageConflictError("generation");
  if (actual.revision !== expected.revision || actual.exists !== expected.exists) throw new AppStorageConflictError("session");
}
