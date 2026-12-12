import { expect, test } from "@/tests/e2e/helpers/releaseBrowser";

import { createOfflineOrigin } from "@/tests/e2e/helpers/offlineOrigin";

test("@release-check a transient first registration failure recovers before offline reopening", async ({ page, context }) => {
  await page.addInitScript(() => {
    const original = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    let attempts = 0;
    Object.defineProperty(navigator.serviceWorker, "register", {
      value: (...args: Parameters<typeof original>) => {
        document.documentElement.dataset.registrations = String(++attempts);
        if (attempts === 1) return Promise.reject(new Error("Transient registration failure"));
        return original(...args);
      }
    });
  });
  await page.goto("/settings/");
  await expect(page.locator("html")).toHaveAttribute("data-registrations", "2", { timeout: 15_000 });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  const next = await context.newPage();
  await next.goto("/settings/");
  await expect(next.getByTestId("settings-local-data")).toBeVisible();
});

test("@release-check complete backup preparation, download, restore and reopening work offline", { tag: "@browser-smoke" }, async ({ baseURL, browserName, context, page }) => {
  // WebKit's offline emulation blocks service-worker delivery; stop an isolated origin instead.
  const isolated = browserName === "webkit" ? await createOfflineOrigin(baseURL!) : undefined;
  try {
    await page.goto(isolated === undefined ? "/settings/" : `${isolated.origin}/settings/`);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const origin = new URL(page.url()).origin;
    expect(await page.evaluate(async () => ({
      settings: Boolean(await caches.match("/settings/")),
      legacyWorker: Boolean(await caches.match("/backup-json-worker.js"))
    }))).toEqual({ settings: true, legacyWorker: false });
    if (isolated === undefined) await context.setOffline(true);
    else {
      await isolated.close();
      await expect(globalThis.fetch(`${isolated.origin}/uncached-network-probe`)).rejects.toThrow();
    }
    await page.getByTestId("settings-local-data").locator(":scope > summary").click();
    const workerCreated = page.waitForEvent("worker");
    await page.getByRole("button", { name: "Prepare Complete Backup", exact: true }).click();
    const worker = await workerCreated;
    expect(new URL(worker.url()).origin).toBe(new URL(page.url()).origin);
    const preview = page.getByTestId("complete-backup-export-preview");
    await expect(preview).toBeVisible();
    await preview.getByRole("checkbox").check();
    const downloadEvent = page.waitForEvent("download");
    await preview.getByRole("button", { name: "Download Complete Backup" }).click();
    const download = await downloadEvent;
    const stream = await download.createReadStream();
    if (stream === null) throw new Error("Prepared backup download was unavailable.");
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    const buffer = Buffer.concat(chunks);
    const backup = JSON.parse(buffer.toString("utf8"));
    expect(backup.format).toBe("open-prep-complete-backup");
    expect(backup.selectedScopes).toEqual(["progress"]);
    expect(backup.checksum.algorithm).toBe("SHA-256");
    await page.getByLabel("Choose a complete backup file", { exact: true }).setInputFiles({
      name: "offline-restore.json", mimeType: "application/json", buffer
    });
    const restore = page.getByTestId("complete-backup-restore-preview");
    await expect(restore).toBeVisible();
    await restore.getByRole("checkbox").check();
    await restore.getByRole("button", { name: "Restore Selected Sections" }).click();
    await expect(page).toHaveURL(`${origin}/`);
    const reopened = await context.newPage();
    await reopened.goto(`${origin}/settings/`);
    await reopened.getByTestId("settings-local-data").locator(":scope > summary").click();
    await expect(reopened.getByLabel("Choose a complete backup file", { exact: true })).toBeEnabled();
    await reopened.close();
  } finally {
    await isolated?.close();
  }
});

test("canceling or changing scopes terminates preparation before accepting a late result", async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = new Proxy(window.Worker, {
      construct(Target, args) {
        const worker: Worker = Reflect.construct(Target, args);
        if (args[1]?.name === "complete-backup-preparation") {
          const post = worker.postMessage.bind(worker);
          worker.postMessage = (message: unknown) => {
            Object.assign(window, { releaseBackupPreparation: () => post(message) });
          };
        }
        return worker;
      }
    });
  });
  await page.goto("/settings/");
  await page.getByTestId("settings-local-data").locator(":scope > summary").click();
  const prepare = page.getByRole("button", { name: "Prepare Complete Backup", exact: true });
  await prepare.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(prepare).toBeEnabled();
  await page.evaluate(() => (window as Window & { releaseBackupPreparation?: () => void }).releaseBackupPreparation?.());
  await expect(page.getByTestId("complete-backup-export-preview")).toHaveCount(0);
  await prepare.click();
  await page.getByRole("checkbox", { name: "Include private stories, preparation profile, full-case drafts, and notes" }).check();
  await expect(prepare).toBeEnabled();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  await page.evaluate(() => (window as Window & { releaseBackupPreparation?: () => void }).releaseBackupPreparation?.());
  await expect(page.getByTestId("complete-backup-export-preview")).toHaveCount(0);
});
