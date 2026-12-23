import { describe, expect, it } from "vitest";

import { getPixel } from "../../src/render/retro/pixelSurface.js";
import {
  ALL_LEVEL_THEMES,
  DEFAULT_SEABED_DITHER_STRENGTH,
  SEABED_TILE_SIZE,
  bakeSeabedTile,
  getSeabedTile,
} from "../../src/render/retro/seabedBackgrounds.js";
import { bakeSpriteFrame3D } from "../../src/render/retro/sprites3d.js";

function wrapSeamStats(
  data: Uint8ClampedArray,
  size: number,
  axis: "x" | "y",
): {
  readonly seam: number;
  readonly interiorMean: number;
  readonly interiorP95: number;
} {
  const lineDiffs: number[] = [];
  for (let line = 0; line < size; line += 1) {
    let total = 0;
    for (let i = 0; i < size; i += 1) {
      const next = (line + 1) % size;
      const idxA = axis === "x" ? (i * size + line) * 4 : (line * size + i) * 4;
      const idxB = axis === "x" ? (i * size + next) * 4 : (next * size + i) * 4;
      total +=
        Math.abs((data[idxA] ?? 0) - (data[idxB] ?? 0)) +
        Math.abs((data[idxA + 1] ?? 0) - (data[idxB + 1] ?? 0)) +
        Math.abs((data[idxA + 2] ?? 0) - (data[idxB + 2] ?? 0));
    }
    lineDiffs.push(total / (size * 3));
  }
  const seam = lineDiffs[size - 1] ?? 0;
  const interior = lineDiffs.slice(0, size - 1);
  const interiorMean = interior.reduce((a, b) => a + b, 0) / interior.length;
  const sorted = [...interior].sort((a, b) => a - b);
  const interiorP95 = sorted[Math.floor(sorted.length * 0.95)] ?? interiorMean;
  return { seam, interiorMean, interiorP95 };
}

function meanRelativeLuminance(data: Uint8ClampedArray): number {
  let sum = 0;
  const pixelCount = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const r = (data[i] ?? 0) / 255;
    const g = (data[i + 1] ?? 0) / 255;
    const b = (data[i + 2] ?? 0) / 255;
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return sum / pixelCount;
}

