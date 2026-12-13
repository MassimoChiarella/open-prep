import { readFileSync } from "node:fs";
import { createHash, webcrypto } from "node:crypto";
import path from "node:path";
import vm from "node:vm";

import { describe, expect, it, vi } from "vitest";

const appOrigin = "https://practice.test";
const workerSource = readFileSync(path.join(process.cwd(), "public", "sw.js"), "utf8");
const cacheVersion = workerSource.match(/^const CACHE_VERSION = "([^"]+)";$/m)?.[1];

if (cacheVersion === undefined) throw new Error("Could not read CACHE_VERSION from public/sw.js.");

const currentCacheName = `${cacheVersion}:static`;
const currentReadyKey = `/__${cacheVersion}-ready`;
const previousCacheName = "math-drill-offline-previous:static";

describe("service worker cache lifecycle", () => {
  it("carries forward only requested, verified downloads from a ready app cache", async () => {
    const example = "/question-pack-example.mathdrill.json";
    const catalog = "/community-packs/catalog.v1.json";
    const changed = "/question-pack-starter.mathdrill.json";
    const unseen = "/question-pack-author-guide.md";
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("offline"));
    const hash = createHash("sha256").update("unchanged").digest("hex");
    const harness = createHarness({
      fetch: fetchMock,
      downloads: { [example]: hash, [catalog]: hash, [changed]: hash, [unseen]: hash }
    });
    await harness.put(previousCacheName, "/__math-drill-offline-previous-ready", new Response("math-drill-offline-previous"));
    await harness.put(previousCacheName, example, new Response("unchanged"));
    await harness.put(previousCacheName, catalog, new Response("unchanged"));
    await harness.put(previousCacheName, changed, new Response("previous version"));
    await harness.put(previousCacheName, "/removed.md", new Response("unchanged"));
    await harness.put("math-drill-offline-incomplete:static", unseen, new Response("unchanged"));
    await harness.dispatchLifetimeEvent("install");
    expect(await harness.match(currentCacheName, example)).toBeUndefined();
    await harness.dispatchLifetimeEvent("activate");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await harness.cacheNames()).toEqual([currentCacheName]);
    for (const path of [example, catalog]) expect(await (await harness.dispatchFetch(path, "cors")).text()).toBe("unchanged");
    for (const path of [changed, unseen, "/removed.md"]) expect(await harness.match(currentCacheName, path)).toBeUndefined();
  });

  it("activates the verified core even when copying an optional download exceeds quota", async () => {
    const path = "/question-pack-v3.schema.json";
    const harness = createHarness({ downloads: { [path]: createHash("sha256").update("download").digest("hex") } });
    await harness.put(previousCacheName, "/__math-drill-offline-previous-ready", new Response("math-drill-offline-previous"));
    await harness.put(previousCacheName, path, new Response("download"));
    await harness.dispatchLifetimeEvent("install");
    harness.failRuntimeCache("put");
    await harness.dispatchLifetimeEvent("activate");
    expect(await harness.match(currentCacheName, "/")).toBeDefined();
    expect(await harness.match(currentCacheName, path)).toBeUndefined();
  });

  it.each(["worker", "sharedworker"] as const)("preserves requested bootstrap parameters for a cached %s", async (destination) => {
    const pathname = "/_next/static/chunks/turbopack-worker.js";
    const harness = createHarness({ precacheDependencies: [pathname], fetch: vi.fn().mockRejectedValue(new TypeError("offline")) });
    const cached = new Response("worker bootstrap", {
      headers: { "Content-Type": "text/javascript", "X-Fixture": "intact" }, status: 200, statusText: "OK"
    });
    Object.defineProperty(cached, "url", { value: `${appOrigin}${pathname}` });
    await harness.put(currentCacheName, pathname, cached);

    const response = await harness.dispatchFetch(`${pathname}#params=%5B%22entry.js%22%5D`, "same-origin", destination);

    // Fetch uses the original worker URL when a synthetic response has no URL.
    expect(response.url).toBe("");
    expect(response.status).toBe(200);
    expect(response.statusText).toBe("OK");
    expect(response.headers.get("Content-Type")).toBe("text/javascript");
    expect(response.headers.get("X-Fixture")).toBe("intact");
    expect(await response.text()).toBe("worker bootstrap");
    const ordinaryScript = await harness.dispatchFetch(pathname, "cors", "script");
    expect(ordinaryScript.url).toBe(`${appOrigin}${pathname}`);
  });

  for (const failure of ["open", "match", "put"] as const) {
    it.each(["/_next/static/chunks/runtime.js", "/question-pack-author-guide.md"])(
      `preserves a successful response for %s when runtime cache ${failure} fails`,
      async (pathname) => {
        const harness = createHarness({ fetch: vi.fn().mockResolvedValue(new Response("network body", {
          headers: { "Content-Type": "text/plain", "X-Fixture": "intact" }
        })) });
        harness.failRuntimeCache(failure);

        const response = await harness.dispatchFetch(pathname, "cors");

        expect(response.status).toBe(200);
        expect(response.headers.get("Content-Type")).toBe("text/plain");
        expect(response.headers.get("X-Fixture")).toBe("intact");
        expect(await response.text()).toBe("network body");
      }
    );
  }

  it("retains a cached hit when its background refresh cannot be cached", async () => {
    const harness = createHarness({ fetch: vi.fn().mockResolvedValue(new Response("updated guide")) });
    await harness.put(currentCacheName, "/question-pack-author-guide.md", new Response("cached guide"));
    harness.failRuntimeCache("put");

    const response = await harness.dispatchFetch("/question-pack-author-guide.md", "cors");

    expect(await response.text()).toBe("cached guide");
    expect(await (await harness.match(currentCacheName, "/question-pack-author-guide.md"))?.text()).toBe("cached guide");
  });

  it("retains the offline fallback when both network and runtime cache access fail", async () => {
    const harness = createHarness({ fetch: vi.fn().mockRejectedValue(new TypeError("offline")) });
    harness.failRuntimeCache("open");

    const response = await harness.dispatchFetch("/missing-route/");

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("This resource is not available offline yet.");
  });

  it("still rejects an install whose cache writes fail", async () => {
    const harness = createHarness();
    await harness.put(previousCacheName, "/", new Response("working previous shell"));
    harness.failRuntimeCache("put");

    await expect(harness.dispatchLifetimeEvent("install")).rejects.toThrow("cache put failed");
    expect(await harness.cacheNames()).toEqual([previousCacheName]);
  });

  it("keeps core HTML and navigation payloads aligned with their installed dependencies", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("next release content"));
    const harness = createHarness({ fetch: fetchMock, precacheDependencies: ["/drills/index.txt"] });
    await harness.dispatchLifetimeEvent("install");
    expect(await (await harness.dispatchFetch("/?new-release=2")).text()).toBe("cached /");
    expect(await (await harness.dispatchFetch("/drills/index.txt?_rsc=next", "cors")).text()).toBe("cached /drills/index.txt");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await (await harness.match(currentCacheName, "/"))?.text()).toBe("cached /");
    harness.failRuntimeCache("match");
    expect((await harness.dispatchFetch("/drills/index.txt?_rsc=next", "cors")).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["/market-sizing/__next.market-sizing/__PAGE__.txt", "/market-sizing/__next.market-sizing.__PAGE__.txt"],
    ["/drills/session/__next.drills/session/__PAGE__.txt", "/drills/session/__next.drills.session.__PAGE__.txt"]
  ])("pins the dotted router alias for %s to the active generation", async (canonical, alias) => {
    const network = vi.fn().mockResolvedValue(new Response("incompatible next release"));
    const harness = createHarness({ fetch: network, precacheDependencies: [canonical] });
    await harness.dispatchLifetimeEvent("install");
    await harness.put(currentCacheName, alias, new Response("stale alias"));
    for (const url of [alias, alias + "?_rsc=next", canonical + "?_rsc=other"]) {
      expect(await (await harness.dispatchFetch(url, "cors")).text()).toBe("cached " + canonical);
    }
    harness.failRuntimeCache("match");
    expect((await harness.dispatchFetch(alias, "cors")).status).toBe(503);
    expect(network).not.toHaveBeenCalled();
  });

  it("requires lazy dependencies before marking an update ready", async () => {
    const lazyUrl = "/_next/static/chunks/lazy-exhibit.js";
    const harness = createHarness({ precacheDependencies: [lazyUrl], failPrecacheUrl: lazyUrl });
    await harness.put(previousCacheName, "/", new Response("working previous shell"));
    await expect(harness.dispatchLifetimeEvent("install")).rejects.toThrow("precache failed");
    expect(await harness.cacheNames()).toEqual([previousCacheName]);
    expect(await (await harness.match(previousCacheName, "/"))?.text()).toBe("working previous shell");
  });

  it("serves a never-visited dependency from a newly activated offline generation", async () => {
    const lazyUrl = "/_next/static/chunks/lazy-exhibit.js";
    const harness = createHarness({ precacheDependencies: [lazyUrl], fetch: vi.fn().mockRejectedValue(new TypeError("offline")) });
    await harness.dispatchLifetimeEvent("install");
    await harness.dispatchLifetimeEvent("activate");
    expect(await (await harness.dispatchFetch(lazyUrl, "cors")).text()).toBe(`cached ${lazyUrl}`);
  });

  it("keeps the last complete cache when a new precache fails", async () => {
    const harness = createHarness({ failNewCacheAddAll: true });
    await harness.put(previousCacheName, "/", new Response("last known good"));

    await expect(harness.dispatchLifetimeEvent("install")).rejects.toThrow("precache failed");

    expect(await harness.cacheNames()).toContain(previousCacheName);
    expect(await harness.cacheNames()).not.toContain(currentCacheName);
  });

  it("keeps a ready same-generation cache instead of replacing it in place", async () => {
    const harness = createHarness({ failNewCacheAddAll: true });
    await harness.put(currentCacheName, "/", new Response("ready shell"));
    await harness.put(currentCacheName, currentReadyKey, new Response(cacheVersion));

    await expect(harness.dispatchLifetimeEvent("install")).resolves.toBeUndefined();

    expect(await (await harness.match(currentCacheName, "/"))?.text()).toBe("ready shell");
  });

  it("does not remove an old cache when the new generation is incomplete", async () => {
    const harness = createHarness();
    await harness.put(previousCacheName, "/", new Response("last known good"));

    await expect(harness.dispatchLifetimeEvent("activate")).rejects.toThrow(
      "The new offline cache is incomplete."
    );

    expect(await harness.cacheNames()).toContain(previousCacheName);
  });

  it("activates a complete generation before deleting older cache generations", async () => {
    const harness = createHarness();
    await harness.put(previousCacheName, "/", new Response("old"));

    await harness.dispatchLifetimeEvent("install");
    await harness.dispatchLifetimeEvent("activate");

    expect(await harness.cacheNames()).toEqual([currentCacheName]);
    expect(await harness.match(currentCacheName, "/")).toBeDefined();
  });

  it("leaves unrelated caches untouched during activation", async () => {
    const harness = createHarness();
    await harness.put("unrelated-static-cache", "/asset", new Response("unrelated"));

    await harness.dispatchLifetimeEvent("install");
    await harness.dispatchLifetimeEvent("activate");

    expect(await harness.cacheNames()).toEqual(["unrelated-static-cache", currentCacheName]);
  });

  it("serves the branded 404 document for an uncached offline navigation", async () => {
    const harness = createHarness({ fetch: vi.fn().mockRejectedValue(new TypeError("offline")) });
    await harness.dispatchLifetimeEvent("install");

    const response = await harness.dispatchFetch("/missing-interview-route");

    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Offline page not found");
  });

  it("serves the current cache generation when an older cache has the same route", async () => {
    const harness = createHarness({ fetch: vi.fn().mockRejectedValue(new TypeError("offline")) });
    await harness.put(previousCacheName, "/", new Response("stale shell"));
    await harness.put(currentCacheName, "/", new Response("current shell"));

    const response = await harness.dispatchFetch("/");

    expect(await response.text()).toBe("current shell");
  });

  it("keeps a cached navigation usable when background revalidation is interrupted", async () => {
    let rejectFetch: ((reason: unknown) => void) | undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((_resolve, reject) => {
      rejectFetch = reject;
    }));
    const harness = createHarness({ fetch: fetchMock });
    await harness.dispatchLifetimeEvent("install");
    await harness.put(currentCacheName, "/optional-page/", new Response("cached optional page"));

    const responsePromise = harness.dispatchFetch("/optional-page/");
    await Promise.resolve();
    rejectFetch?.(new TypeError("connection interrupted"));

    const response = await responsePromise;
    expect(await response.text()).toBe("cached optional page");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("finishes a successful background cache write inside the fetch lifetime", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("updated shell"));
    const harness = createHarness({ fetch: fetchMock });
    await harness.put(currentCacheName, "/optional-page/", new Response("current shell"));

    const response = await harness.dispatchFetch("/optional-page/");
    const refreshed = await harness.match(currentCacheName, "/optional-page/");

    expect(await response.text()).toBe("current shell");
    expect(await refreshed?.text()).toBe("updated shell");
  });

  it("runtime-caches community catalog and pack files without precaching them", async () => {
    let offline = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (offline) throw new TypeError("offline");
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, appOrigin);
      return new Response(`fetched ${url.pathname}`, { headers: { "Content-Type": "application/json" } });
    });
    const harness = createHarness({ fetch: fetchMock });
    await harness.dispatchLifetimeEvent("install");

    expect(await harness.match(currentCacheName, "/community-packs/catalog.v1.json")).toBeUndefined();
    expect(await harness.match(currentCacheName, "/community-packs/example/1.0.0/pack.mathdrill.json")).toBeUndefined();

    const catalog = await harness.dispatchFetch("/community-packs/catalog.v1.json", "cors");
    const pack = await harness.dispatchFetch("/community-packs/example/1.0.0/pack.mathdrill.json", "cors");
    expect(await catalog.text()).toContain("catalog.v1.json");
    expect(await pack.text()).toContain("pack.mathdrill.json");

    offline = true;
    const cachedPack = await harness.dispatchFetch("/community-packs/example/1.0.0/pack.mathdrill.json", "cors");
    expect(await cachedPack.text()).toContain("pack.mathdrill.json");

    const unseenPack = await harness.dispatchFetch("/community-packs/unseen/1.0.0/pack.mathdrill.json", "cors");
    expect(unseenPack.status).toBe(503);
    expect(await unseenPack.text()).toBe("This resource is not available offline yet.");
  });

  it("caches authoring downloads only after use and canonicalizes revision queries", async () => {
    let offline = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (offline) throw new TypeError("offline");
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, appOrigin);
      return new Response(`downloaded ${url.pathname}`);
    });
    const harness = createHarness({ fetch: fetchMock });
    await harness.dispatchLifetimeEvent("install");

    const recommended = "/math-drill-ai-pack-fixed-numeric-complete.md";
    const advanced = "/math-drill-ai-pack-authoring-kit.md";
    expect(await harness.match(currentCacheName, recommended)).toBeUndefined();
    expect(await harness.match(currentCacheName, advanced)).toBeUndefined();

    await harness.dispatchFetch(`${recommended}?revision=2026-08-29`, "cors");
    await harness.dispatchFetch(`${advanced}?revision=2026-08-29`, "cors");
    expect(await (await harness.match(currentCacheName, recommended))?.text()).toContain(recommended);
    expect(await (await harness.match(currentCacheName, advanced))?.text()).toContain(advanced);

    offline = true;
    expect(await (await harness.dispatchFetch(`${recommended}?revision=older`, "cors")).text()).toContain(recommended);
    const unseen = await harness.dispatchFetch("/question-pack-v3.schema.json", "cors");
    expect(unseen.status).toBe(503);
  });

  it("does not cache failed authoring responses", async () => {
    const path = "/question-pack-author-guide.md";
    const harness = createHarness({
      fetch: vi.fn().mockResolvedValue(new Response("failure", { status: 500 }))
    });
    await harness.dispatchLifetimeEvent("install");

    expect((await harness.dispatchFetch(path, "cors")).status).toBe(500);
    expect(await harness.match(currentCacheName, path)).toBeUndefined();
  });
});

