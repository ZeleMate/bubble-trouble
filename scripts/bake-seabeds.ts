/**
 * `pnpm run seabeds:bake` draws the Retro seabeds of every theme except Act 1
 * and registers them in the sprite manifest. The same code always gives the
 * same files. It runs on demand, not in CI: use it after changing
 * scripts/seabeds/. `--out DIR` writes somewhere else.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { registerSeabeds } from "./seabeds/manifest.js";
import { renderSeabed } from "./seabeds/render.js";
import { SEABED_SCENES } from "./seabeds/scenes.js";
import { encodePng } from "./sprites/png.js";

const { values } = parseArgs({
  // pnpm forwards a bare "--" separator to the script.
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    out: {
      type: "string",
      default: fileURLToPath(
        new URL("../public/assets/sprites", import.meta.url),
      ),
    },
  },
});
const outDir = resolve(values.out);
mkdirSync(outDir, { recursive: true });

for (const { name, create } of SEABED_SCENES) {
  const png = encodePng(renderSeabed(create()), { opaque: true });
  writeFileSync(join(outDir, `seabed-${name}.png`), png);
  console.log(`seabed-${name}.png: ${String(Math.ceil(png.length / 1024))} KB`);
}

const manifestPath = join(outDir, "manifest.json");
const manifest = registerSeabeds(
  existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, "utf8"))
    : undefined,
  SEABED_SCENES,
);
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
