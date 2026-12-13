import { execFile } from "node:child_process";
import { promisify } from "node:util";
import packageJson from "../../../package.json";
import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);

describe("Next build identity", () => {
  it.each(["", "a".repeat(40), "b".repeat(40)])("separates deployed revisions while retaining deterministic local IDs (%s)", async (revision) => {
    const { stdout } = await execFileAsync(process.execPath, [
      "--input-type=module",
      "-e",
      "import config from './next.config.mjs'; console.log(await config.generateBuildId())"
    ], { cwd: process.cwd(), env: { ...process.env, OPEN_PREP_SOURCE_COMMIT: revision } });

    expect(stdout.trim()).toBe(`open-prep-v${packageJson.version}${revision ? "-" + revision : ""}`);
  });
});
