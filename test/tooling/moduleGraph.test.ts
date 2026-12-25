import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { preProcessFile } from "typescript";
import { describe, expect, it } from "vitest";

/** The modules that each module imports, types included. */
function readImports(root: string): ReadonlyMap<string, readonly string[]> {
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => join(root, file));
  return new Map(
    files.map((file) => [
      file,
      preProcessFile(readFileSync(file, "utf8"))
        .importedFiles.map(({ fileName }) => fileName)
        .filter((specifier) => /^\..*\.js$/.test(specifier))
        .map((specifier) =>
          resolve(dirname(file), specifier.replace(/\.js$/, ".ts")),
        ),
    ]),
  );
}

/** The first way found that leads from a module back to itself, or null. */
function findCycle(
  imports: ReadonlyMap<string, readonly string[]>,
): readonly string[] | null {
  const done = new Set<string>();
  const visit = (file: string, path: readonly string[]): string[] | null => {
    const start = path.indexOf(file);
    if (start >= 0) {
      return [...path.slice(start), file];
    }
    if (done.has(file)) {
      return null;
    }
    for (const next of imports.get(file) ?? []) {
      const cycle = visit(next, [...path, file]);
      if (cycle !== null) {
        return cycle;
      }
    }
    done.add(file);
    return null;
  };
  for (const file of imports.keys()) {
    const cycle = visit(file, []);
    if (cycle !== null) {
      return cycle;
    }
  }
  return null;
}

describe("module graph", () => {
  it("finds a cycle", () => {
    const imports = new Map([
      ["a", ["b"]],
      ["b", ["c", "d"]],
      ["c", []],
      ["d", ["b"]],
    ]);
    expect(findCycle(imports)).toEqual(["b", "d", "b"]);
  });

  it("has no cycles in src, not even of types", () => {
    const imports = readImports(resolve("src"));
    expect(imports.size).toBeGreaterThan(200);
    // Every import has to be found, or a cycle through it would be missed.
    expect(
      [...imports.values()].flat().filter((file) => !imports.has(file)),
    ).toEqual([]);
    expect(findCycle(imports)).toBeNull();
  });
});
