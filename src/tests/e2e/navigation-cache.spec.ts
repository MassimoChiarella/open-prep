import { expect, test } from "@/tests/e2e/helpers/releaseBrowser";

test("@release-check cached navigation ignores stale aliases and works on the first offline visit", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // The context is disposable. A leftover alias must never win over an installed segment.
  const results = await page.evaluate(async () => {
    const name = (await caches.keys()).find(key => key.startsWith("math-drill-offline-") && key.endsWith(":static"));
    if (!name) throw new Error("Missing offline cache");
    const cache = await caches.open(name);
    const paths = (await cache.keys()).map(key => new URL(key.url).pathname)
      .filter(path => path.includes("/__next.") && path.endsWith("/__PAGE__.txt"));
    const mismatches: string[] = [];
    for (const path of paths) {
      const alias = path.replace(/\/__next\..+$/, part => "/" + part.slice(1).replaceAll("/", "."));
      const expected = await (await cache.match(path))!.text();
      await cache.put(alias, new Response("obsolete page data"));
      const actual = await window.fetch(alias + "?_rsc=upgrade");
      if (!actual.ok || !expected || await actual.text() !== expected) mismatches.push(path);
    }
    return { paths, mismatches };
  });
  expect(results.paths).toEqual(expect.arrayContaining([
    "/market-sizing/__next.market-sizing/__PAGE__.txt", "/drills/session/__next.drills/session/__PAGE__.txt"
  ]));
  expect(results.mismatches).toEqual([]);
  await context.setOffline(true);
  const nav = page.getByTestId("primary-navigation");
  for (const label of ["Market Sizing", "Drills", "Market Sizing"]) {
    await nav.getByRole("link", { name: label, exact: true }).click();
    await expect(page.getByRole("heading", { name: label === "Drills" ? "Drill Selection" : "Guided Market Sizing", exact: true })).toBeVisible();
  }
  await expect(page.getByRole("combobox", { name: "Prompt", exact: true })).toBeEnabled();
  expect(errors).toEqual([]);
});
