import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { PrepPlanView } from "@/features/case-practice/plan/PrepPlanView";
import * as prepPlan from "@/features/case-practice/plan/prepPlan";
import { publishLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

describe("PrepPlanView", () => {
  it("reuses the history snapshot and skips ranking edits to reference-only firms", async () => {
    const storage = new MemoryAppStorage();
    const summary = vi.spyOn(prepPlan, "summarizeOrderedAttempts");
    const roadmap = vi.spyOn(prepPlan, "createWeeklyPrepRoadmap");
    try {
      render(<PrepPlanView storageFactory={() => storage} />);
      const firms = await screen.findByRole("textbox", { name: /^Target firms/ });
      fireEvent.change(firms, { target: { value: "A" } });
      fireEvent.change(firms, { target: { value: "ACME" } });
      expect(roadmap).toHaveBeenCalledTimes(1);
      fireEvent.change(screen.getByRole("spinbutton", { name: "Practice sessions per week" }), { target: { value: "6" } });
      expect(roadmap).toHaveBeenCalledTimes(2);
      expect(summary).toHaveBeenCalledTimes(1);
    } finally {
      summary.mockRestore();
      roadmap.mockRestore();
    }
  });

  it("rejects a stale weekly target update without overwriting another tab's firms", async () => {
    const storage = new MemoryAppStorage();
    const profile = {
      id: "prep-profile", kind: "prep_profile", targetFirms: ["A"], experienceLevel: "beginner",
      updatedAt: "2026-12-12T00:00:00.000Z", weeklySessions: 5
    } as const;
    await storage.put("practice_records", { ...profile, targetFirms: ["A"] });
    render(<PrepPlanView storageFactory={() => storage} />);
    const weekly = await screen.findByRole("spinbutton", { name: "Practice sessions per week" });
    const updated = { ...profile, targetFirms: ["B"] };
    await storage.put("practice_records", updated);
    fireEvent.change(weekly, { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Update Profile" }));
    expect(await screen.findByText(/Your preparation profile changed in another tab/)).toBeInTheDocument();
    expect(weekly).toHaveValue(6);
    expect(await storage.get("practice_records", "prep-profile")).toEqual(updated);
  });

  it("retains oversized target-firm text for correction without saving a partial profile", async () => {
    const storage = new MemoryAppStorage();
    render(<PrepPlanView storageFactory={() => storage} />);
    const firms = await screen.findByRole("textbox", { name: /^Target firms/ });
    const put = vi.spyOn(storage, "atomic");
    const value = `${"x".repeat(50000)},${"y".repeat(50000)}`;
    fireEvent.change(firms, { target: { value } });
    expect(firms).toHaveValue(value);
    expect(firms).toBeInvalid();
    expect(screen.getByRole("alert")).toHaveTextContent("Use 100,000 characters or fewer for target firms.");
    fireEvent.submit(firms.closest("form")!);
    expect(put).not.toHaveBeenCalled();
    fireEvent.change(firms, { target: { value: "Retained firm" } });
    expect(firms).toBeValid();
    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));
    await screen.findByText("Your preparation profile and weekly target are saved.");
    expect(await storage.get("practice_records", "prep-profile")).toMatchObject({ targetFirms: ["Retained firm"] });
  });

  it("locks every editable control and permits only one pending save", async () => {
    const storage = new MemoryAppStorage();
    const originalAtomic = storage.atomic.bind(storage);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    render(<PrepPlanView storageFactory={() => storage} />);
    const firms = await screen.findByRole("textbox", { name: /^Target firms/ });
    const put = vi.spyOn(storage, "atomic").mockImplementation(async (...args) => {
      await pending;
      return originalAtomic(...args);
    });
    fireEvent.change(firms, { target: { value: "First firm, Second firm" } });
    const form = firms.closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(put).toHaveBeenCalledTimes(1);
    expect(form).toHaveAttribute("aria-busy", "true");
    for (const control of form.querySelectorAll("input, select, button")) expect(control).toBeDisabled();

    await act(async () => { release(); await pending; });
    await screen.findByText("Your preparation profile and weekly target are saved.");
    expect(firms).toBeEnabled();
    expect(firms).toHaveValue("First firm, Second firm");
    expect(form).toHaveAttribute("aria-busy", "false");
  });

  it("retains all draft values after a failed save and allows retry", async () => {
    const storage = new MemoryAppStorage();
    render(<PrepPlanView storageFactory={() => storage} />);
    const firms = await screen.findByRole("textbox", { name: /^Target firms/ });
    vi.spyOn(storage, "atomic").mockRejectedValueOnce(new Error("storage unavailable"));
    fireEvent.change(firms, { target: { value: "Retained firm" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));

    await screen.findByText("Your profile could not be saved. Your current plan preview is still available.");
    expect(firms).toBeEnabled();
    expect(firms).toHaveValue("Retained firm");
    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));
    await screen.findByText("Your preparation profile and weekly target are saved.");
    expect(storage.peekAll("practice_records")).toEqual([expect.objectContaining({ targetFirms: ["Retained firm"] })]);
  });

  it("does not announce a pending save after local data is invalidated", async () => {
    const storage = new MemoryAppStorage();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    render(<PrepPlanView storageFactory={() => storage} />);
    const firms = await screen.findByRole("textbox", { name: /^Target firms/ });
    vi.spyOn(storage, "atomic").mockImplementationOnce(() => pending);
    fireEvent.change(firms, { target: { value: "Discarded profile" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));
    act(() => { publishLocalDataInvalidation("all_data_cleared", { broadcastChannelFactory: null, fallbackStorage: null }); });
    await act(async () => { release(); await pending; });

    expect(screen.queryByText("Your preparation profile and weekly target are saved.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Profile" })).toBeEnabled();
  });

  it("discloses shared-browser exposure and saves every edited profile field in StrictMode", async () => {
    const storage = new MemoryAppStorage();

    render(<StrictMode><PrepPlanView storageFactory={() => storage} /></StrictMode>);

    await screen.findByRole("heading", { name: "Preparation profile" });

    const disclosureText = screen.getByText(
      "Saved preparation profile data is browser-local, unencrypted, and visible to anyone with access to this browser profile."
    );
    const disclosure = disclosureText.closest("#prep-profile-shared-device-disclosure");
    if (!(disclosure instanceof HTMLElement)) throw new Error("Missing profile disclosure container.");

    expect(disclosure).toHaveClass("min-w-0", "grid-cols-[minmax(0,1fr)]", "[overflow-wrap:anywhere]");
    expect(within(disclosure).getByRole("link", { name: "Manage backups and clear saved data in Settings" }))
      .toHaveAttribute("href", "/settings");

    const interviewDate = screen.getByLabelText("Interview date (optional)");
    const targetFirms = screen.getByRole("textbox", { name: /^Target firms \(optional\)/ });
    expect(interviewDate).toHaveAttribute("aria-describedby", "prep-profile-shared-device-disclosure");
    expect(targetFirms).toHaveAttribute(
      "aria-describedby",
      "target-firms-help prep-profile-shared-device-disclosure"
    );
    expect(targetFirms).toHaveAttribute("dir", "auto");

    fireEvent.change(screen.getByRole("combobox", { name: "Experience level" }), { target: { value: "advanced" } });
    fireEvent.change(interviewDate, { target: { value: "2099-12-15" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Practice sessions per week" }), { target: { value: "8" } });
    fireEvent.change(targetFirms, { target: { value: "Long Firm Name, Another Firm" } });
    expect(screen.getByText("Long Firm Name, Another Firm")).toHaveAttribute("dir", "auto");
    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));

    expect(await screen.findByText("Your preparation profile and weekly target are saved.")).toBeInTheDocument();
    expect(storage.peekAll("practice_records")).toEqual([
      expect.objectContaining({
        experienceLevel: "advanced",
        interviewDate: "2099-12-15",
        kind: "prep_profile",
        targetFirms: ["Long Firm Name", "Another Firm"],
        weeklySessions: 8
      })
    ]);
  });
});