interface HarnessOptions {
  downloads?: Record<string, string>;
  failNewCacheAddAll?: boolean;
  failPrecacheUrl?: string;
  precacheDependencies?: string[];
  fetch?: typeof fetch;
}

function createHarness(options: HarnessOptions = {}) {
  const listeners = new Map<string, (event: MockEvent) => void>();
  const cacheStorage = new MockCacheStorage(options.failNewCacheAddAll === true, options.failPrecacheUrl);
  const fetchMock = options.fetch ?? vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, appOrigin);
    return new Response(
      url.pathname === "/404.html" ? "<!doctype html><title>Offline page not found</title>" : `cached ${url.pathname}`,
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  });
  const context = vm.createContext({
    caches: cacheStorage,
    crypto: webcrypto,
    console,
    Error,
    fetch: fetchMock,
    Headers,
    Promise,
    Response,
    self: {
      addEventListener(type: string, listener: (event: MockEvent) => void) {
        listeners.set(type, listener);
      },
      location: { origin: appOrigin }
    },
    TypeError,
    URL
  });
  const source = workerSource
    .replace("const OPTIONAL_DOWNLOAD_HASHES = {};", `const OPTIONAL_DOWNLOAD_HASHES = ${JSON.stringify(options.downloads ?? {})};`)
    .replace("const PRECACHED_URLS = [", `const PRECACHED_URLS = [${(options.precacheDependencies ?? []).map((url) => `${JSON.stringify(url)},`).join("")}`);
  vm.runInContext(source, context, { filename: "public/sw.js" });

  return {
    cacheNames: () => cacheStorage.keys(),
    failRuntimeCache: (operation: "open" | "match" | "put") => { cacheStorage.failure = operation; },
    dispatchFetch: async (pathname: string, mode: RequestMode = "navigate", destination: RequestDestination = "") => {
      let responsePromise: Promise<Response> | undefined;
      const lifetimePromises: Promise<unknown>[] = [];
      const event: MockEvent = {
        request: {
          destination,
          headers: new Headers(),
          method: "GET",
          mode,
          url: `${appOrigin}${pathname}`
        },
        respondWith(value) {
          responsePromise = Promise.resolve(value);
        },
        waitUntil(value) {
          lifetimePromises.push(Promise.resolve(value));
        }
      };
      listeners.get("fetch")?.(event);
      if (responsePromise === undefined) throw new Error("The fetch event was not handled.");
      const response = await responsePromise;
      await Promise.all(lifetimePromises);
      return response;
    },
    dispatchLifetimeEvent: async (type: "activate" | "install") => {
      const lifetimePromises: Promise<unknown>[] = [];
      listeners.get(type)?.({
        waitUntil(value) {
          lifetimePromises.push(Promise.resolve(value));
        }
      });
      if (lifetimePromises.length === 0) throw new Error(`${type} did not register lifetime work.`);
      await Promise.all(lifetimePromises);
    },
    match: (cacheName: string, key: string) => cacheStorage.open(cacheName).then((cache) => cache.match(key)),
    put: (cacheName: string, key: string, response: Response) =>
      cacheStorage.open(cacheName).then((cache) => cache.put(key, response))
  };
}

