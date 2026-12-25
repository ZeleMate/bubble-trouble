/**
 * `pnpm run sprites:bake` poses the shared 3D cast (src/render/cast/), draws
 * every frame in headless Chromium and writes the Retro sprite sheets and their
 * manifest, together with the painted Bubbles. It runs on demand, not in CI: use it after changing a cast model or
 * scripts/sprites/castFrames.ts. `--out DIR` writes somewhere else, and
 * `--contact-sheet FILE` also writes an enlarged overview for review.
 * `--sheets pip,items` bakes only those sheets.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { RETRO_TILE_SIZE } from "../src/render/retro/spriteManifest.js";
import type { BakeRequest } from "./sprites/bakePage.js";
import { packBubbles } from "./sprites/bubbles.js";
import {
  CAST_SPRITES,
  SHEET_NAMES,
  type SheetName,
} from "./sprites/castFrames.js";
import {
  createContactSheet,
  mergeManifest,
  packSheet,
  type BakedSprite,
} from "./sprites/castSheets.js";
import { reduceFrame } from "./sprites/pixels.js";
import { encodePng } from "./sprites/png.js";

/** Every sprite pixel is the average of 8x8 rendered ones. */
const SUPERSAMPLING = 8;
const ROOT = fileURLToPath(new URL("..", import.meta.url));

async function bakeCast(
  sheetNames: readonly SheetName[],
): Promise<BakedSprite[]> {
  const server = await createServer({
    root: ROOT,
    configFile: false,
    logLevel: "error",
    // A separate cache keeps a running dev server's pre-bundled packages intact.
    cacheDir: "node_modules/.vite-sprites",
    optimizeDeps: {
      entries: ["scripts/sprites/bakePage.html"],
    },
    server: {
      host: "127.0.0.1",
      port: 0,
      // Without vite.config.ts, pages on other localhost ports could read the repo folder.
      cors: false,
      hmr: false,
      watch: null,
    },
  });
  try {
    await server.listen();
    const url = server.resolvedUrls?.local[0];
    if (url === undefined) {
      throw new Error("The bake server did not start.");
    }
    // Software rendering keeps the result independent of the graphics card.
    const browser = await chromium.launch({
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${url}scripts/sprites/bakePage.html`);
      await page
        .waitForFunction(() => window.bakeFrame !== undefined, undefined, {
          timeout: 30_000,
        })
        .catch((cause: unknown) => {
          throw new Error(`The bake page failed. ${errors.join("; ")}`, {
            cause,
          });
        });

      const baked: BakedSprite[] = [];
      for (const sprite of CAST_SPRITES) {
        if (!sheetNames.includes(sprite.sheet)) continue;
        const frameSize = RETRO_TILE_SIZE * sprite.tiles;
        const renderSize = frameSize * SUPERSAMPLING;
        const requests: BakeRequest[] = sprite.poses.map((pose, i) => ({
          creature: sprite.creature,
          shell: sprite.shell,
          frame: i,
          elevation: sprite.elevation,
          pose,
          size: renderSize,
        }));
        const renders = await page.evaluate(
          (batch) => batch.map((request) => window.bakeFrame?.(request) ?? ""),
          requests,
        );
        baked.push({
          sprite,
          frames: renders.map((base64) =>
            reduceFrame(
              {
                width: renderSize,
                height: renderSize,
                data: Buffer.from(base64, "base64"),
              },
              frameSize,
            ),
          ),
        });
      }
      return baked;
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

const { values } = parseArgs({
  // pnpm forwards a bare "--" separator to the script.
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    out: { type: "string", default: join(ROOT, "public/assets/sprites") },
    "contact-sheet": { type: "string" },
    sheets: { type: "string", default: SHEET_NAMES.join(",") },
  },
});
const outDir = resolve(values.out);
const manifestPath = join(outDir, "manifest.json");
const existing: unknown = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, "utf8"))
  : undefined;

const sheetNames = values.sheets.split(",").map((wanted) => {
  const name = SHEET_NAMES.find((known) => known === wanted);
  if (name === undefined) {
    throw new Error(
      `Unknown sheet "${wanted}". Choose from ${SHEET_NAMES.join(", ")}.`,
    );
  }
  return name;
});
const baked = await bakeCast(sheetNames);
const sheets = [
  packBubbles(),
  ...sheetNames.map((name) => packSheet(name, baked)),
];
const manifest = mergeManifest(existing, sheets);

mkdirSync(outDir, { recursive: true });
for (const { fileName, image } of sheets) {
  const png = encodePng(image);
  writeFileSync(join(outDir, fileName), png);
  console.log(
    `${fileName}: ${String(image.width)}x${String(image.height)}, ${String(Math.ceil(png.length / 1024))} KB`,
  );
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
const contactSheet = values["contact-sheet"];
if (contactSheet !== undefined) {
  mkdirSync(dirname(resolve(contactSheet)), { recursive: true });
  writeFileSync(contactSheet, encodePng(createContactSheet(sheets)));
}
console.log(
  `Baked ${String(baked.reduce((sum, { frames }) => sum + frames.length, 0))} frames into ${outDir}`,
);
