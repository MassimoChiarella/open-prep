import type { FullConfig } from "@playwright/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import verifyLiveTestTarget from "../../../scripts/verify-live-test-target";

const commit = "a".repeat(40);
const source = { ref: "refs/heads/main", commit, clean: true };
const config = { projects: [{ use: { baseURL: "https://openprep.app" } }] } as FullConfig;
const response = (marker: object) => ({ ok: true, json: async () => ({ source: marker }) });

describe("live release verification", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("checks the same clean main deployment before and after the browser suite", async () => {
    vi.stubEnv("GITHUB_SHA", commit);
    const fetch = vi.fn().mockResolvedValue(response(source));
    vi.stubGlobal("fetch", fetch);
    const finish = await verifyLiveTestTarget(config);
    await finish();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith("https://openprep.app/open-prep-release.json",
      expect.objectContaining({ cache: "no-store", redirect: "error" }));
  });

  it.each([{ clean: false }, { ref: "refs/heads/other" }, { commit: "b".repeat(40) }])(
    "rejects a mismatched release before tests or during the run (%j)", async (change) => {
      vi.stubEnv("GITHUB_SHA", commit);
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(source)).mockResolvedValue(response({ ...source, ...change })));
      const finish = await verifyLiveTestTarget(config);
      await expect(finish()).rejects.toThrow("verified main release");
      await expect(verifyLiveTestTarget(config)).rejects.toThrow("verified main release");
    }
  );

  it("refuses unspecified commits and other origins without requesting any site", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("GITHUB_SHA", "abc123");
    await expect(verifyLiveTestTarget(config)).rejects.toThrow("full released commit");
    vi.stubEnv("GITHUB_SHA", commit);
    await expect(verifyLiveTestTarget({ projects: [{ use: {} }] } as FullConfig)).rejects.toThrow("Unexpected test origin");
    expect(fetch).not.toHaveBeenCalled();
  });
});
