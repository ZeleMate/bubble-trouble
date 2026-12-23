import { Group } from "three";
import { describe, expect, it } from "vitest";
import {
  BOSS_FALL_SEC,
  BOSS_REEL_SEC,
  LOOSE_PLATE_SEC,
  planKrakenFall,
  planKrakenHeat,
  planLoosePlate,
  planShieldScale,
  shieldSplinters,
} from "../../src/render/modern/bossDrama.js";
import { burstParticleAt } from "../../src/render/modern/burstPlanner.js";
import { planKrakenCastPose } from "../../src/render/modern/castPosePlanner.js";
import { rigArmorPlates } from "../../src/render/modern/stage/krakenModel.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
  planModernScene,
  type ModernVfxState,
  type PlannedBoss3d,
} from "../../src/render/modern/vfxPlanner3d.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  DEFAULT_RULES_CONFIG,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type BossState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";

const STEP = 1 / 60;
const seconds = (count: number): number[] =>
  Array.from({ length: count * 60 }, (_, i) => (i + 1) * STEP);

const base = createInitialRunState(SHOWCASE_LEVELS, {
  mode: "showcase",
  seed: 1,
  startLevelIndex: 2,
});

function bossAt(tick: number, change: Partial<BossState>): RunState {
  const { boss } = base.arena;
  if (boss === undefined) {
    throw new Error("Expected a boss on showcase-03");
  }
  return {
    ...base,
    tick,
    phase: "playing",
    arena: { ...base.arena, boss: { ...boss, ...change } },
  };
}

const frameOf = (
  prevState: RunState,
  currState: RunState,
  events: readonly SimEvent[] = [],
): RenderFrame => ({ prevState, currState, alpha: 1, events });

const advance = (
  vfx: ModernVfxState,
  frame: RenderFrame,
  reducedMotion = false,
): ModernVfxState => advanceModernVfxState(vfx, frame, STEP, reducedMotion);

const bossIn = (
  vfx: ModernVfxState,
  state: RunState,
  reducedMotion = false,
): PlannedBoss3d | null =>
  planModernScene(
    frameOf(state, state),
    vfx,
    { ...DEFAULT_RENDERER_OPTIONS, reducedMotion },
    false,
  ).boss;

const hit = (tick: number, hpRemaining: number): SimEvent => ({
  type: "bossDamaged",
  tick,
  hpRemaining,
  source: "ricochet_bubble",
  x: 7,
  y: 5,
});
const labels = (vfx: ModernVfxState): (string | undefined)[] =>
  vfx.scorePopups.map((popup) => popup.label);

/** The frame of the last hit, and the state after it. */
function defeat(reducedMotion = false): {
  vfx: ModernVfxState;
  dead: RunState;
} {
  const alive = bossAt(10, { hp: 1, phase: 3 });
  const dead = bossAt(11, { hp: 0, phase: 3 });
  let vfx = advance(INITIAL_MODERN_VFX_STATE, frameOf(alive, alive));
  vfx = advance(
    vfx,
    frameOf(alive, dead, [
      hit(11, 0),
      { type: "bossDefeated", tick: 11, score: 50000 },
    ]),
    reducedMotion,
  );
  return { vfx, dead };
}

describe("Kraken veins", () => {
  it("burn brighter in every phase, and brightest right after a hit", () => {
    const calm = ([1, 2, 3] as const).map((p) => planKrakenHeat(p, 0, false));
    expect(calm).toEqual([...calm].sort((a, b) => a - b));
    expect(new Set(calm).size).toBe(3);
    const loudest = Math.max(
      ...seconds(4).map((t) => planKrakenHeat(3, t, false)),
    );
    expect(planKrakenHeat(1, 0.4, true)).toBeGreaterThan(loudest);
  });

  it("beat faster in every phase, and not at all without a clock", () => {
    const beats = ([1, 2, 3] as const).map((phase) => {
      const mean = 1.1 * planKrakenHeat(phase, 0, false);
      const heat = seconds(10).map((t) => planKrakenHeat(phase, t, false));
      return heat.filter((h, i) => h > mean && (heat[i - 1] ?? h) <= mean)
        .length;
    });
    expect(beats[1]).toBeGreaterThan(beats[0] ?? NaN);
    expect(beats[2]).toBeGreaterThan(beats[1] ?? NaN);
  });
});

describe("Kraken shield", () => {
  it("shoots up past its size, settles, and trembles before it breaks", () => {
    const sizes = Array.from({ length: 60 }, (_, i) =>
      planShieldScale(60 - i, 60, 0),
    );
    expect(sizes[0]).toBeLessThan(0.6);
    expect(Math.max(...sizes.slice(0, 14))).toBeGreaterThan(1.05);
    expect(sizes.slice(16, 43).every((s) => Math.abs(s - 1) < 0.001)).toBe(
      true,
    );
    const last = sizes.slice(48);
    expect(Math.max(...last) - Math.min(...last)).toBeGreaterThan(0.03);
  });

  it("bursts outwards from the dome", () => {
    const splinters = shieldSplinters(34, 7);
    expect(shieldSplinters(34, 7)).toEqual(splinters);
    for (const seed of splinters) {
      const start = burstParticleAt(seed, 0, 1);
      const later = burstParticleAt(seed, 0.2, 1);
      const away = (at: typeof start): number =>
        Math.hypot(at?.dx ?? NaN, at?.dy ?? NaN, at?.dz ?? NaN);
      expect(away(start)).toBeGreaterThan(1);
      expect(away(later)).toBeGreaterThan(away(start));
    }
  });

  it("breaks once, when it runs out", () => {
    const up = bossAt(10, { hp: 2, phase: 2, shieldTicks: 1 });
    const down = bossAt(11, { hp: 2, phase: 2, shieldTicks: 0 });
    const before = advance(INITIAL_MODERN_VFX_STATE, frameOf(up, up));
    expect(before.bursts).toHaveLength(0);
    const broken = advance(before, frameOf(up, down));
    expect(broken.bursts).toHaveLength(1);
    // A fast screen shows the same two Ticks again, a slow one never sees the last of it.
    expect(advance(broken, frameOf(up, down)).bursts).toHaveLength(1);
    expect(advance(before, frameOf(down, down)).bursts).toHaveLength(1);
    expect(advance(before, frameOf(up, down), true).bursts).toHaveLength(0);
  });

  it("stands still at full size with reduced motion", () => {
    const state = bossAt(10, { hp: 2, phase: 2, shieldTicks: 60 });
    const vfx = advance(INITIAL_MODERN_VFX_STATE, frameOf(state, state), true);
    expect(bossIn(vfx, state, true)?.shieldScale).toBe(1);
    const moving = advance(INITIAL_MODERN_VFX_STATE, frameOf(state, state));
    expect(bossIn(moving, state)?.shieldScale).toBeLessThan(0.6);
  });
});

