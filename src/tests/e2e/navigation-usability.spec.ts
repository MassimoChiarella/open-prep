import { expect, test } from "@/tests/e2e/helpers/releaseBrowser";
import { locales } from "../../features/i18n/i18n";

test("@release-check More gives focus back and never covers the next action", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  const menu = page.getByTestId("primary-navigation").locator("details");
  const more = menu.locator("summary");
  await more.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(menu.getByRole("link", { name: "Benchmark" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expect(menu).not.toHaveAttribute("open");
  await more.click();
  await page.getByRole("heading", { name: "Dashboard", exact: true }).click();
  await expect(menu).not.toHaveAttribute("open");
  await more.click();
  await menu.getByRole("link", { name: "Settings", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(menu).not.toHaveAttribute("open");
  const start = page.getByRole("link", { name: "Start Practice", exact: true });
  await expect(start).toBeFocused();
  await start.click({ trial: true });
});

test("@release-check enlarged navigation labels fit their own controls across languages", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const nav = page.getByTestId("primary-navigation");
  await expect(nav).toBeVisible();
  for (const locale of locales) {
    await page.locator("header select").selectOption(locale);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    for (const width of [320, 390, 844, 1024, 1279, 1280, 1440, 1680]) {
      await page.setViewportSize({ width, height: 844 });
      const problems = await nav.evaluate(element => {
        const failures: string[] = [];
        for (const percent of [100, 125, 150, 200]) {
          document.documentElement.style.fontSize = percent + "%";
          const links = [...element.querySelectorAll<HTMLElement>("a, summary")].filter(link =>
            link.offsetWidth && !link.closest("details:not([open]) a"));
          if (![4, 10].includes(links.length)) failures.push("Missing destinations");
          if (document.documentElement.scrollWidth > innerWidth + 1) failures.push(percent + "% page overflow");
          for (const link of links) {
            const label = document.createRange();
            label.selectNodeContents(link.querySelector("span")!);
            const bounds = link.getBoundingClientRect();
            if ([...label.getClientRects()].some(r => r.left < bounds.left - 1 || r.right > bounds.right + 1)) {
              failures.push(percent + "% " + link.innerText);
            }
          }
        }
        document.documentElement.style.removeProperty("font-size");
        return failures;
      });
      expect(problems, `${locale} at ${width}px`).toEqual([]);
    }
  }
});

test("@release-check Enter submits exhibits and the mobile sprint keeps time beside the answer", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/exhibits/");
  const answer = page.getByLabel("Answer", { exact: true });
  await answer.fill("$48.4M");
  await answer.press("Enter");
  await expect(page.getByText("Correct. Attempt saved on this device.", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Start Exhibit Sprint" }).click();
  await page.getByLabel("3", { exact: true }).check();
  await page.getByRole("button", { name: "Start Exhibit Sprint" }).click();
  await answer.fill("45.8%");
  await answer.evaluate(element => element.scrollIntoView({ block: "center" }));
  const remaining = page.getByTestId("response-time-left");
  await expect(remaining).toBeInViewport();
  await expect(remaining).toContainText("remaining");
  await answer.press("Enter");
  const feedback = page.getByTestId("exhibit-sprint-feedback");
  await expect(feedback).toBeFocused();
  await expect(feedback).toContainText("Correct.");
  await expect(feedback).toContainText("Saved on this device");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Next Question" })).toBeFocused();
});
