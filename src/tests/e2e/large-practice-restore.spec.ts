import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";

import { appDatabaseName } from "@/lib/storage/appStorageTypes";

const attempts = 7_000;

async function seedAttempts(page: Page, prefix: string) {
  await page.evaluate(({ name, count, prefix }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("practice_records", "readwrite");
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
      const store = transaction.objectStore("practice_records");
      store.clear();
      for (let index = 0; index < count; index++) {
        store.put({
          id: prefix + index, kind: "attempt", module: "structuring", itemId: "case-1",
          completedAt: "2026-12-01T12:00:00.000Z", maxScore: 10, score: 7
        });
      }
    };
  }), { name: appDatabaseName, count: attempts, prefix });
}

test("@release-check a two-part backup replaces 7,000 existing practice attempts with 7,000 new ones", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.goto("/settings/");
  await expect(page.getByText(/Built-in defaults initialize/)).toBeVisible();
  await seedAttempts(page, "incoming-");
  await page.getByTestId("settings-local-data").locator(":scope > summary").click();
  await page.getByRole("button", { name: "Prepare Complete Backup" }).click();
  const preview = page.getByTestId("complete-backup-export-preview");
  await expect(preview).toContainText("7,000 records", { timeout: 30_000 });
  await preview.getByRole("checkbox").check();
  const files = [];
  for (const part of [1, 2]) {
    const pending = page.waitForEvent("download");
    await preview.getByRole("button", { name: `Download Part ${part} of 2` }).click();
    const download = await pending;
    files.push({ name: download.suggestedFilename(), mimeType: "application/json", buffer: await readFile(await download.path()) });
  }

  await seedAttempts(page, "existing-");
  await page.getByLabel("Choose a complete backup file").setInputFiles(files);
  const restore = page.getByTestId("complete-backup-restore-preview");
  await expect(restore).toContainText("On device 7,000 · In backup 7,000", { timeout: 30_000 });
  await restore.getByRole("checkbox").check();
  const started = performance.now();
  await restore.getByRole("button", { name: "Restore Selected Sections" }).click();
  await expect(page).toHaveURL("/", { timeout: 30_000 });
  const elapsed = Math.round(performance.now() - started);
  info.annotations.push({ type: "restore", description: `${elapsed} ms from confirmation to redirect` });
  console.log(`7,000-attempt restore from confirmation to redirect took ${elapsed} ms`);
  const complete = await page.evaluate(({ name, count }) => new Promise<boolean>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("practice_records", "readonly");
      const keys = transaction.objectStore("practice_records").getAllKeys();
      transaction.onabort = () => { db.close(); reject(transaction.error); };
      transaction.oncomplete = () => {
        db.close();
        const ids = new Set(keys.result);
        resolve(ids.size === count && keys.result.every((_, index) => ids.has("incoming-" + index)));
      };
    };
  }), { name: appDatabaseName, count: attempts });
  expect(complete).toBe(true);
});
