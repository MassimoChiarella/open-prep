import { describe, expect, it, vi } from "vitest";

import { clearAllSavedAppData, previewAllSavedAppData } from "@/features/settings/localDataClear";
import { localPreferenceKeys } from "@/features/settings/localDataInventory";
import { appStoreNames, type AppStoreName } from "@/lib/storage/appStorageTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

describe("clear all saved app data", () => {
  it("previews every affected category with native counts and bounded private scans", async () => {
    const storage = new MemoryAppStorage();
    const preferences = new TestPreferenceStorage();
    await seedEveryStore(storage);
    await storage.put("practice_records", {
      id: "fit-story-2",
      kind: "fit_story"
    } as never);
    await storage.put("practice_records", {
      id: "prep-profile-2",
      kind: "prep_profile"
    } as never);
    await storage.put("market_sizing_attempts", {
      id: "market-note-2",
      note: "Private note"
    } as never);
    preferences.setItem(localPreferenceKeys[0], "fr");
    preferences.setItem(localPreferenceKeys[2], "untimed");
    const snapshot = vi.spyOn(storage, "getSnapshot");
    const count = vi.spyOn(storage, "count");
    const scan = vi.spyOn(storage, "scan");

    await expect(previewAllSavedAppData(storage, { preferenceStorage: preferences })).resolves.toEqual({
      generation: 0,
      revision: appStoreNames.length + 3,
      indexedDbRecords: appStoreNames.length + 3,
      installedPacks: 1,
      personalItems: 3,
      preferenceCount: 2,
      preferenceValues: ["fr", null, "untimed", null],
      preferencesAvailable: true
    });
    expect(snapshot).not.toHaveBeenCalled();
    expect(count.mock.calls.map(([storeName]) => storeName)).toEqual(appStoreNames);
    expect(scan.mock.calls.map(([storeName]) => storeName)).toEqual(["practice_records", "market_sizing_attempts"]);
  });

  it("keeps same-count changes to records or preferences and asks for new consent", async () => {
    const storage = new MemoryAppStorage();
    const preferenceStorage = new TestPreferenceStorage();
    const publishInvalidation = vi.fn(() => "storage" as const);
    await storage.put("question_packs", { id: "pack", title: "Original" } as never);
    preferenceStorage.setItem(localPreferenceKeys[0], "fr");
    const reviewed = await previewAllSavedAppData(storage, { preferenceStorage });
    await storage.put("question_packs", { id: "pack", title: "Replacement" } as never);
    await expect(clearAllSavedAppData(storage, { reviewed, preferenceStorage, publishInvalidation })).rejects.toMatchObject({ reason: "revision" });
    const updated = await previewAllSavedAppData(storage, { preferenceStorage });
    preferenceStorage.setItem(localPreferenceKeys[0], "en");
    await expect(clearAllSavedAppData(storage, { reviewed: updated, preferenceStorage, publishInvalidation })).rejects.toMatchObject({ reason: "revision" });
    expect((await storage.get("question_packs", "pack"))?.title).toBe("Replacement");
    expect(await storage.getGeneration()).toBe(0);
    expect(preferenceStorage.removalAttempts).toEqual([]);
    expect(publishInvalidation).not.toHaveBeenCalled();

    const renewed = await previewAllSavedAppData(storage, { preferenceStorage });
    await clearAllSavedAppData(storage, { reviewed: renewed, preferenceStorage, publishInvalidation });
    expect(await storage.count("question_packs")).toBe(0);
    expect(preferenceStorage.getItem(localPreferenceKeys[0])).toBeNull();
    expect(publishInvalidation).toHaveBeenCalledOnce();
  });

  it("retains a preference changed while IndexedDB commits and reports partial completion", async () => {
    const storage = new MemoryAppStorage();
    const preferenceStorage = new TestPreferenceStorage();
    const key = localPreferenceKeys[0];
    preferenceStorage.setItem(key, "fr");
    const reviewed = await previewAllSavedAppData(storage, { preferenceStorage });
    const pending = clearAllSavedAppData(storage, { reviewed, preferenceStorage, publishInvalidation: () => "storage" });
    preferenceStorage.setItem(key, "en");
    await expect(pending).resolves.toMatchObject({ status: "partial", preferences: { failedKeys: [key] } });
    expect(preferenceStorage.getItem(key)).toBe("en");
  });

  it("atomically clears every store, then every preference, and publishes success", async () => {
    const storage = new MemoryAppStorage();
    const preferences = new TestPreferenceStorage();
    const publishInvalidation = vi.fn(() => "broadcast_channel" as const);
    await seedEveryStore(storage);
    for (const key of localPreferenceKeys) preferences.setItem(key, `value:${key}`);

    const result = await clearAllSavedAppData(storage, {
      reviewed: await previewAllSavedAppData(storage, { preferenceStorage: preferences }),
      preferenceStorage: preferences,
      publishInvalidation
    });

    for (const storeName of appStoreNames) expect(await storage.count(storeName)).toBe(0);
    for (const key of localPreferenceKeys) expect(preferences.getItem(key)).toBeNull();
    expect(preferences.removalAttempts).toEqual(localPreferenceKeys);
    expect(publishInvalidation).toHaveBeenCalledOnce();
    expect(publishInvalidation).toHaveBeenCalledWith("all_data_cleared");
    expect(result).toEqual({
      database: "cleared",
      invalidation: { delivery: "broadcast_channel", status: "published" },
      preferences: { failedKeys: [], status: "cleared" },
      status: "complete"
    });
  });

  it("leaves all stores and preferences untouched when the atomic database clear fails", async () => {
    const storage = new MemoryAppStorage(1);
    const preferences = new TestPreferenceStorage();
    const publishInvalidation = vi.fn(() => "broadcast_channel" as const);
    await seedEveryStore(storage);
    for (const key of localPreferenceKeys) preferences.setItem(key, `value:${key}`);

    await expect(clearAllSavedAppData(storage, {
      reviewed: await previewAllSavedAppData(storage, { preferenceStorage: preferences }),
      preferenceStorage: preferences,
      publishInvalidation
    })).rejects.toThrow("Injected atomic mutation failure at operation 1.");

    for (const storeName of appStoreNames) expect(await storage.count(storeName)).toBe(1);
    for (const key of localPreferenceKeys) {
      expect(preferences.getItem(key)).toBe(`value:${key}`);
    }
    expect(preferences.removalAttempts).toEqual([]);
    expect(publishInvalidation).not.toHaveBeenCalled();
  });

  it("reports every failed preference removal while invalidating stale app state", async () => {
    const storage = new MemoryAppStorage();
    const failedKey = localPreferenceKeys[1];
    const preferences = new TestPreferenceStorage(new Set([failedKey]));
    const publishInvalidation = vi.fn(() => "storage" as const);
    await seedEveryStore(storage);
    for (const key of localPreferenceKeys) preferences.setItem(key, `value:${key}`);

    const result = await clearAllSavedAppData(storage, {
      reviewed: await previewAllSavedAppData(storage, { preferenceStorage: preferences }),
      preferenceStorage: preferences,
      publishInvalidation
    });

    for (const storeName of appStoreNames) expect(await storage.count(storeName)).toBe(0);
    expect(preferences.removalAttempts).toEqual(localPreferenceKeys);
    expect(preferences.getItem(failedKey)).toBe(`value:${failedKey}`);
    expect(preferences.getItem(localPreferenceKeys[0])).toBeNull();
    expect(preferences.getItem(localPreferenceKeys[2])).toBeNull();
    expect(publishInvalidation).toHaveBeenCalledWith("all_data_cleared");
    expect(result).toEqual({
      database: "cleared",
      invalidation: { delivery: "storage", status: "published" },
      preferences: { failedKeys: [failedKey], status: "partial" },
      status: "partial"
    });
  });

  it("reports an unavailable or failed invalidation without claiming complete success", async () => {
    const unavailableStorage = new MemoryAppStorage();
    const failedStorage = new MemoryAppStorage();
    const preferences = new TestPreferenceStorage();

    await expect(clearAllSavedAppData(unavailableStorage, {
      reviewed: await previewAllSavedAppData(unavailableStorage, { preferenceStorage: preferences }),
      preferenceStorage: preferences,
      publishInvalidation: () => "unavailable"
    })).resolves.toMatchObject({
      invalidation: { delivery: "unavailable", status: "unavailable" },
      status: "partial"
    });
    await expect(clearAllSavedAppData(failedStorage, {
      reviewed: await previewAllSavedAppData(failedStorage, { preferenceStorage: preferences }),
      preferenceStorage: preferences,
      publishInvalidation: () => {
        throw new Error("Injected publish failure.");
      }
    })).resolves.toMatchObject({
      invalidation: { status: "failed" },
      status: "partial"
    });
  });

  it("never accesses the network", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const storage = new MemoryAppStorage();
    const preferenceStorage = new TestPreferenceStorage();
    await clearAllSavedAppData(storage, {
      reviewed: await previewAllSavedAppData(storage, { preferenceStorage }),
      preferenceStorage,
      publishInvalidation: () => "storage"
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

async function seedEveryStore(storage: MemoryAppStorage): Promise<void> {
  for (const storeName of appStoreNames) {
    await seedStore(storage, storeName);
  }
}

async function seedStore(storage: MemoryAppStorage, storeName: AppStoreName): Promise<void> {
  await storage.put(storeName, { id: `record:${storeName}` } as never);
}

class TestPreferenceStorage {
  readonly removalAttempts: string[] = [];
  private readonly values = new Map<string, string>();

  constructor(private readonly failingKeys = new Set<string>()) {}

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  removeItem(key: string): void {
    this.removalAttempts.push(key);
    if (this.failingKeys.has(key)) throw new Error(`Injected removal failure for ${key}.`);
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}
