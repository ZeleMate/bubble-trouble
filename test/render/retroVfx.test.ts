import { describe, expect, it } from "vitest";

import {
  AMBIENT_BUBBLE_DIAMETERS,
  CAPTURE_FLASH_FRAME_COUNT,
  SCATTER_STAR_COLORS,
  STARBURST_FRAME_COUNT,
  getAmbientBubbleBuffer,
  getCaptureFlashBuffer,
  getEnemySilhouetteBuffer,
  getScatterStarBuffer,
  getStarburstBuffer,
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
  it("bakes and caches chunky yellow starbursts for pop, crush, and combo variants", () => {
    for (const variant of ["pop", "crush", "combo"] as const) {
      const expectedSize = variant === "pop" ? 48 : 56;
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
      for (const size of ["sm", "md", "lg"] as const) {
        const expected = size === "sm" ? 12 : size === "md" ? 16 : 20;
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
      expect(buf.width).toBe(d);
      expect(buf.height).toBe(d);
      expect(getAmbientBubbleBuffer(d)).toBe(buf);

      // Center pixel of a hollow air bubble should stay nearly transparent
      const cx = Math.floor(d / 2);
      const centerAlpha = buf.data[(cx * d + cx) * 4 + 3] ?? 0;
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
