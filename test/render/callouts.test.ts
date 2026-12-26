import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  INITIAL_AUDIO_PLANNER_STATE,
  planAudioStep,
} from "../../src/audio/cuePlanner.js";
import { DEFAULT_AUDIO_SETTINGS } from "../../src/audio/audioSink.js";
import { planModernCueRecipe } from "../../src/audio/modernAudioPlanner.js";
import { deserializeReplay } from "../../src/controllers/index.js";
import { decodeIntentRuns } from "../../src/controllers/replay/artifact.js";
import { CalloutWatcher, type Callout } from "../../src/render/callouts.js";
import { planPipCastPose } from "../../src/render/modern/castPosePlanner.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
  planModernScene,
} from "../../src/render/modern/vfxPlanner3d.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  INITIAL_RETRO_VFX_STATE,
  advanceVfxState,
} from "../../src/render/retro/retroEffects.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  createInitialRunState,
  stepSimulation,
  type EnemyState,
  type RunState,
  type SlidingBubble,
} from "../../src/sim/index.js";
import { PLAYING_SYNC } from "../support/audio.js";
import type { InkTrapState } from "../../src/sim/types.js";

const DT = 1 / 60;

/** An empty Arena in play, with Pip at (5, 5) and one Squid far away. */
function openWater(
  patch: Partial<RunState["arena"]> = {},
  pip: Partial<RunState["arena"]["pip"]> = {},
): RunState {
  const base = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
    mode: "classic",
    seed: 3,
  });
  const squid: EnemyState = {
    entityId: 77,
    archetype: "squid",
    state: "active",
    x: 14,
    y: 9,
    dir: "up",
    stateTicks: 0,
    cooldownTicks: 1000,
  };
  return {
    ...base,
    phase: "playing",
    phaseTicksRemaining: 0,
    arena: {
      ...base.arena,
      walls: base.arena.walls.map((row) => row.map(() => false)),
      bubbles: {
        resting: base.arena.bubbles.resting.map((row) => row.map(() => null)),
        sliding: [],
      },
      enemies: [squid],
      ...patch,
      pip: { ...base.arena.pip, x: 5, y: 5, invulnTicks: 0, ...pip },
    },
  };
}

function sliding(patch: Partial<SlidingBubble> = {}): SlidingBubble {
  return {
    entityId: 500,
    kind: "clear",
    x: 1,
    y: 5,
    dir: "right",
    remainingBounces: 0,
    launchGraceTicks: 0,
    startMultiplier: 1,
    slideKills: 0,
    currentDeflections: 0,
    ...patch,
  };
}

const withSliding = (state: RunState, ...bubbles: SlidingBubble[]) => ({
  ...state,
  arena: {
    ...state.arena,
    bubbles: { ...state.arena.bubbles, sliding: bubbles },
  },
});

/** Play on with Pip moving up from the given Tick, and collect the callouts. */
function dodge(start: RunState, moveAt: number, ticks = 60): Callout[] {
  const watcher = new CalloutWatcher();
  const callouts: Callout[] = [];
  let state = start;
  for (let i = 0; i < ticks; i += 1) {
    const step = stepSimulation(state, {
      move: i >= moveAt && i < moveAt + 12 ? "up" : null,
      push: false,
    });
    callouts.push(...watcher.observe(state, step.state, step.events));
    state = step.state;
  }
  return callouts;
}

describe("a close call", () => {
  it("is a Bubble that Pip gets away from at the last moment", () => {
    const callouts = dodge(withSliding(openWater(), sliding()), 2);
    expect(callouts).toHaveLength(1);
    expect(callouts[0]?.kind).toBe("close_call");
  });

  it("is nothing when Pip was gone in time, is hit, or was never in the way", () => {
    const far = withSliding(openWater({}, { x: 13 }), sliding());
    expect(dodge(far, 0, 90)).toEqual([]);
    expect(dodge(withSliding(openWater(), sliding()), 1000)).toEqual([]);
    expect(dodge(withSliding(openWater(), sliding({ y: 4 })), 1000)).toEqual(
      [],
    );
  });

  it("is nothing when something stood between them, or Pip can't be hurt", () => {
    const blocked = openWater();
    const resting = blocked.arena.bubbles.resting.map((row, y) =>
      row.map((cell, x) =>
        x === 4 && y === 5
          ? { entityId: 600, kind: "clear" as const, x, y }
          : cell,
      ),
    );
    const guarded = {
      ...blocked,
      arena: { ...blocked.arena, bubbles: { resting, sliding: [sliding()] } },
    };
    expect(dodge(guarded, 2)).toEqual([]);
    const safe = withSliding(openWater({}, { invulnTicks: 500 }), sliding());
    expect(dodge(safe, 2)).toEqual([]);
  });

  it("is nothing when a Current turns the Bubble away in front of Pip", () => {
    const watcher = new CalloutWatcher();
    const at = (tick: number, patch: Partial<SlidingBubble>) => ({
      ...withSliding(openWater(), sliding(patch)),
      tick,
    });
    const coming = at(11, { x: 4 });
    expect(watcher.observe(at(10, { x: 3.8 }), coming, [])).toEqual([]);
    const turned = at(12, { x: 4, y: 4.8, dir: "up" });
    expect(watcher.observe(coming, turned, [])).toEqual([]);
  });

  it("counts for ink too, unless Pip is invisible", () => {
    const trap: InkTrapState = {
      entityId: 501,
      x: 3,
      y: 5,
      dir: "right",
      hasBounced: false,
      ownerId: 77,
    };
    expect(
      dodge(openWater({ inkTraps: [trap] }), 1).map((c) => c.kind),
    ).toEqual(["close_call"]);
    expect(
      dodge(openWater({ inkTraps: [trap] }, { invisTicks: 500 }), 1),
    ).toEqual([]);
  });

  it("gets one callout, also when two Bubbles come one after the other", () => {
    const two = withSliding(
      openWater(),
      sliding(),
      sliding({ entityId: 502, x: 0 }),
    );
    expect(dodge(two, 2)).toHaveLength(1);
  });

  it("forgets a threat from before a jump to another Run", () => {
    const watcher = new CalloutWatcher();
    const threat = withSliding(openWater(), sliding({ x: 3 }));
    watcher.observe(threat, { ...threat, tick: threat.tick + 1 }, []);
    const passed = withSliding(openWater({}, { y: 4 }), sliding({ x: 6 }));
    const later = { ...passed, tick: threat.tick + 9 };
    expect(
      watcher.observe(later, { ...later, tick: later.tick + 1 }, []),
    ).toEqual([]);
  });
});

