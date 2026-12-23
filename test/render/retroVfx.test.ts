import { describe, expect, it } from "vitest";

import { SCATTER_STAR_COLORS } from "../../src/render/reactions.js";
import {
  AMBIENT_BUBBLE_DIAMETERS,
  AMBIENT_BUBBLE_PADDING,
  AMBIENT_WOBBLE_STEPS,
  CAPTURE_FLASH_FRAME_COUNT,
  STARBURST_FRAME_COUNT,
  getAmbientBubbleBuffer,
  getCaptureFlashBuffer,
  getEnemySilhouetteBuffer,
  getScatterStarBuffer,
  getStarburstBuffer,
  pickScatterStarColor,
  planScorePopupGlyphs,
} from "../../src/render/retro/retroVfx.js";
import type { PixelBuffer } from "../../src/render/retro/spriteManifest.js";
import type { EnemyArchetype } from "../../src/sim/index.js";

function countOpaquePixels(buf: PixelBuffer): number {
  let count = 0;
  for (let i = 3; i < buf.data.length; i += 4) {
    if ((buf.data[i] ?? 0) > 16) {
      count += 1;
    }
  }
  return count;
}

describe("Retro 1996 arcade VFX rasterizer", () => {
  it("bakes and caches orange starbursts that grow from pop to crush to combo", () => {
    for (const [variant, expectedSize] of [
      ["pop", 48],
      ["crush", 68],
      ["combo", 80],
    ] as const) {
      const flare = getStarburstBuffer(variant, 1);
      let orange = 0;
      for (let i = 0; i < flare.data.length; i += 4) {
        const [r = 0, g = 0, b = 0, a = 0] = flare.data.subarray(i, i + 4);
        if (a > 200 && r > 180 && r > g + 40 && g > b) {
          orange += 1;
        }
      }
      expect(orange / countOpaquePixels(flare)).toBeGreaterThan(0.5);
      for (let f = 0; f < STARBURST_FRAME_COUNT; f += 1) {
        const buf = getStarburstBuffer(variant, f);
        expect(buf.width).toBe(expectedSize);
        expect(buf.height).toBe(expectedSize);
        expect(countOpaquePixels(buf)).toBeGreaterThan(200);
        expect(getStarburstBuffer(variant, f)).toBe(buf);
      }
    }
  });

  it("bakes and caches black-outlined 5-pointed scatter stars across colors, sizes, and rotation steps", () => {
    for (const color of SCATTER_STAR_COLORS) {
      for (const [size, expected] of [
        ["sm", 12],
        ["md", 16],
        ["lg", 20],
        ["xl", 26],
      ] as const) {
        for (const rot of [0, 1, 2, 3] as const) {
          const buf = getScatterStarBuffer(color, size, rot);
          expect(buf.width).toBe(expected);
          expect(buf.height).toBe(expected);
          expect(countOpaquePixels(buf)).toBeGreaterThan(25);
          expect(getScatterStarBuffer(color, size, rot)).toBe(buf);
        }
      }
    }
  });

  it("bakes and caches hollow thin-rimmed 18-26 px ambient bubbles with clear interiors", () => {
    for (const d of AMBIENT_BUBBLE_DIAMETERS) {
      const buf = getAmbientBubbleBuffer(d);
      const size = d + AMBIENT_BUBBLE_PADDING * 2;
      expect(buf.width).toBe(size);
      expect(buf.height).toBe(size);
      expect(getAmbientBubbleBuffer(d)).toBe(buf);

      // Center pixel of a hollow air bubble should stay nearly transparent
      const cx = Math.floor(size / 2);
      const centerAlpha = buf.data[(cx * size + cx) * 4 + 3] ?? 0;
      expect(centerAlpha).toBeLessThan(30);

      // Rim pixels should be semi-translucent (non-zero, not solid)
      let rimCount = 0;
      for (let i = 3; i < buf.data.length; i += 4) {
        if ((buf.data[i] ?? 0) >= 80) {
          rimCount += 1;
        }
      }
      expect(rimCount).toBeGreaterThan(24);
    }
  });

  it("stretches the air bubble outline wide and tall over one wobble, inside its padding", () => {
    const extent = (step: number): { width: number; height: number } => {
      const { width: size, data } = getAmbientBubbleBuffer(26, step);
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < size * size; i += 1) {
        if ((data[i * 4 + 3] ?? 0) > 60) {
          xs.push(i % size);
          ys.push(Math.floor(i / size));
        }
      }
      expect(Math.min(...xs, ...ys)).toBeGreaterThan(0);
      expect(Math.max(...xs, ...ys)).toBeLessThan(size - 1);
      return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    };
    const wide = extent(0);
    const tall = extent(AMBIENT_WOBBLE_STEPS / 2);
    expect(wide.width).toBeGreaterThan(wide.height + 2);
    expect(tall.height).toBeGreaterThan(tall.width + 2);
    // The wobble loops without a jump, whichever way it is counted.
    expect(getAmbientBubbleBuffer(26, AMBIENT_WOBBLE_STEPS)).toBe(
      getAmbientBubbleBuffer(26, 0),
    );
    expect(getAmbientBubbleBuffer(26, -1)).toBe(
      getAmbientBubbleBuffer(26, AMBIENT_WOBBLE_STEPS - 1),
    );
  });

  it("never gives a hit stars that match the seabed", () => {
    const colorsOn = (theme: Parameters<typeof pickScatterStarColor>[0]) =>
      new Set(
        Array.from({ length: 20 }, (_, seed) =>
          pickScatterStarColor(theme, seed),
        ),
      );
    expect(colorsOn("act1_shallows")).toEqual(new Set(SCATTER_STAR_COLORS));
    expect(colorsOn("act2_coral")).not.toContain("#FF384B");
    expect(colorsOn("act3_kelp")).not.toContain("#FF3EA5");
  });

  it("bakes and caches capture flashes, rings, enemy silhouettes, and rainbow score popup glyphs", () => {
    for (const kind of ["white_burst", "capture_ring"] as const) {
      const expected = kind === "white_burst" ? 44 : 48;
      for (let f = 0; f < CAPTURE_FLASH_FRAME_COUNT; f += 1) {
        const buf = getCaptureFlashBuffer(kind, f);
        expect(buf.width).toBe(expected);
        expect(buf.height).toBe(expected);
        expect(countOpaquePixels(buf)).toBeGreaterThan(40);
        expect(getCaptureFlashBuffer(kind, f)).toBe(buf);
      }
    }

    const archetypes: readonly EnemyArchetype[] = [
      "urchin",
      "crab",
      "squid",
      "jelly",
    ];
    for (const archetype of archetypes) {
      for (const mode of ["incubating", "trapped"] as const) {
        const sil = getEnemySilhouetteBuffer(archetype, mode);
        expect(sil.width).toBe(40);
        expect(sil.height).toBe(40);
        expect(countOpaquePixels(sil)).toBeGreaterThan(40);
        expect(getEnemySilhouetteBuffer(archetype, mode)).toBe(sil);
      }
    }

    const glyphs = planScorePopupGlyphs(1200, 2);
    expect(glyphs).toHaveLength(4);
    const [g0, g1] = glyphs;
    expect(g0?.buffer.width).toBe(14);
    expect(g0?.buffer.height).toBe(20);
    expect((g1?.offsetX ?? 0) - (g0?.offsetX ?? 0)).toBe(10);
  });
});
