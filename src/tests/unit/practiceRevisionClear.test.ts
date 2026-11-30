import { describe, expect, it } from "vitest";

import { createFitStoryRecord } from "@/features/case-practice/fit/fitPractice";
import { deleteFitStory, saveFitStory } from "@/features/case-practice/practiceRecords";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

function story() {
  return createFitStoryRecord({ title: "Launch", competency: "leadership", situation: "Delay", task: "Recover", action: "Plan", result: "Delivered", reflection: "Align" }, "2026-11-30T12:00:00.000Z", "private arbitrary ID");
}

async function token(storage: MemoryAppStorage) {
  return storage.atomic({ stores: [], reads: { practice_records: [story().id] } }, (view) => ({ operations: [], result: view.practiceRecordToken(story().id) }));
}

describe("private revision cleanup", () => {
  it("retains ordinary deletion and store-clear tombstones to reject stale editors", async () => {
    const storage = new MemoryAppStorage();
    const first = await saveFitStory(storage, story());
    const deleted = await deleteFitStory(storage, story().id, first);
    expect(await token(storage)).toEqual(deleted);
    await expect(saveFitStory(storage, story(), first)).rejects.toMatchObject({ reason: "practice" });
    const recreated = await saveFitStory(storage, story(), deleted);
    await storage.clear("practice_records");
    expect(await token(storage)).toEqual({ generation: 0, revision: recreated.revision, exists: false });
    await expect(saveFitStory(storage, story(), recreated)).rejects.toMatchObject({ reason: "practice" });
  });

  it("forgets private identifiers on clear-all while the generation rejects old tokens", async () => {
    const storage = new MemoryAppStorage();
    const first = await saveFitStory(storage, story());
    await storage.clearAll();
    expect(await token(storage)).toEqual({ generation: 1, revision: 0, exists: false });
    await expect(saveFitStory(storage, story(), first)).rejects.toMatchObject({ reason: "generation" });
    const fresh = await saveFitStory(storage, story(), await token(storage));
    expect(fresh).toEqual({ generation: 1, revision: 1, exists: true });
  });

  it("resets replacement revisions and preserves atomic rollback", async () => {
    const storage = new MemoryAppStorage();
    await saveFitStory(storage, story());
    await storage.replaceSnapshot({ practice_records: [story()] });
    expect(await token(storage)).toEqual({ generation: 1, revision: 1, exists: true });
    const failing = new MemoryAppStorage(1);
    await failing.put("practice_records", story());
    const before = await token(failing);
    await expect(failing.mutate([{ storeName: "practice_records", type: "clear" }, { storeName: "responses", type: "clear" }], { advanceGeneration: true })).rejects.toThrow("Injected atomic mutation failure");
    expect(await token(failing)).toEqual(before);
    expect(await failing.get("practice_records", story().id)).toEqual(story());
  });

  it("prunes revisions produced earlier in the same generation-advancing transaction", async () => {
    const storage = new MemoryAppStorage();
    await storage.mutate([{ storeName: "practice_records", type: "put", value: story() }, { storeName: "practice_records", type: "clear" }], { advanceGeneration: true });
    expect(await token(storage)).toEqual({ generation: 1, revision: 0, exists: false });
    await storage.mutate([{ storeName: "practice_records", type: "put", value: story() }, { storeName: "practice_records", type: "clear" }, { storeName: "practice_records", type: "put", value: story() }], { advanceGeneration: true });
    expect(await token(storage)).toEqual({ generation: 2, revision: 1, exists: true });
  });
});
