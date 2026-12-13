import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";
import { appDatabaseName } from "@/lib/storage/appStorageTypes";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function countRecords(page: Page, store: "market_sizing_attempts" | "practice_records") {
  return page.evaluate(({ name, store }) => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(store, "readonly");
      const count = tx.objectStore(store).count();
      tx.oncomplete = () => { db.close(); resolve(count.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), { name: appDatabaseName, store });
}

test.use({ viewport: { width: 375, height: 667 } });

test("@release-check editing a weekly target keeps the field empty until a number is typed", async ({ page }) => {
  await page.goto("/case-practice/plan/");
  const weekly = page.getByLabel("Practice sessions per week");
  await weekly.press("End");
  await weekly.press("Backspace");
  await expect(weekly).toHaveValue("");
  await weekly.press("2");
  const firms = page.getByRole("textbox", { name: /^Target firms/ });
  await firms.fill("Synthetic practice firm");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Back to Case Practice" }).click();
  await expect(firms).toHaveValue("Synthetic practice firm");
  await button(page, "Save Profile").click();
  await expect(page.getByText("Your preparation profile and weekly target are saved.")).toBeVisible();
  await page.reload();
  await expect(weekly).toHaveValue("2");
});

test("@release-check switching cases and leaving a reflection can be cancelled", async ({ page }) => {
  await page.goto("/case-practice/questioning/");
  const first = page.getByRole("textbox", { name: "Question 1", exact: true });
  await first.fill("What is the objective?");
  const prompt = page.getByLabel("Practice case", { exact: true });
  page.once("dialog", (dialog) => dialog.dismiss());
  await prompt.selectOption({ index: 1 });
  await expect(first).toHaveValue("What is the objective?");
  page.once("dialog", (dialog) => dialog.accept());
  await prompt.selectOption({ index: 1 });
  await expect(first).toHaveValue("");
  await page.goto("/case-practice/brainstorming/");
  const note = page.getByPlaceholder("Capture your reasoning for the two priorities");
  await note.fill("Private synthetic reflection");
  page.once("dialog", (dialog) => dialog.dismiss());
  await button(page, "Reset").click();
  await expect(note).toHaveValue("Private synthetic reflection");
});

test("@release-check Fit focuses mobile controls and rehearsal preserves the original edit", async ({ page }) => {
  await page.goto("/case-practice/fit/");
  for (const field of ["Story title", "Situation", "Task", "Action", "Result", "Reflection"]) {
    await page.getByLabel(field, { exact: true }).fill("Synthetic " + field);
  }
  await button(page, "Save Story").click();
  const edit = button(page, "Edit");
  await edit.click();
  const title = page.getByRole("textbox", { name: "Story title", exact: true });
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport();
  await button(page, "Cancel").click();
  await expect(edit).toBeFocused();
  await button(page, "Rehearse").click();
  const start = button(page, "Start Rehearsal");
  await expect(start).toBeFocused();
  await expect(start).toBeInViewport();
  await edit.click();
  await title.fill("Revised synthetic title");
  await button(page, "Rehearse Without Saving").click();
  await expect(start).toBeFocused();
  await expect(start).toBeInViewport();
  await start.click();
  await button(page, "Finish Rehearsal").click();
  await button(page, "Update Story").click();
  await expect(page.getByText("Story saved", { exact: true })).toBeVisible();
  await expect(edit).toHaveCount(1);
  expect(await countRecords(page, "practice_records")).toBe(1);
});

test("@release-check bare mobile estimates can add units and a double click saves once", async ({ page }) => {
  await page.goto("/market-sizing/");
  await page.getByLabel("Population", { exact: true }).fill("3000000");
  const share = page.getByLabel("Percent who buy prepared coffee");
  await share.fill("60");
  await expect(page.getByTestId("market-sizing-range-coffee_drinker_rate")).toContainText("6,000%");
  await button(page, "Add %").click();
  await expect(share).toHaveValue("60%");
  await page.getByLabel("Purchased cups per drinker per day").fill("1");
  await page.getByLabel("Purchase days per year").fill("365");
  await page.getByLabel("Average price per cup").fill("4");
  await page.getByLabel("Sense-check completed").check();
  await button(page, "Continue to Calculation").click();
  await button(page, "Continue to Final Answer").click();
  const answer = page.getByLabel("Final answer (Currency)");
  await answer.fill("2628000000");
  await button(page, "Add $").click();
  await expect(answer).toHaveValue("$2628000000");
  await button(page, "Submit Answer").click();
  await page.getByLabel("Interpretation").selectOption("plausible");
  await button(page, "Score Draft").dblclick();
  await expect(page.getByText("Score 100/100 saved on this device.")).toBeVisible();
  await button(page, "Saved on this device").press("Enter");
  expect(await countRecords(page, "market_sizing_attempts")).toBe(1);
});

test("@release-check one submitted check records one lesson attempt", async ({ page }) => {
  await page.goto("/case-practice/lessons/");
  await page.getByRole("radio", { name: "720" }).check();
  await button(page, "Check Answer").dblclick();
  await expect(page.getByText("This knowledge check was saved on this device.")).toBeVisible();
  await expect(button(page, "Saved on this device")).toBeDisabled();
  expect(await countRecords(page, "practice_records")).toBe(1);
});