describe("Kraken armour", () => {
  it("throws the broken plate away from the head, until it is gone", () => {
    const start = planLoosePlate(0);
    expect(start).toEqual({ out: 0, up: 0, turn: 0, scale: 1 });
    const later = planLoosePlate(0.4);
    expect(later?.out).toBeGreaterThan(0.8);
    expect(later?.up).toBeGreaterThan(0.3);
    expect(planLoosePlate(LOOSE_PLATE_SEC - 0.01)?.scale).toBeLessThan(0.05);
    expect(planLoosePlate(LOOSE_PLATE_SEC)).toBeNull();
  });

  it("keeps the number, size and side of the plates of a custom model", () => {
    const root = new Group();
    const third = new Group();
    third.name = "armor_plate_3";
    third.scale.setScalar(0.01);
    const second = new Group();
    second.name = "armor_plate_2";
    second.position.set(0.3, 0.5, 0.4);
    root.add(third, second);
    const plates = rigArmorPlates(root);
    expect(plates.map((plate) => plate.index)).toEqual([1, 2]);
    expect(plates[0]?.outward.toArray()).toEqual([0.6, 0, 0.8]);
    expect(plates[1]?.outward.toArray()).toEqual([-1, 0, 0]);
    expect(plates[1]?.homeScale.x).toBe(0.01);
  });

  it("breaks off the plate that the hit has cost", () => {
    const state = bossAt(10, { hp: 2, phase: 2, shieldTicks: 60 });
    const frame = frameOf(state, state, [hit(10, 2)]);
    let vfx = advance(INITIAL_MODERN_VFX_STATE, frame);
    expect(vfx.loosePlate).toEqual({ index: 2, ageSec: 0 });
    expect(labels(vfx)).toEqual(["ARMOR SHATTER!"]);
    for (let sec = 0; sec <= LOOSE_PLATE_SEC; sec += STEP) {
      vfx = advance(vfx, frameOf(state, state));
    }
    expect(vfx.loosePlate).toBeNull();
    expect(
      advance(INITIAL_MODERN_VFX_STATE, frame, true).loosePlate,
    ).toBeNull();
  });
});

describe("Kraken defeat", () => {
  it("reels, and then sinks out of sight before the next Level", () => {
    expect(planKrakenFall(0)).toEqual({ x: 0, y: -0, tilt: 0, presence: 1 });
    const reeling = planKrakenFall(BOSS_REEL_SEC - 0.02);
    expect(reeling.y).toBeCloseTo(0);
    expect(reeling.x).not.toBe(0);
    const heights = seconds(2).map((t) => planKrakenFall(t).y);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    const gone = planKrakenFall(BOSS_FALL_SEC);
    expect(gone.y).toBeLessThan(-2.5);
    expect(gone.presence).toBe(0);
    expect(BOSS_FALL_SEC).toBeLessThan(
      DEFAULT_RULES_CONFIG.levelClearTicks / 60,
    );
  });

  it("stays on stage while it goes down, and breaks apart once", () => {
    const { vfx: start, dead } = defeat();
    let vfx = start;
    // Only the big news, not the broken armour on top of it.
    expect(labels(vfx)).toEqual(["KRAKEN VANQUISHED!"]);
    const first = bossIn(vfx, dead);
    expect(first?.fallSec).toBe(0);
    expect(first?.presence).toBe(1);
    let breaks = 0;
    let shownSec = 0;
    for (const sec of seconds(2)) {
      const next = advance(vfx, frameOf(dead, dead));
      breaks += next.bursts.filter((b) => b.ageSec === 0).length;
      vfx = next;
      if (bossIn(vfx, dead) !== null) {
        shownSec = sec;
      }
    }
    expect(breaks).toBe(2);
    expect(shownSec).toBeCloseTo(BOSS_FALL_SEC, 1);
  });

  it("is gone at once with reduced motion", () => {
    const { vfx, dead } = defeat(true);
    expect(bossIn(vfx, dead, true)).toBeNull();
  });

  it("throws up its arms and then lets go", () => {
    const { vfx, dead } = defeat();
    const boss = bossIn(vfx, dead);
    if (boss === null) {
      throw new Error("Expected the Kraken to reel");
    }
    const reeling = planKrakenCastPose(boss, false, false);
    const sinking = planKrakenCastPose({ ...boss, presence: 0 }, false, false);
    expect(reeling).toMatchObject({ raise: 1, mouth: 1, lid: 1 });
    expect(sinking.lid).toBeLessThan(0.3);
  });
});
