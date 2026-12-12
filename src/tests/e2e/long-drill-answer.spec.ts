import { expect, test, type Locator, type Page } from "@playwright/test";

const answer = "0." + "1234567890".repeat(9);

test("a long decimal remains readable in drill feedback, review and the notebook", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/drills/session/?count=1&categories=arithmetic&tags=addition&feedbackMode=instant&timeMode=untimed");
  await page.getByLabel("Answer", { exact: true }).fill(answer);
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await checkWidths(page, page.getByTestId("active-feedback-panel").getByText(answer));

  await page.getByRole("button", { name: "View summary", exact: true }).click();
  await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
  await checkWidths(page, page.locator("main ol dd").filter({ hasText: answer }));

  await page.goto("/progress/");
  await checkWidths(page, page.getByTestId("mistake-notebook").getByText(answer));
});

async function checkWidths(page: Page, value: Locator) {
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(value).toBeVisible();
    await expect(value).toContainText(answer, { useInnerText: true });
    await expect.poll(() => value.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      const viewport = document.documentElement.clientWidth;
      const lines = Array.from(text.getClientRects());
      return document.documentElement.scrollWidth <= viewport + 1 &&
        lines.length > 0 && lines.every((line) => line.left >= -1 && line.right <= viewport + 1);
    }), { message: `The entire answer should fit without sideways scrolling at ${width}px` }).toBe(true);
  }
}
