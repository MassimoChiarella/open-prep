import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";

import type { PracticeRecord } from "../../features/case-practice/practiceTypes";
import { appDatabaseName, appDatabaseVersion } from "../../lib/storage/appStorageTypes";

test("full-case browser Back keeps unsaved text on cancel and leaves on acceptance", { tag: "@browser-smoke" }, async ({ page }) => {
  await page.goto("/case-practice/");
  await page.getByRole("link", { name: /Full Case/ }).first().click();
  const question = page.getByRole("textbox", { name: "Question 1", exact: true });
  const text = "What is the annual revenue target?";
  await question.fill(text);
  for (const accept of [false, true]) {
    const prompt = page.waitForEvent("dialog");
    const navigation = page.evaluate(() => history.back());
    const dialog = await prompt;
    expect(dialog.message()).toContain("Private draft saving is off");
    if (accept) await dialog.accept();
    else {
      await dialog.dismiss();
      await expect(page).toHaveURL(/\/case-practice\/simulation\/?$/);
      await expect(question).toHaveValue(text);
    }
    await navigation;
  }
  await expect(page).toHaveURL(/\/case-practice\/?$/);
  expect(await readPracticeRecords(page)).toEqual([]);
});

for (const exit of ["header", "navigation"] as const) {
  test(`full-case ${exit} exit protects unconsented work and follows an accepted destination`, { tag: "@browser-smoke" }, async ({ page }) => {
    await page.goto("/case-practice/simulation");
    const optIn = page.getByRole("checkbox", { name: "Save a private draft on this device so I can resume this case." });
    await expect(optIn).toBeEnabled();
    await expect(optIn).not.toBeChecked();
    const question = page.getByRole("textbox", { name: "Question 1", exact: true });
    const text = "What is the client's target revenue and deadline?";
    await question.fill(text);
    const link = exit === "header"
      ? page.locator("main > header").getByRole("link", { name: "Back to Case Practice", exact: true })
      : page.getByTestId("focused-task-exit");
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toBe("Leave this case? Private draft saving is off. Any unsaved work on this page will be lost.");
      await dialog.dismiss();
    });
    await link.click();
    await expect(page).toHaveURL(/\/case-practice\/simulation\/?$/);
    await expect(question).toHaveValue(text);
    expect(await readPracticeRecords(page)).toEqual([]);

    page.once("dialog", async (dialog) => { await dialog.accept(); });
    await link.click();
    await expect(page).toHaveURL(/\/case-practice\/?$/);
    expect(await readPracticeRecords(page)).toEqual([]);
  });
}

test("@browser-smoke full-case resume reads newer work and stale tabs cannot overwrite or recreate it", async ({ context, page }) => {
  await page.goto("/case-practice/simulation");
  const optInName = "Save a private draft on this device so I can resume this case.";
  const questionPlaceholder = "Type a question you would ask the interviewer";
  await page.getByRole("checkbox", { name: optInName }).check();
  await expect(page.getByText("Private draft saved on this device.")).toBeVisible();
  const second = await context.newPage();
  await second.goto("/case-practice/simulation");
  await expect(second.getByRole("button", { name: "Resume draft" })).toBeVisible();
  const latestQuestion = "Newer private question from the first tab.";
  await page.getByPlaceholder(questionPlaceholder).first().fill(latestQuestion);
  await expect.poll(async () => (await readPracticeRecords(page)).find((record) => record.kind === "full_case_draft")?.questions[0].text).toBe(latestQuestion);
  await second.getByRole("button", { name: "Resume draft" }).click();
  await expect(second.getByPlaceholder(questionPlaceholder).first()).toHaveValue(latestQuestion);
  await expect(second.getByText("Private draft saved on this device.")).toBeVisible();

  const localQuestion = "Keep this unsaved local text in the first tab.";
  await page.getByPlaceholder(questionPlaceholder).first().fill(localQuestion);
  await expect(page.getByText("The private draft changed or was deleted in another tab. Your current work remains here. Reload to review the saved draft before saving again.")).toBeVisible();
  await expect(page.getByPlaceholder(questionPlaceholder).first()).toHaveValue(localQuestion);
  expect((await readPracticeRecords(page)).find((record) => record.kind === "full_case_draft")?.questions[0].text).toBe(latestQuestion);
  await second.getByRole("checkbox", { name: optInName }).uncheck();
  await expect.poll(() => readPracticeRecords(page)).toEqual([]);
  await page.getByPlaceholder(questionPlaceholder).first().fill("Still local after the draft was deleted.");
  await page.waitForTimeout(400);
  expect(await readPracticeRecords(page)).toEqual([]);
  await expect(page.getByPlaceholder(questionPlaceholder).first()).toHaveValue("Still local after the draft was deleted.");
});

