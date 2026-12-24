import { describe, expect, it } from "vitest";
import {
  AIR_PER_TILE,
  BLAST_AIR_SEC,
  BLAST_VAPOUR_SEC,
  planTileAir,
  planTilePuffs,
} from "../../src/render/modern/blastPuffs.js";
import {
  burstParticleAt,
  scatterBurst,
} from "../../src/render/modern/burstPlanner.js";
import { arenaTileToWorld } from "../../src/render/modern/cameraPlanner.js";
import {
  createImpactStarTexture,
  createScorchTexture,
  createShardGeometry,
  createShockRingTexture,
  createStarGeometry,
} from "../../src/render/modern/impactArt.js";
import {
  KNOCKOUT_SEC,
  advanceKnockouts,
  planKnockout,
} from "../../src/render/modern/knockouts.js";
import {
  MAX_REEF_PULSES,
  PARTY_BEAT_SEC,
  advanceReefPulses,
  partyPulse,
  planReefPulses,
  pulseHop,
} from "../../src/render/modern/reefPulse.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
  planModernScene,
  type ModernScenePlan,
  type ModernVfxState,
} from "../../src/render/modern/vfxPlanner3d.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  SHOWCASE_LEVELS,
  createInitialRunState,
  type EnemyState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

const FRAME_SEC = 1 / 60;

function crush(comboCount = 1, x = 5, y = 5): SimEvent {
  return {
    type: "enemyCrushed",
    tick: 40,
    entityId: 900 + comboCount,
    archetype: "crab",
    x,
    y,
    points: 100 * comboCount,
    comboCount,
    bounces: 0,
    multiplier: 1,
  };
}

function playing(): RunState {
  const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
    mode: "classic",
    seed: 3,
  });
  return { ...state, phase: "playing" };
}

/** Show `events` on the first frame, then let time pass. */
function show(
  state: RunState,
  events: readonly SimEvent[],
  frames: number,
  reducedMotion = false,
): { readonly vfx: ModernVfxState; readonly plan: ModernScenePlan } {
  let vfx = INITIAL_MODERN_VFX_STATE;
  let frame: RenderFrame = {
    prevState: state,
    currState: state,
    alpha: 1,
    events,
  };
  for (let i = 0; i < frames; i += 1) {
    vfx = advanceModernVfxState(vfx, frame, FRAME_SEC, reducedMotion);
    frame = { ...frame, events: [] };
  }
  const options = { ...DEFAULT_RENDERER_OPTIONS, reducedMotion };
  return { vfx, plan: planModernScene(frame, vfx, options) };
}

describe("bursts", () => {
  const spec = {
    shape: "star",
    count: 12,
    speed: 3,
    colors: ["#ff0000", "#00ff00"],
    scale: 0.4,
    seed: 5,
  } as const;

  it("throws particles to all sides, differently for every seed", () => {
    const seeds = scatterBurst(spec);
    expect(seeds).toHaveLength(12);
    expect(scatterBurst(spec)).toEqual(seeds);
    expect(scatterBurst({ ...spec, seed: 6 })).not.toEqual(seeds);
    const quadrants = new Set(
      seeds.map((s) => `${String(s.vx > 0)}${String(s.vz > 0)}`),
    );
    expect(quadrants.size).toBe(4);
    expect(new Set(seeds.map((s) => s.color)).size).toBe(2);
  });

  it("slows particles down in the water, and ends them one after another", () => {
    const seeds = scatterBurst(spec);
    const travelled = (from: number, to: number): number => {
      const [seed] = seeds;
      if (seed === undefined) throw new Error("Expected a particle");
      const a = burstParticleAt(seed, from, 1);
      const b = burstParticleAt(seed, to, 1);
      return Math.hypot(
        (b?.dx ?? 0) - (a?.dx ?? 0),
        (b?.dz ?? 0) - (a?.dz ?? 0),
      );
    };
    expect(travelled(0, 0.1)).toBeGreaterThan(travelled(0.4, 0.5) * 2);
    const alive = (t: number): number =>
      seeds.filter((seed) => burstParticleAt(seed, t, 1) !== null).length;
    expect(alive(0.1)).toBe(12);
    expect(alive(0.8)).toBeGreaterThan(0);
    expect(alive(0.8)).toBeLessThan(12);
    expect(alive(1)).toBe(0);
  });

  it("lets air rise and toys sink", () => {
    const drop = (shape: "bead" | "star"): number => {
      const [seed] = scatterBurst({ ...spec, shape });
      if (seed === undefined) throw new Error("Expected a particle");
      const still = { ...seed, vx: 0, vy: 0, vz: 0, life: 1 };
      return burstParticleAt(still, 0.6, 1)?.dy ?? 0;
    };
    expect(drop("bead")).toBeGreaterThan(0.2);
    expect(drop("star")).toBeLessThan(-0.2);
  });
});

