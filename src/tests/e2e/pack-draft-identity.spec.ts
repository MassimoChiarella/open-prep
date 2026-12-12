import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";

import example from "../../../public/question-pack-benchmark-example.mathdrill.json";

const start = Date.parse("2026-12-12T16:00:00.000Z");

async function install(page: Page, payload: object, replace = false) {
  await page.goto("/content-packs/?view=import");
  await page.getByLabel("Choose a question pack", { exact: true }).setInputFiles({
    name: "drafts.mathdrill.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(payload))
  });
  await page.getByTestId("question-pack-review-confirmation").check();
  await page.getByRole("button", { name: replace ? "Replace Pack" : "Install Pack", exact: true }).click();
  await expect(page.getByText("Question pack installed on this device.", { exact: true })).toBeVisible();
}

async function openSession(page: Page, path: string, elapsed: number) {
  await page.clock.setFixedTime(start + elapsed);
  await page.goto(path);
  await expect(page.getByLabel("Answer", { exact: true })).toBeEnabled();
}

test("@release-check a direct mixed-category pack resumes the saved draw across shuffles", async ({ page }) => {
  await install(page, {
    format: example.format, schemaVersion: 2, kind: "fixed_numeric", id: "practice-draft", packVersion: "1.0",
    title: "Weekly orders and costs", questions: example.benchmarks[0].questions
  });
  const drill = "/drills/session/?source=question_pack&pack=practice-draft&difficulty=beginner&count=2";
  await openSession(page, drill, 0);
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const prompt = page.getByTestId("active-question-prompt");
  await expect(page.getByTestId("active-session-progress")).toContainText("Question 2 of 2");
  const saved = await prompt.innerText();
  await openSession(page, drill, 60_000);
  await expect(page.getByTestId("active-session-progress")).toContainText("Question 2 of 2");
  await expect(prompt).toHaveText(saved);
});

test("@release-check replacing a benchmark pack under the same version starts its new questions", async ({ page }) => {
  await page.clock.setFixedTime(start);
  await install(page, example);
  const benchmark = "/benchmark/session/?benchmark=question-pack%3Aexample-foundations-benchmark%3Aversion%3A1.0%3Abenchmark%3Afoundations-check&pack=example-foundations-benchmark";
  await openSession(page, benchmark, 1_000);
  await page.getByLabel("Answer", { exact: true }).fill("300");
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  const prompt = page.getByTestId("active-question-prompt");
  await expect(prompt).toHaveText(example.benchmarks[0].questions[1].prompt);
  await openSession(page, benchmark, 15_000);
  await expect(prompt).toHaveText(example.benchmarks[0].questions[1].prompt);
  const replacement = structuredClone(example);
  const updated = replacement.benchmarks[0].questions[0];
  updated.prompt = "A warehouse counts 125 boxes and 175 envelopes. How many items in total?";
  await install(page, replacement, true);
  await openSession(page, benchmark, 30_000);
  await expect(page.getByTestId("active-session-progress")).toContainText("Question 1 of 4");
  await expect(prompt).toHaveText(updated.prompt);
});