interface MockEvent {
  request?: {
    destination: RequestDestination;
    headers: Headers;
    method: string;
    mode: string;
    url: string;
  };
  respondWith?(value: Promise<Response> | Response): void;
  waitUntil(value: Promise<unknown>): void;
}

class MockCacheStorage {
  private readonly cachesByName = new Map<string, MockCache>();
  failure?: "open" | "match" | "put";

  constructor(private readonly failNewCacheAddAll: boolean, private readonly failPrecacheUrl?: string) {}

  async delete(name: string): Promise<boolean> {
    return this.cachesByName.delete(name);
  }

  async keys(): Promise<string[]> {
    return [...this.cachesByName.keys()];
  }

  async open(name: string): Promise<MockCache> {
    if (this.failure === "open") throw new Error("cache open failed");
    const existing = this.cachesByName.get(name);
    if (existing !== undefined) return existing;

    const cache = new MockCache(name === currentCacheName && this.failNewCacheAddAll, this.failPrecacheUrl, () => this.failure);
    this.cachesByName.set(name, cache);
    return cache;
  }
}

class MockCache {
  private readonly responses = new Map<string, Response>();

  constructor(
    private readonly failAddAll: boolean,
    private readonly failPrecacheUrl?: string,
    private readonly failure: () => "open" | "match" | "put" | undefined = () => undefined
  ) {}