describe("blasts", () => {
  const LETHAL = 0.2;

  it("covers the tile with fire for as long as it kills, then cools to vapour", () => {
    const start = planTilePuffs(2, 1, 0, LETHAL * 0.6, LETHAL);
    const end = planTilePuffs(2, 1, 0, LETHAL, LETHAL);
    for (const puffs of [start, end]) {
      expect(puffs.every((p) => p.erosion === 0)).toBe(true);
      expect(Math.max(...puffs.map((p) => p.scale))).toBeGreaterThan(0.5);
    }
    const vapour = planTilePuffs(
      2,
      1,
      0,
      LETHAL + BLAST_VAPOUR_SEC / 2,
      LETHAL,
    );
    // Fire kills, so nothing that is left may look like it.
    expect(vapour.every((p) => p.heat === 0)).toBe(true);
    expect(vapour[0]?.erosion).toBeGreaterThan(0.3);
    expect(vapour[0]?.y).toBeGreaterThan(end[0]?.y ?? 9);
    expect(planTilePuffs(2, 1, 0, LETHAL + BLAST_VAPOUR_SEC, LETHAL)).toEqual(
      [],
    );
  });

  it("is hottest in the middle", () => {
    const heat = (distance: number): number =>
      planTilePuffs(0, 0, distance, 0.1, LETHAL)[0]?.heat ?? 0;
    expect(heat(0)).toBeGreaterThan(heat(2));
  });

  it("starts with a flash that runs outwards, unless motion is reduced", () => {
    const heat = (distance: number, ageSec: number, flash?: boolean): number =>
      planTilePuffs(0, 0, distance, ageSec, LETHAL, flash)[0]?.heat ?? 0;
    expect(heat(0, 0.012)).toBeGreaterThan(1.6);
    expect(heat(0, 0.1)).toBeLessThan(1);
    expect(heat(3, 0.055)).toBeGreaterThan(heat(3, 0.001));
    expect(heat(0, 0.012, false)).toBeLessThanOrEqual(1);
  });

  it("lets air rise once the tile is safe, until all of it is gone", () => {
    expect(planTileAir(2, 1, LETHAL - 0.01, LETHAL)).toEqual([]);
    const early = planTileAir(2, 1, LETHAL + 0.31, LETHAL);
    const late = planTileAir(2, 1, LETHAL + 0.6, LETHAL);
    expect(early).toHaveLength(AIR_PER_TILE);
    expect(Math.min(...late.map((b) => b.y))).toBeGreaterThan(
      Math.min(...early.map((b) => b.y)),
    );
    for (const bubble of [...early, ...late]) {
      expect(bubble.scale).toBeGreaterThan(0);
      expect(bubble.scale).toBeLessThan(0.35);
      expect(Math.hypot(bubble.x - 2, bubble.z - 1)).toBeLessThan(0.8);
    }
    for (let tile = 0; tile < 40; tile += 1) {
      expect(planTileAir(tile, 3, LETHAL + BLAST_AIR_SEC, LETHAL)).toEqual([]);
    }
  });

  it("shows the same bubbles for as long as they live on a lighter preset", () => {
    const all = planTileAir(2, 1, LETHAL + 0.31, LETHAL);
    const half = planTileAir(2, 1, LETHAL + 0.31, LETHAL, 2);
    expect(half).toEqual(all.filter((_, i) => i % 2 === 0));
    for (let ageSec = LETHAL; ageSec < LETHAL + BLAST_AIR_SEC; ageSec += 0.05) {
      const every = planTileAir(2, 1, ageSec, LETHAL);
      const some = planTileAir(2, 1, ageSec, LETHAL, 2);
      expect(every).toEqual(expect.arrayContaining(some));
      expect(some.length).toBeLessThanOrEqual(3);
    }
  });

  it("lets a tile bubble once, and never while it burns", () => {
    const blast: SimEvent = {
      type: "dynamiteDetonated",
      tick: 40,
      entityId: 7,
      kind: "dynamite_std",
      x: 5,
      y: 5,
      blastTiles: [{ x: 5, y: 5 }],
    };
    const base = playing();
    const beads = (state: RunState, events: readonly SimEvent[]): number =>
      show(state, events, 36).plan.particles.filter(
        (p) => p.shape === undefined,
      ).length;
    const once = beads(base, [blast]);
    expect(once).toBeGreaterThan(0);
    expect(beads(base, [blast, { ...blast, entityId: 8 }])).toBe(once);
    const again: RunState = {
      ...base,
      arena: {
        ...base.arena,
        explosions: [{ x: 5, y: 5, ticksRemaining: 6, isCore: true }],
      },
    };
    expect(beads(again, [blast])).toBe(0);
  });

  it("goes on as vapour and air after the deadly tiles are gone", () => {
    const tiles = [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
    ];
    const detonated: SimEvent = {
      type: "dynamiteDetonated",
      tick: 40,
      entityId: 7,
      kind: "dynamite_std",
      x: 5,
      y: 5,
      blastTiles: tiles,
    };
    const base = playing();
    const burning: RunState = {
      ...base,
      arena: {
        ...base.arena,
        explosions: tiles.map((tile, i) => ({
          ...tile,
          ticksRemaining: 6,
          isCore: i === 0,
        })),
      },
    };
    const hot = show(burning, [detonated], 2).plan;
    expect(hot.puffs.length).toBeGreaterThanOrEqual(6);
    expect(hot.puffs.every((p) => p.erosion === 0)).toBe(true);
    expect(hot.captureFlashes.filter((f) => f.kind === "scorch")).toHaveLength(
      1,
    );

    const steaming = show(base, [detonated], 20).plan;
    expect(steaming.explosions).toHaveLength(0);
    expect(steaming.puffs.length).toBeGreaterThanOrEqual(6);
    const airy = show(base, [detonated], 50);
    expect(airy.plan.puffs).toEqual([]);
    expect(airy.plan.particles.length).toBeGreaterThanOrEqual(6);
    const over = Math.ceil((LETHAL + BLAST_AIR_SEC) / FRAME_SEC) + 2;
    expect(show(base, [detonated], over).vfx.blasts).toEqual([]);

    // The fire itself marks danger, so it stays without motion too.
    const calm = show(burning, [detonated], 2, true).plan;
    expect(calm.puffs.length).toBeGreaterThanOrEqual(6);
    expect(Math.max(...calm.puffs.map((p) => p.heat))).toBeLessThanOrEqual(1);
    const calmAfter = show(base, [detonated], 20, true).plan;
    expect(calmAfter.puffs).toEqual([]);
    expect(calmAfter.particles).toEqual([]);
  });
});

