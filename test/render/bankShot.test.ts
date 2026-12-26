import { describe, expect, it } from "vitest";
import { DEFAULT_AUDIO_SETTINGS } from "../../src/audio/index.js";
import {
  INITIAL_AUDIO_PLANNER_STATE,
  planAudioStep,
} from "../../src/audio/cuePlanner.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
} from "../../src/render/modern/vfxPlanner3d.js";
import { cheerSpecForEvent } from "../../src/render/reactions.js";
import {
  INITIAL_RETRO_VFX_STATE,
  advanceVfxState,
} from "../../src/render/retro/retroEffects.js";
import {
  createInitialRunState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";
import { PLAYING_SYNC } from "../support/audio.js";

const state: RunState = {
  ...createInitialRunState(ACT1_CLASSIC_LEVELS, { mode: "classic", seed: 1 }),
  phase: "playing",
  phaseTicksRemaining: 0,
};

function crush(bounces: number, comboCount = 1, points = 200): SimEvent {
  return {
    type: "enemyCrushed",
    tick: 10,
    entityId: 11,
    archetype: "urchin",
    x: 4,
    y: 4,
    points,
    comboCount,
    bounces,
    multiplier: 1,
  };
}

const frameOf = (event: SimEvent) => ({
  prevState: state,
  currState: state,
  alpha: 1,
  events: [event],
});

describe("what a Bank Shot looks and sounds like", () => {
  it("gets its name and its points over the hit in Modern", () => {
    const popupOf = (event: SimEvent) =>
      advanceModernVfxState(
        INITIAL_MODERN_VFX_STATE,
        frameOf(event),
        0.01,
        false,
      ).scorePopups[0];
    const labelOf = (event: SimEvent): string | undefined =>
      popupOf(event)?.label;
    expect(popupOf(crush(1))?.emphasis).toBe("combo");
    expect(popupOf(crush(2))?.emphasis).toBe("mega");
    expect(labelOf(crush(0))).toBeUndefined();
    expect(labelOf(crush(1))).toBe("+200 BANK!");
    expect(labelOf(crush(2, 1, 1050))).toBe("+1,050 DOUBLE BANK!");
    expect(labelOf(crush(3))).toBe("+200 TRIPLE BANK!");
    expect(labelOf(crush(0, 2))).toBe("×2!");
    expect(labelOf(crush(1, 2))).toBe("BANK ×2!");
    expect(labelOf(crush(1, 5))).toBe("MEGA ×5!");
  });

  it("gets the big starburst and more stars in Retro", () => {
    const show = (event: SimEvent) => {
      const { starbursts, stars } = advanceVfxState(
        INITIAL_RETRO_VFX_STATE,
        frameOf(event),
      );
      return [starbursts[0]?.variant, stars.length];
    };
    expect(show(crush(0))).toEqual(["crush", 5]);
    expect(show(crush(2))).toEqual(["combo", 7]);
  });

  it("makes Pip spin, and sounds higher with every rebound", () => {
    expect([0, 1, 3].map((n) => cheerSpecForEvent(crush(n))?.spins)).toEqual([
      0, 1, 1,
    ]);
    const stepOf = (event: SimEvent): number | undefined =>
      planAudioStep(
        INITIAL_AUDIO_PLANNER_STATE,
        PLAYING_SYNC,
        [event],
        1000,
        DEFAULT_AUDIO_SETTINGS,
      ).cues[0]?.step;
    expect([0, 1, 2, 3].map((n) => stepOf(crush(n)))).toEqual([0, 1, 2, 3]);
    expect(stepOf(crush(3, 4))).toBe(4);
  });
});
