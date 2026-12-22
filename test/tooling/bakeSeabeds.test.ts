import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_LEVEL_THEMES } from "../../src/render/retro/seabedBackgrounds.js";
import { SheetSpriteAtlas } from "../../src/render/retro/sheetAtlas.js";
import {
  isPixelBuffer,
  parseSpriteManifest,
  type PixelBuffer,
} from "../../src/render/retro/spriteManifest.js";
import type { LevelTheme } from "../../src/sim/index.js";
import { quantile } from "../../scripts/seabeds/field.js";
import { registerSeabeds } from "../../scripts/seabeds/manifest.js";
import { luminance, renderSeabed } from "../../scripts/seabeds/render.js";
import { SEABED_SCENES } from "../../scripts/seabeds/scenes.js";
import type { RgbaImage } from "../../scripts/sprites/pixels.js";
import { decodePng } from "../../scripts/sprites/png.js";

const SIZE = 256;
const rawManifest: unknown = JSON.parse(
  readFileSync(resolve("public/assets/sprites/manifest.json"), "utf8"),
);

/** Every committed seabed, loaded through the atlas the game uses. */
function loadSeabeds(): Map<LevelTheme, PixelBuffer> {
  const { sheets, validSeabeds } = parseSpriteManifest(rawManifest);
  const loaded: Record<string, PixelBuffer> = {};
  for (const sheetId of Object.values(validSeabeds)) {
    const image = decodePng(
      readFileSync(resolve(`public${sheets[sheetId]?.src ?? ""}`)),
    );
    loaded[sheetId] = {
      kind: "pixel_buffer",
      width: image.width,
      height: image.height,
      data: new Uint8ClampedArray(image.data),
    };
  }
  const { atlas } = SheetSpriteAtlas.fromManifest(rawManifest, loaded);
  const seabeds = new Map<LevelTheme, PixelBuffer>();
  for (const theme of ALL_LEVEL_THEMES) {
    const tile = atlas.getSeabedTile(theme);
    if (tile !== null && isPixelBuffer(tile)) {
      seabeds.set(theme, tile);
    }
  }
  return seabeds;
}

const seabeds = loadSeabeds();

function tileOf(theme: LevelTheme): PixelBuffer {
  const tile = seabeds.get(theme);
  if (tile === undefined) {
    throw new Error(`No seabed for ${theme}.`);
  }
  return tile;
}

/** Brightness percentiles, middle saturation and the dominant hue of a tile. */
function measure({ data }: PixelBuffer): {
  readonly dark: number;
  readonly middle: number;
  readonly bright: number;
  readonly saturation: number;
  readonly hue: number;
} {
  const brightness: number[] = [];
  const saturations: number[] = [];
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = (data[i] ?? 0) / 255;
    const g = (data[i + 1] ?? 0) / 255;
    const b = (data[i + 2] ?? 0) / 255;
    const high = Math.max(r, g, b);
    brightness.push(luminance(r, g, b));
    saturations.push(high === 0 ? 0 : (high - Math.min(r, g, b)) / high);
    // Position on the colour wheel, so vivid pixels count more than grey ones.
    sumX += r - (g + b) / 2;
    sumY += ((g - b) * Math.sqrt(3)) / 2;
  }
  return {
    dark: quantile(brightness, 0.1),
    middle: quantile(brightness, 0.5),
    bright: quantile(brightness, 0.9),
    saturation: quantile(saturations, 0.5),
    hue: (Math.atan2(sumY, sumX) * 180) / Math.PI,
  };
}

function hueDistance(a: number, b: number): number {
  return Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);
}

/** Mean colour change from each row or column to the next; the last one wraps. */
function lineChanges({ data }: PixelBuffer, axis: "x" | "y"): number[] {
  return Array.from({ length: SIZE }, (_, line) => {
    const next = (line + 1) % SIZE;
    let total = 0;
    for (let i = 0; i < SIZE; i += 1) {
      const a = axis === "x" ? i * SIZE + line : line * SIZE + i;
      const b = axis === "x" ? i * SIZE + next : next * SIZE + i;
      for (let c = 0; c < 3; c += 1) {
        total += Math.abs((data[a * 4 + c] ?? 0) - (data[b * 4 + c] ?? 0));
      }
    }
    return total / (SIZE * 3);
  });
}