describe("friendly fire", () => {
  const caught = (ownerId: number): Callout[] => {
    const victim: EnemyState = {
      entityId: 77,
      archetype: "squid",
      state: "active",
      x: 10,
      y: 2,
      dir: "left",
      stateTicks: 0,
      cooldownTicks: 1000,
    };
    const before = openWater({
      enemies: [victim],
      inkTraps: [
        {
          entityId: 501,
          x: 9.3,
          y: 2,
          dir: "right",
          hasBounced: true,
          ownerId,
        },
      ],
    });
    const after = {
      ...before,
      tick: before.tick + 1,
      arena: { ...before.arena, inkTraps: [] },
    };
    return [
      ...new CalloutWatcher().observe(before, after, [
        {
          type: "enemyTrapped",
          tick: 1,
          entityId: 77,
          archetype: "squid",
          x: 10,
          y: 2,
          source: "ink_trap",
        },
      ]),
    ];
  };

  it("tells an own goal from a hit on somebody else", () => {
    expect(caught(77)).toEqual([
      { kind: "friendly_fire", x: 10, y: 2, entityId: 77, ownGoal: true },
    ]);
    expect(caught(78)).toMatchObject([{ ownGoal: false }]);
  });

  it("blames the Ink Trap that hit, not another that ended close by", () => {
    const [victim] = openWater().arena.enemies;
    if (victim === undefined) {
      throw new Error("Expected an Enemy");
    }
    const { x, y, entityId } = victim;
    const ink = { y, dir: "right", hasBounced: true } as const;
    const before = openWater({
      inkTraps: [
        { ...ink, entityId: 501, x: x - 0.6, hasBounced: false, ownerId: 77 },
        { ...ink, entityId: 502, x: x - 0.7, ownerId: 78 },
      ],
    });
    const after = { ...openWater(), tick: before.tick + 1 };
    const callouts = new CalloutWatcher().observe(before, after, [
      {
        type: "enemyTrapped",
        tick: 1,
        entityId,
        archetype: "squid",
        x,
        y,
        source: "ink_trap",
      },
    ]);
    expect(callouts).toMatchObject([{ ownGoal: false }]);
  });

  it("finds the own goal in a recorded Run, and little else", () => {
    const parsed = deserializeReplay(
      readFileSync(
        "test/fixtures/replays/06-classic-08-ink-squid-trap.replay.json",
        "utf8",
      ),
    );
    if (!parsed.ok) {
      throw new Error("Expected a valid Replay");
    }
    const { replay } = parsed;
    const watcher = new CalloutWatcher();
    const callouts: Callout[] = [];
    let state = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
      mode: "classic",
      seed: replay.seed,
      startLevelIndex: CLASSIC_CAMPAIGN_LEVELS.findIndex(
        (level) => level.id === replay.levelId,
      ),
    });
    for (const intent of decodeIntentRuns(replay.inputs)) {
      const step = stepSimulation(state, intent);
      callouts.push(...watcher.observe(state, step.state, step.events));
      state = step.state;
    }
    expect(callouts).toMatchObject([{ kind: "friendly_fire", ownGoal: true }]);
  });
});

