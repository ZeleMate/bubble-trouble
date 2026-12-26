import { describe, expect, it } from "vitest";

import {
  HUD_DIVIDER_Y,
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
  OUTER_WALL_THICKNESS_TILES,
  RETRO_HUD_HEIGHT,
  RETRO_PLAYFIELD_HEIGHT,
  RETRO_PLAYFIELD_WIDTH,
  computeCanvasDisplaySize,
  dirOffsetPixels,
  interiorCellToLogicalPixels,
  snapTilePositionToLogicalPixels,
} from "../../src/render/retro/layoutPlanner.js";
import {
  canInterpolateStates,
  clampAlpha,
} from "../../src/render/interpolation.js";
import { createInitialRunState } from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

describe("retro layout planner and pixel snapping", () => {
  it("defines 640x480 logical dimensions (16x11 borderless playfield at 40 px + 40 px HUD slot)", () => {
    expect(OUTER_WALL_THICKNESS_TILES).toBe(0);
    expect(RETRO_PLAYFIELD_WIDTH).toBe(640);
    expect(RETRO_PLAYFIELD_HEIGHT).toBe(440);
    expect(RETRO_HUD_HEIGHT).toBe(40);
    expect(HUD_DIVIDER_Y).toBe(440);
    expect(LOGICAL_CANVAS_WIDTH).toBe(640);
    expect(LOGICAL_CANVAS_HEIGHT).toBe(480);
    expect(interiorCellToLogicalPixels(0, 0)).toEqual({ x: 0, y: 0 });
    expect(interiorCellToLogicalPixels(15, 10)).toEqual({ x: 600, y: 400 });
  });

  it("clamps alpha and guards interpolation across level changes, respawns, and backward ticks", () => {
    expect(clampAlpha(-0.5)).toBe(0);
    expect(clampAlpha(Number.NaN)).toBe(0);
    expect(clampAlpha(0.25)).toBe(0.25);
    expect(clampAlpha(2)).toBe(1);

    const s0 = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const s1 = { ...s0, tick: s0.tick + 1 };
    expect(canInterpolateStates(s0, s1)).toBe(true);
    expect(canInterpolateStates(s1, s0)).toBe(false);
    expect(canInterpolateStates(s0, { ...s1, levelId: "classic-02" })).toBe(
      false,
    );
    expect(
      canInterpolateStates(
        { ...s0, phase: "player_dying" },
        { ...s1, phase: "playing" },
      ),
    ).toBe(false);
  });

  it("snaps interpolated coordinates to whole logical pixels and skips teleport jumps", () => {
    const mid = snapTilePositionToLogicalPixels(2, 3, 2.5, 3, 0.5, true);
    expect(Number.isInteger(mid.x)).toBe(true);
    expect(Number.isInteger(mid.y)).toBe(true);
    // 2.25 * 40 = 90, 3 * 40 = 120
    expect(mid).toEqual({ x: 90, y: 120 });

    const rounded = snapTilePositionToLogicalPixels(0, 0, 0.05, 0, 0.5, true);
    expect(rounded).toEqual({ x: 1, y: 0 });

    const teleport = snapTilePositionToLogicalPixels(1, 1, 7, 10, 0.5, true);
    expect(teleport).toEqual({ x: 7 * 40, y: 10 * 40 });
  });

  it("computes integer pixel direction offsets", () => {
    expect(dirOffsetPixels("up", 2.4)).toEqual({ x: 0, y: -2 });
    expect(dirOffsetPixels("down", 2)).toEqual({ x: 0, y: 2 });
    expect(dirOffsetPixels("left", 3)).toEqual({ x: -3, y: 0 });
    expect(dirOffsetPixels("right", 3)).toEqual({ x: 3, y: 0 });
  });

  it("computes 1x, 2x, 3x integer and fit display sizes", () => {
    expect(computeCanvasDisplaySize(0, 0, "integer")).toEqual({
      width: 640,
      height: 480,
      scale: 1,
    });
    expect(computeCanvasDisplaySize(800, 600, "integer")).toEqual({
      width: 640,
      height: 480,
      scale: 1,
    });
    expect(computeCanvasDisplaySize(1300, 1000, "integer")).toEqual({
      width: 1280,
      height: 960,
      scale: 2,
    });
    expect(computeCanvasDisplaySize(3000, 2000, "integer")).toEqual({
      width: 1920,
      height: 1440,
      scale: 3,
    });

    // Not even 1x fits, and a cut picture would lose the HUD.
    expect(computeCanvasDisplaySize(320, 400, "integer")).toEqual({
      width: 320,
      height: 240,
      scale: 0.5,
    });

    const fit = computeCanvasDisplaySize(960, 800, "fit");
    expect(fit.width).toBe(960);
    expect(fit.height).toBe(720);
    expect(fit.scale).toBeCloseTo(1.5, 5);
  });
});
