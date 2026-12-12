import { describe, expect, it, vi } from "vitest";
import { subscribeToLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import { readLocalDataRecordInventory } from "@/features/settings/localDataRecordInventory";

import { createDrillSettings } from "@/features/drills/drillSettings";
import {
  createUserSettingsRecord,
  defaultUserSettingsId,
  loadUserDrillSettings,
  resetLocalData,
  saveUserDrillSettings
} from "@/features/settings/settingsPersistence";
import type { QuestionPackRecord } from "@/lib/storage/appStorageTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

describe("settings persistence", () => {
  it("stores and loads drill settings from the user settings store", async () => {
    const storage = new MemoryAppStorage();
    const settings = createDrillSettings({
      feedbackMode: "retry_first",
      questionCount: 8,
      tags: ["addition"]
    });

    await saveUserDrillSettings(storage, settings, "2026-06-02T00:00:00.000Z");

    expect(await storage.get("user_settings", defaultUserSettingsId)).toEqual(
      createUserSettingsRecord(settings, "2026-06-02T00:00:00.000Z")
    );
    expect(await loadUserDrillSettings(storage)).toEqual(settings);
  });

  it("returns undefined when no drill settings have been saved", async () => {
    await expect(loadUserDrillSettings(new MemoryAppStorage())).resolves.toBeUndefined();
  });

  it("clears local progress without removing question packs", async () => {
    const storage = new MemoryAppStorage();
    const questionPack = questionPackRecord();

    await storage.put("user_settings", createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), "now"));
    await storage.put("question_packs", questionPack);
    await resetLocalData(storage, await readLocalDataRecordInventory(storage));

    expect(await storage.getAll("user_settings")).toEqual([]);
    expect(await storage.getAll("question_packs")).toEqual([questionPack]);
  });

  it("requires renewed consent for a same-count settings save, even during inventory reads", async () => {
    const storage = new MemoryAppStorage();
    await saveUserDrillSettings(storage, createDrillSettings({ questionCount: 3 }));
    const changed = createDrillSettings({ questionCount: 5 });
    vi.spyOn(storage, "count").mockImplementationOnce(async () => {
      await saveUserDrillSettings(storage, changed);
      return 0;
    });
    const reviewed = await readLocalDataRecordInventory(storage);
    await expect(resetLocalData(storage, reviewed)).rejects.toMatchObject({ reason: "revision" });
    expect(await storage.getGeneration()).toBe(0);
    expect(await loadUserDrillSettings(storage)).toEqual(changed);
    await resetLocalData(storage, await readLocalDataRecordInventory(storage));
    expect(await loadUserDrillSettings(storage)).toBeUndefined();
  });

  it("keeps all progress intact if a reset fails, and invalidates only after success", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToLocalDataInvalidation(listener);
    const storage = new MemoryAppStorage(4);
    const settings = createUserSettingsRecord(createDrillSettings(), "2026-09-07T12:00:00.000Z");
    await storage.put("user_settings", settings);
    await expect(resetLocalData(storage, await readLocalDataRecordInventory(storage))).rejects.toThrow("Injected atomic mutation failure");
    expect(await storage.get("user_settings", "default")).toEqual(settings);
    expect(listener).not.toHaveBeenCalled();
    const empty = new MemoryAppStorage();
    await resetLocalData(empty, await readLocalDataRecordInventory(empty));
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ kind: "progress_replaced" }));
    unsubscribe();
  });
});

function questionPackRecord(): QuestionPackRecord {
  return {
    id: "pack-1",
    format: "math-drill-question-pack",
    schemaVersion: 2,
    kind: "fixed_numeric",
    packVersion: "1.0.0",
    title: "Custom arithmetic",
    questions: [],
    importedAt: "2026-06-02T00:00:00.000Z"
  };
}
