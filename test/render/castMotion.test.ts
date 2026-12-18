import { describe, expect, it } from "vitest";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  INITIAL_RETRO_VFX_STATE,
  advanceVfxState,
  planRetroScene,
  type PlannedPipDraw,
  type RetroVfxState,
} from "../../src/render/retro/animationPlanner.js";
import {
  TURN_STEP_TICKS,
  advanceTurn,
  viewForDir,
  type TurnState,
} from "../../src/render/retro/castMotion.js";
import type { SpriteId } from "../../src/render/retro/spriteManifest.js";
import {
  ACT1_CLASSIC_LEVELS,
  CARDINAL_DIRS,
  createInitialRunState,
  type CardinalDir,
  type PipState,
  type RunState,
} from "../../src/sim/index.js";
import { CAST_SPRITES } from "../../scripts/sprites/castFrames.js";

const BAKED_COUNTS = new Map(
  CAST_SPRITES.map(({ id, poses }) => [id, poses.length]),
);
const bakedCount = (id: SpriteId): number => BAKED_COUNTS.get(id) ?? 1;

const BASE = createInitialRunState(ACT1_CLASSIC_LEVELS, {
  mode: "classic",
  seed: 11,
});

/** Plays a list of per-tick changes to Pip and records how he is drawn. */
function playPip(
  ticks: readonly Partial<PipState>[],
  reducedMotion = false,
): PlannedPipDraw[] {
  const options = { ...DEFAULT_RENDERER_OPTIONS, reducedMotion };
  let state: RunState = { ...BASE, phase: "playing" };
  let vfx: RetroVfxState = INITIAL_RETRO_VFX_STATE;
  return ticks.map((change) => {
    const next: RunState = {
      ...state,
      tick: state.tick + 1,
      arena: { ...state.arena, pip: { ...state.arena.pip, ...change } },
    };
    const frame: RenderFrame = {
      prevState: state,
      currState: next,
      alpha: 1,
      events: [],
    };
    vfx = advanceVfxState(vfx, frame, options);
    state = next;
    return planRetroScene(frame, vfx, options, bakedCount).pip;
  });
}

const still = (ticks: number, facing: CardinalDir): Partial<PipState>[] =>
  Array.from({ length: ticks }, () => ({ facing }));

/** The drawn views in order, without repeats. */
function viewsFrom(dir: CardinalDir, to: CardinalDir): number[] {
  let turn: TurnState = advanceTurn(undefined, dir, 0, false);
  const views: number[] = [turn.view];
  for (let tick = 10; tick < 60; tick += 1) {
    turn = advanceTurn(turn, to, tick, false);
    if (views.at(-1) !== turn.view) {
      views.push(turn.view);
    }
  }
  return views;
}

describe("turning", () => {
  it("passes through every in-between angle for all twelve turns", () => {
    for (const from of CARDINAL_DIRS) {
      for (const to of CARDINAL_DIRS) {
        const views = viewsFrom(from, to);
        expect(views.at(-1)).toBe(viewForDir(to));
        for (let i = 1; i < views.length; i += 1) {
          const gap = Math.abs((views[i] ?? 0) - (views[i - 1] ?? 0));
          expect(gap === 1 || gap === 7, views.join(">")).toBe(true);
        }
      }
    }
    expect(viewsFrom("right", "up")).toEqual([0, 1, 2]);
    // Turning round sideways shows the face rather than the back.
    expect(viewsFrom("left", "right")).toEqual([4, 5, 6, 7, 0]);
    expect(viewsFrom("right", "left")).toEqual([0, 7, 6, 5, 4]);
  });

  it("starts at once, holds each angle and redirects mid-turn", () => {
    const start: TurnState = { view: 0, steppedAtTick: 0 };
    const first = advanceTurn(start, "up", 50, false);
    expect(first).toEqual({ view: 1, steppedAtTick: 50 });
    expect(advanceTurn(first, "up", 50 + TURN_STEP_TICKS - 1, false)).toBe(
      first,
    );
    expect(advanceTurn(first, "down", 50 + TURN_STEP_TICKS, false).view).toBe(
      0,
    );
    expect(advanceTurn(first, "left", 51, true).view).toBe(4);
  });
});

