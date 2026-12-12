import { resolve } from "node:path";
import { expect, test } from "@/tests/e2e/helpers/releaseBrowser";

import { questionPackPoolPreferenceStorageKey } from "../../features/question-packs/questionPackPoolPreference";

const plan = "/case-practice/plan/";

test("@browser-smoke @release-check saving a profile without practice keeps the benchmark baseline", async ({ page }) => {
  await page.goto(plan);
  const baseline = page.getByText("You have no saved baseline yet, so start with a benchmark.");
  await expect(baseline).toBeVisible();
  await page.getByRole("button", { name: "Save Profile", exact: true }).click();
  await expect(page.getByText("Your preparation profile and weekly target are saved.")).toBeVisible();
  await page.reload();
  await expect(baseline).toBeVisible();
  await page.getByRole("link", { name: "Open Benchmark" }).click();
  await expect(page).toHaveURL(/\/benchmark\/?$/);
});

test("@browser-smoke @release-check the exhibit-only pool assigns every session to a working exhibit", async ({ page }) => {
  await page.goto("/content-packs/?view=import");
  await page.getByLabel("Choose a question pack").setInputFiles(resolve("public/question-pack-exhibit-example.mathdrill.json"));
  await page.getByTestId("question-pack-review-confirmation").check();
  await page.getByRole("button", { name: "Install Pack" }).click();
  await expect(page.getByText("Question pack installed on this device.", { exact: true })).toBeVisible();
  await page.goto("/settings/#question-pool-settings");
  await page.getByRole("radio", { name: /Selected packs only/ }).check();
  await page.getByRole("checkbox", { name: /Example Delivery Channel Exhibit/ }).check();
  await page.getByRole("button", { name: "Save Question Pool" }).click();
  await expect(page.getByText("Question pool saved on this device.")).toBeVisible();
  await page.goto(plan);
  const roadmap = page.getByRole("region", { name: "This week" });
  await expect(roadmap.getByText("5 sessions across 1 focus")).toBeVisible();
  await roadmap.getByText("Browse all ranked practice areas").click();
  await expect(roadmap.getByRole("link")).toHaveCount(2);
  for (const link of await roadmap.getByRole("link").all()) await expect(link).toHaveAttribute("href", /^\/exhibits\/?$/);
  await roadmap.getByRole("link", { name: "Open Exhibit analysis" }).click();
  await expect(page.getByRole("button", { name: "Submit Answer" })).toBeVisible();
  await expect(page.getByTestId("exhibit-select")).toContainText("Orders by Delivery Channel");
});

test("@release-check a missing selected pack gives a route to question pool settings", async ({ page }) => {
  await page.goto("/");
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({ mode: "selected_only", selectedPackIds: ["missing-pack"] }));
  }, questionPackPoolPreferenceStorageKey);
  await page.goto(plan);
  await expect(page.getByText("No practice is available in the current question pool.")).toBeVisible();
  await expect(page.getByText("Browse all ranked practice areas")).toHaveCount(0);
  await page.getByRole("link", { name: "Question Pool Settings" }).click();
  await expect(page.getByTestId("question-pack-pool-settings")).toBeVisible();
});