describe("knocked out Enemies", () => {
  it("flattens, flies off away from the middle and is gone", () => {
    const [start] = advanceKnockouts([], [crush(1, 2, 2)], FRAME_SEC);
    if (start === undefined) throw new Error("Expected a knockout");
    const at = arenaTileToWorld(2, 2);
    const flat = planKnockout(start, 0.08);
    expect(flat.squash).toBe(1);
    expect(flat).toMatchObject({ x: at.x, y: 0, z: at.z });
    const flying = planKnockout(start, 0.6);
    expect(flying.y).toBeGreaterThan(1);
    expect(Math.abs(flying.tumble)).toBeGreaterThan(3);
    expect(Math.hypot(flying.x, flying.z)).toBeGreaterThan(
      Math.hypot(at.x, at.z),
    );
    expect(planKnockout(start, KNOCKOUT_SEC).scale).toBeCloseTo(0);
    expect(advanceKnockouts([start], [], KNOCKOUT_SEC)).toEqual([]);
    expect(advanceKnockouts([start], [], 0.1)[0]?.ageSec).toBeCloseTo(0.1);
  });

  it("shows them only with motion, and never as a living Enemy", () => {
    const { plan } = show(playing(), [crush()], 24);
    const [flying] = plan.enemies.filter((e) => e.knockout !== undefined);
    expect(flying?.lifecycle).toBe("eliminated");
    expect(flying?.y).toBeGreaterThan(0.5);
    const still = show(playing(), [crush()], 24, true).plan;
    expect(still.enemies.every((e) => e.knockout === undefined)).toBe(true);
  });
});

