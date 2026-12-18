import { describe, expect, it } from "vitest";

import {
  DEFAULT_RENDERER_OPTIONS,
  resolveRendererOptions,
} from "../../src/render/renderer.js";
import {
  MAX_SHEET_FRAMES,
  KRAKEN_SPRITE_SIZE,
  RETRO_TILE_SIZE,
  SPRITE_DEFINITIONS,
  SPRITE_IDS,
  getThemeTileSpriteId,
  isPixelBuffer,
  isSpriteId,
  normalizeFrameIndex,
  parseSpriteManifest,
} from "../../src/render/retro/spriteManifest.js";

describe("sprite manifest and Zod schema validation", () => {
  it("normalizes RendererOptions with defaults and explicit overrides", () => {
    expect(resolveRendererOptions()).toEqual(DEFAULT_RENDERER_OPTIONS);
    expect(
      resolveRendererOptions({
        reducedMotion: true,
        quality: "balanced",
        cameraMode: "overhead",
        scanlines: true,
        retroScaling: "fit",
      }),
    ).toEqual({
      reducedMotion: true,
      quality: "balanced",
      cameraMode: "overhead",
      cameraYawSteps: 0,
      scanlines: true,
      retroScaling: "fit",
    });
  });
  it("defines valid dimensions and frame counts for every canonical SpriteId", () => {
    expect(SPRITE_IDS.length).toBeGreaterThanOrEqual(56);

    for (const id of SPRITE_IDS) {
      const def = SPRITE_DEFINITIONS[id];
      expect(def.frameCount).toBeGreaterThanOrEqual(1);
      if (id.startsWith("kraken_phase") || id === "kraken_shield") {
        expect(def.width).toBe(KRAKEN_SPRITE_SIZE);
        expect(def.height).toBe(KRAKEN_SPRITE_SIZE);
      } else {
        expect(def.width).toBe(RETRO_TILE_SIZE);
        expect(def.height).toBe(RETRO_TILE_SIZE);
      }
      expect(isSpriteId(id)).toBe(true);
    }

    expect(isSpriteId("not_a_sprite")).toBe(false);
    expect(getThemeTileSpriteId("showcase_biolum", "floor")).toBe(
      "tile_floor_showcase_biolum",
    );
  });

  it("wraps frame indices safely across positive, negative, and invalid inputs", () => {
    expect(normalizeFrameIndex(0, 4)).toBe(0);
    expect(normalizeFrameIndex(5, 4)).toBe(1);
    expect(normalizeFrameIndex(-1, 4)).toBe(3);
    expect(normalizeFrameIndex(2.8, 4)).toBe(2);
    expect(normalizeFrameIndex(Number.NaN, 4)).toBe(0);
    expect(normalizeFrameIndex(3, 1)).toBe(0);
  });

  it("distinguishes PixelBuffer from DOM CanvasImageSource", () => {
    expect(
      isPixelBuffer({
        kind: "pixel_buffer",
        width: 2,
        height: 2,
        data: new Uint8ClampedArray(16),
      }),
    ).toBe(true);
    expect(isPixelBuffer({} as CanvasImageSource)).toBe(false);
  });

  it("rejects unsafe top-level manifests and falls back per-sprite for invalid overrides", () => {
    const badTop = parseSpriteManifest({
      schemaVersion: 2,
      tileSize: 40,
      sheets: {},
      sprites: {},
    });
    expect(badTop.ok).toBe(false);
    expect(badTop.warnings.length).toBeGreaterThan(0);

    const badRoot = parseSpriteManifest("corrupted");
    expect(badRoot.ok).toBe(false);
    expect(badRoot.warnings[0]).toContain("<root>");

    const badSrc = parseSpriteManifest({
      schemaVersion: 1,
      tileSize: 40,
      sheets: {
        bad1: { src: "https://evil.example/a.png", width: 80, height: 80 },
        bad2: { src: "//evil.example/a.png", width: 80, height: 80 },
        bad3: { src: "/assets/../secret.png", width: 80, height: 80 },
      },
      sprites: {},
    });
    expect(badSrc.ok).toBe(false);

    const mixed = parseSpriteManifest({
      schemaVersion: 1,
      tileSize: 40,
      sheets: {
        main: { src: "/assets/sprites/main.png", width: 160, height: 80 },
      },
      seabeds: {
        act1_shallows: "main",
        unknown_theme: "main",
        act2_coral: "missing_sheet",
      },
      sprites: {
        pip_idle: {
          sheet: "main",
          frames: [
            { sx: 0, sy: 0, sw: 40, sh: 40 },
            { sx: 40, sy: 0, sw: 40, sh: 40 },
          ],
        },
        unknown_actor: {
          sheet: "main",
          frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
        },
        bubble_clear: "not-an-object",
        urchin_move: {
          sheet: "toString",
          frames: [
            { sx: 0, sy: 0, sw: 40, sh: 40 },
            { sx: 40, sy: 0, sw: 40, sh: 40 },
            { sx: 80, sy: 0, sw: 40, sh: 40 },
            { sx: 120, sy: 0, sw: 40, sh: 40 },
          ],
        },
        crab_trapped: {
          sheet: "main",
          frames: Array.from({ length: MAX_SHEET_FRAMES + 1 }, () => ({
            sx: 0,
            sy: 0,
            sw: 40,
            sh: 40,
          })),
        },
        crab_move_h: {
          sheet: "main",
          frames: Array.from({ length: MAX_SHEET_FRAMES }, () => ({
            sx: 0,
            sy: 0,
            sw: 40,
            sh: 40,
          })),
        },
        bubble_bounce_1: {
          sheet: "main",
          frames: [
            { sx: 0, sy: 0, sw: 40, sh: 40 },
            { sx: 40, sy: 0, sw: 40, sh: 40 },
          ],
        },
        jelly_trapped: {
          sheet: "main",
          frames: [
            { sx: 0, sy: 0, sw: 40, sh: 40 },
            { sx: 140, sy: 0, sw: 40, sh: 40 },
          ],
        },
      },
    });

    expect(mixed.ok).toBe(true);
    expect(mixed.validSeabeds.act1_shallows).toBe("main");
    expect(mixed.validSeabeds.act2_coral).toBeUndefined();
    expect(mixed.validSprites.pip_idle).toBeDefined();
    expect(mixed.validSprites.bubble_clear).toBeUndefined();
    expect(mixed.validSprites.urchin_move).toBeUndefined();
    expect(mixed.validSprites.crab_trapped).toBeUndefined();
    expect(mixed.validSprites.jelly_trapped).toBeUndefined();
    expect(mixed.validSprites.crab_move_h?.frames).toHaveLength(
      MAX_SHEET_FRAMES,
    );
    // Stills stay single-frame.
    expect(mixed.validSprites.bubble_bounce_1).toBeUndefined();
    expect(mixed.warnings.length).toBe(8);
  });
});
