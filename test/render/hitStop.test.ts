import { describe, expect, it } from "vitest";

import {
  MODERN_NORMAL_HIT_STOP_FRAMES,
  MODERN_PEAK_HIT_STOP_FRAMES,
  RETRO_HIT_STOP_FRAMES,
  advanceHitStop,
  planHitStopFrames,
  type HitStopContext,
} from "../../src/render/hitStop.js";
import type { SimEvent } from "../../src/sim/index.js";

const RETRO_CTX: HitStopContext = {
  renderer: "retro",
  reducedMotion: false,
  speedMultiplier: 1,
};

const MODERN_CTX: HitStopContext = {
  renderer: "modern",
  reducedMotion: false,
  speedMultiplier: 1,
};

describe("hit-stop planner", () => {
  it("returns 0 when no hit-stop events occurred", () => {
    const events: SimEvent[] = [
      { type: "pipMoved", tick: 1, x: 2, y: 3, dir: "right" },
      {
        type: "bubblePushed",
        tick: 1,
        entityId: 5,
        kind: "clear",
        x: 3,
        y: 3,
        dir: "right",
      },
    ];

    expect(planHitStopFrames([], RETRO_CTX)).toBe(0);
    expect(planHitStopFrames(events, RETRO_CTX)).toBe(0);
    expect(planHitStopFrames(events, MODERN_CTX)).toBe(0);
  });

  it("plans 2 frames on normal crush or standard dynamite in both renderers", () => {
    const crush: SimEvent[] = [
      {
        type: "enemyCrushed",
        tick: 10,
        entityId: 3,
        archetype: "urchin",
        x: 4,
        y: 4,
        points: 100,
        comboCount: 1,
        bounces: 0,
        multiplier: 1,
      },
    ];
    const stdBlast: SimEvent[] = [
      {
        type: "dynamiteDetonated",
        tick: 12,
        entityId: 9,
        kind: "dynamite_std",
        x: 5,
        y: 5,
        blastTiles: [{ x: 5, y: 5 }],
      },
    ];

    expect(planHitStopFrames(crush, RETRO_CTX)).toBe(RETRO_HIT_STOP_FRAMES);
    expect(planHitStopFrames(crush, MODERN_CTX)).toBe(
      MODERN_NORMAL_HIT_STOP_FRAMES,
    );
    expect(planHitStopFrames(stdBlast, RETRO_CTX)).toBe(RETRO_HIT_STOP_FRAMES);
    expect(planHitStopFrames(stdBlast, MODERN_CTX)).toBe(
      MODERN_NORMAL_HIT_STOP_FRAMES,
    );
  });

  it("escalates to 4 frames in Modern on peak spectacle events while staying 2 in Retro", () => {
    const peakEvents: SimEvent[] = [
      {
        type: "enemyCrushed",
        tick: 20,
        entityId: 2,
        archetype: "crab",
        x: 1,
        y: 1,
        points: 400,
        comboCount: 3,
        bounces: 0,
        multiplier: 2,
      },
      {
        type: "dynamiteDetonated",
        tick: 21,
        entityId: 3,
        kind: "dynamite_super",
        x: 2,
        y: 2,
        blastTiles: [{ x: 2, y: 2 }],
      },
      {
        type: "jewelFused",
        tick: 22,
        tiles: [
          { x: 1, y: 1 },
          { x: 2, y: 1 },
          { x: 3, y: 1 },
        ],
        points: 10000,
        pattern: "interior_line",
      },
      {
        type: "bossDamaged",
        tick: 23,
        hpRemaining: 2,
        source: "ricochet_bubble",
        x: 6,
        y: 5,
      },
      { type: "bossPhaseChanged", tick: 24, phase: 2 },
      { type: "bossDefeated", tick: 25, score: 50000 },
    ];

    for (const event of peakEvents) {
      expect(planHitStopFrames([event], RETRO_CTX)).toBe(RETRO_HIT_STOP_FRAMES);
      expect(planHitStopFrames([event], MODERN_CTX)).toBe(
        MODERN_PEAK_HIT_STOP_FRAMES,
      );
    }
  });

  it("disables hit-stop under reducedMotion or fast-forward > 1x", () => {
    const crush: SimEvent[] = [
      {
        type: "enemyCrushed",
        tick: 1,
        entityId: 1,
        archetype: "jelly",
        x: 3,
        y: 3,
        points: 500,
        comboCount: 4,
        bounces: 0,
        multiplier: 3,
      },
    ];

    expect(
      planHitStopFrames(crush, { ...MODERN_CTX, reducedMotion: true }),
    ).toBe(0);
    expect(
      planHitStopFrames(crush, { ...MODERN_CTX, speedMultiplier: 2 }),
    ).toBe(0);
  });

  it("steps remaining hit-stop frames and clears immediately if disabled mid-pause", () => {
    const crush: SimEvent[] = [
      {
        type: "enemyCrushed",
        tick: 1,
        entityId: 1,
        archetype: "urchin",
        x: 1,
        y: 1,
        points: 100,
        comboCount: 1,
        bounces: 0,
        multiplier: 1,
      },
    ];

    const step1 = advanceHitStop(0, crush, RETRO_CTX);
    expect(step1).toEqual({ freezeSim: true, nextRemainingFrames: 1 });

    const step2 = advanceHitStop(step1.nextRemainingFrames, [], RETRO_CTX);
    expect(step2).toEqual({ freezeSim: true, nextRemainingFrames: 0 });

    const step3 = advanceHitStop(step2.nextRemainingFrames, [], RETRO_CTX);
    expect(step3).toEqual({ freezeSim: false, nextRemainingFrames: 0 });

    const aborted = advanceHitStop(3, [], {
      ...MODERN_CTX,
      speedMultiplier: 4,
    });
    expect(aborted).toEqual({ freezeSim: false, nextRemainingFrames: 0 });
  });
});