describe("Enemies that see a Bubble coming", () => {
  function facing(
    enemyX: number,
    blocked: boolean,
    around: Partial<RunState["arena"]> = {},
  ): number {
    const base = playing();
    const enemy: EnemyState = {
      entityId: 50,
      archetype: "urchin",
      x: enemyX,
      y: 5,
      dir: "left",
      state: "active",
      stateTicks: 0,
    } as EnemyState;
    const resting = base.arena.bubbles.resting.map((row) =>
      row.map(() => null as (typeof row)[number]),
    );
    const row = resting[5];
    if (blocked && row !== undefined) {
      row[5] = { entityId: 77, kind: "clear", x: 5, y: 5 };
    }
    const state: RunState = {
      ...base,
      arena: {
        ...base.arena,
        ...around,
        enemies: [enemy],
        bubbles: {
          resting,
          sliding: [
            {
              entityId: 60,
              kind: "clear",
              x: 3,
              y: 5,
              dir: "right",
              remainingBounces: 0,
            } as RunState["arena"]["bubbles"]["sliding"][number],
          ],
        },
      },
    };
    const { plan } = show(state, [], 1);
    return plan.enemies[0]?.dread ?? -1;
  }

  it("panic more the closer it is, unless another Bubble protects them", () => {
    expect(facing(4, false)).toBeGreaterThan(facing(8, false));
    expect(facing(8, false)).toBeGreaterThan(0);
    expect(facing(8, true)).toBe(0);
    expect(facing(1, false)).toBe(0);
    expect(facing(12, false)).toBe(0);
  });

  it("stay calm when a wall or the Kraken stops the Bubble first", () => {
    const base = playing();
    const boss = SHOWCASE_LEVELS.map((_, i) =>
      createInitialRunState(SHOWCASE_LEVELS, {
        mode: "showcase",
        seed: 1,
        startLevelIndex: i,
      }),
    ).find((state) => state.arena.boss !== undefined)?.arena.boss;
    if (boss === undefined) {
      throw new Error("Expected a Level with the Kraken");
    }
    const walls = base.arena.walls.map((row, y) =>
      row.map((wall, x) => (x === 5 && y === 5 ? true : wall)),
    );
    expect(facing(8, false)).toBeGreaterThan(0);
    expect(facing(8, false, { walls })).toBe(0);
    const kraken = { ...boss, anchorX: 5, anchorY: 4 };
    expect(facing(8, false, { boss: kraken })).toBe(0);
    expect(facing(8, false, { boss: { ...kraken, hp: 0 } })).toBeGreaterThan(0);
  });
});

describe("Pip's joy", () => {
  it("hops and grins after a crush, and spins for a combo", () => {
    const state = playing();
    const rest = show(state, [], 6).plan.pip;
    const happy = show(state, [crush()], 6).plan.pip;
    expect(rest.cheer).toBe(0);
    expect(happy.cheer).toBe(1);
    expect(happy.y).toBeGreaterThan(rest.y);
    expect(happy.yaw).toBeCloseTo(rest.yaw);
    expect(show(state, [crush(4)], 6).plan.pip.yaw).toBeGreaterThan(
      rest.yaw + 1,
    );
    expect(show(state, [crush()], 90).plan.pip).toMatchObject({
      cheer: 0,
      gasp: 0,
      y: rest.y,
      yaw: rest.yaw,
    });
    expect(show(state, [crush(4)], 6, true).plan.pip).toMatchObject({
      cheer: 0,
      gasp: 0,
      y: rest.y,
      yaw: rest.yaw,
    });
  });

  it("keeps the better reason to cheer when two come together", () => {
    const { vfx } = show(playing(), [crush(5), crush(1)], 1);
    expect(vfx.cheer?.spins).toBe(2);
  });
});

