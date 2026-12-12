import { defineConfig, devices } from "@playwright/test";

// Fresh browser storage for each synthetic journey. Never attach to a user's profile.
export default defineConfig({
  testDir: "./src/tests/e2e",
  grep: /@release-check/u,
  globalSetup: "./scripts/verify-live-test-target.ts",
  reporter: "list",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  use: {
    ...devices["Desktop Chrome"],
    channel: "chromium",
    baseURL: "https://openprep.app",
    extraHTTPHeaders: { DNT: "1" },
    locale: "en-US",
    timezoneId: "America/Toronto",
    trace: "off",
    screenshot: "off",
    video: "off"
  }
});
