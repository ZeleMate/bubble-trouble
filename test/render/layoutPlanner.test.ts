import { describe, expect, it } from "vitest";

import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
  canInterpolateStates,
  clampAlpha,
  computeCanvasDisplaySize,
  dirOffsetPixels,
  interiorCellToLogicalPixels,
  snapTilePositionToLogicalPixels,
} from "../../src/render/retro/layoutPlanner.js";
import {
  ACT1_CLASSIC_LEVELS,
  createInitialRunState,
} from "../../src/sim/index.js";

describe("retro layout planner and pixel snapping", () => {
  it("defines 576x416 logical dimensions (18x13 tiles at 32 px)", () => {
    expect(LOGICAL_CANVAS_WIDTH).toBe(576);
    expect(LOGICAL_CANVAS_HEIGHT).toBe(416);
    expect(interiorCellToLogicalPixels(0, 0)).toEqual({ x: 32, y: 32 });
    expect(interiorCellToLogicalPixels(15, 10)).toEqual({ x: 512, y: 352 });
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
    // (2.25 + 1) * 32 = 104, (3 + 1) * 32 = 128
    expect(mid).toEqual({ x: 104, y: 128 });

    const rounded = snapTilePositionToLogicalPixels(0, 0, 0.05, 0, 0.5, true);
    expect(rounded).toEqual({ x: 33, y: 32 });

    const teleport = snapTilePositionToLogicalPixels(1, 1, 7, 10, 0.5, true);
    expect(teleport).toEqual({ x: (7 + 1) * 32, y: (10 + 1) * 32 });
  });

  it("computes integer pixel direction offsets", () => {
    expect(dirOffsetPixels("up", 2.4)).toEqual({ x: 0, y: -2 });
    expect(dirOffsetPixels("down", 2)).toEqual({ x: 0, y: 2 });
    expect(dirOffsetPixels("left", 3)).toEqual({ x: -3, y: 0 });
    expect(dirOffsetPixels("right", 3)).toEqual({ x: 3, y: 0 });
  });

  it("computes 1x, 2x, 3x integer and fit display sizes", () => {
    expect(computeCanvasDisplaySize(0, 0, "integer")).toEqual({
      width: 576,
      height: 416,
      scale: 1,
    });
    expect(computeCanvasDisplaySize(700, 600, "integer")).toEqual({
      width: 576,
      height: 416,
      scale: 1,
    });
    expect(computeCanvasDisplaySize(1200, 1000, "integer")).toEqual({
      width: 1152,
      height: 832,
      scale: 2,
    });
    expect(computeCanvasDisplaySize(3000, 2000, "integer")).toEqual({
      width: 1728,
      height: 1248,
      scale: 3,
    });

    const fit = computeCanvasDisplaySize(864, 800, "fit");
    expect(fit.width).toBe(864);
    expect(fit.height).toBe(624);
    expect(fit.scale).toBeCloseTo(1.5, 5);
  });
});
