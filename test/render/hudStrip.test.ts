import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { decodePng } from "../../scripts/sprites/png.js";
import { getKrakenHealthBar } from "../../src/render/retro/hud/hudIcons.js";
import {
  HUD_EDGE_COLOR,
  asHudDigit,
  getHudGlyphBuffer,
} from "../../src/render/retro/hud/markerGlyphs.js";
import {
  HUD_DIVIDER_Y,
  LOGICAL_CANVAS_HEIGHT,
} from "../../src/render/retro/layoutPlanner.js";
import { HUD_SCRIM_COLOR } from "../../src/render/retro/painting/hudStrip.js";
import { hexToRgba } from "../../src/render/retro/palette.js";

function countOpaqueAndEdgePixels(
  data: Uint8ClampedArray,
  edgeRgb: readonly [number, number, number],
): { opaque: number; edge: number } {
  let opaque = 0;
  let edge = 0;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) > 128) {
      opaque += 1;
      if (edgeRgb.every((c, k) => Math.abs((data[i + k] ?? 0) - c) <= 12)) {
        edge += 1;
      }
    }
  }
  return { opaque, edge };
}

/** WCAG relative luminance of an sRGB colour with 0–255 channels. */
function luminance(r: number, g: number, b: number): number {
  const linear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The colours of the readouts, as the stylesheet of the Retro shell has them. */
function hudColors(): readonly string[] {
  const css = readFileSync(resolve("src/app/styles/retroLook.css"), "utf8");
  return ["ivory", "gold", "gold-lit", "coral", "unlit"].map((name) => {
    const color = new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css)?.[1];
    if (color === undefined) {
      throw new Error(`Expected --${name} in retroLook.css`);
    }
    return color;
  });
}

describe("the strip under the Retro playfield", () => {
  it.each(["act1", "act2", "act3", "act4", "biolum", "volcanic"])(
    "keeps every HUD colour at 4.5:1 or more on the %s seabed",
    (theme) => {
      const [sr = 0, sg = 0, sb = 0, scrim = 0] = (
        HUD_SCRIM_COLOR.match(/[\d.]+/g) ?? []
      ).map(Number);
      const { width, height, data } = decodePng(
        readFileSync(resolve(`public/assets/sprites/seabed-${theme}.png`)),
      );
      const strip: number[] = [];
      for (let y = HUD_DIVIDER_Y; y < LOGICAL_CANVAS_HEIGHT; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = ((y % height) * width + x) * 4;
          const under = (channel: number, over: number): number =>
            (data[i + channel] ?? 0) * (1 - scrim) + over * scrim;
          strip.push(luminance(under(0, sr), under(1, sg), under(2, sb)));
        }
      }
      strip.sort((a, b) => a - b);
      const brightFloor = strip[Math.floor(strip.length * 0.99)] ?? 1;

      for (const color of hudColors()) {
        const [r, g, b] = hexToRgba(color, 255);
        const contrast = (luminance(r, g, b) + 0.05) / (brightFloor + 0.05);
        expect(contrast, color).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});

describe("the digits of the score pop-ups", () => {
  it("are drawn once, with a thin dark edge and a glow", () => {
    const [er, eg, eb] = hexToRgba(HUD_EDGE_COLOR, 255);
    for (const char of "0123456789") {
      const glyph = getHudGlyphBuffer(asHudDigit(char), -1, "#FF7A1A");
      expect([glyph.width, glyph.height]).toEqual([14, 20]);
      const { opaque, edge } = countOpaqueAndEdgePixels(glyph.data, [
        er,
        eg,
        eb,
      ]);
      expect(opaque).toBeGreaterThan(15);
      expect(edge).toBeGreaterThan(5);
      expect(edge).toBeLessThan(opaque);
      const glow = glyph.data.filter((a, i) => i % 4 === 3 && a > 0 && a < 90);
      expect(glow.length).toBeGreaterThan(10);
      expect(getHudGlyphBuffer(asHudDigit(char), -1, "#ff7a1a")).toBe(glyph);
    }
  });

  it("show 0 for anything that is not a digit", () => {
    expect(["7", "N", "-"].map(asHudDigit)).toEqual(["7", "0", "0"]);
  });
});

describe("the health bar of the Kraken", () => {
  it("has one gem per hit point", () => {
    const full = getKrakenHealthBar(3, 3, false);
    expect(getKrakenHealthBar(3, 3, false)).toBe(full);
    expect(getKrakenHealthBar(5, 5, false).width).toBeGreaterThan(full.width);
    // It has to fit under the 120 px sprite.
    expect(full.width).toBeLessThanOrEqual(120);

    /** Gems lit in one colour, counted by their bright centres. */
    const lit = (hp: number, shielded: boolean): number => {
      const bar = getKrakenHealthBar(hp, 3, shielded);
      return [0, 1, 2].filter((i) => {
        const at = (9 * bar.width + 9 + i * 15 + 7) * 4;
        const [r = 0, , b = 0] = bar.data.subarray(at, at + 4);
        return shielded ? b > 180 && b > r : r > 180 && r > b;
      }).length;
    };
    expect([3, 2, 1, 0].map((hp) => lit(hp, false))).toEqual([3, 2, 1, 0]);
    expect(lit(2, true)).toBe(2);
  });
});
