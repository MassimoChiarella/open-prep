import { test as base } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

// HTTP headers alone do not set navigator.doNotTrack. Keep synthetic journeys out
// of production page-view counts, including pages opened in a second tab.
export const test = base.extend({
  context: async ({ context }, runWithContext) => {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "1" });
    });
    await runWithContext(context);
  }
});
