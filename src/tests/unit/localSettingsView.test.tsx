import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDrillSettings } from "@/features/drills/drillSettings";
import { localePreferenceStorageKey } from "@/features/i18n/i18n";
import { createCompleteBackupFromStorage, createCompleteBackupFilesFromStorage } from "@/features/settings/completeBackupStorage";
import { serializeCompleteBackupFile } from "@/features/settings/completeBackupSet";
import { publishLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import { createLocalProgressExport, serializeLocalProgressExport } from "@/features/settings/localProgressExport";
import { createUserSettingsRecord } from "@/features/settings/settingsPersistence";
import { LocalSettingsView } from "@/features/settings/LocalSettingsView";
import { themePreferenceStorageKey } from "@/features/theme/theme";
import { timingAccommodationPreferenceKey } from "@/features/timing/timingAccommodationPreference";
import { appStoreNames } from "@/lib/storage/appStorageTypes";
import progressExportV4 from "@/tests/fixtures/storage-history/progress-export-v4.json";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

describe("LocalSettingsView", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/settings");
    window.localStorage.clear();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });

  afterEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window.navigator, "storage", { configurable: true, value: undefined });
    vi.restoreAllMocks();
  });

  it("keeps saved preferences primary and explains that drill edits are launch-specific", async () => {
    const storage = new MemoryAppStorage();

    render(<LocalSettingsView storageFactory={() => storage} />);

    const appearance = screen.getByTestId("settings-appearance");
    const preferences = screen.getByTestId("settings-preferences");

    expect(within(appearance).getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    expect(within(appearance).getByRole("combobox", { name: "Theme" })).toHaveValue("system");
    expect(await within(preferences).findByText(/Setup changes affect one launch/)).toBeInTheDocument();
    expect(within(preferences).getByRole("link", { name: "Open Drill Setup" })).toHaveAttribute("href", "/drills");
    expect(within(preferences).getByText("Language coverage")).toBeInTheDocument();
    expect(within(preferences).getByText(/Bundled practice questions/)).toBeInTheDocument();
    expect(appearance.compareDocumentPosition(preferences) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    for (const testId of ["settings-local-data", "settings-content-packs", "settings-offline", "settings-reset"]) {
      const disclosure = screen.getByTestId(testId);

      expect(disclosure).not.toHaveAttribute("open");
      expect(preferences.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    const contentPacks = screen.getByTestId("settings-content-packs");
    expect(within(contentPacks).queryByTestId("question-pack-pool-settings")).not.toBeInTheDocument();
    expect(within(contentPacks).getByRole("link", { name: "Open Content Packs" })).toHaveAttribute(
      "href",
      "/content-packs?view=installed"
    );
    openDisclosure("settings-content-packs");
    expect(await within(contentPacks).findByTestId("question-pack-pool-settings")).toBeInTheDocument();
  });

  it("opens and mounts question-pool settings when addressed by its hash", async () => {
    window.history.replaceState(null, "", "/settings#question-pool-settings");

    render(<LocalSettingsView storageFactory={() => new MemoryAppStorage()} />);

    const contentPacks = screen.getByTestId("settings-content-packs");
    expect(contentPacks).toHaveAttribute("id", "question-pool-settings");
    expect(contentPacks).toHaveAttribute("open");
    expect(await within(contentPacks).findByTestId("question-pack-pool-settings")).toBeInTheDocument();
  });

  it("opens local data and individual recovery when addressed by a history recovery link", async () => {
    window.history.replaceState(null, "", "/settings#record-recovery");
    render(<LocalSettingsView storageFactory={() => new MemoryAppStorage()} />);
    expect(screen.getByTestId("settings-local-data")).toHaveAttribute("open");
    expect(document.getElementById("record-recovery")).toHaveAttribute("open");
    expect(await screen.findByRole("button", { name: "Check local records" })).toBeVisible();
    window.history.replaceState(null, "", "/settings");
  });

  it("defers history inventory until a data disclosure opens and refreshes after reopening", async () => {
    const storage = new MemoryAppStorage();
    const count = vi.spyOn(storage, "count");
    const scan = vi.spyOn(storage, "scan");
    const snapshot = vi.spyOn(storage, "getSnapshot");
    render(<LocalSettingsView storageFactory={() => storage} />);
    await screen.findByText(/Built-in defaults initialize/);
    expect(count).not.toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
    expect(snapshot).not.toHaveBeenCalled();

    const disclosure = openDisclosure("settings-reset");
    await within(disclosure).findByText("IndexedDB records");
    expect(count).toHaveBeenCalledTimes(appStoreNames.length);
    expect(scan).toHaveBeenCalledTimes(2);
    expect(snapshot).not.toHaveBeenCalled();
    fireEvent.click(disclosure.querySelector("summary") as HTMLElement);
    await waitFor(() => expect(disclosure).not.toHaveAttribute("open"));
    await storage.put("practice_records", { id: "new-story", kind: "fit_story" } as never);
    openDisclosure("settings-reset");
    await waitFor(() => expect(disclosure).toHaveTextContent("Fit stories1"));
    expect(count).toHaveBeenCalledTimes(appStoreNames.length * 2);
  });

  it("keeps all clear and reset confirmations disabled while inventory is still reading", async () => {
    const storage = new MemoryAppStorage();
    await seedPersonalData(storage);
    const originalCount = storage.count.bind(storage);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(storage, "count").mockImplementation(async (store) => { await pending; return originalCount(store); });
    render(<LocalSettingsView storageFactory={() => storage} />);
    const disclosure = openDisclosure("settings-reset");
    const personal = within(disclosure).getByLabelText("I understand this removes only the personal text listed above.");
    const allData = within(disclosure).getByLabelText("I understand this clears all saved app data from this browser.");
    const practice = within(disclosure).getByLabelText("I understand this clears local practice data on this device.");
    expect(personal).toBeDisabled();
    expect(allData).toBeDisabled();
    expect(practice).toBeDisabled();
    await act(async () => { release(); });
    await waitFor(() => expect(personal).toBeEnabled());
    expect(allData).toBeEnabled();
    expect(practice).toBeEnabled();
  });

  it("opens and mounts question-pool settings after a hash change", async () => {
    render(<LocalSettingsView storageFactory={() => new MemoryAppStorage()} />);

    const contentPacks = screen.getByTestId("settings-content-packs");
    expect(contentPacks).not.toHaveAttribute("open");
    expect(within(contentPacks).queryByTestId("question-pack-pool-settings")).not.toBeInTheDocument();

    window.history.replaceState(null, "", "/settings#question-pool-settings");
    fireEvent(window, new HashChangeEvent("hashchange"));

    expect(contentPacks).toHaveAttribute("open");
    expect(await within(contentPacks).findByTestId("question-pack-pool-settings")).toBeInTheDocument();
  });

  it("keeps standard export private by default and preserves import and reset confirmations", async () => {
    const storage = new MemoryAppStorage();

    render(<LocalSettingsView storageFactory={() => storage} />);
    await screen.findByText(/Built-in defaults initialize/);

    const localData = openDisclosure("settings-local-data");
    const importConfirmation = within(localData).getByLabelText(
      "I understand this replaces local progress on this device."
    );

    expect(localData).toHaveTextContent(
      "Private stories, preparation profiles, full-case drafts, notes, preferences, and installed packs are excluded."
    );
    expect(within(localData).getByRole("heading", { name: "Complete Backup" })).toBeInTheDocument();
    expect(importConfirmation).toBeDisabled();
    expect(within(localData).getByRole("button", { name: "Import And Replace" })).toBeDisabled();

    const reset = openDisclosure("settings-reset");
    const resetButton = within(reset).getByRole("button", { name: "Reset Local Data" });

    expect(reset).toHaveTextContent("drill defaults and presets");
    expect(reset).toHaveTextContent("mistake and review schedules");
    expect(reset).toHaveTextContent("case-practice attempts, preparation profiles, and saved fit stories");
    expect(resetButton).toBeDisabled();
    await within(reset).findByText("Progress records");
    fireEvent.click(
      within(reset).getByLabelText("I understand this clears local practice data on this device.")
    );
    expect(resetButton).toBeEnabled();
  });

  it.each([
    ["Reset Local Data", "I understand this clears local practice data on this device.", "Local data reset. Default preferences are active again."],
    ["Clear All Saved App Data", "I understand this clears all saved app data from this browser.", "All saved app data cleared."]
  ])("requires renewed consent for %s after a same-count defaults change", async (action, label, success) => {
    const storage = new MemoryAppStorage();
    const original = createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), "2026-12-01T00:00:00.000Z");
    await storage.put("user_settings", original);
    render(<LocalSettingsView storageFactory={() => storage} />);
    const reset = within(openDisclosure("settings-reset"));
    await reset.findByText("IndexedDB records");
    const consent = reset.getByLabelText(label);
    const button = reset.getByRole("button", { name: action });
    fireEvent.click(consent);
    const updated = { ...original, settings: createDrillSettings({ questionCount: 7 }) };
    await storage.put("user_settings", updated);
    fireEvent.click(button);
    await reset.findByText(/Saved data changed/);
    expect(await storage.get("user_settings", "default")).toEqual(updated);
    expect(await storage.getGeneration()).toBe(0);
    expect(consent).not.toBeChecked();
    expect(button).toBeDisabled();
    fireEvent.click(consent);
    fireEvent.click(button);
    await screen.findByText(success);
    expect(await storage.count("user_settings")).toBe(0);
    expect(await storage.getGeneration()).toBe(1);
  });

  it("requests persistent storage only from the explicit action", async () => {
    const persisted = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    const persist = vi.fn().mockResolvedValue(true);
    Object.defineProperty(window.navigator, "storage", {
      configurable: true,
      value: { persist, persisted }
    });

    render(<LocalSettingsView storageFactory={() => new MemoryAppStorage()} />);
    const localData = openDisclosure("settings-local-data");

    expect(await within(localData).findByText("Best-effort storage")).toBeInTheDocument();
    expect(persist).not.toHaveBeenCalled();
    fireEvent.click(within(localData).getByRole("button", { name: "Protect Local Data" }));

    expect(await within(localData).findByText("Persistent storage")).toBeInTheDocument();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(localData).toHaveTextContent("cannot protect against clearing site data");
  });

  it("requires new consent if a note changes after review with identical counts", async () => {
    const storage = new MemoryAppStorage();
    await seedPersonalData(storage);
    render(<LocalSettingsView storageFactory={() => storage} />);
    const personal = within(openDisclosure("settings-reset")).getByTestId("settings-personal-clear");
    await within(personal).findByText("Saved notes");
    const confirm = within(personal).getByRole("checkbox");
    const button = within(personal).getByRole("button", { name: "Clear Personal Data" });
    fireEvent.click(confirm);
    const [prior] = await storage.getAll("market_sizing_attempts");
    await storage.put("market_sizing_attempts", { ...prior, note: "New note" });
    fireEvent.click(button);
    await within(personal).findByText(/Saved personal data changed/);
    expect(await storage.getGeneration()).toBe(0);
    expect((await storage.get("market_sizing_attempts", prior.id))?.note).toBe("New note");
    expect(confirm).not.toBeChecked();
    expect(button).toBeDisabled();
    fireEvent.click(confirm);
    fireEvent.click(button);
    await within(personal).findByText("Personal data cleared.");
    expect(await storage.getGeneration()).toBe(1);
  });

  it("previews and clears only personal text after explicit confirmation", async () => {
    const storage = new MemoryAppStorage();
    await seedPersonalData(storage);
    await storage.put("practice_records", {
      completedAt: "2026-08-31T12:00:00.000Z",
      id: "practice-attempt-1",
      itemId: "case-1",
      kind: "attempt",
      maxScore: 10,
      module: "structuring",
      score: 8
    });
    await storage.put("question_packs", questionPack());
    window.localStorage.setItem(localePreferenceStorageKey, "fr");

    render(<LocalSettingsView storageFactory={() => storage} />);
    const reset = openDisclosure("settings-reset");
    const personal = within(reset).getByTestId("settings-personal-clear");
    expect(await within(personal).findByText("Fit stories")).toBeInTheDocument();
    expect(personal).toHaveTextContent("Fit stories1");
    expect(personal).toHaveTextContent("Preparation profiles1");
    expect(personal).toHaveTextContent("Saved notes1");
    expect(personal).toHaveTextContent("Practice attempts, scores, installed packs, and preferences remain.");
    expect(within(personal).getByRole("link", { name: "Review Complete Backup options" }))
      .toHaveAttribute("href", "#complete-backup-heading");

    const clearButton = within(personal).getByRole("button", { name: "Clear Personal Data" });
    expect(clearButton).toBeDisabled();
    fireEvent.click(within(personal).getByLabelText("I understand this removes only the personal text listed above."));
    fireEvent.click(clearButton);

    expect(await within(personal).findByText("Personal data cleared.")).toBeInTheDocument();
    expect(await storage.getAll("practice_records")).toEqual([
      expect.objectContaining({ id: "practice-attempt-1", kind: "attempt" })
    ]);
    expect((await storage.getAll("market_sizing_attempts"))[0]).not.toHaveProperty("note");
    expect(await storage.getAll("question_packs")).toEqual([questionPack()]);
    expect(window.localStorage.getItem(localePreferenceStorageKey)).toBe("fr");
  });

  it("keeps all-data clear distinct, previews every scope, and removes stores and preferences", async () => {
    const storage = new MemoryAppStorage();
    await seedPersonalData(storage);
    await storage.put("question_packs", questionPack());
    window.localStorage.setItem(localePreferenceStorageKey, "fr");
    window.localStorage.setItem(themePreferenceStorageKey, "dark");
    window.localStorage.setItem(timingAccommodationPreferenceKey, "double_time");

    render(<LocalSettingsView storageFactory={() => storage} />);
    const reset = openDisclosure("settings-reset");
    const allData = within(reset).getByTestId("settings-all-data-clear");

    expect(await within(allData).findByText("IndexedDB records")).toBeInTheDocument();
    expect(allData).toHaveTextContent("5 records");
    expect(allData).toHaveTextContent("Personal items3 items");
    expect(allData).toHaveTextContent("Installed packs1 items");
    expect(allData).toHaveTextContent("Saved preferences3 items");
    expect(within(allData).getByRole("link", { name: "Review Complete Backup before clearing" }))
      .toHaveAttribute("href", "#complete-backup-heading");
    expect(within(reset).getByRole("button", { name: "Clear Personal Data" })).toBeInTheDocument();
    expect(within(reset).getByRole("button", { name: "Reset Local Data" })).toBeInTheDocument();

    const clear = within(allData).getByRole("button", { name: "Clear All Saved App Data" });
    expect(clear).toBeDisabled();
    fireEvent.click(within(allData).getByLabelText("I understand this clears all saved app data from this browser."));
    fireEvent.click(clear);

    expect(await within(allData).findByText("All saved app data cleared.")).toBeInTheDocument();
    for (const storeName of appStoreNames) expect(await storage.count(storeName)).toBe(0);
    expect(window.localStorage.getItem(localePreferenceStorageKey)).toBeNull();
    expect(window.localStorage.getItem(themePreferenceStorageKey)).toBeNull();
    expect(window.localStorage.getItem(timingAccommodationPreferenceKey)).toBeNull();
  });

  it("previews selected complete-backup scopes before enabling a cleartext download", async () => {
    const storage = new MemoryAppStorage();
    await seedPersonalData(storage);
    await storage.put("question_packs", questionPack());
    window.localStorage.setItem(localePreferenceStorageKey, "fr");
    window.localStorage.setItem(themePreferenceStorageKey, "dark");
    window.localStorage.setItem(timingAccommodationPreferenceKey, "time_and_a_half");

    render(<LocalSettingsView storageFactory={() => storage} />);
    const localData = openDisclosure("settings-local-data");
    fireEvent.click(within(localData).getByLabelText("Include private stories, preparation profile, full-case drafts, and notes"));
    fireEvent.click(within(localData).getByLabelText("Include installed content packs"));
    fireEvent.click(within(localData).getByLabelText("Include locale, theme, timing, and question-pool preferences"));
    fireEvent.click(within(localData).getByRole("button", { name: "Prepare Complete Backup" }));

    const preview = await within(localData).findByTestId("complete-backup-export-preview");
    expect(preview).toHaveTextContent("4 records");
    expect(preview).toHaveTextContent("3 items");
    expect(preview).toHaveTextContent("Preferences included");
    expect(preview).toHaveTextContent("Included");
    expect(preview).toHaveTextContent("Schema version");
    expect(preview).toHaveTextContent("cleartext");

    const download = within(preview).getByRole("button", { name: "Download Complete Backup" });
    expect(download).toBeDisabled();
    fireEvent.click(within(preview).getByLabelText("I understand this download contains the selected cleartext data."));
    fireEvent.click(download);

    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(await within(localData).findByText("Complete backup downloaded.")).toBeInTheDocument();
  });

  it("previews and restores a compatible complete backup after confirmation", async () => {
    const source = new MemoryAppStorage();
    await seedPersonalData(source);
    await source.put("question_packs", questionPack());
    window.localStorage.setItem(localePreferenceStorageKey, "fr");
    window.localStorage.setItem(themePreferenceStorageKey, "dark");
    window.localStorage.setItem(timingAccommodationPreferenceKey, "double_time");
    const backup = await createCompleteBackupFromStorage(source, {
      exportedAt: "2026-08-31T12:00:00.000Z",
      selectedOptionalScopes: ["private_text", "packs", "preferences"]
    });
    const file = testFile(JSON.stringify(backup), "backup.json");
    const target = new MemoryAppStorage();
    await target.put("question_packs", { ...questionPack(), id: "old-pack" });
    window.localStorage.clear();

    render(<LocalSettingsView storageFactory={() => target} />);
    const localData = openDisclosure("settings-local-data");
    fireEvent.change(within(localData).getByLabelText("Choose a complete backup file"), {
      target: { files: [file] }
    });

    const preview = await within(localData).findByTestId("complete-backup-restore-preview");
    expect(preview).toHaveTextContent("Compatible app and schema");
    expect(preview).toHaveTextContent("Installed packsOn device 1 · In backup 1");
    expect(preview).toHaveTextContent("Private records and notesOn device 0 · In backup 3");
    const restore = within(preview).getByRole("button", { name: "Restore Selected Sections" });
    expect(restore).toBeDisabled();
    fireEvent.click(within(preview).getByLabelText("I understand the selected sections will be replaced on this device."));
    fireEvent.click(restore);

    expect(await within(localData).findByText("Complete backup restored.")).toBeInTheDocument();
    expect(await target.getAll("practice_records")).toHaveLength(2);
    expect((await target.getAll("question_packs"))[0]?.id).toBe("pack-1");
    expect(window.localStorage.getItem(localePreferenceStorageKey)).toBe("fr");
    expect(window.localStorage.getItem(themePreferenceStorageKey)).toBe("dark");
    expect(window.localStorage.getItem(timingAccommodationPreferenceKey)).toBe("double_time");
  });

  it("requires renewed Standard import review after a same-count edit and allows selecting the file again", async () => {
    const storage = new MemoryAppStorage();
    const timestamp = "2026-12-12T12:00:00.000Z";
    await storage.put("user_settings", createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), timestamp));
    const data = await createLocalProgressExport(new MemoryAppStorage(), timestamp);
    const file = testFile(serializeLocalProgressExport(data), "empty.json");
    render(<LocalSettingsView storageFactory={() => storage} />);
    openDisclosure("settings-local-data");
    const region = within(screen.getByRole("region", { name: "Import Local Progress" }));
    const fileInput = region.getByLabelText("Import Local Progress", { selector: "input" });
    const confirm = region.getByRole("checkbox");
    const apply = region.getByRole("button", { name: "Import And Replace" });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await region.findByText("On device 1 · In backup 0");
    expect(region.getByText(/Save your work in every OpenPrep tab/)).toBeVisible();
    fireEvent.click(confirm);
    await storage.put("user_settings", createUserSettingsRecord(createDrillSettings({ questionCount: 12 }), timestamp));
    fireEvent.click(apply);
    await region.findByText(/Saved data changed/);
    expect(confirm).not.toBeChecked();
    expect(apply).toBeDisabled();
    expect((await storage.get("user_settings", "default"))?.settings.questionCount).toBe(12);
    fireEvent.change(fileInput, { target: { files: [file] } });
    await region.findByText("On device 1 · In backup 0");
    fireEvent.click(confirm);
    fireEvent.click(apply);
    await region.findByText("Local progress import replaced data on this device.");
    expect(await storage.count("user_settings")).toBe(0);
  });

  it("cancels reviewed replacements and invalidates approval on a cross-tab preference change", async () => {
    const target = new MemoryAppStorage();
    const backup = await createCompleteBackupFromStorage(new MemoryAppStorage(), { selectedOptionalScopes: ["preferences"] });
    const file = testFile(JSON.stringify(backup), "preferences.json");
    render(<LocalSettingsView storageFactory={() => target} />);
    openDisclosure("settings-local-data");
    const input = screen.getByLabelText("Choose a complete backup file");
    fireEvent.change(input, { target: { files: [file] } });
    const review = within(await screen.findByTestId("complete-backup-restore-preview"));
    expect(review.getByText(/Save your work in every OpenPrep tab/)).toBeVisible();
    fireEvent.click(review.getByRole("checkbox"));
    fireEvent.click(review.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("complete-backup-restore-preview")).not.toBeInTheDocument();
    fireEvent.change(input, { target: { files: [file] } });
    const fresh = within(await screen.findByTestId("complete-backup-restore-preview"));
    expect(fresh.getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(fresh.getByRole("checkbox"));
    localStorage.setItem(themePreferenceStorageKey, "dark");
    fireEvent(window, new StorageEvent("storage", { key: themePreferenceStorageKey, newValue: "dark" }));
    expect(await screen.findByText(/Saved data changed/)).toBeVisible();
    expect(screen.queryByTestId("complete-backup-restore-preview")).not.toBeInTheDocument();
    expect(localStorage.getItem(themePreferenceStorageKey)).toBe("dark");
  });

  it("announces backup creation failure once and clears the error after successful retry", async () => {
    const storage = new MemoryAppStorage();
    render(<LocalSettingsView storageFactory={() => storage} />);
    openDisclosure("settings-local-data");
    vi.spyOn(storage, "getSnapshot").mockRejectedValueOnce(new Error("Complete backup creation failed."));
    const prepare = screen.getByRole("button", { name: "Prepare Complete Backup" });
    fireEvent.click(prepare);
    const message = await screen.findByText("Complete backup creation failed.");
    expect(message.closest("[role=status]")).toBeInTheDocument();
    fireEvent.click(prepare);
    await screen.findByTestId("complete-backup-export-preview");
    expect(screen.queryByText("Complete backup creation failed.")).not.toBeInTheDocument();
  });

  it("warns about historical private content before confirming and imports its actual complete scope", async () => {
    const storage = new MemoryAppStorage();
    await seedPersonalData(storage);
    const priorPrivateRecords = storage.peekAll("practice_records");
    render(<LocalSettingsView storageFactory={() => storage} />);
    const localData = openDisclosure("settings-local-data");
    const fileInput = within(localData).getByLabelText("Import Local Progress", { selector: "input" });
    const confirm = within(localData).getByLabelText("I understand this replaces local progress on this device.");
    const importButton = within(localData).getByRole("button", { name: "Import And Replace" });
    fireEvent.change(fileInput, { target: { files: [testFile(JSON.stringify(progressExportV4), "legacy-v4.json")] } });
    const warning = await within(localData).findByText("Importing this file replaces all saved private data and progress. Private records absent from this file will be removed.");
    expect(warning.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(confirm).not.toBeChecked();
    expect(importButton).toBeDisabled();
    expect(storage.peekAll("practice_records")).toEqual(priorPrivateRecords);
    fireEvent.click(confirm);
    fireEvent.click(importButton);
    await within(localData).findByText("Local progress import replaced data on this device.");
    expect(storage.peekAll("market_sizing_attempts")).toEqual(progressExportV4.stores.market_sizing_attempts);
    expect(storage.peekAll("practice_records")).toEqual(progressExportV4.stores.practice_records);
  });

  it("ignores obsolete standard file reads and refreshes clear-data inventories", async () => {
    const storage = new MemoryAppStorage();
    const older = await createLocalProgressExport(storage, "2026-09-07T12:00:00.000Z");
    const newer = structuredClone(older);
    older.stores.user_settings.push(createUserSettingsRecord(createDrillSettings({ questionCount: 2 }), older.exportedAt));
    newer.stores.user_settings.push(createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), newer.exportedAt));
    let resolveOld!: (text: string) => void;
    const oldFile = { size: 1000, text: () => new Promise<string>((resolve) => { resolveOld = resolve; }) };
    render(<LocalSettingsView storageFactory={() => storage} />);
    await screen.findByText(/Built-in defaults initialize/);
    openDisclosure("settings-local-data");
    openDisclosure("settings-reset");
    const input = screen.getByLabelText("Import Local Progress", { selector: "input" });
    fireEvent.change(input, { target: { files: [oldFile] } });
    fireEvent.change(input, { target: { files: [testFile(serializeLocalProgressExport(newer), "new.json")] } });
    await screen.findByText("Import file is valid. Confirm replacement to continue.");
    expect(screen.queryByText("Importing this file replaces all saved private data and progress. Private records absent from this file will be removed.")).not.toBeInTheDocument();
    const confirm = screen.getByLabelText("I understand this replaces local progress on this device.");
    fireEvent.click(confirm);
    await act(async () => resolveOld(serializeLocalProgressExport(older)));
    fireEvent.click(screen.getByRole("button", { name: "Import And Replace" }));
    await screen.findByText("Local progress import replaced data on this device.");
    expect(await storage.get("user_settings", "default")).toMatchObject({ settings: { questionCount: 3 } });
    await waitFor(() => expect(screen.getByLabelText("I understand this clears all saved app data from this browser.")).toBeEnabled());
  });

  it("ignores obsolete complete-backup file reads after a newer payload is confirmed", async () => {
    const olderSource = new MemoryAppStorage();
    const newerSource = new MemoryAppStorage();
    await olderSource.put("user_settings", createUserSettingsRecord(createDrillSettings({ questionCount: 2 }), "2026-09-07T12:00:00.000Z"));
    await newerSource.put("user_settings", createUserSettingsRecord(createDrillSettings({ questionCount: 3 }), "2026-09-07T12:00:00.000Z"));
    const older = await createCompleteBackupFromStorage(olderSource);
    const newer = await createCompleteBackupFromStorage(newerSource);
    let resolveOld!: (text: string) => void;
    const oldFile = { size: 1000, text: () => new Promise<string>((resolve) => { resolveOld = resolve; }) };
    const target = new MemoryAppStorage();
    render(<LocalSettingsView storageFactory={() => target} />);
    openDisclosure("settings-local-data");
    const input = screen.getByLabelText("Choose a complete backup file");
    fireEvent.change(input, { target: { files: [oldFile] } });
    await waitFor(() => expect(typeof resolveOld).toBe("function"));
    fireEvent.change(input, { target: { files: [testFile(JSON.stringify(newer), "new.json")] } });
    const preview = await screen.findByTestId("complete-backup-restore-preview");
    fireEvent.click(within(preview).getByLabelText("I understand the selected sections will be replaced on this device."));
    await act(async () => { resolveOld(JSON.stringify(older)); await new Promise((resolve) => setTimeout(resolve, 0)); });
    fireEvent.click(within(preview).getByRole("button", { name: "Restore Selected Sections" }));
    await screen.findByText("Complete backup restored.");
    expect(await target.get("user_settings", "default")).toMatchObject({ settings: { questionCount: 3 } });
  });

  it("discards a pending private backup when the selected scope changes", async () => {
    const storage = new MemoryAppStorage();
    await seedPersonalData(storage);
    render(<LocalSettingsView storageFactory={() => storage} />);
    await screen.findByText("These saved defaults initialize Drill Selection. Changing a drill affects only that launch until you choose Save as my defaults.");
    const localData = openDisclosure("settings-local-data");
    const original = storage.getSnapshot.bind(storage);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(storage, "getSnapshot").mockImplementation(async (stores) => { await gate; return original(stores); });
    const scope = within(localData).getByLabelText("Include private stories, preparation profile, full-case drafts, and notes");
    fireEvent.click(scope);
    fireEvent.click(within(localData).getByRole("button", { name: "Prepare Complete Backup" }));
    fireEvent.click(scope);
    await act(async () => { release(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(scope).not.toBeChecked();
    expect(screen.queryByTestId("complete-backup-export-preview")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download Complete Backup" })).not.toBeInTheDocument();
  });

  it("rejects an invalid complete backup without enabling restore", async () => {
    render(<LocalSettingsView storageFactory={() => new MemoryAppStorage()} />);
    const localData = openDisclosure("settings-local-data");
    const file = testFile("not-json", "bad.json");

    fireEvent.change(within(localData).getByLabelText("Choose a complete backup file"), {
      target: { files: [file] }
    });

    expect(await within(localData).findByText("Incompatible or invalid backup")).toBeInTheDocument();
    expect(localData).toHaveTextContent("Complete backup must contain valid JSON.");
    expect(within(localData).queryByRole("button", { name: "Restore Selected Sections" })).not.toBeInTheDocument();
  });

  it("cancels pending preparation immediately and can prepare a fresh backup", async () => {
    const storage = new MemoryAppStorage();
    render(<LocalSettingsView storageFactory={() => storage} />);
    await screen.findByText(/Built-in defaults initialize/);
    openDisclosure("settings-local-data");
    const original = storage.getSnapshot.bind(storage);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(storage, "getSnapshot").mockImplementation(async (stores) => { await gate; return original(stores); });
    fireEvent.click(screen.getByRole("button", { name: "Prepare Complete Backup" }));
    expect(screen.getByRole("button", { name: "Preparing backup..." })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Prepare Complete Backup" })).toBeEnabled();
    await act(async () => { release(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.queryByTestId("complete-backup-export-preview")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Prepare Complete Backup" }));
    expect(await screen.findByTestId("complete-backup-export-preview")).toBeInTheDocument();
  });

  it("discards prepared bytes and confirmation when local data is invalidated", async () => {
    const storage = new MemoryAppStorage();
    render(<LocalSettingsView storageFactory={() => storage} />);
    openDisclosure("settings-local-data");
    fireEvent.click(screen.getByRole("button", { name: "Prepare Complete Backup" }));
    const preview = await screen.findByTestId("complete-backup-export-preview");
    fireEvent.click(within(preview).getByRole("checkbox"));
    await act(async () => { publishLocalDataInvalidation("progress_replaced", { broadcastChannelFactory: null }); });
    expect(screen.queryByTestId("complete-backup-export-preview")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Prepare Complete Backup" }));
    expect(within(await screen.findByTestId("complete-backup-export-preview")).getByRole("button", { name: "Download Complete Backup" })).toBeDisabled();
  });

  it("downloads numbered parts explicitly and requires the complete set before restoring", async () => {
    const source = new MemoryAppStorage();
    for (let index = 0; index < 5_001; index += 1) {
      await source.put("responses", {
        id: `r-${index}`, sessionId: "s-1", questionId: `q-${index}`, rawInput: "1", isCorrect: true,
        errorTypes: ["none"], timeTakenSeconds: 1, submittedAt: "2026-09-07T12:00:00.000Z"
      });
    }
    const sourceView = render(<LocalSettingsView storageFactory={() => source} />);
    openDisclosure("settings-local-data");
    fireEvent.click(screen.getByRole("button", { name: "Prepare Complete Backup" }));
    const firstDownload = await screen.findByRole("button", { name: "Download Part 1 of 2" }, { timeout: 5_000 });
    expect(firstDownload).toBeDisabled();
    fireEvent.click(screen.getByLabelText("I understand this download contains the selected cleartext data."));
    fireEvent.click(firstDownload);
    expect(screen.queryByText("Complete backup downloaded.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download Part 2 of 2" }));
    expect(await screen.findByText("Complete backup downloaded.")).toBeInTheDocument();
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(2);
    sourceView.unmount();

    const files = (await createCompleteBackupFilesFromStorage(source)).map((file, index) =>
      testFile(serializeCompleteBackupFile(file), `part-${index + 1}.json`));
    const target = new MemoryAppStorage();
    render(<LocalSettingsView storageFactory={() => target} />);
    openDisclosure("settings-local-data");
    const input = screen.getByLabelText("Choose a complete backup file");
    expect(input).toHaveAttribute("multiple");
    fireEvent.change(input, { target: { files: [files[0]] } });
    expect(await screen.findByText("Select every numbered part from the same backup set exactly once.")).toBeInTheDocument();
    expect(await target.count("responses")).toBe(0);
    fireEvent.change(input, { target: { files: files.reverse() } });
    const preview = await screen.findByTestId("complete-backup-restore-preview");
    expect(preview).toHaveTextContent("On device 0 · In backup 5,001");
    expect(preview).toHaveTextContent("Kept on this device (0)");
    fireEvent.click(within(preview).getByLabelText("I understand the selected sections will be replaced on this device."));
    fireEvent.click(within(preview).getByRole("button", { name: "Restore Selected Sections" }));
    await screen.findByText("Complete backup restored.");
    expect(await target.count("responses")).toBe(5_001);
  }, 15_000);
});

function openDisclosure(testId: string): HTMLElement {
  const disclosure = screen.getByTestId(testId) as HTMLDetailsElement;

  fireEvent.click(disclosure.querySelector("summary") as HTMLElement);
  expect(disclosure.open).toBe(true);

  return disclosure;
}

async function seedPersonalData(storage: MemoryAppStorage): Promise<void> {
  await storage.put("practice_records", {
    action: "I aligned the team.",
    competency: "leadership",
    id: "fit-story-1",
    kind: "fit_story",
    reflection: "I would delegate sooner.",
    result: "Delivery recovered.",
    situation: "Private client story",
    task: "Recover delivery.",
    title: "Leadership story",
    updatedAt: "2026-08-31T12:00:00.000Z"
  });
  await storage.put("practice_records", {
    experienceLevel: "intermediate",
    id: "prep-profile",
    kind: "prep_profile",
    targetFirms: ["Firm A"],
    updatedAt: "2026-08-31T12:00:00.000Z",
    weeklySessions: 4
  });
  await storage.put("market_sizing_attempts", {
    id: "market-1",
    note: "Private note",
    startedAt: "2026-08-31T12:00:00.000Z",
    templateId: "market-template-1"
  });
  await storage.put("user_settings", {
    id: "default",
    settings: createDrillSettings({ questionCount: 5 }),
    updatedAt: "2026-08-31T12:00:00.000Z"
  });
}

function questionPack() {
  return {
    format: "math-drill-question-pack" as const,
    id: "pack-1",
    importedAt: "2026-08-31T12:00:00.000Z",
    kind: "fixed_numeric" as const,
    packVersion: "1.0.0",
    questions: [{
      answer: { tolerance: { type: "absolute" as const, value: 0 }, unit: "none" as const, value: 10 },
      category: "arithmetic" as const,
      difficulty: "beginner" as const,
      explanation: { short: "Add the values.", steps: ["Four plus six is ten."] },
      id: "addition-1",
      prompt: "What is 4 + 6?",
      tags: ["addition" as const],
      type: "numeric" as const
    }],
    schemaVersion: 2 as const,
    title: "Pack 1"
  };
}

function testFile(contents: string, name: string): File {
  const file = new File([contents], name, { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => contents });
  return file;
}
