import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";
import { appDatabaseName, type StoredDrillSession } from "@/lib/storage/appStorageTypes";

// Inspect only the test context's synthetic local progress. Keep page transitions real.
async function sessions(page: Page) {
  return page.evaluate((name) => new Promise<StoredDrillSession[]>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("drill_sessions", "readonly");
      const query = transaction.objectStore("drill_sessions").getAll();
      transaction.oncomplete = () => { db.close(); resolve(query.result); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  }), appDatabaseName);
}

async function submit(page: Page, answer: string) {
  await page.getByLabel("Answer", { exact: true }).fill(answer);
  await page.getByRole("button", { name: "Submit", exact: true }).click();
}

test("@release-check a unitless retry survives refresh, allows Skip and saves before Exit", { tag: "@browser-smoke" }, async ({ page }) => {
  await page.goto("/drills/session/?categories=arithmetic&tags=addition&count=2&feedbackMode=retry_first&seed=tries");
  const feedback = page.getByTestId("active-feedback-panel");
  await expect(page.getByTestId("active-question-prompt")).toContainText("990 + 375");
  await submit(page, "1365%");
  await expect(feedback).toContainText("Try again");
  await expect.poll(async () => (await sessions(page))[0]?.retryQuestionId).toBeTruthy();
  await page.reload();
  await submit(page, "136500%");
  await expect(feedback).toContainText("Needs review");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await submit(page, "-99");
  await expect(feedback).toContainText("Try again");
  await page.getByLabel("Answer", { exact: true }).clear();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.getByRole("button", { name: "View summary", exact: true })).toBeVisible();
  await expect(page.getByRole("main")).toHaveAttribute("data-drill-save-state", "saved");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByTestId("focused-task-exit").click();
  await expect(page).toHaveURL(/\/drills\/?$/);
  const saved = await sessions(page);
  expect(saved).toHaveLength(1);
  expect(saved[0].score).toMatchObject({ correctCount: 0 });
  expect(saved[0].responses).toMatchObject([
    { rawInput: "136500%", isCorrect: false }, { skipped: true, rawInput: "" }
  ]);
});

test("@release-check precise feedback leads to an actual expert percentages drill", async ({ page }) => {
  await page.goto("/drills/session/?categories=percentages&count=1&feedbackMode=instant&difficulty=expert&seed=weakrecommend");
  await submit(page, "-99");
  await expect(page.getByTestId("active-feedback-panel")).toContainText("8.0370625 pp");
  await page.getByRole("button", { name: "View summary", exact: true }).click();
  await expect(page.getByRole("link", { name: "Adjust Settings" })).toHaveAttribute("href", /categories=percentages/);
  await page.getByRole("link", { name: "Practice Percentages" }).click();
  const launch = page.getByRole("link", { name: "Start Selected Drill", exact: true });
  await expect(launch).toHaveAttribute("href", /categories=percentages/);
  await expect(launch).toHaveAttribute("href", /difficulty=expert/);
  await launch.click();
  await expect(page.getByLabel("Answer", { exact: true })).toBeEnabled();
  await expect.poll(async () => (await sessions(page)).find((session) => !session.score)?.questions?.[0].category).toBe("percentages");
});

test("@release-check a sleeping benchmark ends at its deadline and repeats the same timed selection", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-13T23:00:00Z") });
  await page.goto("/benchmark/session/?benchmark=beginner&timingAccommodation=time_and_a_half");
  await expect(page.getByLabel("Answer", { exact: true })).toBeEnabled();
  const firstPrompt = await page.getByTestId("active-question-prompt").innerText();
  await submit(page, "-99");
  await page.clock.fastForward(7_600_000);
  await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
  const [saved] = await sessions(page);
  expect(Date.parse(saved.endedAt!) - Date.parse(saved.startedAt)).toBe(1_800_000);
  expect(saved.responses).toHaveLength(20);
  await expect(page.getByRole("link", { name: "Adjust Settings" })).toHaveAttribute("href", /benchmark=beginner/);
  await page.getByRole("link", { name: "Repeat Benchmark" }).click();
  const begin = page.getByRole("link", { name: "Begin Benchmark" });
  await expect(begin).toHaveAttribute("href", /timingAccommodation=time_and_a_half/);
  await begin.click();
  await expect(page.getByTestId("active-question-prompt")).toHaveText(firstPrompt);
  await expect(page.getByLabel("Answer", { exact: true })).toBeEnabled();
});

test("@release-check repeating a daily workout starts a new daily workout", async ({ page }) => {
  await page.goto("/drills/session/?count=10&source=daily_workout");
  const title = page.getByRole("heading", { name: "Daily Workout", exact: true });
  await expect(title).toBeVisible();
  for (let i = 1; i <= 10; i++) {
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await page.getByRole("button", { name: i === 10 ? "View summary" : "Next", exact: true }).click();
  }
  await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Repeat Drill", exact: true }).click();
  await expect(page).toHaveURL(/source=daily_workout/);
  await expect(title).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip", exact: true })).toBeEnabled();
  await expect.poll(async () => (await sessions(page)).length).toBe(2);
});
