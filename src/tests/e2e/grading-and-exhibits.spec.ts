import { expect, test } from "@/tests/e2e/helpers/releaseBrowser";

import exampleExhibit from "../../../public/question-pack-exhibit-example.mathdrill.json";

test.describe("Grading and exhibit interpretation", { tag: "@release-check" }, () => {
  for (const offset of [0n, 1n]) {
    test(`large percentage product with offset ${offset}`, async ({ page }) => {
      await page.goto("/drills/session/?categories=arithmetic&tags=multiplication&count=1&difficulty=expert&feedbackMode=instant&terms=5&operandSize=large&numberFormat=integer&multiplicationStyle=multiple_50&unit=percentage&seed=7");
      const prompt = await page.getByTestId("active-question-prompt").innerText();
      const factors = prompt.match(/\d+/gu) ?? [];
      expect(factors).toHaveLength(5);
      const product = factors.reduce((total, term) => total * BigInt(term), 1n);
      expect(product).toBeGreaterThan(1_300_000_000_000_000n);
      await page.getByLabel("Answer", { exact: true }).fill(`${product + offset}%`);
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await expect(page.getByTestId("active-feedback-panel")).toContainText(offset === 0n ? "Correct." : "Needs review");
    });
  }

  test("five decimal factors produce a bounded, answerable product", async ({ page }) => {
    await page.goto("/drills/session/?categories=arithmetic&tags=mixed_operations&count=1&difficulty=expert&feedbackMode=instant&terms=5&operandSize=large&numberFormat=decimal&operators=multiplication&seed=0");
    const prompt = await page.getByTestId("active-question-prompt").innerText();
    const factors = prompt.match(/\d+\.\d+/gu) ?? [];
    expect(factors).toHaveLength(5);
    const coefficient = factors.reduce((total, term) => total * BigInt(Math.round(Number(term) * 100)), 1n);
    const product = Number(`${coefficient}e-10`);
    expect(product).toBeLessThan(1e12);
    await page.getByLabel("Answer", { exact: true }).fill(String(product));
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByTestId("active-feedback-panel")).toContainText("Correct.");
  });

  for (const dedicated of [false, true]) {
    test(`Repeat Drill keeps ${dedicated ? "dedicated Interview Math" : "mixed case and arithmetic"} settings`, async ({ page }) => {
      const categories = dedicated ? "case_math" : "case_math,arithmetic";
      const count = dedicated ? 1 : 4;
      await page.goto(`/drills/session/?categories=${categories}&count=${count}&difficulty=intermediate&feedbackMode=end_of_session&seed=mixed${dedicated ? "&mode=interview" : ""}`);
      const types = new Set<boolean>();
      for (let index = 1; index <= count; index++) {
        await expect(page.getByTestId("active-session-progress")).toContainText(`Question ${index} of ${count}`);
        types.add(await page.getByTestId("interview-math-fields").isVisible());
        await page.getByRole("button", { name: "Skip", exact: true }).click();
      }
      expect(types.size).toBe(dedicated ? 1 : 2);
      await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Repeat Drill", exact: true }).click();
      await expect(page.getByTestId("active-question-prompt")).toBeVisible();
      const params = new URL(page.url()).searchParams;
      expect(params.get("mode")).toBe(dedicated ? "interview" : null);
      expect(params.get("categories")).toBe(categories);
    });
  }

  test("copying a French Market Sizing result restores the missing unit points", async ({ page }) => {
    await page.goto("/market-sizing/");
    await page.getByRole("combobox", { name: "Prompt" }).selectOption("market_mobile_payments_008");
    for (const [id, value] of [["adult_population", "10000000"], ["mobile_banking_rate", "50%"], ["payments_per_user_month", "4"]]) {
      await page.getByTestId(`market-sizing-field-${id}`).locator("input").fill(value);
    }
    await page.getByLabel("Sense-check completed").check();
    await page.getByRole("button", { name: "Continue to Calculation" }).click();
    await page.getByRole("button", { name: "Continue to Final Answer" }).click();
    await page.getByLabel("Final answer (Units)").fill("20000000");
    await page.getByRole("button", { name: "Submit Answer" }).click();
    await page.getByLabel("Interpretation").selectOption("plausible");
    await page.getByRole("button", { name: "Score Draft" }).click();
    await expect(page.getByText("Score 90/100 saved on this device.")).toBeVisible();
    await page.getByRole("combobox", { name: "Language" }).selectOption("fr");
    const result = page.getByTestId("market-sizing-review-result").getByText(/20\s000\s000 Unités/u);
    const displayed = await result.innerText();
    await page.getByRole("button", { name: "Retour à la réponse finale" }).click();
    await page.getByLabel("Réponse finale (Unités)").fill(displayed);
    await page.getByRole("button", { name: "Valider la réponse" }).click();
    await page.getByTestId("market-sizing-review-section").locator("button[type=submit]").click();
    await expect(page.getByTestId("market-sizing-score")).toContainText("100/100 pts");
  });

  test("a pack metric named label leaves category text visible on the chart and tooltip", async ({ page }) => {
    const example = exampleExhibit.datasets[0];
    const pack = {
      ...exampleExhibit,
      datasets: [{
        ...example,
        columns: [example.columns[0], { ...example.columns[1], id: "label" }],
        rows: example.rows.map((row) => ({ ...row, cells: { channel: row.cells.channel, label: row.cells.orders } })),
        visualization: { type: "bar_chart", xColumnId: "channel", yColumnIds: ["label"] }
      }]
    };
    await page.goto("/content-packs/?view=import");
    await page.getByLabel("Choose a question pack").setInputFiles({
      name: "labeled-orders.mathdrill.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pack))
    });
    await expect(page.getByTestId("question-pack-preview")).toContainText(pack.title);
    await page.getByRole("checkbox", { name: /I reviewed the answer keys/ }).check();
    await page.getByRole("button", { name: "Install Pack" }).click();
    await expect(page.getByText("Question pack installed on this device.", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Installed", exact: true }).click();
    await page.getByTestId(`question-pack-${pack.id}`).getByRole("link", { name: "Open Exhibits" }).click();
    const chart = page.getByTestId(/^exhibit-chart-canvas-/u);
    await expect(chart.locator("svg").first()).toContainText("Online");
    await chart.locator(".recharts-bar-rectangle").first().hover();
    await expect(chart.locator(".recharts-tooltip-wrapper")).toContainText("Online");
    await expect(chart.locator(".recharts-tooltip-wrapper")).toContainText("140");
  });
});
