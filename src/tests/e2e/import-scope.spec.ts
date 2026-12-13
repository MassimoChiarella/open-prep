import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";
import { readFile } from "node:fs/promises";
import { questionPackPoolPreferenceStorageKey } from "@/features/question-packs/questionPackPoolPreference";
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
    await expect(preview.getByRole("button", { name: "Restore Selected Sections" })).toBeDisabled();
  }
});

test("@release-check Standard import cannot replace progress added in another tab after review", async ({ context, page }) => {
  await openData(page);
  const region = page.getByRole("region", { name: "Import Local Progress" });
  const stores = Object.fromEntries(progressStoreNames.map((name) => [name, []]));
  const file = { app: appDatabaseName, exportedAt: "2026-12-12T00:00:00.000Z", privacyScope: "standard", schemaVersion: 4, stores };
  const upload = { name: "empty.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) };
  await region.locator("input[type=file]").setInputFiles(upload);
  await region.getByRole("checkbox").check();
  const drill = await context.newPage();
  await drill.goto("/drills/session/?categories=arithmetic&tags=addition&count=1&feedbackMode=instant&seed=stale");
  await drill.getByLabel("Answer", { exact: true }).fill("-999");
  await drill.getByRole("button", { name: "Submit", exact: true }).click();
  await drill.getByRole("button", { name: "View summary" }).click();
  await expect(drill.getByText("Session saved on this device.", { exact: true })).toBeVisible();
  await page.bringToFront();
  const replace = region.getByRole("button", { name: "Import And Replace" });
  await replace.click();
  await expect(region).toContainText("Saved data changed.");
  await expect(replace).toBeDisabled();
  await expect(region.getByRole("checkbox")).not.toBeChecked();
  await region.locator("input[type=file]").setInputFiles(upload);
  await expect(region).toContainText(/On device [1-9]\d* · In backup 0/);
  await expect(replace).toBeDisabled();
});

test("@release-check Complete Restore warns about drafts, can be canceled and rechecks newer preferences", async ({ context, page }) => {
  await openData(page);
  await page.getByLabel("Theme", { exact: true }).selectOption("light");
  await page.getByLabel("Include locale, theme, timing, and question-pool preferences").check();
  await page.getByRole("button", { name: "Prepare Complete Backup" }).click();
  const preview = page.getByTestId("complete-backup-export-preview");
  await preview.getByRole("checkbox").check();
  const download = page.waitForEvent("download");
  await preview.getByRole("button", { name: "Download Complete Backup" }).click();
  const file = { name: "synthetic.json", mimeType: "application/json", buffer: await readFile(await (await download).path()) };
  const input = page.getByLabel("Choose a complete backup file");
  await input.setInputFiles(file);
  const review = page.getByTestId("complete-backup-restore-preview");
  await expect(review).toContainText("Save your work in every OpenPrep tab");
  await review.getByRole("checkbox").check();
  await review.getByRole("button", { name: "Cancel" }).click();
  await expect(review).toHaveCount(0);
  await input.setInputFiles(file);
  await expect(review.getByRole("checkbox")).not.toBeChecked();
  await review.getByRole("checkbox").check();
  const second = await context.newPage();
  await second.goto("/settings/");
  const theme = second.getByLabel("Theme", { exact: true });
  await expect(theme).toHaveValue("light");
  await theme.selectOption("dark");
  await page.bringToFront();
  await expect(review).toHaveCount(0);
  await expect(page.getByText(/Saved data changed\. Select the backup again/)).toBeVisible();
  await second.reload();
  await expect(theme).toHaveValue("dark");
});

test("@release-check removing the final pack offers built-ins and rejects stale selections", async ({ context, page }) => {
  await installPack(page);
  await page.goto("/settings/#question-pool-settings");
  await page.getByRole("radio", { name: /Selected packs only/ }).check();
  await page.getByRole("checkbox", { name: /Example Retail Practice/ }).check();
  const save = page.getByRole("button", { name: "Save Question Pool" });
  await save.click();
  await expect(page.getByText("Question pool saved on this device.")).toBeVisible();
  const second = await context.newPage();
  await second.goto("/content-packs/?view=installed");
  const card = second.getByTestId("question-pack-example-retail-practice");
  await card.getByText("Manage Example Retail Practice").click();
  await card.getByRole("button", { name: "Remove local pack" }).click();
  await expect(card).toContainText("This is your last selected pack.");
  await expect(card.getByRole("button", { name: "Remove Pack", exact: true })).toHaveCount(0);
  await expect(card.getByRole("link", { name: "Question Pool Settings" })).toHaveAttribute("href", /#question-pool-settings$/);
  await card.getByRole("button", { name: "Cancel", exact: true }).click();
  await card.getByRole("button", { name: "Remove local pack" }).click();
  await card.getByRole("button", { name: "Remove and use built-in content" }).click();
  await expect(card).toHaveCount(0);
  await page.bringToFront();
  await save.click();
  await expect(page.getByText(/Installed packs changed/)).toBeVisible();
  await expect(save).toBeDisabled();
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), questionPackPoolPreferenceStorageKey))
    .toEqual({ mode: "built_in_only", selectedPackIds: [] });
});

test("@release-check a narrow numeric preview receives focus even below an expanded case builder", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await page.goto("/content-packs/?view=create");
  await page.getByTestId("questioning-pack-builder").locator("summary").first().click();
  const builder = page.getByTestId("question-pack-builder");
  await builder.locator("summary").first().click();
  for (const [label, value] of Object.entries({
    "Pack title": "Focus test", "Question 1 prompt": "What is 20 plus 30?", "Question 1 answer value": "50",
    "Question 1 explanation summary": "Add them.", "Question 1 explanation steps": "20 + 30 = 50."
  })) await builder.getByLabel(label, { exact: true }).fill(value);
  await builder.getByRole("button", { name: "Preview Pack", exact: true }).click();
  const title = page.getByTestId("question-pack-preview").getByRole("heading", { name: "Ready to install: Focus test" });
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport();
});
