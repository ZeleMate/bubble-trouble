import { describe, expect, it } from "vitest";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  planRetroScene,
  type PlannedEnemyDraw,
  type PlannedPipDraw,
} from "../../src/render/retro/animationPlanner.js";
import {
  INITIAL_RETRO_VFX_STATE,
  advanceVfxState,
  type RetroVfxState,
} from "../../src/render/retro/retroEffects.js";
import {
  ENEMY_STRIKE_TICKS,
  TURN_STEP_TICKS,
  advanceTurn,
  viewForDir,
  type TurnState,
} from "../../src/render/retro/castMotion.js";
import type { SpriteId } from "../../src/render/retro/spriteManifest.js";
import {
  createInitialRunState,
  type CardinalDir,
  type EnemyArchetype,
  type EnemyState,
  type PipState,
  type RunState,
} from "../../src/sim/index.js";
import { CARDINAL_DIRS } from "../../src/sim/grid.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";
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

/** Draws one Enemy through a list of per-tick changes. */
function playEnemy(
  archetype: EnemyArchetype,
  ticks: readonly Partial<EnemyState>[],
  reducedMotion = false,
): PlannedEnemyDraw[] {
  const options = { ...DEFAULT_RENDERER_OPTIONS, reducedMotion };
  let dir: CardinalDir = "right";
  let prevState: RunState = { ...BASE, phase: "playing" };
  let vfx: RetroVfxState = INITIAL_RETRO_VFX_STATE;
  return ticks.map((change) => {
    dir = change.dir ?? dir;
    const enemy: EnemyState = {
      entityId: 1,
      archetype,
      state: "active",
      x: 2,
      y: 2,
      stateTicks: 0,
      cooldownTicks: 0,
      ...change,
      dir,
    };
    const currState: RunState = {
      ...prevState,
      tick: prevState.tick + 1,
      arena: { ...BASE.arena, enemies: [enemy] },
    };
    const frame: RenderFrame = { prevState, currState, alpha: 1, events: [] };
    vfx = advanceVfxState(vfx, frame, options);
    prevState = currState;
    const [drawn] = planRetroScene(frame, vfx, options, bakedCount).enemies;
    if (drawn === undefined) {
      throw new Error("The Enemy was not drawn.");
    }
    return drawn;
  });
}

const walk = (ticks: number, dir: CardinalDir): Partial<EnemyState>[] =>
  Array.from({ length: ticks }, () => ({ dir }));
/** A warning that counts down, then the first tick after it. */
const warn = (
  ticks: number,
  telegraphKind: "push" | "spit",
): Partial<EnemyState>[] => [
  ...Array.from({ length: ticks }, (_, i) => ({
    telegraphKind,
    telegraphTicksRemaining: ticks - i,
  })),
  {},
];

const uniqueIds = (drawn: readonly PlannedEnemyDraw[]): string[] => [
  ...new Set(drawn.map(({ spriteId }) => spriteId)),
];

describe("Enemies in motion", () => {
  it.each([
    ["urchin", ["urchin_move_h", "urchin_turn_up_h", "urchin_move_up"]],
    ["crab", ["crab_move_h", "crab_turn_up_h", "crab_move_up"]],
    ["squid", ["squid_move_h", "squid_turn_up_h", "squid_move_up"]],
    ["jelly", ["jelly_move_h", "jelly_turn_up_h", "jelly_move_up"]],
  ] as const)("turn the %s through an in-between angle", (archetype, ids) => {
    const drawn = playEnemy(archetype, [
      ...walk(5, "right"),
      ...walk(10, "up"),
    ]);
    expect(uniqueIds(drawn)).toEqual(ids);
  });

  it.each([
    ["crab", "push", 18, "crab_telegraph_h"],
    ["squid", "push", 18, "squid_push_telegraph_h"],
    ["squid", "spit", 24, "squid_spit_telegraph_h"],
    ["jelly", "push", 10, "jelly_telegraph_h"],
  ] as const)(
    "winds the %s up for a %s, strikes once it acts and then moves on",
    (archetype, kind, ticks, id) => {
      const drawn = playEnemy(archetype, [
        ...walk(3, "right"),
        ...warn(ticks, kind),
        ...walk(12, "right"),
      ]).slice(3);
      const count = bakedCount(id);
      const strikeAt = drawn.findIndex(
        ({ frameIndex }) => frameIndex === Math.floor((count * 2) / 3),
      );
      expect(drawn[0]).toMatchObject({ spriteId: id, frameIndex: 0 });
      expect(drawn[0]?.telegraphDir).toBe("right");
      expect(strikeAt).toBe(ticks);
      expect(drawn[ticks]?.telegraphDir).toBeNull();
      expect(drawn[ticks + ENEMY_STRIKE_TICKS - 1]).toMatchObject({
        spriteId: id,
        frameIndex: count - 1,
      });
      expect(drawn.at(-1)?.spriteId).toBe(`${archetype}_move_h`);
    },
  );

  it("starts again for a second attack and stops when the Enemy turns away", () => {
    const attack = warn(10, "push");
    const drawn = playEnemy("jelly", [
      ...attack,
      ...attack,
      ...walk(6, "down"),
    ]);
    expect(drawn[11]).toMatchObject({
      spriteId: "jelly_telegraph_h",
      frameIndex: 0,
    });
    expect(drawn.at(-1)?.spriteId).toMatch(/^jelly_(move|turn)/);
  });

  it("breathes asleep in its egg, then hatches once", () => {
    const { incubationTicks } = BASE.rules;
    const egg = (ticks: number, from: number): Partial<EnemyState>[] =>
      Array.from({ length: ticks }, (_, i) => ({
        state: "incubating" as const,
        stateTicks: from - i,
      }));
    const asleep = playEnemy("jelly", egg(144, incubationTicks + 144));
    const sleeping = new Set(asleep.map(({ frameIndex }) => frameIndex));
    expect([...sleeping].sort()).toEqual([0, 1, 2, 3]);
    const hatching = playEnemy("jelly", egg(incubationTicks, incubationTicks));
    const frames = [...new Set(hatching.map(({ frameIndex }) => frameIndex))];
    expect(frames).toEqual(
      Array.from({ length: bakedCount("jelly_incubating") }, (_, i) => i),
    );
    const calm = playEnemy(
      "jelly",
      [...egg(1, incubationTicks + 1), ...egg(1, incubationTicks)],
      true,
    );
    expect(calm.map(({ frameIndex }) => frameIndex)).toEqual([0, 11]);
  });

  it("faces the direction of the attack", () => {
    const facing = (dir: CardinalDir): PlannedEnemyDraw | undefined =>
      playEnemy("crab", [
        { dir, telegraphKind: "push", telegraphTicksRemaining: 18 },
      ])[0];
    expect(facing("up")?.spriteId).toBe("crab_telegraph_up");
    expect(facing("down")?.spriteId).toBe("crab_telegraph");
    expect(facing("left")).toMatchObject({
      spriteId: "crab_telegraph_h",
      flipX: true,
    });
  });

  it("holds the first frame and turns at once with reduced motion", () => {
    const drawn = playEnemy(
      "squid",
      [...walk(3, "right"), ...walk(3, "up"), ...warn(6, "spit")],
      true,
    );
    expect(uniqueIds(drawn)).toEqual([
      "squid_move_h",
      "squid_move_up",
      "squid_spit_telegraph_up",
    ]);
    expect(drawn.every(({ frameIndex }) => frameIndex === 0)).toBe(true);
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
