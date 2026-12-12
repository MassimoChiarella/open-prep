import { subscribeToLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import {
  appDatabaseName,
  appDatabaseVersion,
  drillDraftIndexName,
  appCoordinationStoreName,
  AppStorageConflictError,
  appStoreIndexNames,
  appStoreNames,
  type AppStorage,
  type AppStorageAtomicOptions,
  type AppStorageAtomicView,
  type AppStorageAtomicDecision,
  type AppStorageMutation,
  type AppStorageMutationOptions,
  type AppStoragePage,
  type AppStoragePageOptions,
  type AppStorageReplacement,
  type AppStorageReplacementOptions,
  type AppStorageSnapshot,
  type AppIndexedStoreName,
  type AppStoreIndexName,
  type AppStoreKey,
  type AppStoreName,
  type AppStoreValue
} from "@/lib/storage/appStorageTypes";
import { affectsPersonalData, createAtomicView, isPrivateDraftKey, lifecycleMetadataKey, practiceRevisionKey, sessionRevisionKey } from "@/lib/storage/storageCoordination";
import { assertPersistableRecord, maxStoredPackDepth } from "@/lib/validation/inputLimits";
import { normalizeStoredTimestamps } from "@/lib/storage/storedTimestamps";
import { chronologyMetadataKey, compareTimestampIndexKeys, requiresChronologyScan } from "@/lib/storage/storageChronology";
import type { PracticeModuleId, PracticeRecord } from "@/features/case-practice/practiceTypes";

const practiceRecordIndexes = { kind: "kind", kindModule: "kind_module" } as const;

// One document lifecycle, including adapters created later by an already-open form.
// A successful destructive action navigates through the existing invalidation shell.
// Retain native factory wrappers so collection cannot erase a stale document's generation.
const documentGenerations = new Map<IDBFactory, Promise<number>>();

export interface IndexedDbAppStorageOptions {
  indexedDB?: IDBFactory | null;
}

export function createIndexedDbAppStorage(options: IndexedDbAppStorageOptions = {}): AppStorage {
  const indexedDbFactory = options.indexedDB === null ? undefined : options.indexedDB ?? globalThis.indexedDB;

  if (indexedDbFactory === undefined) {
    throw new Error("IndexedDB is not available in this environment.");
  }

  return new IndexedDbAppStorage(indexedDbFactory);
}

class IndexedDbAppStorage implements AppStorage {
  private databasePromise: Promise<IDBDatabase> | undefined;
  private invalidated = false;
  private closedForWrites = false;
  private readonly writes = new Set<IDBTransaction>();
  private readonly unsubscribe: () => void;

  constructor(private readonly indexedDbFactory: IDBFactory) {
    this.unsubscribe = subscribeToLocalDataInvalidation(() => {
      this.invalidated = true;
      for (const transaction of this.writes) {
        try {
          transaction.abort();
        } catch {
          // Completed transactions cannot write again.
        }
      }
    });
  }

  getGeneration(): Promise<number> {
    let pending = documentGenerations.get(this.indexedDbFactory);
    if (pending === undefined) {
      pending = this.getCurrentVersion().then(({ generation }) => generation);
      documentGenerations.set(this.indexedDbFactory, pending);
      void pending.catch(() => {
        if (documentGenerations.get(this.indexedDbFactory) === pending) documentGenerations.delete(this.indexedDbFactory);
      });
    }
    return pending;
  }

  async getRevision(): Promise<number> {
    return (await this.getCurrentVersion()).revision;
  }

  async getCurrentVersion(): Promise<{ generation: number; revision: number }> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(appCoordinationStoreName, "readonly");
      const request = transaction.objectStore(appCoordinationStoreName).get(lifecycleMetadataKey);
      transaction.oncomplete = () => resolve({
        generation: request.result?.generation ?? 0, revision: request.result?.revision ?? 0
      });
      transaction.onerror = () => reject(transaction.error ?? new Error("Unable to read local data metadata."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Local data metadata read aborted."));
    });
  }

  async getDrillSession(id: string) {
    await this.getGeneration();
    const database = await this.openDatabase();
    // Reads remain available to a stale page. Only an explicit recovery action may
    // carry this current token into a new write; the document default stays stale.
    return new Promise<{ session?: import("@/lib/storage/appStorageTypes").StoredDrillSession; token: import("@/lib/storage/appStorageTypes").DrillSessionWriteToken }>((resolve, reject) => {
      const transaction = database.transaction(["drill_sessions", appCoordinationStoreName], "readonly");
      const session = transaction.objectStore("drill_sessions").get(id);
      const metadata = transaction.objectStore(appCoordinationStoreName);
      const lifecycle = metadata.get(lifecycleMetadataKey);
      const revision = metadata.get(sessionRevisionKey(id));
      transaction.oncomplete = () => resolve({ session: session.result, token: {
        generation: lifecycle.result?.generation ?? 0, revision: revision.result?.revision ?? 0, exists: session.result !== undefined
      } });
      transaction.onerror = () => reject(transaction.error ?? new Error("Session read failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Session read aborted."));
    });
  }

  async getLatestDrillDraft(draftKey: string): Promise<import("@/lib/storage/appStorageTypes").StoredDrillSession | undefined> {
    await this.getGeneration();
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("drill_sessions", "readonly");
      const request = transaction.objectStore("drill_sessions").index(drillDraftIndexName).openCursor(IDBKeyRange.only(draftKey));
      let latest: import("@/lib/storage/appStorageTypes").StoredDrillSession | undefined;
      const abort = (error: unknown) => {
        try { transaction.abort(); } catch { /* An already-finished read cannot continue. */ }
        reject(error);
      };
      transaction.oncomplete = () => resolve(latest);
      transaction.onerror = () => reject(transaction.error ?? new Error("Drill draft lookup failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Drill draft lookup aborted."));
      request.onerror = () => abort(request.error ?? new Error("Drill draft lookup request failed."));
      request.onsuccess = () => {
        try {
          const cursor = request.result;
          if (cursor === null) return;
          const value = cursor.value as import("@/lib/storage/appStorageTypes").StoredDrillSession;
          const key = [value.updatedAt, value.id];
          let indexed = true;
          try { this.indexedDbFactory.cmp(key, key); } catch { indexed = false; }
          if (indexed && value.score === undefined && Array.isArray(value.questions) && value.questions.length > 0 &&
              (latest === undefined || compareTimestampIndexKeys(key, [latest.updatedAt, latest.id], (left, right) => this.indexedDbFactory.cmp(left, right)) > 0)) latest = value;
          cursor.continue();
        } catch (error) { abort(error); }
      };
    });
  }

  async get<TStore extends AppStoreName>(
    storeName: TStore,
    key: AppStoreKey<TStore>
  ): Promise<AppStoreValue<TStore> | undefined> {
    await this.getGeneration();
    return this.runStoreRequest(storeName, "readonly", (store) => store.get(key));
  }

  async getAll<TStore extends AppStoreName>(storeName: TStore): Promise<AppStoreValue<TStore>[]> {
    await this.getGeneration();
    return this.runStoreRequest(storeName, "readonly", (store) => store.getAll());
  }

  async queryPracticeRecords<TKind extends PracticeRecord["kind"]>(kind: TKind, module?: PracticeModuleId): Promise<Extract<PracticeRecord, { kind: TKind }>[]> {
    await this.getGeneration();
    return this.runStoreRequest("practice_records", "readonly", (store) => module === undefined
      ? store.index(practiceRecordIndexes.kind).getAll(kind)
      : store.index(practiceRecordIndexes.kindModule).getAll([kind, module]));
  }

  async scan<TStore extends AppStoreName>(
    storeName: TStore,
    visit: (value: AppStoreValue<TStore>) => void
  ): Promise<void> {
    await this.getGeneration();
    const database = await this.openDatabase();

    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, "readonly");
      const request = transaction.objectStore(storeName).openCursor();

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error(`IndexedDB scan failed: ${storeName}.`));
      transaction.onabort = () => reject(transaction.error ?? new Error(`IndexedDB scan failed: ${storeName}.`));
      request.onerror = () => reject(request.error ?? new Error(`IndexedDB scan request failed: ${storeName}.`));
      request.onsuccess = () => {
        const cursor = request.result;

        if (cursor === null) return;

        try {
          visit(cursor.value as AppStoreValue<TStore>);
          cursor.continue();
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      };
    });
  }

  async count<TStore extends AppStoreName>(storeName: TStore): Promise<number> {
    return this.runStoreRequest(storeName, "readonly", (store) => store.count());
  }

  async getSnapshot<const TStores extends readonly AppStoreName[]>(
    storeNames: TStores
  ): Promise<AppStorageSnapshot<TStores>> {
    const uniqueStoreNames = [...new Set(storeNames)];
    if (uniqueStoreNames.length !== storeNames.length) {
      throw new Error("IndexedDB snapshot store names must be unique.");
    }
    if (uniqueStoreNames.length === 0) return {} as AppStorageSnapshot<TStores>;

    await this.getGeneration();
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(uniqueStoreNames, "readonly");
      const snapshot: Partial<Record<AppStoreName, unknown[]>> = {};

      transaction.oncomplete = () => resolve(snapshot as AppStorageSnapshot<TStores>);
      transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB snapshot failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB snapshot was aborted."));

      for (const storeName of uniqueStoreNames) {
        const request = transaction.objectStore(storeName).getAll();
        request.onsuccess = () => {
          snapshot[storeName] = request.result;
        };
        request.onerror = () => reject(request.error ?? new Error(`IndexedDB snapshot request failed: ${storeName}.`));
      }
    });
  }

  async getPage<TStore extends AppIndexedStoreName>(
    storeName: TStore,
    indexName: AppStoreIndexName<TStore>,
    options: AppStoragePageOptions
  ): Promise<AppStoragePage<AppStoreValue<TStore>>> {
    if (!Number.isInteger(options.limit) || options.limit <= 0) {
      throw new Error("IndexedDB pages require a positive whole-number limit.");
    }

    await this.getGeneration();
    const database = await this.openDatabase();
    const direction = options.direction ?? "next";

    return new Promise((resolve, reject) => {
      const transaction = database.transaction([storeName, appCoordinationStoreName], "readonly");
      const values: AppStoreValue<TStore>[] = [];
      let continuationKey: IDBValidKey | undefined;
      let hasMore = false;
      let failure: unknown;
      const abort = (error: unknown) => {
        failure = error;
        try { transaction.abort(); } catch { /* An already-finished read cannot continue. */ }
        reject(error);
      };

      transaction.oncomplete = () => resolve({
        ...(hasMore && continuationKey !== undefined ? { continuationKey } : {}),
        values
      });
      transaction.onerror = () => reject(failure ?? transaction.error ?? new Error(`IndexedDB page failed: ${storeName}.`));
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error(`IndexedDB page failed: ${storeName}.`));

      const startIndexPage = () => {
        const range = options.afterKey === undefined
          ? undefined
          : direction === "prev"
            ? IDBKeyRange.upperBound(options.afterKey, true)
            : IDBKeyRange.lowerBound(options.afterKey, true);
        const request = transaction.objectStore(storeName).index(indexName).openCursor(range, direction);

        request.onerror = () => abort(request.error ?? new Error(`IndexedDB page request failed: ${storeName}.`));
        request.onsuccess = () => {
          try {
            const cursor = request.result;
            if (cursor === null) return;
            if (values.length === options.limit) {
              hasMore = true;
              return;
            }
            values.push(cursor.value as AppStoreValue<TStore>);
            continuationKey = cursor.key;
            cursor.continue();
          } catch (error) { abort(error); }
        };
      };
      const startCompatibilityPage = () => {
        // Exceptional years or malformed legacy dates require a scan; ordinary histories keep the index fast path.
        // Retain only limit + 1 candidates, even when an old store contains a very large history.
        // The flag can outlive individual deletions; clearing or replacing the store resets it.
        const selected: Array<{ key: IDBValidKey; value: AppStoreValue<TStore> }> = [];
        const compare = (first: IDBValidKey, second: IDBValidKey) =>
          compareTimestampIndexKeys(first, second, (left, right) => this.indexedDbFactory.cmp(left, right)) * (direction === "prev" ? -1 : 1);
        const request = transaction.objectStore(storeName).index(indexName).openCursor();
        request.onerror = () => abort(request.error ?? new Error(`IndexedDB compatibility page failed: ${storeName}.`));
        request.onsuccess = () => {
          try {
            const cursor = request.result;
            if (cursor === null) {
              hasMore = selected.length > options.limit;
              for (const entry of selected.slice(0, options.limit)) {
                values.push(entry.value);
                continuationKey = entry.key;
              }
              return;
            }
            const key = cursor.key;
            if ((options.afterKey === undefined || compare(key, options.afterKey) > 0) &&
                (selected.length <= options.limit || compare(key, selected[selected.length - 1].key) < 0)) {
              let low = 0;
              let high = selected.length;
              while (low < high) {
                const middle = Math.floor((low + high) / 2);
                if (compare(selected[middle].key, key) < 0) low = middle + 1;
                else high = middle;
              }
              selected.splice(low, 0, { key, value: cursor.value as AppStoreValue<TStore> });
              if (selected.length > options.limit + 1) selected.pop();
            }
            cursor.continue();
          } catch (error) { abort(error); }
        };
      };
      try {
        const flag = transaction.objectStore(appCoordinationStoreName).get(chronologyMetadataKey(storeName));
        flag.onerror = () => abort(flag.error ?? new Error(`IndexedDB chronology metadata failed: ${storeName}.`));
        flag.onsuccess = () => {
          try {
            if (flag.result?.requiresScan === true) startCompatibilityPage();
            else startIndexPage();
          } catch (error) { abort(error); }
        };
      } catch (error) { abort(error); }
    });
  }

  async put<TStore extends AppStoreName>(storeName: TStore, value: AppStoreValue<TStore>): Promise<void> {
    await this.mutate([{ storeName, type: "put", value } as AppStorageMutation]);
  }

  async delete<TStore extends AppStoreName>(storeName: TStore, key: AppStoreKey<TStore>): Promise<void> {
    await this.mutate([{ storeName, type: "delete", key } as AppStorageMutation]);
  }

  async clear<TStore extends AppStoreName>(storeName: TStore): Promise<void> {
    await this.mutate([{ storeName, type: "clear" }]);
  }

  async mutate(operations: readonly AppStorageMutation[], options: AppStorageMutationOptions = {}): Promise<void> {
    await this.atomic({ ...options, stores: [...new Set(operations.map(({ storeName }) => storeName))] }, () => ({ operations, result: undefined }));
  }

  async replaceSnapshot(snapshot: AppStorageReplacement, options: AppStorageReplacementOptions = {}): Promise<void> {
    const storeNames = Object.keys(snapshot) as AppStoreName[];
    const readStores = options.readStores ?? [];
    await this.atomic({
      stores: storeNames, advanceGeneration: true, expectedGeneration: options.expectedGeneration, expectedRevision: options.expectedRevision,
      reads: Object.fromEntries(readStores.map((name) => [name, "all" as const]))
    }, (view) => {
      const current = Object.fromEntries(readStores.map((name) => [name, view.getAll(name)])) as AppStorageReplacement;
      const replacement = options.preserve?.(current) ?? snapshot;
      const operations: AppStorageMutation[] = [];
      for (const storeName of storeNames) {
        operations.push({ storeName, type: "clear" });
        for (const value of replacement[storeName] ?? []) operations.push({ storeName, type: "put", value } as AppStorageMutation);
      }
      return { operations, result: undefined };
    });
  }

  async clearAll(): Promise<void> {
    await this.mutate(appStoreNames.map((storeName) => ({ storeName, type: "clear" })), { advanceGeneration: true });
  }

  async atomic<TResult>(options: AppStorageAtomicOptions, decide: (view: AppStorageAtomicView) => AppStorageAtomicDecision<TResult>): Promise<TResult> {
    const database = await this.openDatabase();
    this.assertWritable();
    const expectedGeneration = options.expectedGeneration ?? await this.getGeneration();
    this.assertWritable();
    const reads = options.reads ?? {};
    const storeNames = [...new Set([...options.stores, ...Object.keys(reads) as AppStoreName[]])];
    return new Promise<TResult>((resolve, reject) => {
      const transaction = database.transaction([...storeNames, appCoordinationStoreName], options.stores.length === 0 && !options.advanceGeneration ? "readonly" : "readwrite");
      if (transaction.mode === "readwrite") this.trackWrite(transaction);
      const metadata = transaction.objectStore(appCoordinationStoreName);
      let result: TResult;
      let failure: unknown;
      const abort = (error: unknown) => { failure = error; try { transaction.abort(); } catch { reject(error); } };
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(failure ?? transaction.error ?? new Error("IndexedDB mutation failed."));
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("IndexedDB mutation was aborted."));
      const lifecycle = metadata.get(lifecycleMetadataKey);
      lifecycle.onsuccess = () => {
        try {
          const generation: number = lifecycle.result?.generation ?? 0;
          if (generation !== expectedGeneration) throw new AppStorageConflictError("generation");
          const revision: number = lifecycle.result?.revision ?? 0;
          if (options.expectedRevision !== undefined && options.expectedRevision !== revision) throw new AppStorageConflictError("revision");
          const records: AppStorageReplacement = {};
          const revisions = new Map<string, number>();
          const practiceRevisions = new Map<string, number>();
          let remaining = 1;
          const done = () => {
            remaining -= 1;
            if (remaining !== 0) return;
            try {
              const personalRevision: number = lifecycle.result?.personalRevision ?? 0;
              const decision = decide(createAtomicView(records, reads, { generation, revision, personalRevision }, revisions, practiceRevisions));
              if (typeof (decision as unknown as { then?: unknown }).then === "function") throw new Error("Atomic decisions must be synchronous.");
              for (const operation of decision.operations) if (operation.type === "put") {
                assertPersistableRecord(operation.value, operation.storeName === "question_packs" ? { maxDepth: maxStoredPackDepth } : {});
              }
              result = decision.result;
              const nextGeneration = generation + (options.advanceGeneration ? 1 : 0);
              let index = 0;
              let practiceRevisionEpoch = 0;
              const enqueue = () => {
                try {
                  let last: IDBRequest | undefined;
                  const end = Math.min(index + 250, decision.operations.length);
                  while (index < end) {
                    const operation = decision.operations[index++];
                    if (!options.stores.includes(operation.storeName)) throw new Error(`Atomic write store was not declared: ${operation.storeName}.`);
                    const store = transaction.objectStore(operation.storeName);
                    if (operation.type === "clear") {
                      last = store.clear();
                      metadata.delete(chronologyMetadataKey(operation.storeName));
                      if (operation.storeName === "drill_sessions") {
                        revisions.clear();
                        metadata.delete(IDBKeyRange.bound("session:", "session;", false, true));
                      }
                      if (operation.storeName === "practice_records" && options.advanceGeneration) {
                        practiceRevisions.clear();
                        practiceRevisionEpoch += 1;
                        metadata.delete(IDBKeyRange.bound("practice:", "practice;", false, true));
                      }
                    } else if (operation.type === "delete") {
                      last = store.delete(operation.key);
                      if (operation.storeName === "drill_sessions") metadata.delete(sessionRevisionKey(String(operation.key)));
                    } else {
                      const value = normalizeStoredTimestamps(operation.storeName, operation.value);
                      last = store.put(value);
                      if (requiresChronologyScan(operation.storeName, value)) {
                        metadata.put({ id: chronologyMetadataKey(operation.storeName), requiresScan: true });
                      }
                      if (operation.storeName === "drill_sessions") {
                        const id = operation.value.id;
                        const request = metadata.get(sessionRevisionKey(id));
                        request.onsuccess = () => {
                          const revision = (revisions.get(id) ?? request.result?.revision ?? 0) + 1;
                          revisions.set(id, revision);
                          metadata.put({ id: sessionRevisionKey(id), revision });
                        };
                      }
                    }
                    if (operation.storeName === "practice_records" && operation.type !== "clear") {
                      const id = String(operation.type === "put" ? operation.value.id : operation.key);
                      // A replacement clear retired every old story and its revision.
                      if (isPrivateDraftKey(id) || (operation.type === "put" && operation.value.kind === "fit_story") ||
                          (practiceRevisionEpoch === 0 && records.practice_records?.some((record) => record.id === id && record.kind === "fit_story"))) {
                        const revisionEpoch = practiceRevisionEpoch;
                        const request = metadata.get(practiceRevisionKey(id));
                        request.onsuccess = () => {
                          if (revisionEpoch !== practiceRevisionEpoch) return;
                          const revision = (practiceRevisions.get(id) ?? request.result?.revision ?? 0) + 1;
                          practiceRevisions.set(id, revision);
                          // Retain deletion revisions so stale editors cannot recreate private work.
                          metadata.put({ id: practiceRevisionKey(id), revision });
                        };
                      }
                    }
                  }
                  if (index < decision.operations.length && last !== undefined) last.onsuccess = enqueue;
                } catch (error) { abort(error); }
              };
              if (options.advanceGeneration || decision.operations.length > 0) {
                metadata.put({
                  id: lifecycleMetadataKey,
                  generation: nextGeneration,
                  revision: revision + 1,
                  personalRevision: options.advanceGeneration ? 0 : personalRevision + (decision.operations.some(affectsPersonalData) ? 1 : 0)
                });
              }
              enqueue();
            } catch (error) { abort(error); }
          };
          for (const storeName of Object.keys(reads) as AppStoreName[]) {
            const keys = reads[storeName]!;
            const values: unknown[] = [];
            (records as Record<string, unknown[]>)[storeName] = values;
            for (const key of keys === "all" ? [undefined] : keys) {
              remaining += 1;
              const request = key === undefined ? transaction.objectStore(storeName).getAll() : transaction.objectStore(storeName).get(key);
              request.onsuccess = () => {
                try {
                  if (key === undefined) (records as Record<string, unknown[]>)[storeName] = request.result;
                  else if (request.result !== undefined) values.push(request.result);
                  done();
                } catch (error) { abort(error); }
              };
            }
          }
          const sessionKeys = reads.drill_sessions;
          if (sessionKeys !== undefined) {
            remaining += 1;
            if (sessionKeys === "all") {
              const request = metadata.getAll();
              request.onsuccess = () => {
                for (const record of request.result) if (record.id.startsWith("session:")) revisions.set(record.id.slice(8), record.revision);
                done();
              };
            } else {
              for (const id of sessionKeys) {
                remaining += 1;
                const request = metadata.get(sessionRevisionKey(id));
                request.onsuccess = () => { revisions.set(id, request.result?.revision ?? 0); done(); };
              }
              done();
            }
          }
          const practiceKeys = reads.practice_records;
          if (practiceKeys !== undefined) {
            remaining += 1;
            if (practiceKeys === "all") {
              const request = metadata.getAll();
              request.onsuccess = () => {
                for (const record of request.result) if (record.id.startsWith("practice:")) practiceRevisions.set(record.id.slice(9), record.revision);
                done();
              };
            } else {
              for (const id of practiceKeys) {
                remaining += 1;
                const request = metadata.get(practiceRevisionKey(id));
                request.onsuccess = () => { practiceRevisions.set(id, request.result?.revision ?? 0); done(); };
              }
              done();
            }
          }
          done();
        } catch (error) { abort(error); }
      };
    });
  }

  close(): void {
    this.closedForWrites = true;
    this.unsubscribe();
    if (this.databasePromise === undefined) {
      return;
    }

    void this.databasePromise.then((database) => database.close(), () => undefined);
    this.databasePromise = undefined;
  }

  private async runStoreRequest<TStore extends AppStoreName, TResult>(
    storeName: TStore,
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<TResult>
  ): Promise<TResult> {
    const database = await this.openDatabase();
    if (mode === "readwrite") this.assertWritable();

    return new Promise<TResult>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      if (mode === "readwrite") this.trackWrite(transaction);
      let result: TResult;

      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error ?? new Error(`IndexedDB transaction failed: ${storeName}.`));
      transaction.onabort = () => reject(transaction.error ?? new Error(`IndexedDB transaction failed: ${storeName}.`));

      try {
        const request = action(transaction.objectStore(storeName));

        request.onsuccess = () => {
          result = request.result;
        };
        request.onerror = () => {
          reject(request.error ?? new Error(`IndexedDB request failed: ${storeName}.`));
        };
      } catch (error) {
        reject(error);
      }
    });
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.databasePromise === undefined) {
      const pending = openIndexedDbDatabase(this.indexedDbFactory, () => {
        if (this.databasePromise === pending) this.databasePromise = undefined;
      });
      this.databasePromise = pending;
      void pending.catch(() => {
        if (this.databasePromise === pending) this.databasePromise = undefined;
      });
    }

    return this.databasePromise;
  }

  private assertWritable(): void {
    if (this.invalidated) throw new Error("Local data changed. Reload before saving new work.");
    if (this.closedForWrites) throw new Error("Storage connection is closed. Open a new connection before saving.");
  }

  private trackWrite(transaction: IDBTransaction): void {
    this.writes.add(transaction);
    const remove = () => this.writes.delete(transaction);
    transaction.addEventListener("complete", remove, { once: true });
    transaction.addEventListener("abort", remove, { once: true });
  }
}

