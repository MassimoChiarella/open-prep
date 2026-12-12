import { expect, test, type Page } from "@/tests/e2e/helpers/releaseBrowser";
import { appDatabaseName } from "@/lib/storage/appStorageTypes";
import historical from "@/tests/fixtures/storage-history/progress-export-v4.json";

test.use({ serviceWorkers: "block", locale: "en-US" });

async function saveMiss(page: Page, seed: string) {
  await page.goto("/drills/session/?categories=arithmetic&tags=addition&count=1&feedbackMode=instant&seed=" + seed);
  await page.getByLabel("Answer", { exact: true }).fill("-9999");
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await page.getByRole("button", { name: "View summary", exact: true }).click();
  await expect(page.getByText("Session saved on this device.", { exact: true })).toBeVisible();
}

test("@release-check a failed background script still shows local practice", async ({ page, context }) => {
  await saveMiss(page, "worker-fallback");
  let blocked = 0;
  await context.route(/turbopack-worker-.*\.js/u, async (route) => { blocked++; await route.abort("failed"); });
  await page.goto("/progress/");
  await expect(page.getByTestId("mistake-notebook")).toContainText("1 question saved for review.");
  expect(blocked).toBeGreaterThan(0);
});

for (const worker of [true, false]) {
  test(`@release-check progress refreshes after a silent reset ${worker ? "with a retained worker" : "without workers"}`, async ({ page, context }) => {
    if (!worker) await page.addInitScript(() => Object.defineProperty(window, "Worker", { value: undefined }));
    await saveMiss(page, "silent-reset");
    await page.goto("/progress/");
    await expect(page.getByTestId("mistake-notebook")).toContainText("1 question saved for review.");
    const editor = await context.newPage();
    await editor.goto("/settings/");
    await editor.getByTestId("settings-reset").locator(":scope > summary").click();
    const button = editor.getByRole("button", { name: "Reset Local Data", exact: true });
    await button.locator("xpath=ancestor::section[1]").getByRole("checkbox").check();
    await editor.evaluate(() => {
      const send = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function (message: unknown) {
        if (this.name !== "open-prep-local-data") send.call(this, message);
      };
    });
    await button.click();
    await expect(editor).toHaveURL("/");
    await expect(page).toHaveURL(/\/progress\/?$/);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByText("No drill history yet.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("mistake-notebook")).toHaveCount(0);
  });
}

test("@release-check 3,001 mistakes reuse one worker for paging, filtering and unchanged focus", async ({ page, context }) => {
  test.setTimeout(90_000);
  await saveMiss(page, "worker-reuse");
  await page.evaluate(({ name, example }) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("mistake_notebook", "readwrite");
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
      for (let i = 0; i < 3_000; i++) tx.objectStore("mistake_notebook").put({
        ...example, id: "seed-" + i, prompt: "Synthetic mistake " + i, status: "unresolved"
      });
    };
  }), { name: appDatabaseName, example: historical.stores.mistake_notebook[0] });

  await page.addInitScript(() => {
    const stats = { workers: 0, summaries: 0, pages: [] as number[] };
    Object.assign(window, { progressMetrics: stats });
    window.Worker = new Proxy(window.Worker, {
      construct(Target, args) {
        const worker: Worker = Reflect.construct(Target, args);
        if (args[1]?.name === "progress-summary") {
          stats.workers++;
          const post = worker.postMessage.bind(worker);
          worker.postMessage = (message: { operation?: string }) => {
            if (!message.operation) stats.summaries++;
            if (message.operation === "notebook") {
              const start = performance.now();
              worker.addEventListener("message", () => stats.pages.push(Math.round(performance.now() - start)), { once: true });
            }
            post(message);
          };
        }
        return worker;
      }
    });
  });
  const metrics = () => page.evaluate(() => (window as Window & typeof globalThis & {
    progressMetrics: { workers: number; summaries: number; pages: number[] }
  }).progressMetrics);
  await page.goto("/progress/");
  const panel = page.getByTestId("mistake-notebook");
  await expect(panel).toContainText("1–6 / 3,001");
  for (const range of ["7–12", "13–18"]) {
    await panel.getByRole("button", { name: "Next", exact: true }).click();
    await expect(panel).toContainText(range + " / 3,001");
  }
  await panel.getByLabel("Category").selectOption(historical.stores.mistake_notebook[0].category);
  await expect(panel).toContainText("1–6 / 3,000");
  const editor = await context.newPage();
  await editor.bringToFront();
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await saveMiss(editor, "another-miss");
  const before = await metrics();
  expect(before.workers).toBe(1);
  expect(before.summaries).toBe(1);
  expect(before.pages).toHaveLength(3);
  console.log("Notebook page and filter times (ms)", before.pages);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(panel).toContainText("3,002 questions saved for review.");
  await expect.poll(async () => (await metrics()).summaries).toBeGreaterThan(1);
});
