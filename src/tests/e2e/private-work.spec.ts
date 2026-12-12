import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";

import { brightCartFullCase } from "../../data/casePractice/fullCaseSimulations";
import { localPreferenceKeys } from "../../features/settings/localDataInventory";

test.describe.configure({ timeout: 60_000 });
const simulation = "/case-practice/simulation/";
const question = (page: Page) => page.getByRole("textbox", { name: "Question 1", exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function saveCaseDraft(page: Page) {
  await page.goto(simulation);
  await question(page).fill("Saved question from an earlier run");
  await page.getByRole("checkbox", { name: /Save a private draft/ }).check();
  await expect(page.getByText("Private draft saved on this device.")).toBeVisible();
}

async function cancelDiscard(page: Page, action: () => Promise<unknown>) {
  const dialog = page.waitForEvent("dialog");
  const actionDone = action();
  const prompt = await dialog;
  await prompt.dismiss();
  expect(prompt.message()).toContain("Your unsaved changes will be lost.");
  await actionDone;
}

async function failNextWrite(page: Page, store: string) {
  await page.evaluate((name) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name !== name) return put.apply(this, args);
      IDBObjectStore.prototype.put = put;
      throw new DOMException("Synthetic quota failure", "QuotaExceededError");
    };
  }, store);
}

test("@release-check a fresh full-case result cannot activate or delete a previous private draft", async ({ page }) => {
  await saveCaseDraft(page);
  await page.reload();
  const resume = button(page, "Resume draft");
  await expect(resume).toBeVisible();
  const questions = page.getByPlaceholder("Type a question you would ask the interviewer");
  for (let index = 0; index < await questions.count(); index += 1) {
    await questions.nth(index).fill(`Fresh run question ${index + 1}`);
  }
  await cancelDiscard(page, () => resume.click());
  await expect(question(page)).toHaveValue("Fresh run question 1");
  await button(page, "Continue to Structure").click();
  await page.getByRole("radio").first().check();
  await page.getByRole("checkbox", { name: /Customer demand/ }).check();
  await button(page, "Continue to Exhibit and math").click();
  await page.getByLabel("Your answer (Currency)").fill("$120K");
  await button(page, "Continue to Brainstorm").click();
  for (const [name, limit] of [
    [/^Include /, brightCartFullCase.brainstorming.selectionLimit],
    [/^Prioritize /, brightCartFullCase.brainstorming.priorityLimit]
  ] as const) {
    for (let index = 0; index < limit; index += 1) await page.getByRole("checkbox", { name }).nth(index).check();
  }
  await button(page, "Continue to Synthesize").click();
  for (const options of Object.values(brightCartFullCase.synthesis.options)) {
    await page.getByRole("radio", { name: options[0].label }).check();
  }
  await button(page, "Complete Case").click();
  await expect(page.getByText("This full-case result is available to your local preparation roadmap.")).toBeVisible();
  await expect(resume).toHaveCount(0);
  await expect(button(page, "Discard draft")).toHaveCount(0);
  await button(page, "Retry Full Case").click();
  await resume.click();
  await expect(question(page)).toHaveValue("Saved question from an earlier run");
});

for (const conflict of [false, true]) {
  test(`@browser-smoke @release-check personal clear removes ${conflict ? "conflicted" : "unsaved"} private text without prompting`, async ({ context, page }) => {
    const editor = await context.newPage();
    await saveCaseDraft(editor);
    if (conflict) {
      await page.goto(simulation);
      await button(page, "Resume draft").click();
      await expect(page.getByText("Private draft saved on this device.")).toBeVisible();
    } else {
      await editor.reload();
      await expect(button(editor, "Resume draft")).toBeVisible();
    }
    await editor.bringToFront();
    await question(editor).fill("Latest private question");
    if (conflict) await expect(editor.getByText(/The private draft changed or was deleted/)).toBeVisible();
    const dialogs: string[] = [];
    editor.on("dialog", async (prompt) => {
      dialogs.push(prompt.type());
      await prompt.dismiss();
    });
    await page.bringToFront();
    await page.goto("/settings/");
    await page.getByTestId("settings-reset").locator(":scope > summary").click();
    await page.getByTestId("settings-personal-clear").getByRole("checkbox").check();
    await button(page, "Clear Personal Data").click();
    await expect(page).toHaveURL("/");
    await expect(editor).toHaveURL("/");
    expect(dialogs).toEqual([]);
    await editor.goto(simulation);
    await expect(editor.getByRole("checkbox", { name: /Save a private draft/ })).toBeEnabled();
    await expect(question(editor)).toHaveValue("");
    await expect(button(editor, "Resume draft")).toHaveCount(0);
  });
}

