import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LocalizedAppShell, returnToNeutralRoute } from "@/components/LocalizedAppShell";
import { FitPracticeView } from "@/features/case-practice/fit/FitPracticeView";
import { publishLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import { localPreferenceKeys } from "@/features/settings/localDataInventory";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/features/offline/OfflineStatusIndicator", () => ({ OfflineStatusIndicator: () => null }));

describe("invalidating an open page", () => {
  it("unmounts private controls and drops the unload warning synchronously", async () => {
    const storage = new MemoryAppStorage();
    render(<LocalizedAppShell><FitPracticeView storageFactory={() => storage} /></LocalizedAppShell>);
    await screen.findByText("Add a story above, then save it or rehearse without saving.");
    fireEvent.change(screen.getByLabelText("Story title"), { target: { value: "Private draft" } });
    const unload = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(unload()).toBe(false);
    act(() => {
      publishLocalDataInvalidation("personal_data_cleared", { broadcastChannelFactory: null });
      expect(screen.queryByDisplayValue("Private draft")).not.toBeInTheDocument();
      expect(unload()).toBe(true);
    });
  });

  it.each([
    { kind: "all_data_cleared", message: "Saved records were cleared, but these preferences could not be removed: Theme." },
    { kind: "progress_replaced", message: "Progress restored, but these preferences could not be saved: Theme." },
    { kind: "personal_data_cleared", message: "Personal data was cleared here" }
  ] as const)("retains partial $kind notices across the neutral redirect", async ({ kind, message }) => {
    const replace = vi.fn();
    returnToNeutralRoute({ replace }, {
      kind,
      tabsUnavailable: true,
      failedPreferenceKeys: kind === "personal_data_cleared" ? [] : [localPreferenceKeys[1], "secret"]
    });
    const url = replace.mock.calls[0][0];
    expect(url).not.toContain("secret");
    window.history.replaceState(null, "", url);
    const view = render(<LocalizedAppShell><main>Dashboard</main></LocalizedAppShell>);
    const warning = await screen.findByText(/other open tabs could not be notified/i);
    expect(warning).toHaveTextContent(message);
    expect(window.location.hash).toBe("");
    view.unmount();
    render(<LocalizedAppShell><main>Dashboard</main></LocalizedAppShell>);
    expect(screen.queryByText(/other open tabs could not be notified/i)).not.toBeInTheDocument();
  });
});