describe("a Bubble that comes to rest", () => {
  it("wobbles, and nudges its neighbours", () => {
    const base = playing();
    const found = base.arena.bubbles.resting
      .flatMap((row, y) => row.map((bubble, x) => ({ bubble, x, y })))
      .find(
        ({ bubble, x, y }) =>
          bubble !== null &&
          (base.arena.bubbles.resting[y]?.[x + 1] ?? null) !== null,
      );
    if (found?.bubble == null) throw new Error("Expected two neighbours");
    const { vfx } = show(
      base,
      [
        {
          type: "bubbleStopped",
          tick: 40,
          entityId: found.bubble.entityId,
          kind: found.bubble.kind,
          x: found.x,
          y: found.y,
        },
      ],
      1,
    );
    expect(vfx.bubbleDeforms.map((d) => d.entityId)).toEqual([
      found.bubble.entityId,
    ]);
    expect(vfx.nudges.some((n) => n.dir === "right")).toBe(true);
  });
});

describe("waves through the reef", () => {
  it("answers big moments, louder for a longer combo, and stays quiet for small ones", () => {
    const strength = (event: SimEvent): number =>
      advanceReefPulses([], [event], FRAME_SEC)[0]?.strength ?? 0;
    expect(strength(crush(4))).toBeGreaterThan(strength(crush(1)));
    expect(
      strength({
        type: "jewelFused",
        tick: 1,
        tiles: [
          { x: 4, y: 4 },
          { x: 5, y: 4 },
        ],
        points: 100,
      } as unknown as SimEvent),
    ).toBeGreaterThan(1);
    expect(
      strength({
        type: "jewelFused",
        tick: 1,
        tiles: [],
        points: 0,
      } as unknown as SimEvent),
    ).toBe(0);
    const collected = (kind: string, pearlCompleted?: boolean): SimEvent =>
      ({
        type: "drifterCollected",
        tick: 1,
        entityId: 3,
        kind,
        x: 4,
        y: 4,
        points: 5,
        pearlCompleted,
      }) as unknown as SimEvent;
    expect(strength(collected("pearl"))).toBe(0);
    expect(strength(collected("freeze"))).toBeGreaterThan(0);
    expect(strength(collected("pearl", true))).toBeGreaterThan(
      strength(collected("freeze")),
    );
    expect(
      strength({
        type: "bossDamaged",
        tick: 1,
        x: 7,
        y: 5,
      } as unknown as SimEvent),
    ).toBeGreaterThan(0);
  });

  it("bends the water for big hits only, and never on the beat of the party", () => {
    const bend = (event: SimEvent): number =>
      advanceReefPulses([], [event], FRAME_SEC)[0]?.bend ?? -1;
    expect(bend(crush(1))).toBe(0);
    expect(bend(crush(2))).toBeGreaterThan(0);
    expect(bend(crush(4))).toBeGreaterThan(bend(crush(2)));
    const blast = (kind: "dynamite_std" | "dynamite_super"): SimEvent => ({
      type: "dynamiteDetonated",
      tick: 1,
      entityId: 7,
      kind,
      x: 5,
      y: 5,
      blastTiles: [],
    });
    expect(bend(blast("dynamite_super"))).toBeGreaterThan(
      bend(blast("dynamite_std")),
    );
    expect(partyPulse(0, 0, 1).bend).toBe(0);
  });

  it("starts a wave in the middle of the tiles that the Kraken slams", () => {
    const slam = (tiles: readonly { x: number; y: number }[]): SimEvent => ({
      type: "bossSlam",
      tick: 1,
      lanes: [],
      tiles,
    });
    const [pulse] = advanceReefPulses(
      [],
      [
        slam([
          { x: 4, y: 2 },
          { x: 6, y: 2 },
        ]),
      ],
      FRAME_SEC,
    );
    const middle = arenaTileToWorld(5, 2);
    expect(pulse).toMatchObject({ x: middle.x, z: middle.z });
    expect(pulse?.bend).toBeGreaterThan(0);
    expect(advanceReefPulses([], [slam([])], FRAME_SEC)).toEqual([]);
  });

  it("keeps only the strongest when many come at once", () => {
    const pulses = advanceReefPulses(
      [],
      [crush(1), crush(2), crush(3), crush(4)],
      FRAME_SEC,
    );
    expect(pulses).toHaveLength(MAX_REEF_PULSES);
    expect(pulses[0]?.strength).toBeGreaterThan(pulses[1]?.strength ?? 9);
  });

  it("rolls outwards, fades, and lifts what stands on its front", () => {
    const active = advanceReefPulses([], [crush(3)], FRAME_SEC);
    const [early] = planReefPulses(active.map((p) => ({ ...p, ageSec: 0.1 })));
    const [late] = planReefPulses(active.map((p) => ({ ...p, ageSec: 0.6 })));
    if (early === undefined || late === undefined) {
      throw new Error("Expected a wave");
    }
    expect(late.radius).toBeGreaterThan(early.radius);
    expect(late.strength).toBeLessThan(early.strength);
    expect(late.bend).toBeLessThan(early.bend);
    expect(pulseHop([early], early.x + early.radius, early.z)).toBeGreaterThan(
      0.05,
    );
    expect(pulseHop([early], early.x + early.radius + 5, early.z)).toBeLessThan(
      0.001,
    );
    const pile = [early, early, early, early];
    expect(pulseHop(pile, early.x + early.radius, early.z)).toBeLessThan(0.31);
  });
});