  async addAll(urls: readonly string[]): Promise<void> {
    if (this.failAddAll || (this.failPrecacheUrl !== undefined && urls.includes(this.failPrecacheUrl))) {
      await this.put(urls[0], new Response("partial"));
      throw new Error("precache failed");
    }

    for (const url of urls) {
      const body = url === "/404.html"
        ? "<!doctype html><title>Offline page not found</title>"
        : `cached ${url}`;
      await this.put(url, new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    }
  }

  async keys(): Promise<Request[]> {
    return Array.from(this.responses.keys(), (url) => new Request(url));
  }

  async match(key: RequestInfo | URL): Promise<Response | undefined> {
    if (this.failure() === "match") throw new Error("cache match failed");
    const response = this.responses.get(normalizeCacheKey(key));
    return response === undefined ? undefined : cloneCachedResponse(response);
  }

  async put(key: RequestInfo | URL, response: Response): Promise<void> {
    if (this.failure() === "put") throw new Error("cache put failed");
    this.responses.set(normalizeCacheKey(key), cloneCachedResponse(response));
  }
}

function cloneCachedResponse(response: Response): Response {
  const clone = response.clone();
  Object.defineProperty(clone, "url", { value: response.url });
  return clone;
}

function normalizeCacheKey(input: RequestInfo | URL): string {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return new URL(raw, appOrigin).href;
}
