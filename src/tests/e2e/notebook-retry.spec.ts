import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";

import { appDatabaseName, type AppStoreValue } from "@/lib/storage/appStorageTypes";

test.use({ locale: "en-US", timezoneId: "America/Toronto" });

test("a one-item retry resumes only when the same mistake is still eligible", async ({ page }) => {
  const first = await miss(page, "addition", 1, "audit-dec");
  const [mistake] = await records(page, "mistake_notebook");
  await retryAll(page);
  await expect(page.getByTestId("active-question-prompt")).toHaveText(first);
  await expect.poll(async () => (await records(page, "drill_sessions")).filter((row) => !row.score).length).toBe(1);

  // Leave that draft unanswered, then create a second mistake with identical settings.
  const second = await miss(page, "addition", 1, "audit-dec-second");
  expect(second).not.toBe(first);
  await retryAll(page);
  await expect(page.getByTestId("active-question-prompt")).toHaveText(first);
  await submit(page, String(mistake.answer.value));
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByTestId("active-question-prompt")).toHaveText(second);
  await submit(page, "-9999");
  await finish(page);

  const unresolved = (await records(page, "mistake_notebook")).filter((item) => item.status === "unresolved");
  expect(unresolved.map((item) => item.prompt)).toEqual([second]);
  await retryAll(page);
  await expect(page.getByTestId("active-question-prompt")).toHaveText(second);
});

test("@release-check Daily Workout resumes only on the same local day with the same eligible reviews", async ({ page }) => {
  test.setTimeout(90_000);
  const start = Date.parse("2026-12-12T04:30:00Z"); // 11:30 pm on December 11 in Toronto.
  const workout = start + 4 * 86_400_000;
  const openWorkout = async (at: number) => {
    await page.clock.setFixedTime(at);
    await page.goto("/drills/session/?count=10&source=daily_workout");
    await expect(page.getByLabel("Answer", { exact: true })).toBeEnabled();
  };
  const advance = async (expectedDrafts: number) => {
    await submit(page, "-9999");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect.poll(async () => (await records(page, "drill_sessions"))
      .filter((row) => !row.score && row.responses.length === 1).length).toBe(expectedDrafts);
  };
  await page.clock.setFixedTime(start);
  const first = await miss(page, "addition", 1, "daily-first");
  const [mistake] = await records(page, "mistake_notebook");
  await page.clock.setFixedTime(start + 60_000);
  await miss(page, "addition", 10, "daily-remaining");
  await openWorkout(workout);
  const prompt = page.getByTestId("active-question-prompt");
  const progress = page.getByTestId("active-session-progress");
  await expect(prompt).toHaveText(first);
  await advance(1);
  const second = await prompt.innerText();
  await openWorkout(workout + 60_000);
  await expect(progress).toContainText("Question 2 of 10");
  await expect(prompt).toHaveText(second);

  await page.goto("/drills/session/?count=1&source=mistake_notebook");
  await expect(prompt).toHaveText(first);
  await submit(page, String(mistake.answer.value));
  await finish(page);
  expect((await records(page, "mistake_notebook")).find(({ id }) => id === mistake.id)?.status).toBe("resolved");
  await openWorkout(workout + 120_000);
  await expect(progress).toContainText("Question 1 of 10");
  await expect(prompt).toHaveText(second);
  await advance(2);

  // Cross midnight locally without changing the UTC calendar date or eligible review queue.
  await openWorkout(workout + 3_600_000);
  await expect(progress).toContainText("Question 1 of 10");
  await expect(prompt).toHaveText(second);
});

test("Skip leaves a notebook mistake due on the original date and preserves review counters", async ({ page }) => {
  const start = Date.parse("2026-12-12T02:50:00Z");
  await page.clock.setFixedTime(start);
  await miss(page, "addition", 1, "skip");
  const [original] = await records(page, "retry_schedules");
  const [mistake] = await records(page, "mistake_notebook");
  expect(original).toMatchObject({ sourceId: mistake.id, attemptCount: 0 });
  await page.clock.setFixedTime(start + 60 * 60 * 1000);
  await retryAll(page);
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.getByTestId("active-feedback-panel")).toContainText("Skipped");
  await finish(page);

  expect(await records(page, "retry_schedules")).toMatchObject([{
    id: original.id, sourceId: mistake.id, dueAt: original.dueAt,
    attemptCount: original.attemptCount, intervalDays: original.intervalDays
  }]);
  expect(await records(page, "mistake_notebook")).toMatchObject([{
    id: mistake.id, status: "unresolved", retryCount: mistake.retryCount
  }]);
});

test("the notebook pages all rows and retries only the selected local evening and skill", async ({ page }) => {
  const start = Date.parse("2026-12-12T02:50:00Z"); // December 11 at 9:50 pm in Toronto.
  await page.clock.setFixedTime(start);
  await miss(page, "addition", 8, "notebook-add");
  await page.clock.setFixedTime(start + 15_000);
  const target = await miss(page, "subtraction", 1, "notebook-subtract");
  await page.goto("/progress/");
  const note = page.getByTestId("mistake-notebook");
  const rows = note.locator(":scope > ul > li");
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toContainText(target);
  await note.getByRole("button", { name: "Next", exact: true }).click();
  await expect(rows).toHaveCount(3);
  await expect(note.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await note.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(rows).toHaveCount(6);
  const date = note.locator('input[type="date"]');
  await date.fill("2026-12-12");
  await expect(note).toContainText("No saved mistakes match these filters.");
  await date.fill("2026-12-11");
  await expect(rows).toHaveCount(6);
  await note.getByRole("combobox", { name: "Skill" }).selectOption("subtraction");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(target);
  await expect(note.getByRole("link", { name: "Retry all (9)" })).toBeVisible();
  await note.getByRole("link", { name: "Retry filtered (1)" }).click();
  await expect(page.getByTestId("active-session-progress")).toContainText("Question 1 of 1");
  await expect(page.getByTestId("active-question-prompt")).toHaveText(target);
});

async function miss(page: Page, tag: "addition" | "subtraction", count: number, seed: string): Promise<string> {
  await page.goto(`/drills/session/?categories=arithmetic&tags=${tag}&count=${count}&timeMode=untimed&feedbackMode=instant&seed=${seed}`);
  const prompt = await page.getByTestId("active-question-prompt").innerText();
  for (let index = 0; index < count; index += 1) {
    await submit(page, "-9999");
    if (index + 1 < count) await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await finish(page);
  return prompt;
}

async function submit(page: Page, input: string) {
  await page.getByLabel("Answer", { exact: true }).fill(input);
  await page.getByRole("button", { name: "Submit", exact: true }).click();
}

async function finish(page: Page) {
  await page.getByRole("button", { name: "View summary", exact: true }).click();
  await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
}

async function retryAll(page: Page) {
  await page.goto("/progress/");
  await page.getByTestId("mistake-notebook").getByRole("link", { name: "Retry Missed", exact: true }).click();
  await expect(page.getByLabel("Answer", { exact: true })).toBeEnabled();
}

async function records<T extends "drill_sessions" | "retry_schedules" | "mistake_notebook">(
  page: Page,
  store: T
): Promise<AppStoreValue<T>[]> {
  return page.evaluate(({ name, store }) => new Promise<AppStoreValue<T>[]>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(store, "readonly");
      const rows = tx.objectStore(store).getAll();
      tx.oncomplete = () => { db.close(); resolve(rows.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), { name: appDatabaseName, store });
}
