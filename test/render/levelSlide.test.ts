import { describe, expect, it } from "vitest";

import type { RenderFrame } from "../../src/render/index.js";
import {
  LEVEL_SLIDE_MS,
  planLevelSlide,
  startsLevelSlide,
} from "../../src/render/retro/levelSlide.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type GameMode,
} from "../../src/sim/index.js";

function frameAt(
  mode: GameMode,
  startLevelIndex: number,
  tick: number,
  simSpeedMultiplier?: number,
): RenderFrame {
  const state = {
    ...createInitialRunState(
      mode === "classic" ? CLASSIC_CAMPAIGN_LEVELS : SHOWCASE_LEVELS,
      { mode, seed: 1, startLevelIndex },
    ),
    tick,
  };
  return {
    prevState: state,
    currState: state,
    alpha: 0,
    events: [],
    ...(simSpeedMultiplier !== undefined ? { simSpeedMultiplier } : {}),
  };
}

describe("Retro Level slide", () => {
  it("starts only when a Run moves on to its next Level", () => {
    const last = frameAt("classic", 1, 500);
    expect(startsLevelSlide(last, frameAt("classic", 2, 501), false)).toBe(
      true,
    );

    // First frame, same Level, new Run, other Mode and skipped Levels are plain cuts.
    expect(startsLevelSlide(null, frameAt("classic", 2, 501), false)).toBe(
      false,
    );
    expect(startsLevelSlide(last, frameAt("classic", 1, 501), false)).toBe(
      false,
    );
    expect(startsLevelSlide(last, frameAt("classic", 0, 0), false)).toBe(false);
    expect(startsLevelSlide(last, frameAt("classic", 2, 0), false)).toBe(false);
    expect(startsLevelSlide(last, frameAt("showcase", 2, 501), false)).toBe(
      false,
    );
    expect(startsLevelSlide(last, frameAt("classic", 5, 501), false)).toBe(
      false,
    );
  });

  it("is a plain cut under reduced motion and replay fast-forward", () => {
    const last = frameAt("classic", 1, 500);
    expect(startsLevelSlide(last, frameAt("classic", 2, 501), true)).toBe(
      false,
    );
    expect(startsLevelSlide(last, frameAt("classic", 2, 501, 4), false)).toBe(
      false,
    );
  });

  it("moves both Levels together, edge to edge, and ends after half a second", () => {
    expect(LEVEL_SLIDE_MS).toBe(500);
    expect(planLevelSlide(0)).toEqual({ oldX: 0, newX: 640 });
    let lastX = 641;
    for (let ms = 0; ms < LEVEL_SLIDE_MS; ms += 50) {
      const offsets = planLevelSlide(ms);
      expect(offsets).not.toBeNull();
      expect((offsets?.newX ?? 0) - (offsets?.oldX ?? 0)).toBe(640);
      expect(offsets?.newX).toBeLessThan(lastX);
      lastX = offsets?.newX ?? 0;
    }
    expect(planLevelSlide(LEVEL_SLIDE_MS)).toBeNull();
  });
});