describe("the reaction to a callout", () => {
  const closeCall: Callout = { kind: "close_call", x: 5, y: 5 };
  const ownGoal: Callout = {
    kind: "friendly_fire",
    x: 14,
    y: 9,
    entityId: 77,
    ownGoal: true,
  };
  const water = openWater();
  const trapped = openWater({
    enemies: water.arena.enemies.map((enemy) => ({
      ...enemy,
      state: "trapped" as const,
      stateTicks: 300,
    })),
  });
  const frame = (
    state: RunState,
    callouts: readonly Callout[],
    simSpeedMultiplier = 1,
  ): RenderFrame => ({
    prevState: state,
    currState: state,
    alpha: 1,
    events: [],
    callouts,
    simSpeedMultiplier,
  });
  const modern = (state: RunState, callout: Callout, calm = false) => {
    const first = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      frame(state, []),
      DT,
      calm,
    );
    return advanceModernVfxState(first, frame(state, [callout]), DT, calm);
  };
  const scene = (state: RunState, vfx: typeof INITIAL_MODERN_VFX_STATE) =>
    planModernScene(frame(state, []), vfx, DEFAULT_RENDERER_OPTIONS);

  it("labels it in Modern", () => {
    const label = (callout: Callout) =>
      modern(trapped, callout).scorePopups.map((popup) => popup.label);
    expect(label(closeCall)).toEqual(["CLOSE CALL!"]);
    expect(label(ownGoal)).toEqual(["OWN GOAL!"]);
    expect(label({ ...ownGoal, ownGoal: false })).toEqual(["FRIENDLY FIRE!"]);
  });

  it("makes Pip gasp and jump for a moment", () => {
    let vfx = modern(water, closeCall);
    const { pip } = scene(water, vfx);
    expect(pip.gasp).toBe(1);
    const pose = planPipCastPose(pip, 1, false);
    expect(pose).toMatchObject({ lid: 1, mouth: 1, puff: 1 });
    vfx = advanceModernVfxState(vfx, frame(water, []), 0.1, false);
    expect(scene(water, vfx).pip.y).toBeGreaterThan(pip.y + 0.15);
    for (let i = 0; i < 40; i += 1) {
      vfx = advanceModernVfxState(vfx, frame(water, []), DT, false);
    }
    expect(scene(water, vfx).pip.gasp).toBe(0);
  });

  it("lets stars circle over the victim until it is free", () => {
    const stars = (state: RunState, vfx: typeof INITIAL_MODERN_VFX_STATE) =>
      scene(state, vfx).particles.filter((p) => p.shape === "star").length;
    const hit = modern(trapped, ownGoal);
    expect(stars(trapped, hit)).toBe(4);
    const free = advanceModernVfxState(hit, frame(water, []), DT, false);
    expect(stars(water, free)).toBe(0);
  });

  it("stays away under reduced motion and in fast-forward", () => {
    const calm = modern(water, closeCall, true);
    expect(calm.scorePopups).toEqual([]);
    expect(calm.gaspSec).toBeNull();
    for (const calm of [true, false]) {
      const retro = advanceVfxState(
        INITIAL_RETRO_VFX_STATE,
        frame(water, [closeCall], calm ? 1 : 4),
        { reducedMotion: calm },
      );
      expect(retro.stars).toEqual([]);
      expect(retro.cheer).toBeNull();
    }
  });

  it("makes Pip hop in Retro, with stars and no label", () => {
    const retro = advanceVfxState(
      INITIAL_RETRO_VFX_STATE,
      frame(water, [closeCall]),
    );
    expect(retro.cheer).toMatchObject({ ageFrames: 0, spins: 0 });
    expect(retro.stars).toHaveLength(3);
    expect(retro.scorePopups).toEqual([]);
    const other = advanceVfxState(
      INITIAL_RETRO_VFX_STATE,
      frame(trapped, [ownGoal]),
    );
    expect(other.cheer).toBeNull();
    expect(other.stars).toHaveLength(5);
  });

  it("doesn't cut a longer celebration short in Retro", () => {
    const crushed = {
      type: "enemyCrushed",
      tick: 1,
      entityId: 9,
      archetype: "crab",
      x: 6,
      y: 5,
      points: 400,
      comboCount: 4,
      bounces: 0,
      multiplier: 3,
    } as const;
    const both = advanceVfxState(INITIAL_RETRO_VFX_STATE, {
      ...frame(water, [closeCall]),
      events: [crushed],
    });
    expect(both.cheer?.spins).toBe(2);
    const later = advanceVfxState(both, frame(water, [closeCall]));
    expect(later.cheer?.spins).toBe(2);
  });

  it("has a sound of its own, lower for an own goal", () => {
    const cues = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      { ...PLAYING_SYNC, callouts: [closeCall, ownGoal] },
      [],
      1000,
      { ...DEFAULT_AUDIO_SETTINGS, profile: "modern" },
    ).cues;
    expect(cues.map((cue) => [cue.kind, cue.variant])).toEqual([
      ["close_call", ""],
      ["friendly_fire", "own_goal"],
    ]);
    const [, goal] = cues;
    if (goal === undefined) {
      throw new Error("Expected two cues");
    }
    expect(goal.pan).toBeGreaterThan(0);
    const pitch = (variant: string) =>
      planModernCueRecipe({ ...goal, variant }).tones[0]?.startHz ?? NaN;
    expect(pitch("own_goal")).toBeLessThan(pitch(""));
  });
});