test("@release-check a private full-case draft excludes time away and requires consent before discard", { tag: "@browser-smoke" }, async ({ page }) => {
  await page.goto("/case-practice/simulation/");
  const optIn = page.getByRole("checkbox", { name: "Save a private draft on this device so I can resume this case." });
  await expect(optIn).toBeEnabled();
  const questions = page.getByPlaceholder("Type a question you would ask the interviewer");
  const firstQuestion = "Synthetic private question about the client's objective.";
  await questions.first().fill(firstQuestion);
  expect(await readPracticeRecords(page)).toEqual([]);

  await optIn.check();
  await expect.poll(async () => (await readPracticeRecords(page)).filter((record) => record.kind === "full_case_draft")).toEqual([
    expect.objectContaining({ questions: expect.arrayContaining([expect.objectContaining({ text: firstQuestion })]) })
  ]);
  for (let index = 1; index < await questions.count(); index += 1) {
    await questions.nth(index).fill(`Synthetic private question ${index + 1} about the business.`);
  }
  await page.getByRole("button", { name: "Continue to Structure" }).click();
  await expect(page.locator("#structure-stage-heading")).toBeVisible();
  await expect.poll(async () => (await readPracticeRecords(page)).filter((record) => record.kind === "full_case_draft")).toEqual([
    expect.objectContaining({ stage: 1 })
  ]);

  await page.clock.setFixedTime(new Date(Date.now() + 2 * 86_400_000));
  await page.reload();
  await page.getByRole("button", { name: "Resume draft" }).click();
  await expect(page.locator("#structure-stage-heading")).toBeVisible();
  await expect(optIn).toBeChecked();
  await page.getByRole("button", { name: "Previous Stage" }).click();
  await expect(questions.first()).toHaveValue(firstQuestion);
  await expect.poll(async () => (await readPracticeRecords(page)).find((record) => record.kind === "full_case_draft")?.stage).toBe(0);
  await expect(page.getByText("Private draft saved on this device.")).toBeVisible();
  const resumed = (await readPracticeRecords(page)).find((record) => record.kind === "full_case_draft");
  if (!resumed) throw new Error("The resumed case draft was not saved.");
  expect(resumed.activeMilliseconds).toBeLessThan(3_600_000);
  expect(Date.parse(resumed.updatedAt) - Date.parse(resumed.startedAt)).toBeGreaterThan(86_400_000);

  await page.reload();
  const discard = page.getByRole("button", { name: "Discard draft" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await discard.click();
  await expect(page.getByRole("button", { name: "Resume draft" })).toBeEnabled();
  expect(await readPracticeRecords(page)).toHaveLength(1);
  page.once("dialog", (dialog) => dialog.accept());
  await discard.click();
  await expect.poll(() => readPracticeRecords(page)).toEqual([]);
  await expect(optIn).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Resume draft" })).toHaveCount(0);
  await page.reload();
  await expect(optIn).toBeEnabled();
  await expect(page.getByRole("button", { name: "Resume draft" })).toHaveCount(0);
  expect(await readPracticeRecords(page)).toEqual([]);
});

async function readPracticeRecords(page: Page): Promise<PracticeRecord[]> {
  return page.evaluate(({ name, version }) => new Promise<PracticeRecord[]>((resolve, reject) => {
    const open = indexedDB.open(name, version);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction("practice_records", "readonly");
      const records = transaction.objectStore("practice_records").getAll();
      transaction.oncomplete = () => { database.close(); resolve(records.result); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
  }), { name: appDatabaseName, version: appDatabaseVersion });
}
