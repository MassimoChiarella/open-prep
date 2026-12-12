import { describe, expect, it, vi } from "vitest";

import { readAndValidateCompleteRestore } from "@/features/settings/completeBackupRestoreData";
import { createCompleteBackupSet, serializeCompleteBackupFile } from "@/features/settings/completeBackupSet";
import { completeBackupStoreNames } from "@/features/settings/localDataInventory";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

describe("backup file parsing", () => {
  it("reads and validates selected files in numbered order through the restore path", async () => {
    const exportedAt = "2026-10-17T12:00:00.000Z";
    const snapshot = await new MemoryAppStorage().getSnapshot(completeBackupStoreNames);
    snapshot.market_sizing_attempts = Array.from({ length: 5_001 }, (_, index) => ({
      id: `attempt-${index}`, templateId: "estimate", startedAt: exportedAt
    }));
    const parts = await createCompleteBackupSet(snapshot, { exportedAt });
    const files = parts.map((part, index) => new File([serializeCompleteBackupFile(part)], `part-${index + 1}.json`));
    expect(files).toHaveLength(2);
    const result = await readAndValidateCompleteRestore([...files].reverse());
    if (result.status === "invalid") throw new Error(result.errors.join(" "));
    expect(result.sourceBytes).toBe(files[0].size + files[1].size);
    expect(result.backups.map((backup) => backup.sections.progress.stores.market_sizing_attempts[0].id))
      .toEqual(["attempt-0", "attempt-5000"]);
  });

  it("reports malformed JSON and rejects well-formed files outside the backup schema", async () => {
    await expect(readAndValidateCompleteRestore([new File(["{"], "broken.json")]))
      .rejects.toThrow("Complete backup must contain valid JSON.");
    await expect(readAndValidateCompleteRestore([new File(["{}"], "empty.json")]))
      .resolves.toMatchObject({ status: "invalid" });
  });

  it("stops between files when the selection is superseded", async () => {
    const controller = new AbortController();
    const first = new File([], "first.json");
    const second = new File([], "second.json");
    const readSecond = vi.fn();
    Object.defineProperty(first, "text", { value: async () => { controller.abort(); return "{}"; } });
    Object.defineProperty(second, "text", { value: readSecond });
    await expect(readAndValidateCompleteRestore([first, second], controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(readSecond).not.toHaveBeenCalled();
  });
});
