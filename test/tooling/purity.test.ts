import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface TsConfigLike {
  readonly compilerOptions?: {
    readonly lib?: readonly string[];
    readonly types?: readonly string[];
    readonly rootDir?: string;
  };
}

function readTsConfig(relativePath: string): TsConfigLike {
  const fullPath = resolve(process.cwd(), relativePath);
  return JSON.parse(readFileSync(fullPath, "utf8")) as TsConfigLike;
}

describe("M0 purity and asset contracts", () => {
  it("isolates tsconfig.sim.json to ES2024 with zero DOM/Node types", () => {
    const simTsConfig = readTsConfig("tsconfig.sim.json");

    expect(simTsConfig.compilerOptions?.lib).toEqual(["es2024"]);
    expect(simTsConfig.compilerOptions?.types).toEqual([]);
    expect(simTsConfig.compilerOptions?.rootDir).toBe("src/sim");
  });

  it("bundles local SIL OFL 1.1 fonts in woff2 format", () => {
    const fonts = [
      "public/fonts/pixelify-sans-latin-400-normal.woff2",
      "public/fonts/pixelify-sans-latin-700-normal.woff2",
      "public/fonts/silkscreen-latin-400-normal.woff2",
      "public/fonts/silkscreen-latin-700-normal.woff2",
      "public/fonts/marcellus-latin-400-normal.woff2",
      "public/fonts/cinzel-numerals-440-normal.woff2",
      "public/fonts/tide-pixel-12.woff2",
      "public/fonts/tide-pixel-16.woff2",
      "public/fonts/tide-pixel-22.woff2",
      "public/fonts/tide-pixel-32.woff2",
    ];

    for (const fontPath of fonts) {
      const bytes = readFileSync(resolve(process.cwd(), fontPath));
      expect(bytes.subarray(0, 4).toString("ascii")).toBe("wOF2");
    }

    for (const font of ["PIXELIFY-SANS", "SILKSCREEN", "MARCELLUS", "CINZEL"]) {
      const license = readFileSync(
        resolve(process.cwd(), `public/fonts/${font}-OFL.txt`),
        "utf8",
      );
      expect(license).toContain("SIL OPEN FONT LICENSE");
    }
  });
});
