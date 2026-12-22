import { describe, expect, it } from "vitest";
import {
  BUBBLE_PAINTS,
  packBubbles,
  paintBubble,
} from "../../scripts/sprites/bubbles.js";
import { pearlCloud } from "../../src/render/cast/index.js";

function luminance(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

describe("painted Retro Bubbles", () => {
  it.each(BUBBLE_PAINTS)(
    "fills the tile with a hard-edged $spriteId",
    (paint) => {
      const { data, width, height } = paintBubble(paint);
      expect([width, height]).toEqual([40, 40]);
      let solid = 0;
      for (let i = 3; i < data.length; i += 4) {
        expect([0, 255]).toContain(data[i]);
        solid += data[i] === 255 ? 1 : 0;
      }
      // A circle inside the tile.
      expect(solid / 1600).toBeGreaterThan(0.72);
      expect(solid / 1600).toBeLessThan(0.8);
      expect(data[3]).toBe(0);
    },
  );

  it("makes the plain Bubble the brightest and outlines all of them", () => {
    const middle = (index: number): number => {
      const paint = BUBBLE_PAINTS[index];
      if (paint === undefined) throw new Error("Expected a Bubble");
      const { data } = paintBubble(paint);
      let sum = 0;
      let count = 0;
      for (let y = 12; y < 28; y += 1) {
        for (let x = 12; x < 28; x += 1) {
          const i = (y * 40 + x) * 4;
          sum += luminance(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
          count += 1;
        }
      }
      const rim = (20 * 40 + 39) * 4;
      const edge = luminance(
        data[rim] ?? 255,
        data[rim + 1] ?? 255,
        data[rim + 2] ?? 255,
      );
      expect(edge).toBeLessThan(0.25);
      return sum / count;
    };
    expect(middle(0)).toBeGreaterThan(0.75);
    expect(middle(0)).toBeGreaterThan(middle(1));
    expect(middle(0)).toBeGreaterThan(middle(2));
  });

  it("packs them into one row for the manifest", () => {
    const { image, sprites, fileName } = packBubbles();
    expect(fileName).toBe("bubbles.png");
    expect([image.width, image.height]).toEqual([160, 40]);
    expect(Object.keys(sprites)).toEqual(
      BUBBLE_PAINTS.map(({ spriteId }) => spriteId),
    );
  });

  it("clouds a pearl in both directions", () => {
    const values = Array.from({ length: 200 }, (_, i) => {
      const y = 1 - (i / 199) * 2;
      const r = Math.sqrt(1 - y * y);
      return pearlCloud(Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r);
    });
    expect(Math.max(...values)).toBeGreaterThan(0.4);
    expect(Math.min(...values)).toBeLessThan(-0.4);
    expect(values.every((v) => Math.abs(v) <= 1)).toBe(true);
  });
});