describe("the party after a win", () => {
  it("makes every Bubble hop in turn while stars fly, and stops with the phase", () => {
    const won: RunState = { ...playing(), phase: "level_clear" };
    const hopped = new Set<number>();
    let stars = 0;
    for (let frames = 1; frames < 40; frames += 3) {
      const { plan } = show(won, [], frames);
      for (const bubble of plan.bubbles) {
        if (bubble.y > 0.05) hopped.add(bubble.entityId);
      }
      stars = Math.max(
        stars,
        plan.particles.filter((p) => p.shape === "star").length,
      );
    }
    const total = show(won, [], 1).plan.bubbles.length;
    expect(hopped.size).toBe(total);
    expect(stars).toBeGreaterThan(20);
    const beats = show(won, [], Math.ceil((PARTY_BEAT_SEC * 2.2) / FRAME_SEC));
    expect(beats.vfx.reefPulses.length).toBeGreaterThan(1);
    expect(show(playing(), [], 20).vfx.partySec).toBeNull();
    const calm = show(won, [], 20, true);
    expect(calm.vfx.partySec).toBeNull();
    expect(calm.plan.bubbles.every((b) => b.y < 0.05)).toBe(true);
  });
});

describe("impact art", () => {
  /** Alpha of a texture along its middle row, from the centre to the right edge. */
  const alphaOut = (
    texture: ReturnType<typeof createShockRingTexture>,
  ): number[] => {
    const { data, width } = texture.image as {
      data: Uint8Array;
      width: number;
    };
    const row = Math.floor(width / 2);
    return Array.from(
      { length: width / 2 },
      (_, i) => data[(row * width + width / 2 + i) * 4 + 3] ?? 0,
    );
  };

  it("draws a crisp ring, an open-edged star and ragged soot that never touch the edge", () => {
    const ring = alphaOut(createShockRingTexture(64));
    expect(ring[0]).toBe(0);
    expect(Math.max(...ring)).toBeGreaterThan(200);
    expect(ring.indexOf(Math.max(...ring))).toBeGreaterThan(24);
    for (const texture of [
      createShockRingTexture(64),
      createImpactStarTexture(64),
      createScorchTexture(64),
    ]) {
      expect(alphaOut(texture).at(-1)).toBe(0);
      texture.dispose();
    }
    expect(alphaOut(createImpactStarTexture(64))[0]).toBe(255);
    expect(alphaOut(createScorchTexture(64))[0]).toBeGreaterThan(200);
  });

  it("sculpts small toys about one unit wide", () => {
    for (const geometry of [createStarGeometry(), createShardGeometry()]) {
      geometry.computeBoundingSphere();
      expect(geometry.boundingSphere?.radius).toBeGreaterThan(0.35);
      expect(geometry.boundingSphere?.radius).toBeLessThan(0.65);
      expect(geometry.getAttribute("position").count).toBeLessThan(100);
      geometry.dispose();
    }
  });
});
