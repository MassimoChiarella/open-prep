import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { appDatabaseName } from "../../lib/storage/appStorageTypes";

// Two distinct asset URL generations exercise a real worker update without rebuilding inside Playwright.
for (const failInstall of [false, true]) {
  test(failInstall
    ? "a failed dependency install preserves the previous offline app and its saved answers"
    : "an installed update hydrates and saves answers on the first offline reopen", async ({ browser }) => {
    const fixture = await serveGenerations(failInstall);
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(`${fixture.origin}/drills/`);
      await page.evaluate(async () => navigator.serviceWorker.ready.then(() => undefined));
      await page.reload();
      await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
      await expect(page.getByRole("link", { name: "Start Drill", exact: true })).toBeVisible();
      expect(await page.evaluate(() => caches.keys())).toContain("math-drill-offline-upgrade-v1:static");
      const downloads = ["/question-pack-example.mathdrill.json", "/question-pack-starter.mathdrill.json"];
      const fetchDownloads = (target: Page, paths: string[]) => target.evaluate(async (urls) =>
        Promise.all(urls.map(async (url) => {
          const response = await window.fetch(url);
          return { status: response.status, body: await response.text() };
        })), paths);
      const warmed = await fetchDownloads(page, downloads);
      expect(warmed.map(({ status }) => status)).toEqual([200, 200]);

      fixture.upgrade();
      const nextWorkerPromise = context.waitForEvent("serviceworker");
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration("/"))!.update());
      const nextWorker = await nextWorkerPromise;

      if (failInstall) {
        await expect.poll(() => fixture.failedDependencies(), { timeout: 15_000 }).toBeGreaterThan(0);
        await expect.poll(() => page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration("/");
          return registration?.installing === null && registration.waiting === null;
        }), { timeout: 15_000 }).toBe(true);
        expect(await page.evaluate(() => caches.keys())).toEqual(["math-drill-offline-upgrade-v1:static"]);
        // A reload while the server offers v2 must not overwrite the complete v1 shell with v2 URLs.
        const reload = await page.reload();
        expect(await reload!.text()).not.toContain("/_next/upgrade-v2/");
        await expect(page.getByRole("link", { name: "Start Drill", exact: true })).toBeVisible();
      } else {
        await expect.poll(() => page.evaluate(async () =>
          (await navigator.serviceWorker.getRegistration("/"))?.waiting?.state
        ), { timeout: 15_000 }).toBe("installed");
        expect(await page.evaluate(() => caches.keys())).toContain("math-drill-offline-upgrade-v1:static");
        const missingDependencies = await page.evaluate(async () => {
          const cache = await caches.open("math-drill-offline-upgrade-v2:static");
          const worker = await window.fetch("/sw.js").then((response) => response.text());
          const urls = JSON.parse(worker.match(/const PRECACHED_URLS = (\[[\s\S]*?\]);/)![1]) as string[];
          return (await Promise.all(urls.map(async (url) => await cache.match(url) === undefined ? url : undefined)))
            .filter((url) => url !== undefined);
        });
        expect(missingDependencies).toEqual([]);
        // Old clients must resolve both spellings from v1 while v2 is waiting.
        const second = await context.newPage();
        const errors: string[] = [];
        second.on("pageerror", (error) => errors.push(error.message));
        await second.goto(fixture.origin);
        const aliases = [
          "/market-sizing/__next.market-sizing.__PAGE__.txt",
          "/drills/session/__next.drills.session.__PAGE__.txt"
        ];
        for (const alias of aliases) {
          const segment = await second.evaluate(async (path) =>
            (await window.fetch(path + "?_rsc=changed")).text(), alias);
          expect(segment).toContain("/_next/static/");
          expect(segment).not.toContain("/upgrade-v2/");
        }
        const nav = second.getByTestId("primary-navigation");
        for (const [link, heading] of [["Market Sizing", "Guided Market Sizing"], ["Drills", "Drill Selection"]]) {
          await nav.getByRole("link", { name: link, exact: true }).click();
          await expect(second.getByRole("heading", { name: heading, exact: true })).toBeVisible();
        }
        await second.goBack();
        await expect(second.getByRole("heading", { name: "Guided Market Sizing" })).toBeVisible();
        await second.goForward();
        await expect(second.getByRole("heading", { name: "Drill Selection", exact: true })).toBeVisible();
        expect(errors).toEqual([]);
        await second.close();
      }

      await context.setOffline(true);
      await page.close();
      if (!failInstall) {
        // Just after closing the last client, registration.active can still be the
        // activated v1 worker. Reopening then would keep v2 waiting indefinitely.
        await expect.poll(() => nextWorker.evaluate(async () => {
          const { registration } = self as unknown as { registration: ServiceWorkerRegistration };
          return {
            active: registration.active?.state,
            waiting: registration.waiting?.state,
            caches: await caches.keys()
          };
        }), { timeout: 15_000 }).toEqual({
          active: "activated", waiting: undefined, caches: ["math-drill-offline-upgrade-v2:static"]
        });
        expect(await nextWorker.evaluate(async (paths) => {
          const cache = await caches.open("math-drill-offline-upgrade-v2:static");
          return Promise.all(paths.map(async (url) => (await cache.match(url)) !== undefined));
        }, downloads)).toEqual([true, false]);
      }

      const reopened = await context.newPage();
      const errors: string[] = [];
      reopened.on("pageerror", (error) => errors.push(error.message));
      const response = await reopened.goto(`${fixture.origin}/drills/session/?categories=arithmetic&tags=addition&count=1&feedbackMode=instant`);
      expect(response?.status()).toBe(200);
      await expect(reopened.getByLabel("Answer", { exact: true })).toBeVisible();
      await expect(reopened.getByTestId("offline-status-indicator")).toContainText("Offline ready");
      const offline = await fetchDownloads(reopened, [...downloads, "/question-pack-v3.schema.json"]);
      expect(offline[0]).toEqual(warmed[0]);
      if (failInstall) expect(offline[1]).toEqual(warmed[1]);
      else expect(offline[1].status).toBe(503);
      expect(offline[2].status).toBe(503);
      const prompt = await reopened.getByTestId("active-question-prompt").innerText();
      const terms = prompt.match(/^What is (\d+) \+ (\d+)\?$/);
      expect(terms).not.toBeNull();
      await reopened.getByLabel("Answer", { exact: true }).fill(String(Number(terms![1]) + Number(terms![2])));
      await reopened.getByRole("button", { name: "Submit", exact: true }).click();
      await reopened.getByRole("button", { name: "View summary" }).click();
      await expect(reopened.getByText("Session saved on this device.", { exact: true })).toBeVisible();
      expect(await responseCount(reopened)).toBe(1);
      await reopened.reload();
      expect(await responseCount(reopened)).toBe(1);
      expect(errors).toEqual([]);
      // Reload may retry a failed install. Wait for its temporary cache to be
      // cleaned up before checking that only the correct generation survives.
      await expect.poll(() => reopened.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration("/");
        return {
          settled: registration?.installing === null && registration.waiting === null,
          caches: await caches.keys()
        };
      }), { timeout: 15_000 }).toEqual({
        settled: true, caches: [`math-drill-offline-upgrade-v${failInstall ? 1 : 2}:static`]
      });
    } finally {
      await context.close();
      await fixture.close();
    }
  });
}