describe("256x256 seamless Retro seabed backgrounds", () => {
  it(
    "bakes deterministic opaque 256x256 tiles with toroidal wrap continuity and high foreground contrast",
    { timeout: 45_000 },
    () => {
      expect(ALL_LEVEL_THEMES).toHaveLength(6);
      const signatures = new Set<string>();

      for (const theme of ALL_LEVEL_THEMES) {
        const cachedA = getSeabedTile(theme);
        const cachedB = getSeabedTile(theme);
        expect(cachedA).toBe(cachedB);

        const fresh = bakeSeabedTile(theme);
        expect(fresh.width).toBe(SEABED_TILE_SIZE);
        expect(fresh.height).toBe(SEABED_TILE_SIZE);
        expect(fresh.data.length).toBe(SEABED_TILE_SIZE * SEABED_TILE_SIZE * 4);
        expect(fresh.data).toEqual(cachedA.data);

        // Fully opaque seabed pixels
        for (let i = 3; i < fresh.data.length; i += 4) {
          expect(fresh.data[i]).toBe(255);
        }

        // Toroidal wrap seam check along X and Y edges
        const statsX = wrapSeamStats(fresh.data, SEABED_TILE_SIZE, "x");
        const statsY = wrapSeamStats(fresh.data, SEABED_TILE_SIZE, "y");
        expect(statsX.seam).toBeLessThanOrEqual(statsX.interiorMean * 1.8);
        expect(statsX.seam).toBeLessThanOrEqual(statsX.interiorP95 * 1.25);
        expect(statsY.seam).toBeLessThanOrEqual(statsY.interiorMean * 1.8);
        expect(statsY.seam).toBeLessThanOrEqual(statsY.interiorP95 * 1.25);

        // Foreground-friendly dark/saturated luminance band
        const lum = meanRelativeLuminance(fresh.data);
        expect(lum).toBeGreaterThanOrEqual(0.06);
        expect(lum).toBeLessThanOrEqual(0.36);

        // Un-dithered option differs cleanly
        const undithered = bakeSeabedTile(theme, { ditherStrength: 0 });
        expect(undithered.data).not.toEqual(fresh.data);

        const sampleSig: number[] = [];
        for (let y = 0; y < SEABED_TILE_SIZE; y += 32) {
          for (let x = 0; x < SEABED_TILE_SIZE; x += 32) {
            sampleSig.push(...getPixel(fresh, x, y));
          }
        }
        signatures.add(sampleSig.join(","));
      }

      expect(signatures.size).toBe(6);

      // Verify paintFloorTile crops from cached seabed when using default seabed dither strength
      const floorSample = bakeSpriteFrame3D(
        "tile_floor_act1_shallows",
        0,
        DEFAULT_SEABED_DITHER_STRENGTH,
      );
      expect(floorSample.width).toBe(40);
      expect(floorSample.height).toBe(40);
      const act1Tile = getSeabedTile("act1_shallows");
      expect(getPixel(floorSample, 12, 17)).toEqual(getPixel(act1Tile, 12, 17));
    },
  );

  it("produces distinct motif & palette signatures for all 6 themes", () => {
    const countMatchingPixels = (
      theme: (typeof ALL_LEVEL_THEMES)[number],
      predicate: (r: number, g: number, b: number) => boolean,
    ): number => {
      const tile = getSeabedTile(theme);
      let hits = 0;
      for (let i = 0; i < tile.data.length; i += 4) {
        if (
          predicate(
            tile.data[i] ?? 0,
            tile.data[i + 1] ?? 0,
            tile.data[i + 2] ?? 0,
          )
        ) {
          hits += 1;
        }
      }
      return hits;
    };

    // act1_shallows: dark teal reef + coiled ochre nautilus & pearl-ivory scallop shells (no red starfish)
    expect(
      countMatchingPixels(
        "act1_shallows",
        (r, g, b) => r > 110 && g > 80 && r > b + 40 && g > b + 20,
      ),
    ).toBeGreaterThan(250);
    expect(
      countMatchingPixels(
        "act1_shallows",
        (r, g, b) => r > 120 && g > 130 && b > 120,
      ),
    ).toBeGreaterThan(200);

    // act2_coral: crimson/ember basalt rock + warm copper-amber vents (zero olive tufts)
    expect(
      countMatchingPixels(
        "act2_coral",
        (r, g, b) => r > 95 && r > g * 1.6 && r > b * 1.6,
      ),
    ).toBeGreaterThan(5000);
    expect(
      countMatchingPixels("act2_coral", (r, g, b) => g > r + 10 && g > b + 20),
    ).toBe(0);

    // act3_kelp: magenta/purple waves + dark maroon reef silhouettes
    expect(
      countMatchingPixels("act3_kelp", (r, g, b) => b > g + 25 && r > g + 15),
    ).toBeGreaterThan(10000);
    expect(
      countMatchingPixels("act3_kelp", (r, g, b) => r < 55 && g < 20 && b < 45),
    ).toBeGreaterThan(2000);

    // act4_abyss: cobalt/sapphire spheres + cerulean specular highlights
    expect(
      countMatchingPixels("act4_abyss", (r, g, b) => b > r + 35 && b > g + 15),
    ).toBeGreaterThan(25000);
    expect(
      countMatchingPixels("act4_abyss", (_r, g, b) => b > 150 && g > 100),
    ).toBeGreaterThan(500);

    // showcase_biolum: sapphire reef + dark navy motifs + #38F2D6 cyan accents
    expect(
      countMatchingPixels(
        "showcase_biolum",
        (r, g, b) => g > 110 && b > 130 && r < 100,
      ),
    ).toBeGreaterThan(200);
    expect(
      countMatchingPixels(
        "showcase_biolum",
        (r, g, b) => r < 25 && g < 32 && b < 68,
      ),
    ).toBeGreaterThan(3500);

    // showcase_volcanic: electric ultramarine water caustics
    expect(
      countMatchingPixels(
        "showcase_volcanic",
        (r, g, b) => b > 160 && b > r + 40,
      ),
    ).toBeGreaterThan(3000);
  });
});
