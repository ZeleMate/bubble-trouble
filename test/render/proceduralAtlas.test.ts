import { describe, expect, it } from "vitest";

import {
  applyBayerDither,
  applyOutlineAndShadow,
  blitBuffer,
  createPixelBuffer,
  drawLine,
  drawPattern,
  fillEllipse,
  fillRect,
  getPixel,
  setPixel,
  strokeEllipse,
} from "../../src/render/retro/pixelSurface.js";
import { ProceduralSpriteAtlas } from "../../src/render/retro/proceduralAtlas.js";
import {
  SPRITE_DEFINITIONS,
  SPRITE_IDS,
  isPixelBuffer,
  type PixelBuffer,
  type SpriteFrame,
} from "../../src/render/retro/spriteManifest.js";

function expectPixelBufferFrame(frame: SpriteFrame): PixelBuffer {
  expect(isPixelBuffer(frame.source)).toBe(true);
  if (!isPixelBuffer(frame.source)) {
    throw new Error("Expected PixelBuffer sprite source");
  }
  return frame.source;
}

describe("pixel surface primitives and ProceduralSpriteAtlas", () => {
  it("supports clipped drawing, alpha compositing, Bayer dithering, and outlines", () => {
    const buf = createPixelBuffer(8, 8);
    expect(getPixel(buf, -1, 0)).toEqual([0, 0, 0, 0]);
    setPixel(buf, -1, 0, [255, 0, 0, 255]);
    setPixel(buf, 2, 2, [255, 0, 0, 0]);
    expect(getPixel(buf, 2, 2)).toEqual([0, 0, 0, 0]);

    setPixel(buf, 3, 3, [200, 100, 50, 255]);
    setPixel(buf, 3, 3, [100, 200, 50, 128]);
    expect(getPixel(buf, 3, 3)[3]).toBe(255);

    fillEllipse(buf, 4, 4, 0, 1, [255, 255, 255, 255]);
    fillEllipse(buf, 4, 4, 2, 2, [255, 255, 255, 255]);
    strokeEllipse(buf, 4, 4, 0, 1, 1, [255, 255, 255, 255]);
    strokeEllipse(buf, 4, 4, 3, 3, 1, [255, 255, 255, 255]);
    drawPattern(buf, 0, 0, 1, ["X.", ".X"], { X: [200, 200, 200, 255] });
    drawLine(buf, 0, 0, 7, 7, [10, 20, 30, 255]);
    drawLine(buf, 7, 2, 0, 2, [10, 20, 30, 255]);
    applyOutlineAndShadow(buf, [1, 2, 3, 255], [4, 5, 6, 120]);
    expect(getPixel(buf, 1, 0)).toEqual([1, 2, 3, 255]);

    const dest = createPixelBuffer(4, 4);
    applyBayerDither(
      dest,
      0,
      0,
      4,
      4,
      [10, 10, 10, 255],
      [20, 20, 20, 255],
      0.5,
    );
    blitBuffer(dest, -2, -2, buf);
    blitBuffer(dest, 2, 2, buf);
    expect(dest.data.length).toBe(4 * 4 * 4);

    const rectBuf = createPixelBuffer(4, 4);
    fillRect(rectBuf, 1, 1, 2, 2, [255, 255, 255, 255]);
    expect(getPixel(rectBuf, 1, 1)).toEqual([255, 255, 255, 255]);

    const nanBuf = createPixelBuffer(4, 4);
    drawLine(nanBuf, Number.NaN, 0, 3, 3, [255, 0, 0, 255]);
    drawLine(nanBuf, 0, Number.POSITIVE_INFINITY, 3, 3, [255, 0, 0, 255]);
    drawLine(nanBuf, 0, 0, Number.NaN, 3, [255, 0, 0, 255]);
    drawLine(nanBuf, 0, 0, 3, Number.NEGATIVE_INFINITY, [255, 0, 0, 255]);
    expect(nanBuf.data.every((v) => v === 0)).toBe(true);
  });

  it(
    "bakes all canonical SpriteIds with valid sheet coordinates and non-empty pixels",
    { timeout: 45_000 },
    () => {
      const atlas = new ProceduralSpriteAtlas();
      expect(atlas.tileSize).toBe(40);

      for (const id of SPRITE_IDS) {
        const def = SPRITE_DEFINITIONS[id];
        expect(atlas.getFrameCount(id)).toBe(def.frameCount);

        for (let f = 0; f < def.frameCount; f += 1) {
          const frame = atlas.getFrame(id, f);
          const source = expectPixelBufferFrame(frame);
          expect(frame.sw).toBe(def.width);
          expect(frame.sh).toBe(def.height);
          expect(frame.sx).toBeGreaterThanOrEqual(0);
          expect(frame.sy).toBeGreaterThanOrEqual(0);
          expect(frame.sx + frame.sw).toBeLessThanOrEqual(source.width);
          expect(frame.sy + frame.sh).toBeLessThanOrEqual(source.height);

          let opaquePixels = 0;
          for (let y = frame.sy; y < frame.sy + frame.sh; y += 1) {
            for (let x = frame.sx; x < frame.sx + frame.sw; x += 1) {
              if (getPixel(source, x, y)[3] > 0) {
                opaquePixels += 1;
              }
            }
          }
          expect(opaquePixels).toBeGreaterThan(0);
        }
      }

      // Frame wrapping
      expect(atlas.getFrame("pip_swim_h", -1)).toEqual(
        atlas.getFrame("pip_swim_h", 3),
      );

      // Bubble sprites span at least 36 px across the 40x40 tile for flush maze walls
      const clearBubble = atlas.getFrame("bubble_clear", 0);
      const clearSrc = expectPixelBufferFrame(clearBubble);
      let minX = clearBubble.sw;
      let maxX = -1;
      for (let y = 0; y < clearBubble.sh; y += 1) {
        for (let x = 0; x < clearBubble.sw; x += 1) {
          if (
            getPixel(clearSrc, clearBubble.sx + x, clearBubble.sy + y)[3] > 0
          ) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
          }
        }
      }
      expect(maxX - minX + 1).toBeGreaterThanOrEqual(36);
    },
  );

  it("bakes distinct Bayer-dithered theme tiles and bioluminescent/volcanic floor glints", () => {
    const atlas = new ProceduralSpriteAtlas();
    const biolumFloor = atlas.getFrame("tile_floor_showcase_biolum", 0);
    const abyssFloor = atlas.getFrame("tile_floor_act4_abyss", 0);
    expect(isPixelBuffer(biolumFloor.source)).toBe(true);
    expect(isPixelBuffer(abyssFloor.source)).toBe(true);

    if (isPixelBuffer(biolumFloor.source) && isPixelBuffer(abyssFloor.source)) {
      let diffs = 0;
      for (let y = 0; y < 40; y += 1) {
        for (let x = 0; x < 40; x += 1) {
          const pA = getPixel(
            biolumFloor.source,
            biolumFloor.sx + x,
            biolumFloor.sy + y,
          );
          const pB = getPixel(
            abyssFloor.source,
            abyssFloor.sx + x,
            abyssFloor.sy + y,
          );
          if (pA[0] !== pB[0] || pA[1] !== pB[1] || pA[2] !== pB[2]) {
            diffs += 1;
          }
        }
      }
      expect(diffs).toBeGreaterThan(0);
    }
  });

  it("orients current_n/e/s/w chevron arrowheads in their true flow directions", () => {
    const atlas = new ProceduralSpriteAtlas();

    const getOpaqueCoords = (
      id: "current_n" | "current_e" | "current_s" | "current_w",
    ): { readonly x: number; readonly y: number }[] => {
      const slice = atlas.getFrame(id, 0);
      const coords: { readonly x: number; readonly y: number }[] = [];
      if (!isPixelBuffer(slice.source)) {
        return coords;
      }
      for (let y = 0; y < slice.sh; y += 1) {
        for (let x = 0; x < slice.sw; x += 1) {
          if (getPixel(slice.source, slice.sx + x, slice.sy + y)[3] > 0) {
            coords.push({ x, y });
          }
        }
      }
      return coords;
    };

    const north = getOpaqueCoords("current_n");
    const minYNorth = Math.min(...north.map((p) => p.y));
    const maxYNorth = Math.max(...north.map((p) => p.y));
    expect(north.filter((p) => p.y === minYNorth)).toHaveLength(1);
    expect(
      north.filter((p) => p.y === maxYNorth).length,
    ).toBeGreaterThanOrEqual(2);

    const south = getOpaqueCoords("current_s");
    const minYSouth = Math.min(...south.map((p) => p.y));
    const maxYSouth = Math.max(...south.map((p) => p.y));
    expect(south.filter((p) => p.y === maxYSouth)).toHaveLength(1);
    expect(
      south.filter((p) => p.y === minYSouth).length,
    ).toBeGreaterThanOrEqual(2);

    const west = getOpaqueCoords("current_w");
    const minXWest = Math.min(...west.map((p) => p.x));
    const maxXWest = Math.max(...west.map((p) => p.x));
    expect(west.filter((p) => p.x === minXWest)).toHaveLength(1);
    expect(west.filter((p) => p.x === maxXWest).length).toBeGreaterThanOrEqual(
      2,
    );

    const east = getOpaqueCoords("current_e");
    const minXEast = Math.min(...east.map((p) => p.x));
    const maxXEast = Math.max(...east.map((p) => p.x));
    expect(east.filter((p) => p.x === maxXEast)).toHaveLength(1);
    expect(east.filter((p) => p.x === minXEast).length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it("produces distinct Act 1–4 tile buffers and distinct crab_move_v vs crab_move_h sprites", () => {
    const atlas = new ProceduralSpriteAtlas();
    const extractPixels = (
      spriteId: (typeof SPRITE_IDS)[number],
      frame = 0,
    ) => {
      const f = atlas.getFrame(spriteId, frame);
      if (!isPixelBuffer(f.source)) {
        throw new Error(`Expected PixelBuffer for ${spriteId}`);
      }
      const pixels: number[] = [];
      for (let y = f.sy; y < f.sy + f.sh; y += 1) {
        for (let x = f.sx; x < f.sx + f.sw; x += 1) {
          pixels.push(...getPixel(f.source, x, y));
        }
      }
      return pixels.join(",");
    };

    const actThemes = [
      "act1_shallows",
      "act2_coral",
      "act3_kelp",
      "act4_abyss",
    ] as const;

    const floorSignatures = new Set(
      actThemes.map((t) => extractPixels(`tile_floor_${t}`)),
    );
    const outerWallSignatures = new Set(
      actThemes.map((t) => extractPixels(`tile_wall_outer_${t}`)),
    );
    const innerWallSignatures = new Set(
      actThemes.map((t) => extractPixels(`tile_wall_inner_${t}`)),
    );

    expect(floorSignatures.size).toBe(4);
    expect(outerWallSignatures.size).toBe(4);
    expect(innerWallSignatures.size).toBe(4);

    expect(extractPixels("crab_move_v", 0)).not.toBe(
      extractPixels("crab_move_h", 0),
    );
    expect(extractPixels("crab_move_v", 1)).not.toBe(
      extractPixels("crab_move_h", 1),
    );
  });

  it(
    "renders 3D marbled bubbles, glossy crystal bounce marbles, wide emerald jewel, and distinct directional sprites without black cartoon outlines",
    { timeout: 45_000 },
    () => {
      const atlas = new ProceduralSpriteAtlas();
      const unDithered = new ProceduralSpriteAtlas({ ditherStrength: 0 });
      expect(unDithered.tileSize).toBe(40);
      expect(atlas.sheetBuffer.data).not.toBe(
        new ProceduralSpriteAtlas().sheetBuffer.data,
      );

      // Clear bubble spans 39-40 px, has brighter upper-left specular than lower-right underside,
      // non-uniform marbled interior, and zero heavy #0B1020 cartoon outline.
      const clear = atlas.getFrame("bubble_clear", 0);
      const clearSrc = expectPixelBufferFrame(clear);
      let minX = clear.sw;
      let maxX = -1;
      let outlineCount = 0;
      const interiorColors = new Set<string>();
      for (let y = 0; y < clear.sh; y += 1) {
        for (let x = 0; x < clear.sw; x += 1) {
          const [r, g, b, a] = getPixel(clearSrc, clear.sx + x, clear.sy + y);
          if (a > 0) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            if (r === 11 && g === 16 && b === 32 && a === 255) {
              outlineCount += 1;
            }
            if ((x - 20) ** 2 + (y - 20) ** 2 <= 100) {
              interiorColors.add(`${String(r)},${String(g)},${String(b)}`);
            }
          }
        }
      }
      expect(maxX - minX + 1).toBeGreaterThanOrEqual(39);
      expect(outlineCount).toBe(0);
      expect(interiorColors.size).toBeGreaterThan(15);

      const upperLeft = getPixel(clearSrc, clear.sx + 12, clear.sy + 12);
      const lowerRight = getPixel(clearSrc, clear.sx + 28, clear.sy + 28);
      expect(upperLeft[0] + upperLeft[1] + upperLeft[2]).toBeGreaterThan(
        lowerRight[0] + lowerRight[1] + lowerRight[2],
      );

      // Crystal bounce marbles: distinct sapphire, magenta, gold with bright glossy center (no black dot)
      const b1 = atlas.getFrame("bubble_bounce_1", 0);
      const b2 = atlas.getFrame("bubble_bounce_2", 0);
      const b3 = atlas.getFrame("bubble_bounce_3", 0);
      const b1Src = expectPixelBufferFrame(b1);
      const b2Src = expectPixelBufferFrame(b2);
      const b3Src = expectPixelBufferFrame(b3);
      const c1 = getPixel(b1Src, b1.sx + 20, b1.sy + 20);
      const c2 = getPixel(b2Src, b2.sx + 20, b2.sy + 20);
      const c3 = getPixel(b3Src, b3.sx + 20, b3.sy + 20);
      expect(c1[2]).toBeGreaterThan(c1[0]); // Sapphire blue-dominant
      expect(c2[0]).toBeGreaterThan(c2[1]); // Hot magenta R > G
      expect(c2[2]).toBeGreaterThan(c2[1]); // Hot magenta B > G
      expect(c3[0]).toBeGreaterThan(c3[2]); // Vivid gold R > B
      expect(c1[0] + c1[1] + c1[2]).toBeGreaterThan(180);

      // Distinct directional Pip views, Dynamite std vs super, Kraken phases, and Jewel animation frames
      const sig = (id: (typeof SPRITE_IDS)[number], frame = 0): string => {
        const f = atlas.getFrame(id, frame);
        const src = expectPixelBufferFrame(f);
        const vals: number[] = [];
        for (let y = f.sy; y < f.sy + f.sh; y += 1) {
          for (let x = f.sx; x < f.sx + f.sw; x += 1) {
            vals.push(...getPixel(src, x, y));
          }
        }
        return vals.join(",");
      };

      expect(
        new Set([
          sig("pip_idle"),
          sig("pip_swim_h"),
          sig("pip_swim_up"),
          sig("pip_swim_down"),
        ]).size,
      ).toBe(4);
      expect(sig("dynamite_std_idle")).not.toBe(sig("dynamite_super_idle"));
      expect(sig("jewel", 0)).not.toBe(sig("jewel", 2));
      expect(
        new Set([
          sig("kraken_phase1"),
          sig("kraken_phase2"),
          sig("kraken_phase3"),
        ]).size,
      ).toBe(3);
    },
  );
});
