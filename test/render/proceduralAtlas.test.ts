import { describe, expect, it } from "vitest";

import {
  applyBayerDither,
  applyOutlineAndShadow,
  blitBuffer,
  createPixelBuffer,
  drawLine,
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
} from "../../src/render/retro/spriteManifest.js";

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
    strokeEllipse(buf, 4, 4, 0, 1, 1, [255, 255, 255, 255]);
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
  });

  it("bakes all canonical SpriteIds with valid sheet coordinates and non-empty pixels", () => {
    const atlas = new ProceduralSpriteAtlas();
    expect(atlas.tileSize).toBe(32);

    for (const id of SPRITE_IDS) {
      const def = SPRITE_DEFINITIONS[id];
      expect(atlas.getFrameCount(id)).toBe(def.frameCount);

      for (let f = 0; f < def.frameCount; f += 1) {
        const frame = atlas.getFrame(id, f);
        expect(isPixelBuffer(frame.source)).toBe(true);
        expect(frame.sw).toBe(def.width);
        expect(frame.sh).toBe(def.height);

        if (isPixelBuffer(frame.source)) {
          expect(frame.sx).toBeGreaterThanOrEqual(0);
          expect(frame.sy).toBeGreaterThanOrEqual(0);
          expect(frame.sx + frame.sw).toBeLessThanOrEqual(frame.source.width);
          expect(frame.sy + frame.sh).toBeLessThanOrEqual(frame.source.height);

          let opaquePixels = 0;
          for (let y = frame.sy; y < frame.sy + frame.sh; y += 1) {
            for (let x = frame.sx; x < frame.sx + frame.sw; x += 1) {
              if (getPixel(frame.source, x, y)[3] > 0) {
                opaquePixels += 1;
              }
            }
          }
          expect(opaquePixels).toBeGreaterThan(0);
        }
      }
    }

    // Frame wrapping
    expect(atlas.getFrame("pip_swim_h", -1)).toEqual(
      atlas.getFrame("pip_swim_h", 3),
    );
  });

  it("bakes distinct Bayer-dithered theme tiles and bioluminescent/volcanic floor glints", () => {
    const atlas = new ProceduralSpriteAtlas();
    const biolumFloor = atlas.getFrame("tile_floor_showcase_biolum", 0);
    const abyssFloor = atlas.getFrame("tile_floor_act4_abyss", 0);
    expect(isPixelBuffer(biolumFloor.source)).toBe(true);
    expect(isPixelBuffer(abyssFloor.source)).toBe(true);

    if (isPixelBuffer(biolumFloor.source) && isPixelBuffer(abyssFloor.source)) {
      let diffs = 0;
      for (let y = 0; y < 32; y += 1) {
        for (let x = 0; x < 32; x += 1) {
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
});
