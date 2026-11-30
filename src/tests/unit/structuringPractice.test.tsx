import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StructuringPractice } from "@/features/case-practice/structuring/StructuringPractice";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

afterEach(() => vi.restoreAllMocks());

it("focuses a new structure review without stealing focus when its save finishes", async () => {
  const storage = new MemoryAppStorage();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const originalPut = storage.put.bind(storage);
  vi.spyOn(storage, "put").mockImplementationOnce(async (store, value) => { await pending; await originalPut(store, value); });
  render(<StructuringPractice storageFactory={() => storage} />);
  function scoreStructure() {
    fireEvent.click(screen.getAllByRole("radio")[0]);
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    const submit = screen.getByRole("button", { name: "Score Structure", exact: true });
    submit.focus();
    fireEvent.submit(submit.closest("form")!);
  }
  scoreStructure();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Structure review", exact: true })).toHaveFocus());
  const back = screen.getByRole("link", { name: "Back to Case Practice", exact: true });
  back.focus();
  await act(async () => { release(); });
  expect(back).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Retry Case", exact: true }));
  scoreStructure();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Structure review", exact: true })).toHaveFocus());
});
