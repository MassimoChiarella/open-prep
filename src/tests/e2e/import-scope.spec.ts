import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";
import { readFile } from "node:fs/promises";
import { appDatabaseName, progressStoreNames } from "@/lib/storage/appStorageTypes";

async function openData(page: Page) {
  await page.goto("/settings/");
  await page.getByTestId("settings-local-data").locator(":scope > summary").click();
}

async function installPack(page: Page) {
  await page.goto("/content-packs/?view=import");
  await page.getByLabel("Choose a question pack").setInputFiles("public/question-pack-example.mathdrill.json");
  await page.getByRole("checkbox", { name: /I reviewed the answer keys/ }).check();
  await page.getByRole("button", { name: "Install Pack", exact: true }).click();
  await expect(page.getByText("Question pack installed on this device.", { exact: true })).toBeVisible();
}

test("@release-check a Standard progress file cannot replace installed packs", async ({ page }) => {
  await installPack(page);
  await openData(page);
  const region = page.getByRole("region", { name: "Import Local Progress" });
  const stores = Object.fromEntries([...progressStoreNames, "question_packs"].map((name) => [name, []]));
  const file = { app: appDatabaseName, exportedAt: "2026-12-12T00:00:00.000Z", privacyScope: "standard", schemaVersion: 4, stores };
  await region.locator("input[type=file]").setInputFiles({
    name: "synthetic.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file))
  });
  await expect(region).toContainText("outside the progress export scope");
  await expect(region.getByRole("checkbox")).toBeDisabled();
  await expect(region.getByRole("button", { name: "Import And Replace" })).toBeDisabled();
});

test("@release-check empty backup sections show whether an installed pack will be kept or deleted", async ({ page }) => {
  await openData(page);
  const backups: Buffer[] = [];
  for (const include of [false, true]) {
    await page.getByLabel("Include installed content packs").setChecked(include);
    await page.getByRole("button", { name: "Prepare Complete Backup" }).click();
    const preview = page.getByTestId("complete-backup-export-preview");
    await preview.getByRole("checkbox").check();
    const pending = page.waitForEvent("download");
    await preview.getByRole("button", { name: "Download Complete Backup" }).click();
    backups.push(await readFile(await (await pending).path()));
  }
  await installPack(page);
  await openData(page);
  for (const [index, buffer] of backups.entries()) {
    await page.getByLabel("Choose a complete backup file").setInputFiles({
      name: "scope.json", mimeType: "application/json", buffer
    });
    const preview = page.getByTestId("complete-backup-restore-preview");
    await expect(preview).toContainText(index === 0 ? "Kept on this device (1)" : "Will delete all current entries (1)");
    await expect(preview.getByRole("button")).toBeDisabled();
  }
});