function openIndexedDbDatabase(indexedDbFactory: IDBFactory, onClosed: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDbFactory.open(appDatabaseName, appDatabaseVersion);
    let rejected = false;
    let upgradeFailure: unknown;
    const fail = (error: unknown) => {
      rejected = true;
      reject(error);
    };

    request.onupgradeneeded = (event) => {
      const abortUpgrade = (error: unknown) => {
        upgradeFailure ??= error;
        try { request.transaction?.abort(); } catch { /* The open error handler reports an aborted upgrade. */ }
      };
      try { upgradeDatabase(request.result, request.transaction, event.oldVersion, abortUpgrade); }
      catch (error) { abortUpgrade(error); }
    };
    request.onsuccess = () => {
      const database = request.result;

      if (rejected) {
        database.close();
        return;
      }

      database.onversionchange = () => {
        database.close();
        onClosed();
      };
      database.onclose = onClosed;
      resolve(database);
    };
    request.onerror = () => fail(upgradeFailure ?? request.error ?? new Error(`Unable to open IndexedDB database "${appDatabaseName}".`));
    request.onblocked = () => fail(new Error(`IndexedDB database "${appDatabaseName}" is blocked by another tab.`));
  });
}

function upgradeDatabase(database: IDBDatabase, transaction: IDBTransaction | null, oldVersion: number, abortUpgrade: (error: unknown) => void): void {
  if (!database.objectStoreNames.contains(appCoordinationStoreName)) {
    database.createObjectStore(appCoordinationStoreName, { keyPath: "id" }).put({ id: lifecycleMetadataKey, generation: 0 });
  }
  if (database.objectStoreNames.contains("drill_presets")) {
    database.deleteObjectStore("drill_presets");
  }

  for (const storeName of appStoreNames) {
    if (!database.objectStoreNames.contains(storeName)) {
      database.createObjectStore(storeName, { keyPath: "id" });
    }
  }

  if (transaction === null) {
    throw new Error("IndexedDB upgrade transaction is unavailable.");
  }

  const benchmarkStore = transaction.objectStore("benchmark_results");
  if (!benchmarkStore.indexNames.contains(appStoreIndexNames.benchmark_results)) {
    benchmarkStore.createIndex(appStoreIndexNames.benchmark_results, ["completedAt", "id"]);
  }

  const drillSessionStore = transaction.objectStore("drill_sessions");
  if (!drillSessionStore.indexNames.contains(drillDraftIndexName)) {
    drillSessionStore.createIndex(drillDraftIndexName, "draftKey");
  }
  if (!drillSessionStore.indexNames.contains(appStoreIndexNames.drill_sessions)) {
    drillSessionStore.createIndex(appStoreIndexNames.drill_sessions, ["updatedAt", "id"]);
  }

  const responseStore = transaction.objectStore("responses");
  if (!responseStore.indexNames.contains(appStoreIndexNames.responses)) {
    responseStore.createIndex(appStoreIndexNames.responses, ["submittedAt", "id"]);
  }

  const packStore = transaction.objectStore("question_packs");
  if (!packStore.indexNames.contains(appStoreIndexNames.question_packs)) {
    packStore.createIndex(appStoreIndexNames.question_packs, ["importedAt", "id"]);
  }

  const practiceStore = transaction.objectStore("practice_records");
  if (!practiceStore.indexNames.contains(practiceRecordIndexes.kind)) {
    practiceStore.createIndex(practiceRecordIndexes.kind, "kind");
  }
  if (!practiceStore.indexNames.contains(practiceRecordIndexes.kindModule)) {
    practiceStore.createIndex(practiceRecordIndexes.kindModule, ["kind", "module"]);
  }

  if (oldVersion < 11) {
    const metadata = transaction.objectStore(appCoordinationStoreName);
    for (const storeName of appStoreNames) {
      metadata.delete(chronologyMetadataKey(storeName));
      const request = transaction.objectStore(storeName).openCursor();
      request.onerror = () => abortUpgrade(request.error ?? new Error(`Timestamp migration failed: ${storeName}.`));
      request.onsuccess = () => {
        try {
          const cursor = request.result;
          if (cursor === null) return;
          const original = cursor.value;
          const value = normalizeStoredTimestamps(storeName, original);
          if (value !== original) {
            const update = cursor.update(value);
            update.onerror = () => abortUpgrade(update.error ?? new Error(`Timestamp migration update failed: ${storeName}.`));
          }
          if (requiresChronologyScan(storeName, value)) metadata.put({ id: chronologyMetadataKey(storeName), requiresScan: true });
          cursor.continue();
        } catch (error) { abortUpgrade(error); }
      };
    }
  }
}
