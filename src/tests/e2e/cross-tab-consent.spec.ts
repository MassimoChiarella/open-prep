import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";

const plan = "/case-practice/plan/";
const firms = (page: Page) => page.getByRole("textbox", { name: /^Target firms/ });
const weekly = (page: Page) => page.getByRole("spinbutton", { name: "Practice sessions per week" });

async function saveFirm(page: Page, value: string) {
  await firms(page).fill(value);
  await page.getByRole("button", { name: /^(Save|Update) Profile$/ }).click();
  await expect(page.getByText("Your preparation profile and weekly target are saved.", { exact: true })).toBeVisible();
}

test("@browser-smoke a personal clear needs renewed consent after an edit with identical counts", async ({ context, page }) => {
  const editor = await context.newPage();
  await editor.goto(plan);
  await saveFirm(editor, "Original firm");
  await page.goto("/settings/");
  await page.getByTestId("settings-reset").locator(":scope > summary").click();
  const personal = page.getByTestId("settings-personal-clear");
  const consent = personal.getByRole("checkbox");
  await consent.check();
  const counts = await personal.locator("dl").innerText();
  await saveFirm(editor, "Updated firm");
  await page.bringToFront();
  const clear = personal.getByRole("button", { name: "Clear Personal Data" });
  await clear.click();
  await expect(personal.getByText(/Saved personal data changed/)).toBeVisible();
  await expect(consent).not.toBeChecked();
  await expect(clear).toBeDisabled();
  expect(await personal.locator("dl").innerText()).toBe(counts);
  await editor.reload();
  await expect(firms(editor)).toHaveValue("Updated firm");
});

for (const action of ["Reset Local Data", "Clear All Saved App Data"]) {
  test(`@browser-smoke @release-check ${action} requires renewed consent for a same-count save in another tab`, async ({ context, page }) => {
    const editor = await context.newPage();
    await editor.goto(plan);
    await saveFirm(editor, "Original firm");
    await page.goto("/settings/");
    await page.getByTestId("settings-reset").locator(":scope > summary").click();
    const button = page.getByRole("button", { name: action, exact: true });
    const section = button.locator("xpath=ancestor::section[1]");
    const consent = section.getByRole("checkbox");
    await consent.check();
    const counts = await section.locator("dl").innerText();
    await saveFirm(editor, "Updated firm");
    await page.bringToFront();
    await button.click();
    await expect(section.getByText(/Saved data changed/)).toBeVisible();
    await expect(consent).not.toBeChecked();
    await expect(button).toBeDisabled();
    expect(await section.locator("dl").innerText()).toBe(counts);
    await editor.reload();
    await expect(firms(editor)).toHaveValue("Updated firm");
    await page.bringToFront();
    await consent.check();
    await button.click();
    await expect(page).toHaveURL("/");
    await expect(editor).toHaveURL("/");
    await editor.goto(plan);
    await expect(editor.getByRole("button", { name: "Save Profile", exact: true })).toBeVisible();
    await expect(firms(editor)).toHaveValue("");
  });
}

test("@browser-smoke a stale weekly target edit preserves a newer profile", async ({ context, page }) => {
  await page.goto(plan);
  await saveFirm(page, "Original firm");
  const other = await context.newPage();
  await other.goto(plan);
  await expect(firms(other)).toHaveValue("Original firm");
  await saveFirm(page, "Updated firm");
  await weekly(other).fill("6");
  await other.getByRole("button", { name: "Update Profile" }).click();
  await expect(other.getByText(/Your preparation profile changed in another tab/)).toBeVisible();
  await expect(weekly(other)).toHaveValue("6");
  await page.reload();
  await expect(firms(page)).toHaveValue("Updated firm");
  await expect(weekly(page)).toHaveValue("5");
});

test("@browser-smoke a pack removal cannot delete a newly installed replacement", async ({ context, page }) => {
  const starter = JSON.parse(await readFile("public/question-pack-starter.mathdrill.json", "utf8")) as Record<string, unknown>;
  const install = async (tab: Page, version: string) => {
    await tab.goto("/content-packs/?view=import");
    const pack = { ...starter, id: "shared-pack", title: `Pack ${version}`, packVersion: version };
    await tab.getByLabel("Choose a question pack", { exact: true }).setInputFiles({
      name: "shared.mathdrill.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pack))
    });
    await tab.getByTestId("question-pack-review-confirmation").check();
    await tab.getByRole("button", { name: version === "1.0" ? "Install Pack" : "Replace Pack", exact: true }).click();
    await expect(tab.getByText("Question pack installed on this device.", { exact: true })).toBeVisible();
  };
  await install(page, "1.0");
  await page.goto("/content-packs/?view=installed");
  const card = page.getByTestId("question-pack-shared-pack");
  await card.getByText("Manage Pack 1.0", { exact: true }).click();
  await card.getByRole("button", { name: "Remove local pack" }).click();
  await install(await context.newPage(), "2.0");
  await page.bringToFront();
  const confirm = card.getByRole("button", { name: "Remove Pack", exact: true });
  await confirm.click();
  await expect(page.getByText(/Review it again before removing/)).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(card).toContainText("Pack 2.0");
  await page.reload();
  await expect(card).toContainText("Pack 2.0");
});
