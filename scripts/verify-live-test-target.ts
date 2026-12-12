import type { FullConfig } from "@playwright/test";

// A green test on an older deployment cannot verify this release.
export default async function verifyLiveTestTarget(config: FullConfig) {
  const expected = process.env.GITHUB_SHA;
  if (!expected || !/^[a-f0-9]{40}$/u.test(expected)) throw new Error("Set GITHUB_SHA to the full released commit.");
  if (config.projects.some((project) => project.use.baseURL !== "https://openprep.app")) throw new Error("Unexpected test origin.");
  const verify = async () => {
    const response = await fetch("https://openprep.app/open-prep-release.json", {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000)
    });
    const marker = await response.json();
    if (!response.ok || marker.source?.commit !== expected || marker.source?.ref !== "refs/heads/main" || marker.source?.clean !== true) {
      throw new Error(`Production must serve the verified main release ${expected}.`);
    }
  };
  await verify();
  return verify;
}
