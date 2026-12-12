import { expect, test } from "@/tests/e2e/helpers/releaseBrowser";
import { appDatabaseName } from "@/lib/storage/appStorageTypes";

for (const unsupported of [false, true]) {
  test(`@release-check recovery handles ${unsupported ? "non-string keys alongside repairable records" : "duplicate review owners across backup parts"}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/settings/");
    await page.getByTestId("settings-local-data").locator(":scope > summary").click();
    await expect(page.getByRole("button", { name: "Prepare Complete Backup" })).toBeEnabled();
    await page.evaluate(({ name, unsupported }) => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(["drill_sessions", "responses", "retry_schedules"], "readwrite");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
        if (unsupported) {
          tx.objectStore("drill_sessions").put({ id: 42 });
          tx.objectStore("responses").put({ id: "linked", sessionId: 42 });
          tx.objectStore("responses").put({ id: 42 });
          tx.objectStore("responses").put({ id: "repairable" });
        } else {
          const date = "2026-01-01T00:00:00.000Z";
          for (let i = 0; i <= 5_000; i++) tx.objectStore("retry_schedules").put({
            id: String(i).padStart(5, "0"), sourceType: "mistake_notebook", sourceId: "mistake-" + (i % 5_000),
            createdAt: date, updatedAt: date, dueAt: date, attemptCount: 1, intervalDays: 1
          });
        }
      };
    }), { name: appDatabaseName, unsupported });
    await page.getByRole("button", { name: "Prepare Complete Backup" }).click();
    await expect(page.getByText("Saved data is incompatible with backups. Review individual records in recovery.", { exact: true })).toBeVisible({ timeout: 30_000 });
    const recovery = page.locator("#record-recovery");
    await recovery.locator(":scope > summary").click();
    await recovery.getByRole("button", { name: "Check local records" }).click();
    const review = recovery.getByRole("button", { name: "Review recovery" });
    await expect(review).toHaveCount(unsupported ? 1 : 2, { timeout: 30_000 });
    if (unsupported) {
      await expect(recovery.getByText(/The stored key is invalid/)).toHaveCount(3);
      await expect(recovery).toContainText("linked");
      await expect(recovery).toContainText("repairable");
    } else {
      await expect(recovery.getByText(/Multiple review schedules/)).toHaveCount(2);
    }
  });
}
