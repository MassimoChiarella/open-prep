import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";

async function selectAdvancedPack(page: Page) {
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
}

test("Daily Workout uses an advanced-only pack without history", { tag: "@release-check" }, async ({ page }) => {
  await selectAdvancedPack(page);
  await page.goto("/drills/session/?source=daily_workout&count=10");
  await expect(page.getByTestId("active-question-prompt")).toHaveText(/^What is 4 x \d+\?$/);
  await expect(page.getByTestId("active-session-progress")).toContainText("Question 1 of 10");
});

test("a missing selected-only pack disables setup and offers a way back to the pool", { tag: "@release-check" }, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("open_prep_question_pack_pool", JSON.stringify({ mode: "selected_only", selectedPackIds: ["removed-pack"] }));
  });
  await page.goto("/drills/");
  await expect(page.getByRole("button", { name: "Save as my defaults" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Start Selected Drill" })).toBeDisabled();
  await expect(page.getByTestId("drill-question-preview")).toHaveCount(0);
  await expect(page.getByLabel("Custom question count")).toHaveValue("0");
  await page.getByRole("link", { name: "Question Pool Settings" }).click();
  await expect(page).toHaveURL(/#question-pool-settings$/u);
});

for (const source of ["Progress recommendation", "Weakness Mode"]) {
  test(`setup and ${source} launch the available selected-only difficulty`, { tag: "@release-check" }, async ({ page }) => {
    await selectAdvancedPack(page);
    await page.goto("/drills/");
    await page.getByRole("button", { name: /Change Settings.*Advanced/u }).click();
    await expect(page.getByTestId("drill-question-preview")).toContainText(/What is 4 x \d+\?/u);
    await expect(page.getByLabel("Custom question count")).toHaveAttribute("max", "10");
    await page.getByTestId("drill-skill-options").locator("summary").click();
    await expect(page.getByRole("button", { name: "Addition", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Multiplication", exact: true }).click();
    await page.getByRole("combobox", { name: "Preset", exact: true }).selectOption("10");
    await page.getByRole("link", { name: "Start Selected Drill" }).click();
    for (let index = 0; index < 10; index += 1) {
      await expect(page.getByTestId("active-question-prompt")).toHaveText(/^What is 4 x \d+\?$/);
      await page.getByLabel("Answer", { exact: true }).fill("0");
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await page.getByRole("button", { name: index === 9 ? "View summary" : "Next", exact: true }).click();
    }
    await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
    if (source === "Weakness Mode") {
      await page.goto("/drills/session/?source=weakness_mode&count=5");
    } else {
      await page.goto("/progress/");
      await page.getByTestId("recommendation-card-weak-category-arithmetic")
        .getByRole("link", { name: "Start Recommended Drill" }).click();
    }
    await expect(page.getByTestId("active-question-prompt")).toHaveText(/^What is 4 x \d+\?$/);
    await expect(page.getByTestId("active-session-progress")).toContainText("Question 1 of 5");
  });
}
