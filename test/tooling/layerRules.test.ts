import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({
  // Only the import rule matters here, and it needs no type information.
  overrideConfig: {
    languageOptions: { parserOptions: { projectService: false } },
  },
  ruleFilter: ({ ruleId }) => ruleId === "no-restricted-imports",
});

async function isAllowed(
  filePath: string,
  specifier: string,
): Promise<boolean> {
  const [result] = await eslint.lintText(`import "${specifier}";\n`, {
    filePath,
  });
  if (result === undefined || result.fatalErrorCount > 0) {
    throw new Error(`ESLint could not check ${filePath}.`);
  }
  return result.errorCount === 0;
}

describe("layer rules", () => {
  it.each([
    ["src/sim/x.ts", "../render/index.js"],
    ["src/controllers/x.ts", "../app/gameHost.js"],
    ["src/render/retro/x.ts", "../../audio/index.js"],
    ["src/render/retro/x.ts", "../modern/palette3d.js"],
    ["src/render/modern/x.ts", "../retro/retroVfx.js"],
    ["src/render/cast/x.ts", "../modern/palette3d.js"],
    ["src/audio/x.ts", "../controllers/index.js"],
    ["src/server/x.ts", "../app/shell.js"],
    ["src/app/host/x.ts", "../../server/agentProxy.js"],
    ["src/app/x.ts", "../render/retro/layoutPlanner.js"],
    ["src/app/host/x.ts", "../../sim/rules.js"],
    ["src/render/modern/x.ts", "../../sim/grid.js"],
    ["src/eval/bridge/x.ts", "../../controllers/replay/verify.js"],
  ])("%s must not import %s", async (file, specifier) => {
    expect(await isAllowed(file, specifier)).toBe(false);
  });

  it.each([
    ["src/controllers/x.ts", "../sim/index.js"],
    ["src/render/modern/x.ts", "../cast/index.js"],
    ["src/render/modern/x.ts", "../../sim/index.js"],
    ["src/server/x.ts", "../controllers/index.js"],
    ["src/app/host/x.ts", "../../render/index.js"],
    ["src/app/host/x.ts", "../shell.js"],
  ])("%s may import %s", async (file, specifier) => {
    expect(await isAllowed(file, specifier)).toBe(true);
  });
});