// Set OPEN_PREP_PREVIOUS_OUTPUT to the extracted web-output artifact from the
// last live release. Serve both exports verbatim, including their real build IDs.
const previousOutput = process.env.OPEN_PREP_PREVIOUS_OUTPUT;
if (previousOutput) {
  test("navigation and saved work survive a switch between two released builds", async ({ browser }) => {
    const currentOutput = process.env.OPEN_PREP_UPGRADE_OUTPUT ?? "out";
    const cacheName = async (root: string) => {
      const marker = JSON.parse(await readFile(path.join(root, "open-prep-release.json"), "utf8"));
      return marker.artifact.cacheId + ":static";
    };
    const before = await cacheName(previousOutput);
    const after = await cacheName(currentOutput);
    expect(before).not.toBe(after);
    const fixture = await serveGenerations(false, previousOutput);
    const context = await browser.newContext();
    try {
      const first = await context.newPage();
      await first.goto(fixture.origin + "/drills/session/?categories=arithmetic&tags=addition&count=1&feedbackMode=instant");
      await first.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await first.getByLabel("Answer", { exact: true }).fill("-99");
      await first.getByRole("button", { name: "Submit", exact: true }).click();
      await first.getByRole("button", { name: "View summary", exact: true }).click();
      await expect.poll(() => responseCount(first)).toBe(1);
      const second = await context.newPage();
      const errors: string[] = [];
      const navigate = async (page: Page) => {
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(fixture.origin);
        const nav = page.getByTestId("primary-navigation");
        for (const [link, heading] of [
          ["Market Sizing", "Guided Market Sizing"], ["Drills", "Drill Selection"], ["Market Sizing", "Guided Market Sizing"]
        ]) {
          await nav.getByRole("link", { name: link, exact: true }).click();
          await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
        }
        expect(errors).toEqual([]);
        expect(await responseCount(page)).toBe(1);
      };
      await second.goto(fixture.origin);
      expect(await second.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      fixture.upgrade();
      const workerPromise = context.waitForEvent("serviceworker");
      await second.evaluate(async () => (await navigator.serviceWorker.getRegistration("/"))!.update());
      const worker = await workerPromise;
      await expect.poll(() => second.evaluate(async () =>
        (await navigator.serviceWorker.getRegistration("/"))?.waiting?.state), { timeout: 15_000 }).toBe("installed");
      expect(await second.evaluate(() => caches.keys())).toEqual(expect.arrayContaining([before, after]));
      await navigate(second);
      await first.close();
      await second.close();
      await expect.poll(() => worker.evaluate(() => caches.keys()), { timeout: 15_000 }).toEqual([after]);
      await context.setOffline(true);
      await navigate(await context.newPage());
    } finally {
      await context.close();
      await fixture.close();
    }
  });
}

async function serveGenerations(failInstall: boolean, previousRoot?: string) {
  const output = path.resolve(process.env.OPEN_PREP_UPGRADE_OUTPUT ?? "out");
  let generation = 1;
  let failures = 0;
  const worker = await readFile(path.join(output, "sw.js"), "utf8");
  const failedAsset = worker.match(/"(\/_next\/static\/[^"\n]+\.js)"/)?.[1];
  if (failedAsset === undefined) throw new Error("Build the complete service-worker dependency inventory before this test.");
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url!, "http://localhost").pathname)
        .replace("/_next/upgrade-v2/", "/_next/");
      if (failInstall && generation === 2 && pathname === failedAsset) {
        failures += 1;
        response.writeHead(503).end("Simulated missing release dependency");
        return;
      }
      const root = previousRoot && generation === 1 ? path.resolve(previousRoot) : output;
      const mapped = pathname.replace(/\/__next\.([^/.]+)\.([^/]+)\.txt$/, (_, route: string, segments: string) =>
        `/__next.${route}/${segments.replaceAll(".", "/")}.txt`);
      let file = path.resolve(root, `.${mapped}`);
      if (file !== root && !file.startsWith(`${root}${path.sep}`)) throw new Error("Invalid fixture path");
      if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
      let contents = await readFile(file);
      if (!previousRoot && generation === 1 && pathname === "/question-pack-starter.mathdrill.json") {
        contents = Buffer.from(JSON.stringify({ previous: true }));
      }
      const extension = path.extname(file);
      if (!previousRoot && [".html", ".js", ".css", ".txt"].includes(extension)) {
        let text = contents.toString();
        if (pathname === "/sw.js") text = text.replace(/^const CACHE_VERSION = "[^"]+";/m,
          `const CACHE_VERSION = "math-drill-offline-upgrade-v${generation}";`);
        if (generation === 2) text = text.replaceAll("/_next/", "/_next/upgrade-v2/");
        contents = Buffer.from(text);
      }
      const types: Record<string, string> = {
        ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".txt": "text/plain",
        ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png"
      };
      response.writeHead(200, { "Content-Type": types[extension] ?? "application/octet-stream", "Cache-Control": "no-store" });
      response.end(contents);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Missing fixture server port");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    upgrade: () => { generation = 2; },
    failedDependencies: () => failures,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  };
}

async function responseCount(page: Page): Promise<number> {
  return page.evaluate((databaseName) => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open(databaseName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const count = database.transaction("responses", "readonly").objectStore("responses").count();
      count.onsuccess = () => { database.close(); resolve(count.result); };
      count.onerror = () => { database.close(); reject(count.error); };
    };
  }), appDatabaseName);
}
