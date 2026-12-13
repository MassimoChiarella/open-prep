import { expect, test } from "@/tests/e2e/helpers/releaseBrowser";

const drill = "/drills/session/?categories=arithmetic&tags=addition&count=1&feedbackMode=instant";

test("@release-check a failed draft read explains site storage and stops a fresh drill until retry can save it", { tag: "@browser-smoke" }, async ({ page }) => {
  await page.addInitScript(() => {
    const original = IDBDatabase.prototype.transaction;
    let fail = true;
    IDBDatabase.prototype.transaction = function (storeNames, mode, options) {
      const stores = typeof storeNames === "string" ? [storeNames] : Array.from(storeNames);
      if (fail && mode === "readonly" && stores.includes("drill_sessions")) {
        fail = false;
        throw new Error("Injected transient draft read failure.");
      }
      return original.call(this, storeNames, mode, options);
    };
  });

  await page.goto(drill + "&timeMode=untimed");
  const answer = page.getByRole("textbox", { name: "Answer", exact: true });
  const error = page.getByRole("alert").filter({ hasText: "Could not read saved session history" });
  await expect(error).toBeVisible();
  await expect(error).toContainText("Allow site storage in this browser, then retry.");
  await expect(answer).toBeDisabled();
  await error.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(answer).toBeEnabled();
  await answer.fill("0");
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await page.getByRole("button", { name: "View summary", exact: true }).click();
  await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
});

test("a fresh question gets its full timed allowance after a delayed draft read", { tag: "@browser-smoke" }, async ({ page }) => {
  await page.addInitScript(() => {
    const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete")!;
    let hold = true;
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
      ...descriptor,
      set(this: IDBTransaction, listener: ((event: Event) => void) | null) {
        descriptor.set!.call(this, listener === null ? null : (event: Event) => {
          if (hold && this.mode === "readonly" && this.objectStoreNames.contains("drill_sessions")) {
            hold = false;
            Object.assign(window, { releaseDraftLookup: () => listener.call(this, event) });
          } else {
            listener.call(this, event);
          }
        });
      }
    });
  });

  const start = Date.parse("2026-11-30T12:00:00Z");
  await page.clock.setFixedTime(start);
  await page.goto(drill + "&timeMode=per_question&secondsPerQuestion=5");
  const answer = page.getByRole("textbox", { name: "Answer", exact: true });
  await expect.poll(() => page.evaluate(() => "releaseDraftLookup" in window)).toBe(true);
  await expect(answer).toBeDisabled();
  await page.clock.setFixedTime(start + 6_000);
  await page.evaluate(() => (window as unknown as { releaseDraftLookup: () => void }).releaseDraftLookup());
  await expect(answer).toBeEnabled();
  await expect(page.getByRole("timer")).toHaveText("0:05");
  await expect(page.getByTestId("active-feedback-panel")).toHaveCount(0);
});