describe("Pip in motion", () => {
  it("draws a diagonal sprite between two directions", () => {
    const drawn = playPip([...still(20, "down"), ...still(12, "left")]);
    expect(drawn[19]?.spriteId).toBe("pip_idle");
    expect(drawn[20]).toMatchObject({
      spriteId: "pip_turn_down_h",
      flipX: true,
    });
    expect(drawn.at(-1)).toMatchObject({ spriteId: "pip_idle_h", flipX: true });
  });

  it("breathes, glances both ways and blinks within 3 seconds in every direction", () => {
    for (const facing of CARDINAL_DIRS) {
      const drawn = playPip(still(180, facing));
      const id = drawn.at(-1)?.spriteId;
      const poses = CAST_SPRITES.find((sprite) => sprite.id === id)?.poses;
      const seen = [...new Set(drawn.map(({ frameIndex }) => frameIndex))];
      const gaze = seen.map((i) => poses?.[i]?.gazeX ?? 0);
      const lids = seen.map((i) => poses?.[i]?.lid ?? 1);
      expect(Math.max(...gaze), facing).toBeGreaterThan(0.3);
      expect(Math.min(...gaze), facing).toBeLessThan(-0.3);
      expect(Math.min(...lids), facing).toBe(0);
    }
  });

  it("swims, rides out tiny stops, then rests from the first idle frame", () => {
    const swim = Array.from({ length: 24 }, (_, i) => ({
      facing: "right" as const,
      x: 7 + (i + 1) * 0.08,
    }));
    const drawn = playPip([...swim, ...still(5, "right")]);
    expect(
      new Set(drawn.slice(0, 24).map(({ frameIndex }) => frameIndex)).size,
    ).toBe(8);
    expect(drawn[25]?.spriteId).toBe("pip_swim_h");
    expect(drawn.at(-1)).toMatchObject({
      spriteId: "pip_idle_h",
      frameIndex: 0,
    });
  });

  it("plays the whole push once, and again for a second push", () => {
    const push = [
      { facing: "down" as const, pushCooldownTicks: 8 },
      ...Array.from({ length: 7 }, (_, i) => ({ pushCooldownTicks: 7 - i })),
      ...Array.from({ length: 12 }, () => ({ pushCooldownTicks: 0 })),
    ];
    const drawn = playPip([...still(3, "down"), ...push, ...push]).slice(3);
    const frames = drawn
      .slice(0, 18)
      .map(({ spriteId, frameIndex }) => `${spriteId}:${String(frameIndex)}`);
    expect(new Set(frames).size).toBe(9);
    expect(frames[0]).toBe("pip_push_down:0");
    expect(drawn[19]?.spriteId).toBe("pip_idle");
    expect(drawn[20]).toMatchObject({
      spriteId: "pip_push_down",
      frameIndex: 0,
    });
  });

  it("faces the Bubble before pushing, and drops the push when Pip turns away", () => {
    const drawn = playPip([
      ...still(10, "up"),
      { facing: "right", pushCooldownTicks: 8 },
      ...Array.from({ length: 6 }, (_, i) => ({ pushCooldownTicks: 7 - i })),
      ...still(6, "down"),
    ]);
    expect(drawn[10]?.spriteId).toBe("pip_turn_up_h");
    expect(drawn[14]?.spriteId).toBe("pip_push_h");
    expect(drawn.at(-1)?.spriteId).toBe("pip_idle");
  });

  it("snaps and stays still with reduced motion", () => {
    const drawn = playPip([...still(5, "down"), ...still(90, "left")], true);
    expect(drawn[5]?.spriteId).toBe("pip_idle_h");
    expect(new Set(drawn.map(({ frameIndex }) => frameIndex))).toEqual(
      new Set([0]),
    );
  });

  it("forgets the push when Pip dies", () => {
    const drawn = playPip([
      { pushCooldownTicks: 8 },
      { alive: false },
      { alive: true, pushCooldownTicks: 0 },
    ]);
    expect(drawn.map(({ spriteId }) => spriteId)).toEqual([
      "pip_push_up",
      "pip_dying",
      "pip_idle_up",
    ]);
  });
});

describe("Drift Urchins in motion", () => {
  it("turn through in-between angles and do not move in step", () => {
    const states = (["right", "up"] as const).flatMap((dir, block) =>
      Array.from({ length: 10 }, (_, i): RunState => {
        const urchin = {
          archetype: "urchin" as const,
          state: "active" as const,
          x: 2,
          y: 2,
          dir,
          stateTicks: 0,
          cooldownTicks: 0,
        };
        return {
          ...BASE,
          phase: "playing",
          tick: block * 10 + i,
          arena: {
            ...BASE.arena,
            enemies: [
              { ...urchin, entityId: 1 },
              { ...urchin, entityId: 2 },
            ],
          },
        };
      }),
    );
    let vfx: RetroVfxState = INITIAL_RETRO_VFX_STATE;
    const drawn = states.map((currState, i) => {
      const frame: RenderFrame = {
        prevState: states[Math.max(0, i - 1)] ?? currState,
        currState,
        alpha: 1,
        events: [],
      };
      vfx = advanceVfxState(vfx, frame, DEFAULT_RENDERER_OPTIONS);
      return planRetroScene(frame, vfx, DEFAULT_RENDERER_OPTIONS, bakedCount)
        .enemies;
    });
    expect([...new Set(drawn.map(([first]) => first?.spriteId))]).toEqual([
      "urchin_move_h",
      "urchin_turn_up_h",
      "urchin_move_up",
    ]);
    expect(drawn[0]?.[0]?.frameIndex).not.toBe(drawn[0]?.[1]?.frameIndex);
  });
});
