import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
// Let older Next clients reject a new release's page data even while an
// older service worker still controls their open tabs.
const revision = process.env.OPEN_PREP_SOURCE_COMMIT ?? process.env.GITHUB_SHA;
const buildId = `open-prep-v${version}` + (/^[a-f0-9]{40}$/i.test(revision ?? "") ? `-${revision}` : "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  generateBuildId: async () => buildId,
  output: "export",
  reactStrictMode: true,
  trailingSlash: true
};

export default nextConfig;
