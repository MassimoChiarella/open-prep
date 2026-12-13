import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

import { localePreferenceStorageKey } from "@/features/i18n/i18n";
import { themePreferenceStorageKey } from "@/features/theme/theme";
import { timingAccommodationPreferenceKey } from "@/features/timing/timingAccommodationPreference";

const expectedPreferences = ["fr", "dark", "double_time"] as const;
const backupProcessingTimeout = 15_000;
const preferenceKeys = [
  localePreferenceStorageKey,
  themePreferenceStorageKey,
  timingAccommodationPreferenceKey
] as const;

test("complete backup transfers preferences from Chromium to the target browser", { tag: "@browser-smoke" }, async ({ baseURL, browser }) => {
  if (baseURL === undefined) throw new Error("The backup-portability projects require a baseURL.");

  const backup = await createChromiumBackup(baseURL);
  await restoreAndVerify(browser, baseURL, backup);
});

async function createChromiumBackup(baseURL: string): Promise<Buffer> {
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const context = await browser.newContext({ acceptDownloads: true });
    try {
      const page = await context.newPage();
      const unexpectedRequests = monitorUnexpectedRequests(page, baseURL);

      await page.goto(new URL("/benchmark/", baseURL).href);
      await page.getByRole("combobox", { name: "Timing choice" }).selectOption("double_time");
      await page.getByRole("checkbox", {
        name: "Remember this timing choice on this device"
      }).check();
      await page.getByRole("link", { name: "Begin Benchmark" }).click();
      await expect(page).toHaveURL(/timingAccommodation=double_time/u);

      await page.goto(new URL("/settings/", baseURL).href);
      await page.getByTestId("settings-local-data").locator(":scope > summary").click();
      await page.locator('select:has(option[value="dark"])').selectOption("dark");
      await page.locator('select:has(option[value="fr"])').selectOption("fr");
      await expect(page.locator("html")).toHaveAttribute("lang", "fr");

      const backupSection = page.locator('section[aria-labelledby="complete-backup-heading"]');
      await backupSection.locator('input[type="checkbox"]').nth(2).check();
      await backupSection.locator("button").first().click();

      const preview = page.getByTestId("complete-backup-export-preview");
      await expect(preview).toBeVisible();
      await preview.locator('input[type="checkbox"]').check();
      const downloadPromise = page.waitForEvent("download");
      await preview.locator("button").click();
      const download = await downloadPromise;
      const stream = await download.createReadStream();
      if (stream === null) throw new Error("Unable to read the complete backup download.");

      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));

      expect(unexpectedRequests).toEqual([]);
      return Buffer.concat(chunks);
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

async function restoreAndVerify(browser: Browser, baseURL: string, backup: Buffer): Promise<void> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const unexpectedRequests = monitorUnexpectedRequests(page, baseURL);

    await page.goto(new URL("/settings/", baseURL).href);
    await page.getByTestId("settings-local-data").locator(":scope > summary").click();

    const restoreSection = page.locator('section[aria-labelledby="restore-complete-backup-heading"]');
    await restoreSection.locator('input[type="file"]').setInputFiles({
      buffer: backup,
      mimeType: "application/json",
      name: "synthetic-complete-backup.json"
    });
    const preview = page.getByTestId("complete-backup-restore-preview");
    await expect(preview).toBeVisible({ timeout: backupProcessingTimeout });
    const restore = preview.getByRole("button", { name: "Restore Selected Sections", exact: true });
    await expect(restore).toBeDisabled();
    await expect(preview.getByRole("button", { name: "Cancel", exact: true })).toBeEnabled();
    await preview.locator('input[type="checkbox"]').check();
    await restore.click();

    await expect(page).toHaveURL(new URL("/", baseURL).href, { timeout: backupProcessingTimeout });

    await expect.poll(() => page.evaluate(
      (keys) => keys.map((key) => window.localStorage.getItem(key)),
      preferenceKeys
    )).toEqual(expectedPreferences);

    await page.goto(new URL("/settings/", baseURL).href);
    await page.reload();
    await expect(page.locator('select:has(option[value="fr"])')).toHaveValue("fr");
    await expect(page.locator('select:has(option[value="dark"])')).toHaveValue("dark");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.goto(new URL("/drills/", baseURL).href);
    await expect(page.locator('select:has(option[value="double_time"])')).toHaveValue("double_time");
    expect(unexpectedRequests).toEqual([]);
  } finally {
    await context.close();
  }
}

function monitorUnexpectedRequests(page: Page, baseURL: string): string[] {
  const expectedOrigin = new URL(baseURL).origin;
  const unexpectedRequests: string[] = [];

  page.on("request", (request) => {
    const method = request.method();
    if (new URL(request.url()).origin !== expectedOrigin || (method !== "GET" && method !== "HEAD")) {
      unexpectedRequests.push(`${method} ${request.url()}`);
    }
  });

  return unexpectedRequests;
}