describe("committed Retro seabeds", () => {
  it("gives every theme an opaque 256 x 256 tile without manifest warnings", () => {
    expect(parseSpriteManifest(rawManifest).warnings).toEqual([]);
    expect([...seabeds.keys()]).toEqual([...ALL_LEVEL_THEMES]);
    for (const [theme, tile] of seabeds) {
      expect([tile.width, tile.height], theme).toEqual([SIZE, SIZE]);
      expect(
        tile.data.every((value, i) => i % 4 !== 3 || value === 255),
        theme,
      ).toBe(true);
    }
  });

  // Acts 2–4 match the 1996 targets from #120; Act 1 pins our brighter oceanic
  // teal harmony with clean-room nautilus and scallop shells (#123).
  it.each([
    ["act1_shallows", 0.08, 0.2, 0.36, 0.78, 193],
    ["act2_coral", 0.15, 0.21, 0.48, 0.99, 5],
    ["act3_kelp", 0.13, 0.34, 0.58, 0.7, 335],
    ["act4_abyss", 0.08, 0.25, 0.47, 0.98, 227],
  ] as const)(
    "keeps %s within its colour targets",
    (theme, dark, middle, bright, saturation, hue) => {
      const found = measure(tileOf(theme));
      expect(Math.abs(found.dark - dark), "dark").toBeLessThanOrEqual(0.05);
      expect(Math.abs(found.middle - middle), "middle").toBeLessThanOrEqual(
        0.05,
      );
      expect(Math.abs(found.bright - bright), "bright").toBeLessThanOrEqual(
        0.05,
      );
      expect(
        Math.abs(found.saturation - saturation),
        "saturation",
      ).toBeLessThanOrEqual(0.05);
      expect(hueDistance(found.hue, hue), "hue").toBeLessThanOrEqual(10);
    },
  );

  it.each(SEABED_SCENES.map(({ theme }) => theme))(
    "draws %s with at most 256 colours",
    (theme) => {
      const { data } = tileOf(theme);
      const colors = new Set<string>();
      for (let i = 0; i < data.length; i += 4) {
        colors.add(data.subarray(i, i + 3).join());
      }
      expect(colors.size).toBeLessThanOrEqual(256);
    },
  );

  it.each(ALL_LEVEL_THEMES)("tiles %s without a visible seam", (theme) => {
    for (const axis of ["x", "y"] as const) {
      const changes = lineChanges(tileOf(theme), axis);
      const seam = changes.pop() ?? Infinity;
      expect(seam, axis).toBeLessThanOrEqual(Math.max(...changes));
      expect(seam, axis).toBeLessThanOrEqual(quantile(changes, 0.5) * 1.5);
    }
  });

  it.each(["showcase_biolum", "showcase_volcanic"] as const)(
    "keeps %s dark, so Currents and the Kraken stay easy to read",
    (theme) => {
      expect(measure(tileOf(theme)).bright).toBeLessThan(0.3);
    },
  );

  it("guards committed Act 1 and Act 2 PNGs against rust-red and olive-green accent colours", () => {
    const act1 = tileOf("act1_shallows");
    let rustRedPixels = 0;
    for (let i = 0; i < act1.data.length; i += 4) {
      const r = act1.data[i] ?? 0;
      const g = act1.data[i + 1] ?? 0;
      const b = act1.data[i + 2] ?? 0;
      if (r > g + 45 && r > b + 60 && r > 90 && g < 60) {
        rustRedPixels += 1;
      }
    }
    expect(rustRedPixels).toBe(0);

    const act2 = tileOf("act2_coral");
    let oliveGreenPixels = 0;
    for (let i = 0; i < act2.data.length; i += 4) {
      const r = act2.data[i] ?? 0;
      const g = act2.data[i + 1] ?? 0;
      const b = act2.data[i + 2] ?? 0;
      if (g > r + 10 && g > b + 20) {
        oliveGreenPixels += 1;
      }
    }
    expect(oliveGreenPixels).toBe(0);
  });

  it.each(SEABED_SCENES.map((scene) => [scene.theme, scene] as const))(
    "still draws %s as committed",
    { timeout: 20_000 },
    (theme, scene) => {
      const drawn: RgbaImage = renderSeabed(scene.create());
      // Math functions may round differently in another Node version, which can
      // move a few pixels to a neighbouring colour. A real change moves far more.
      const { data } = tileOf(theme);
      expect(drawn.data).toHaveLength(data.length);
      const changed = data.reduce(
        (count, value, i) =>
          count + (Math.abs(value - (drawn.data[i] ?? 0)) > 2 ? 1 : 0),
        0,
      );
      expect(changed / data.length).toBeLessThan(0.001);
    },
  );
});

describe("registerSeabeds", () => {
  const added = [{ theme: "act2_coral", name: "act2" }] as const;

  it("starts a new manifest when there is none", () => {
    expect(registerSeabeds(undefined, added)).toEqual({
      schemaVersion: 1,
      tileSize: 40,
      sheets: {
        seabed_act2: {
          src: "/assets/sprites/seabed-act2.png",
          width: SIZE,
          height: SIZE,
        },
      },
      sprites: {},
      seabeds: { act2_coral: "seabed_act2" },
    });
  });

  it("changes nothing when the committed manifest is up to date", () => {
    const again = registerSeabeds(rawManifest, SEABED_SCENES);
    expect(JSON.stringify(again)).toBe(JSON.stringify(rawManifest));
  });

  it("refuses a manifest it does not understand", () => {
    expect(() => registerSeabeds({ schemaVersion: 2 }, added)).toThrow();
  });
});
