import { Color, LinearSRGBColorSpace } from "three";
import { describe, expect, it } from "vitest";
import {
  arenaTileToWorld,
  ARENA_WORLD_DEPTH,
  ARENA_WORLD_WIDTH,
} from "../../src/render/modern/cameraPlanner.js";
import { MODERN_THEME_PALETTES } from "../../src/render/modern/palette3d.js";
import {
  createWaterAtmosphere,
  waterFogFactor,
} from "../../src/render/modern/waterAtmosphere.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../src/sim/index.js";

const luminance = (hex: string): number => {
  const { r, g, b } = new Color(hex).getRGB(
    { r: 0, g: 0, b: 0 },
    LinearSRGBColorSpace,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const palettes = Object.values(MODERN_THEME_PALETTES);

describe("Modern water", () => {
  it("keeps every Arena tile clear of fog at any camera distance", () => {
    for (const { fogDensity } of palettes) {
      for (const cameraDistance of [6, 30, 80]) {
        for (const [x, y] of [
          [0, 0],
          [ARENA_WIDTH - 1, 0],
          [0, ARENA_HEIGHT - 1],
          [ARENA_WIDTH - 1, ARENA_HEIGHT - 1],
        ] as const) {
          const tile = arenaTileToWorld(x, y);
          expect(waterFogFactor(tile, cameraDistance, fogDensity)).toBe(0);
        }
      }
    }
  });

  it("thickens with distance outside the Arena and with depth", () => {
    const edge = ARENA_WORLD_WIDTH / 2;
    const fogAt = (x: number, y: number, z: number): number =>
      waterFogFactor({ x, y, z }, 100, 0.04);
    expect(fogAt(edge, 0, 0)).toBe(0);
    expect(fogAt(edge + 5, 0, 0)).toBeGreaterThan(0.1);
    expect(fogAt(edge + 16, 0, 0)).toBeGreaterThan(fogAt(edge + 5, 0, 0));
    expect(fogAt(0, 0, -ARENA_WORLD_DEPTH / 2 - 5)).toBeCloseTo(
      fogAt(edge + 5, 0, 0),
    );
    expect(fogAt(edge + 5, -4, 0)).toBeGreaterThan(fogAt(edge + 5, 0, 0));
  });

  it("does not wash out scenery right in front of the lens", () => {
    const column = { x: 0, y: 0, z: ARENA_WORLD_DEPTH / 2 + 12 };
    expect(waterFogFactor(column, 1, 0.04)).toBeLessThan(0.05);
  });

  it("is lit from above in every theme: bright overhead, darkest below", () => {
    for (const palette of palettes) {
      const zenith = luminance(palette.waterZenith);
      const horizon = luminance(palette.waterHorizon);
      const deep = luminance(palette.waterDeep);
      expect(zenith).toBeGreaterThan(0.4);
      expect(horizon).toBeGreaterThan(0.08);
      expect(zenith).toBeGreaterThan(horizon);
      expect(horizon).toBeGreaterThan(deep);
    }
  });

  it("follows a theme change without rebuilding its nodes", () => {
    const water = createWaterAtmosphere(MODERN_THEME_PALETTES.act1_shallows);
    const { backgroundNode, fogNode } = water;
    water.setPalette(MODERN_THEME_PALETTES.act2_coral);
    expect(water.backgroundNode).toBe(backgroundNode);
    expect(water.fogNode).toBe(fogNode);
  });
});
