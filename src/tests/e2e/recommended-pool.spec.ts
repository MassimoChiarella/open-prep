import { expect, test } from "@playwright/test";

test("a Progress recommendation launches the available selected-only difficulty", async ({ page }) => {
  const pack = {
    format: "math-drill-question-pack", schemaVersion: 2, kind: "fixed_numeric", id: "advanced-only",
    title: "Advanced Multiplication", packVersion: "1.0",
    questions: Array.from({ length: 10 }, (_, index) => ({
      id: `multiply-${index}`, type: "numeric", difficulty: "advanced", category: "arithmetic",
      tags: ["multiplication"], prompt: `What is 4 x ${index + 2}?`,
      answer: { value: 4 * (index + 2), unit: "none" },
      explanation: { short: "Multiply by four.", steps: ["Double twice."] }
    }))
  };
  await page.goto("/content-packs/?view=import");
  await page.getByLabel("Choose a question pack").setInputFiles({
    name: "advanced-only.mathdrill.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pack))
  });
  await page.getByRole("checkbox", { name: /I reviewed the answer keys/ }).check();
  await page.getByRole("button", { name: "Install Pack" }).click();
  await expect(page.getByText("Question pack installed on this device.", { exact: true })).toBeVisible();

  await page.goto("/settings/#question-pool-settings");
  await page.getByRole("radio", { name: /Selected packs only/ }).check();
  await page.getByRole("checkbox", { name: /Advanced Multiplication/ }).check();
  await page.getByRole("button", { name: "Save Question Pool" }).click();
  await expect(page.getByText("Question pool saved on this device.")).toBeVisible();
  await page.goto("/drills/session/?categories=arithmetic&difficulty=advanced&count=10&feedbackMode=instant");
  for (let index = 0; index < 10; index += 1) {
    await page.getByLabel("Answer", { exact: true }).fill("0");
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await page.getByRole("button", { name: index === 9 ? "View summary" : "Next", exact: true }).click();
  }
  await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
  await page.goto("/progress/");
  await page.getByTestId("recommendation-card-weak-category-arithmetic")
    .getByRole("link", { name: "Start Recommended Drill" }).click();
  await expect(page.getByTestId("active-question-prompt")).toHaveText(/^What is 4 x \d+\?$/);
  await expect(page.getByTestId("active-session-progress")).toContainText("Question 1 of 5");
});
