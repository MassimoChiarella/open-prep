import { describe, expect, it, vi } from "vitest";

import { loadInProgressDrillSession } from "@/features/drills/drillPersistence";
import { createDrillSession } from "@/features/drills/sessionFactory";
import type { StoredDrillSession } from "@/lib/storage/appStorageTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

function draft(id: string, updatedAt: string, draftKey = "requested"): StoredDrillSession {
  const created = createDrillSession({ seed: id, startedAt: "2026-11-30T12:00:00.000Z", settings: { questionCount: 1, tags: ["addition"] } });
  return { ...created.session, id, questions: created.questions, draftKey, updatedAt };
}

describe("draft-key lookup", () => {
  it("selects only usable matching drafts by absolute chronology and IndexedDB ID ties", async () => {
    const storage = new MemoryAppStorage();
    for (const record of [
      draft("offset", "2026-11-30T10:00:00-04:00"), draft("older", "2026-11-30T13:00:00Z"),
      draft("tie_Z", "+010000-01-01T00:00:00.000Z"), draft("tie_a", "+010000-01-01T00:00:00.000Z"),
      draft("unrelated", "+020000-01-01T00:00:00.000Z", "other"),
      { ...draft("empty", "+020000-01-01T00:00:00.000Z"), questions: [] },
      { ...draft("completed", "+020000-01-01T00:00:00.000Z"), score: { accuracy: 1, averageTimeSeconds: 1, categoryBreakdown: [], correctCount: 1, errorBreakdown: [], incorrectCount: 0, totalScore: 100 } }
    ]) storage.seedLegacy("drill_sessions", record);
    const found = await storage.getLatestDrillDraft("requested");
    expect(found?.id).toBe("tie_a");
    found!.questions!.length = 0;
    expect((await storage.getLatestDrillDraft("requested"))?.questions).toHaveLength(1);
    expect(await storage.getLatestDrillDraft("missing")).toBeUndefined();
    await storage.delete("drill_sessions", "tie_a");
    await storage.delete("drill_sessions", "tie_Z");
    expect((await storage.getLatestDrillDraft("requested"))?.id).toBe("offset");
  });

  it("loads through the targeted query and pairs the current record with its atomic revision", async () => {
    const storage = new MemoryAppStorage();
    const original = draft("resumable", "2026-11-30T12:00:00.000Z");
    storage.seedLegacy("drill_sessions", original);
    for (let index = 0; index < 600; index += 1) storage.seedLegacy("drill_sessions", draft(`unrelated-${index}`, "2026-11-30T13:00:00.000Z", "other"));
    vi.spyOn(storage, "getPage").mockRejectedValue(new Error("Unexpected history page"));
    vi.spyOn(storage, "getAll").mockRejectedValue(new Error("Unexpected full history"));
    const getCurrent = storage.getDrillSession.bind(storage);
    vi.spyOn(storage, "getDrillSession").mockImplementationOnce(async (id) => {
      await storage.put("drill_sessions", { ...original, activeQuestionStartedAt: "2026-11-30T12:01:00.000Z", updatedAt: "2026-11-30T12:01:00.000Z" });
      return getCurrent(id);
    });
    const resumed = await loadInProgressDrillSession(storage, "requested");
    expect(resumed).toMatchObject({ session: { id: original.id }, token: { revision: 2, generation: 0, exists: true }, questionStartedAtMs: Date.parse("2026-11-30T12:01:00.000Z") });
    expect(storage.getPage).not.toHaveBeenCalled();
    expect(storage.getAll).not.toHaveBeenCalled();
  });

  it.each(["deleted", "completed", "moved", "empty"])("does not resume a candidate that became %s before the paired read", async (change) => {
    const storage = new MemoryAppStorage();
    const original = draft("changed", "2026-11-30T12:00:00.000Z");
    storage.seedLegacy("drill_sessions", original);
    const getCurrent = storage.getDrillSession.bind(storage);
    vi.spyOn(storage, "getDrillSession").mockImplementationOnce(async (id) => {
      if (change === "deleted") await storage.delete("drill_sessions", id);
      else await storage.put("drill_sessions", {
        ...original,
        ...(change === "completed" ? { score: { accuracy: 1, averageTimeSeconds: 1, categoryBreakdown: [], correctCount: 1, errorBreakdown: [], incorrectCount: 0, totalScore: 100 } } : {}),
        ...(change === "moved" ? { draftKey: "other" } : {}),
        ...(change === "empty" ? { questions: [] } : {})
      });
      return getCurrent(id);
    });
    expect(await loadInProgressDrillSession(storage, "requested")).toBeUndefined();
  });
});