test("@release-check a failed preference removal remains visible after Clear All redirects", async ({ page }) => {
  await saveCaseDraft(page);
  await page.evaluate((key) => localStorage.setItem(key, "dark"), localPreferenceKeys[1]);
  await page.goto("/settings/");
  await page.getByTestId("settings-reset").locator(":scope > summary").click();
  await page.getByRole("checkbox", { name: /I understand this clears all saved app data/ }).check();
  await page.evaluate((key) => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (item) {
      if (item === key) throw new DOMException("Blocked preference", "SecurityError");
      return remove.call(this, item);
    };
  }, localPreferenceKeys[1]);
  await button(page, "Clear All Saved App Data").click();
  await expect(page.getByText("Saved records were cleared, but these preferences could not be removed: Theme.")).toBeVisible();
  await expect(page).toHaveURL("/");
  await page.goto(simulation);
  await expect(page.getByRole("checkbox", { name: /Save a private draft/ })).toBeEnabled();
  await expect(button(page, "Resume draft")).toHaveCount(0);
});

test("@browser-smoke @release-check Fit retains a failed review while saving the story and cancelling Back", async ({ page }) => {
  await page.goto("/case-practice/");
  await page.getByRole("link", { name: /Fit Practice/ }).first().click();
  for (const field of ["Story title", "Situation", "Task", "Action", "Result", "Reflection"]) {
    await page.getByLabel(field, { exact: true }).fill("Synthetic " + field);
  }
  const settings = page.getByRole("link", { name: /Open Settings for backup/ });
  await cancelDiscard(page, () => settings.click());
  await button(page, "Rehearse Without Saving").click();
  await button(page, "Start Rehearsal").click();
  await button(page, "Finish Rehearsal").click();
  const criterion = page.getByRole("group", { name: "Self-review checklist" }).getByRole("checkbox").first();
  await criterion.check();
  await failNextWrite(page, "practice_records");
  await button(page, "Save Self-Review").click();
  await expect(button(page, "Retry Save")).toBeVisible();
  await button(page, "Save Story").click();
  await expect(page.getByText("Story saved", { exact: true })).toBeVisible();
  await cancelDiscard(page, () => page.evaluate(() => history.back()));
  await expect(criterion).toBeChecked();
  await button(page, "Retry Save").click();
  await expect(page.getByText("Self-review saved locally: 1/6.")).toBeVisible();
  await expect(page.getByText("Self-review could not be saved.")).toHaveCount(0);
  await settings.click();
  await expect(page).toHaveURL(/\/settings\/?$/);
});

test("@browser-smoke @release-check Market Sizing keeps estimates on Back and warns until a failed save succeeds", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByTestId("primary-navigation").getByRole("link", { name: "Market Sizing" }).click();
  const population = page.getByLabel("Population", { exact: true });
  await population.fill("3000000");
  await cancelDiscard(page, () => page.evaluate(() => history.back()));
  await expect(population).toHaveValue("3000000");
  await page.getByLabel("Percent who buy prepared coffee").fill("60%");
  await page.getByLabel("Purchased cups per drinker per day").fill("1");
  await page.getByLabel("Purchase days per year").fill("365");
  await page.getByLabel("Average price per cup").fill("$4");
  await page.getByLabel("Sense-check completed").check();
  await button(page, "Continue to Calculation").click();
  await button(page, "Continue to Final Answer").click();
  await page.getByLabel("Final answer (Currency)").fill("$2.628B");
  await button(page, "Submit Answer").click();
  await page.getByLabel("Interpretation").selectOption("plausible");
  const notes = page.getByRole("textbox", { name: "Notes", exact: true });
  await notes.fill("Synthetic estimate note");
  await failNextWrite(page, "market_sizing_attempts");
  await button(page, "Score Draft").click();
  await expect(button(page, "Retry Save")).toBeVisible();
  const settings = page.getByRole("link", { name: /Manage backups/ });
  await cancelDiscard(page, () => settings.click());
  await expect(notes).toHaveValue("Synthetic estimate note");
  await button(page, "Retry Save").click();
  await expect(page.getByText("Score 100/100 saved on this device.")).toBeVisible();
  await settings.click();
  await expect(page).toHaveURL(/\/settings\/?$/);
});
