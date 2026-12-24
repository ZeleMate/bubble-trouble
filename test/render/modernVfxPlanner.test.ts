import { describe, expect, it } from "vitest";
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
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

describe("Modern 3D VFX planner", () => {
  it("plans Showcase 3D scene instances, telegraphs, particles, bursts, and capped dynamic lights", () => {
    const bossBase = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 1,
      startLevelIndex: 2,
    });
    if (bossBase.arena.boss === undefined) {
      throw new Error("Expected boss on showcase-03");
    }

    const currState: RunState = {
      ...bossBase,
      tick: 30,
      phase: "playing",
      arena: {
        ...bossBase.arena,
        pip: { ...bossBase.arena.pip, invisTicks: 40, pushCooldownTicks: 7 },
        bubbles: {
          resting: bossBase.arena.bubbles.resting,
          sliding: [
            {
              entityId: 901,
              kind: "bounce3",
              x: 4,
              y: 5,
              dir: "right",
              remainingBounces: 0,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
            },
            {
              entityId: 902,
              kind: "dynamite_super",
              x: 3,
              y: 6,
              dir: "down",
              remainingBounces: 0,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
              fuseTicksRemaining: 8,
            },
            {
              entityId: 903,
              kind: "jewel",
              x: 5,
              y: 5,
              dir: "left",
              remainingBounces: 0,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
            },
          ],
        },
        enemies: [
          {
            entityId: 910,
            archetype: "crab",
            state: "active",
            x: 8,
            y: 4,
            dir: "left",
            stateTicks: 0,
            cooldownTicks: 0,
            telegraphKind: "push",
            telegraphTicksRemaining: 8,
            pushTarget: { x: 7, y: 4 },
          },
          {
            entityId: 911,
            archetype: "squid",
            state: "active",
            x: 11,
            y: 3,
            dir: "down",
            stateTicks: 0,
            cooldownTicks: 0,
            telegraphKind: "spit",
            telegraphTicksRemaining: 8,
          },
          {
            entityId: 912,
            archetype: "jelly",
            state: "active",
            x: 2,
            y: 8,
            dir: "up",
            stateTicks: 0,
            cooldownTicks: 0,
          },
          {
            entityId: 913,
            archetype: "urchin",
            state: "trapped",
            x: 2,
            y: 9,
            dir: "right",
            stateTicks: 20,
            cooldownTicks: 0,
          },
          {
            entityId: 914,
            archetype: "urchin",
            state: "incubating",
            x: 1,
            y: 1,
            dir: "down",
            stateTicks: 40,
            cooldownTicks: 0,
          },
        ],
        inkTraps: [
          {
            entityId: 920,
            x: 11,
            y: 4,
            dir: "down",
            hasBounced: true,
            ownerId: 911,
          },
        ],
        drifters: [
          {
            entityId: 930,
            kind: "pearl",
            letter: "P",
            x: 4,
            y: 10,
            spawnTick: 5,
          },
          { entityId: 931, kind: "freeze", x: 5, y: 10, spawnTick: 5 },
          { entityId: 932, kind: "invis", x: 6, y: 10, spawnTick: 5 },
        ],
        explosions: [
          { x: 3, y: 6, ticksRemaining: 6, isCore: true },
          { x: 4, y: 6, ticksRemaining: 6, isCore: false },
        ],
        boss: {
          ...bossBase.arena.boss,
          hp: 2,
          phase: 2,
          shieldTicks: 30,
          slamState: {
            status: "telegraphing",
            activeLanes: ["N", "E"],
            ticksRemaining: 12,
          },
        },
      },
    };

    const events: SimEvent[] = [
      {
        type: "bubblePopped",
        tick: 30,
        entityId: 1,
        kind: "clear",
        x: 2,
        y: 2,
        points: 10,
        reason: "blocked_push",
      },
      {
        type: "enemyCrushed",
        tick: 30,
        entityId: 2,
        archetype: "urchin",
        x: 3,
        y: 2,
        points: 100,
        comboCount: 1,
        bounces: 0,
        multiplier: 1,
      },
      {
        type: "bubblePushBlocked",
        tick: 30,
        entityId: 901,
        kind: "bounce3",
        x: 4,
        y: 5,
        dir: "right",
      },
      {
        type: "dynamiteDetonated",
        tick: 30,
        entityId: 902,
        kind: "dynamite_super",
        x: 3,
        y: 6,
        blastTiles: [{ x: 3, y: 6 }],
      },
      {
        type: "jewelFused",
        tick: 30,
        tiles: [{ x: 5, y: 5 }],
        points: 10000,
        pattern: "edge",
      },
      {
        type: "currentDeflect",
        tick: 30,
        entityId: 901,
        x: 4,
        y: 5,
        fromDir: "right",
        toDir: "down",
        deflections: 1,
      },
      {
        type: "bossDamaged",
        tick: 30,
        hpRemaining: 2,
        source: "dynamite_blast",
        x: 7,
        y: 6,
      },
      { type: "bossDefeated", tick: 30, score: 50000 },
    ];

    const frame: RenderFrame = {
      prevState: bossBase,
      currState,
      alpha: 0.5,
      events,
    };

    const vfx = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      frame,
      0.016,
      false,
    );
    expect(vfx.bursts.length).toBeGreaterThan(5);
    expect(vfx.bossHurtFlashSec).toBeGreaterThan(0);

    const highPlan = planModernScene(
      frame,
      vfx,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    const { boss } = frame.currState.arena;
    if (boss === undefined) {
      throw new Error("Expected boss in frame");
    }
    expect(highPlan.calderaCenter).not.toBeNull();
    expect(highPlan.floorTiles.length + highPlan.innerWalls.length).toBe(
      ARENA_WIDTH * ARENA_HEIGHT - boss.width * boss.height,
    );
    expect(highPlan.outerWalls).toHaveLength(
      (ARENA_WIDTH + 2) * (ARENA_HEIGHT + 2) - ARENA_WIDTH * ARENA_HEIGHT,
    );
    expect(highPlan.currents.length).toBeGreaterThan(0);
    expect(highPlan.ammoSpawners).toHaveLength(4);
    const defeatedPlan = planModernScene(
      {
        ...frame,
        currState: {
          ...frame.currState,
          arena: { ...frame.currState.arena, boss: { ...boss, hp: 0 } },
        },
      },
      vfx,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(defeatedPlan.boss?.fallSec).toBe(0);
    expect(defeatedPlan.ammoSpawners).toEqual([]);
    expect(highPlan.floorTelegraphs.length).toBeGreaterThan(4);
    expect(highPlan.particles.length).toBeGreaterThan(10);
    expect(highPlan.dynamicLights.length).toBeLessThanOrEqual(8);
    expect(highPlan.boss?.hurtFlash).toBe(true);
    expect(highPlan.tentacles).toHaveLength(6);
    expect(vfx.brazierCelebrationSec).toBeGreaterThan(0);
    expect(vfx.wildlifeScareSec).toBeGreaterThan(0);
    expect(highPlan.brazierCelebrationSec).toBe(vfx.brazierCelebrationSec);
    expect(highPlan.wildlifeScareSec).toBe(vfx.wildlifeScareSec);

    // PEARL completion and bossSlam also drive brazierCelebrationSec and wildlifeScareSec
    const pearlSlamVfx = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      {
        ...frame,
        events: [
          {
            type: "drifterCollected",
            tick: 30,
            entityId: 930,
            kind: "pearl",
            x: 4,
            y: 10,
            points: 5000,
            letter: "L",
            pearlCompleted: true,
          },
          {
            type: "bossSlam",
            tick: 30,
            lanes: ["N"],
            tiles: [{ x: 10, y: 4 }],
          },
        ],
      },
      0.016,
      false,
    );
    expect(pearlSlamVfx.brazierCelebrationSec).toBe(2.4);
    expect(pearlSlamVfx.wildlifeScareSec).toBe(2.5);

    const balancedPlan = planModernScene(
      frame,
      vfx,
      { ...DEFAULT_RENDERER_OPTIONS, quality: "balanced" },
      true,
    );
    expect(balancedPlan.dynamicLights.length).toBeLessThanOrEqual(4);
    expect(balancedPlan.particles.length).toBeLessThan(
      highPlan.particles.length,
    );

    // Reduced motion clears particle bursts and keeps hurtFlash state clean
    const reducedVfx = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      frame,
      0.016,
      true,
    );
    expect(reducedVfx.bursts).toHaveLength(0);
    expect(reducedVfx.bossHurtFlashSec).toBeGreaterThan(0);
    const reducedPlan = planModernScene(
      frame,
      reducedVfx,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
      false,
    );
    expect(reducedPlan.particles).toHaveLength(0);

    // Classic scene with player_dying, invulnTicks, resting dynamite_std, and ambient fallback light
    const classicBase = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 2,
    });
    const dyingState: RunState = {
      ...classicBase,
      tick: 4,
      phase: "player_dying",
      phaseTicksRemaining: 30,
      arena: {
        ...classicBase.arena,
        pip: { ...classicBase.arena.pip, alive: false, invulnTicks: 20 },
        enemies: [],
        bubbles: {
          resting: classicBase.arena.bubbles.resting.map((row, ry) =>
            ry === 2
              ? row.map((cell, rx) =>
                  rx === 2
                    ? {
                        entityId: 777,
                        kind: "dynamite_std" as const,
                        x: 2,
                        y: 2,
                        fuseTicksRemaining: 10,
                      }
                    : cell,
                )
              : row,
          ),
          sliding: [],
        },
      },
    };
    const dyingVfx = advanceModernVfxState(
      vfx,
      { prevState: classicBase, currState: dyingState, alpha: 0.5, events: [] },
      0.05,
      false,
    );
    const dyingPlan = planModernScene(
      { prevState: classicBase, currState: dyingState, alpha: 0.5, events: [] },
      dyingVfx,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(dyingPlan.pip.animState).toBe("dying");
    expect(dyingPlan.dynamicLights.length).toBeGreaterThanOrEqual(1);
    expect(dyingPlan.floorTelegraphs.length).toBeGreaterThanOrEqual(1);

    // Pip invulnerability in reducedMotion and non-reducedMotion
    const invulnPlaying: RunState = {
      ...classicBase,
      tick: 5,
      phase: "playing",
      arena: {
        ...classicBase.arena,
        pip: { ...classicBase.arena.pip, invulnTicks: 30 },
      },
    };
    const invulnPlan = planModernScene(
      {
        prevState: classicBase,
        currState: invulnPlaying,
        alpha: 0,
        events: [],
      },
      INITIAL_MODERN_VFX_STATE,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
      false,
    );
    expect(invulnPlan.pip.alpha).toBe(0.85);
    expect(invulnPlan.pip.statusColor).not.toBeNull();

    // Scene with zero jewels/dynamite/jellies/drifters/explosions triggers ambient fallback light;
    // pushing Pip + bounce1/bounce2/clear sliding + striking boss tentacles
    const barePlaying: RunState = {
      ...classicBase,
      tick: 8,
      phase: "playing",
      arena: {
        ...classicBase.arena,
        pip: { ...classicBase.arena.pip, pushCooldownTicks: 7, invisTicks: 5 },
        enemies: [],
        drifters: [],
        explosions: [],
        bubbles: {
          resting: classicBase.arena.bubbles.resting.map((row) =>
            row.map(() => null),
          ),
          sliding: [
            {
              entityId: 501,
              kind: "clear",
              x: 4,
              y: 4,
              dir: "left",
              remainingBounces: 0,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
            },
            {
              entityId: 502,
              kind: "bounce1",
              x: 5,
              y: 4,
              dir: "up",
              remainingBounces: 1,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
            },
            {
              entityId: 503,
              kind: "bounce2",
              x: 6,
              y: 4,
              dir: "down",
              remainingBounces: 2,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
            },
          ],
        },
      },
    };
    const barePlan = planModernScene(
      {
        prevState: classicBase,
        currState: barePlaying,
        alpha: 0.4,
        events: [],
      },
      INITIAL_MODERN_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(barePlan.pip.animState).toBe("push");
    expect(barePlan.dynamicLights).toHaveLength(1);
    expect(barePlan.bubbles).toHaveLength(3);
  });

  it("covers VFX nudges, non-urgent fuse telegraphs, Pip move/invis/invuln, inkTraps sort, and boss calm lighting", () => {
    const bossBase = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 1,
      startLevelIndex: 2,
    });
    if (bossBase.arena.boss === undefined) {
      throw new Error("Expected boss on showcase-03");
    }

    // Place a resting bubble at (2,2) and a resting jewel at (4,2)
    const gridWithResting = bossBase.arena.bubbles.resting.map((row, ry) =>
      row.map((cell, rx) => {
        if (ry === 2 && rx === 2) {
          return {
            entityId: 801,
            kind: "dynamite_std" as const,
            x: 2,
            y: 2,
            fuseTicksRemaining: 20, // non-urgent (11..30)
          };
        }
        if (ry === 2 && rx === 4) {
          return {
            entityId: 802,
            kind: "jewel" as const,
            x: 4,
            y: 2,
          };
        }
        return cell;
      }),
    );

    const frame1State: RunState = {
      ...bossBase,
      tick: 5, // Math.floor(5 / 5) % 2 === 1 -> pulseOn === false
      phase: "playing",
      arena: {
        ...bossBase.arena,
        pip: {
          ...bossBase.arena.pip,
          x: bossBase.arena.pip.x + 0.5,
          invisTicks: 200, // > invisWarningTicks
          invulnTicks: 0,
        },
        bubbles: {
          resting: gridWithResting,
          sliding: [],
        },
        enemies: [
          {
            entityId: 810,
            archetype: "squid",
            state: "active",
            x: 10,
            y: 3,
            dir: "down",
            stateTicks: 0,
            cooldownTicks: 0,
            telegraphKind: "spit",
            telegraphTicksRemaining: 6,
          },
        ],
        inkTraps: [
          {
            entityId: 822,
            x: 10,
            y: 4,
            dir: "down",
            hasBounced: false,
            ownerId: 810,
          },
          {
            entityId: 821,
            x: 10,
            y: 5,
            dir: "down",
            hasBounced: false,
            ownerId: 810,
          },
        ],
        explosions: [{ x: 3, y: 6, ticksRemaining: 4, isCore: false }],
        boss: {
          ...bossBase.arena.boss,
          hp: 2,
          phase: 2,
          shieldTicks: 0,
          slamState: {
            status: "telegraphing",
            activeLanes: ["N"],
            ticksRemaining: 20, // > 15 -> non-urgent
          },
        },
      },
    };

    // Frame 1 triggers bubblePushBlocked on entity 801 + dynamite_std detonation + unhandled pipMoved
    const vfx1 = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      {
        prevState: bossBase,
        currState: frame1State,
        alpha: 0.5,
        events: [
          {
            type: "bubblePushBlocked",
            tick: 5,
            entityId: 801,
            kind: "dynamite_std",
            x: 2,
            y: 2,
            dir: "right",
          },
          {
            type: "dynamiteDetonated",
            tick: 5,
            entityId: 803,
            kind: "dynamite_std",
            x: 3,
            y: 3,
            blastTiles: [{ x: 3, y: 3 }],
          },
          { type: "pipMoved", tick: 5, x: 5, y: 5, dir: "right" },
        ],
      },
      0.016,
      false,
    );
    expect(vfx1.nudges).toHaveLength(1);

    // Frame 2 on SAME level ages nudges without resetting and plans nudged resting bubble + non-urgent telegraph
    const frame2State: RunState = {
      ...frame1State,
      tick: 0, // pulseOn === true for non-urgent dynamite
      arena: {
        ...frame1State.arena,
        boss: {
          ...bossBase.arena.boss,
          slamState: {
            status: "striking",
            activeLanes: ["N"],
            ticksRemaining: 6,
          },
        },
      },
    };
    // Make sure tick >= vfx1.lastTick so it doesn't reset!
    const frame2SameRun: RunState = { ...frame2State, tick: 10 };
    const vfx2 = advanceModernVfxState(
      vfx1,
      {
        prevState: frame1State,
        currState: frame2SameRun,
        alpha: 0.5,
        events: [],
      },
      0.05,
      false,
    );
    expect(vfx2.nudges).toHaveLength(1);
    expect(vfx2.nudges[0]?.ageSec).toBeCloseTo(0.05, 5);

    const planPulseOff = planModernScene(
      { prevState: bossBase, currState: frame1State, alpha: 0.5, events: [] },
      vfx2,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(planPulseOff.pip.animState).toBe("move");
    expect(planPulseOff.pip.alpha).toBe(0.45);
    expect(planPulseOff.boss?.hurtFlash).toBe(false);
    expect(planPulseOff.inkTraps.map((t) => t.entityId)).toEqual([821, 822]);

    const planPulseOn = planModernScene(
      {
        prevState: frame1State,
        currState: frame2SameRun,
        alpha: 0.5,
        events: [],
      },
      vfx2,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(planPulseOn.floorTelegraphs.length).toBeGreaterThan(0);

    // Reduced-motion plan with non-urgent fuse, resting jewel, and player_dying
    const classicBase = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const reducedRestingPlan = planModernScene(
      {
        prevState: frame1State,
        currState: frame1State,
        alpha: 0,
        events: [],
      },
      vfx2,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
      false,
    );
    expect(reducedRestingPlan.bubbles.some((b) => b.modelId === "jewel")).toBe(
      true,
    );

    const invulnEvenState: RunState = {
      ...classicBase,
      tick: 0, // Math.floor(0/4) % 2 === 0 -> 0.55
      phase: "playing",
      arena: {
        ...classicBase.arena,
        pip: { ...classicBase.arena.pip, invulnTicks: 20 },
      },
    };
    const invulnOddState: RunState = {
      ...invulnEvenState,
      tick: 4, // Math.floor(4/4) % 2 === 1 -> 1
    };
    expect(
      planModernScene(
        {
          prevState: classicBase,
          currState: invulnEvenState,
          alpha: 0,
          events: [],
        },
        INITIAL_MODERN_VFX_STATE,
        DEFAULT_RENDERER_OPTIONS,
        false,
      ).pip.alpha,
    ).toBe(0.55);
    expect(
      planModernScene(
        {
          prevState: classicBase,
          currState: invulnOddState,
          alpha: 0,
          events: [],
        },
        INITIAL_MODERN_VFX_STATE,
        DEFAULT_RENDERER_OPTIONS,
        false,
      ).pip.alpha,
    ).toBe(1);

    const dyingReduced = planModernScene(
      {
        prevState: classicBase,
        currState: {
          ...classicBase,
          phase: "player_dying",
          phaseTicksRemaining: 10,
          arena: {
            ...classicBase.arena,
            pip: { ...classicBase.arena.pip, alive: false },
          },
        },
        alpha: 0,
        events: [],
      },
      INITIAL_MODERN_VFX_STATE,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
      false,
    );
    expect(dyingReduced.pip.y).toBe(0);
  });

  it("plans arcade VFX bursts, capture flashes, score popups, and ambient bubbles while suppressing on reducedMotion and fast-forward", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 9,
    });
    const frame: RenderFrame = {
      prevState: base,
      currState: { ...base, tick: 15, phase: "playing" },
      alpha: 0,
      events: [
        {
          type: "enemyCrushed",
          tick: 15,
          entityId: 101,
          archetype: "crab",
          x: 5,
          y: 5,
          points: 400,
          comboCount: 3,
          bounces: 0,
          multiplier: 2,
        },
        {
          type: "enemyTrapped",
          tick: 15,
          entityId: 102,
          archetype: "jelly",
          x: 7,
          y: 5,
          source: "pearl",
        },
        {
          type: "drifterCollected",
          tick: 15,
          entityId: 103,
          kind: "pearl",
          x: 9,
          y: 5,
          points: 500,
          letter: "P",
        },
        {
          type: "pipDied",
          tick: 15,
          x: 7,
          y: 10,
          cause: "enemy",
        },
      ],
    };

    const vfx = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      frame,
      0.016,
      false,
    );
    const plan = planModernScene(frame, vfx, DEFAULT_RENDERER_OPTIONS, false);
    expect(plan.particles.length).toBeGreaterThan(12);
    expect(plan.captureFlashes.length).toBeGreaterThanOrEqual(3);
    expect(plan.scorePopups.map((p) => p.points)).toEqual([400, 500]);
    expect(plan.ambientBubbles).toHaveLength(12);

    const ffFrame: RenderFrame = {
      ...frame,
      currState: { ...base, tick: 16, phase: "playing" },
      simSpeedMultiplier: 2,
    };
    const ffVfx = advanceModernVfxState(vfx, ffFrame, 0.016, false);
    const ffPlan = planModernScene(
      ffFrame,
      ffVfx,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(ffPlan.particles).toHaveLength(0);
    expect(ffPlan.captureFlashes).toHaveLength(0);
    expect(ffPlan.scorePopups).toHaveLength(0);
    expect(ffPlan.ambientBubbles).toHaveLength(0);
  });

  it("plans hydrodynamic push-lane aim-thread, elastic bounce deformation, cavitation trail, adjacent jewel links & mine urgency", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 3,
    });
    const restingGrid = base.arena.bubbles.resting.map((row, ry) =>
      row.map((_, rx): (typeof row)[number] => {
        if (ry === 5 && rx === 4) {
          return { entityId: 901, kind: "clear", x: 4, y: 5 };
        }
        if (ry === 5 && rx === 8) {
          return { entityId: 902, kind: "bounce2", x: 8, y: 5 };
        }
        if (ry === 2 && rx === 2) {
          return { entityId: 903, kind: "jewel", x: 2, y: 2 };
        }
        if (ry === 2 && rx === 3) {
          return { entityId: 904, kind: "jewel", x: 3, y: 2 };
        }
        if (ry === 4 && rx === 10) {
          return {
            entityId: 905,
            kind: "dynamite_super",
            x: 10,
            y: 4,
            fuseTicksRemaining: 10,
          };
        }
        return null;
      }),
    );

    const currState: RunState = {
      ...base,
      tick: 12,
      phase: "playing",
      arena: {
        ...base.arena,
        walls: base.arena.walls.map((r) => r.map(() => false)),
        pip: { ...base.arena.pip, x: 3, y: 5, facing: "right", alive: true },
        bubbles: {
          resting: restingGrid,
          sliding: [
            {
              entityId: 906,
              kind: "bounce3",
              x: 6,
              y: 8,
              dir: "down",
              remainingBounces: 2,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
            },
          ],
        },
      },
    };

    const frame: RenderFrame = {
      prevState: base,
      currState,
      alpha: 0,
      events: [
        {
          type: "bubbleBounced",
          tick: 12,
          entityId: 906,
          kind: "bounce3",
          x: 6,
          y: 8,
          dir: "down",
          remainingBounces: 2,
        },
      ],
    };

    const vfx = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      frame,
      0.016,
      false,
    );
    expect(vfx.bubbleDeforms).toHaveLength(1);
    const plan = planModernScene(frame, vfx, DEFAULT_RENDERER_OPTIONS, false);

    // Push-lane aim-thread points from (4, 5) to (7, 5)
    expect(plan.pushPath?.out[0]).toEqual({ x: 4, y: 5 });
    expect(plan.pushPath?.out.at(-1)).toEqual({ x: 7, y: 5 });
    expect(plan.pushPath?.back).toEqual([]);

    const clearPlanned = plan.bubbles.find((b) => b.entityId === 901);
    const slidingBouncePlanned = plan.bubbles.find((b) => b.entityId === 906);
    const jewelPlanned = plan.bubbles.find((b) => b.entityId === 903);
    const minePlanned = plan.bubbles.find((b) => b.entityId === 905);

    expect(clearPlanned?.isInstancedClear).toBe(true);
    expect(slidingBouncePlanned?.isSliding).toBe(true);
    expect(slidingBouncePlanned?.isInstancedClear).toBe(false);
    expect(slidingBouncePlanned?.scaleZ).toBeGreaterThan(1.05);
    expect(jewelPlanned?.adjacentJewelLink).toBe(true);
    expect(minePlanned?.fuseFinalUrgency).toBeCloseTo(20 / 30, 4);
    expect(plan.captureFlashes.some((f) => f.kind === "capture_ring")).toBe(
      true,
    );
    // Cavitation trail + jewel motes + final-30-tick sparks present in particles
    expect(plan.particles.length).toBeGreaterThan(6);

    // Facing Bounce Relic switches aim accent, and facing blocked bubble suppresses aim-thread
    const bounceAimState: RunState = {
      ...currState,
      arena: {
        ...currState.arena,
        pip: { ...currState.arena.pip, x: 7, y: 5, facing: "right" },
      },
    };
    const bounceAimPlan = planModernScene(
      { prevState: currState, currState: bounceAimState, alpha: 0, events: [] },
      vfx,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(bounceAimPlan.pushPath?.back.length).toBeGreaterThan(1);

    const blockedAimState: RunState = {
      ...currState,
      arena: {
        ...currState.arena,
        pip: { ...currState.arena.pip, x: 1, y: 2, facing: "right" }, // right next to 2 adjacent jewels blocking each other
      },
    };
    const blockedPlan = planModernScene(
      {
        prevState: currState,
        currState: blockedAimState,
        alpha: 0,
        events: [],
      },
      vfx,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(blockedPlan.pushPath).toBeNull();

    // bubblePushBlocked creates springy blocked deform, pushes nudged clear bubble out of InstancedMesh,
    // and reducedMotion / fast-forward suppresses deformations, sliding stretch & prop particles
    const blockedState: RunState = {
      ...currState,
      tick: 13,
      arena: {
        ...currState.arena,
        pip: {
          ...currState.arena.pip,
          x: 3,
          y: 5,
          facing: "right",
          alive: true,
        },
      },
    };
    const pushBlockedFrame: RenderFrame = {
      prevState: currState,
      currState: blockedState,
      alpha: 0,
      events: [
        {
          type: "bubblePushBlocked",
          tick: 13,
          entityId: 901,
          kind: "clear",
          x: 4,
          y: 5,
          dir: "right",
        },
      ],
    };
    const vfxBlockedInit = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      pushBlockedFrame,
      0.03,
      false,
    );
    const vfxBlocked = advanceModernVfxState(
      vfxBlockedInit,
      { ...pushBlockedFrame, prevState: blockedState, events: [] },
      0.03,
      false,
    );
    expect(
      vfxBlocked.bubbleDeforms.some(
        (d) => d.entityId === 901 && d.kind === "blocked",
      ),
    ).toBe(true);
    const blockedDeformPlan = planModernScene(
      pushBlockedFrame,
      vfxBlocked,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    const recoilingClear = blockedDeformPlan.bubbles.find(
      (b) => b.entityId === 901,
    );
    expect(recoilingClear?.isInstancedClear).toBe(false);
    expect(recoilingClear?.scaleX).not.toBe(1);

    const reducedVfx = advanceModernVfxState(
      vfx,
      pushBlockedFrame,
      0.016,
      true,
    );
    expect(reducedVfx.bubbleDeforms).toHaveLength(0);
    const reducedPlan = planModernScene(
      pushBlockedFrame,
      reducedVfx,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
      false,
    );
    const reducedSliding = reducedPlan.bubbles.find((b) => b.entityId === 906);
    expect(reducedSliding?.scaleX).toBe(1);
    expect(reducedSliding?.scaleZ).toBe(1);
    expect(reducedPlan.particles).toHaveLength(0);

    const ffVfx = advanceModernVfxState(
      vfx,
      { ...pushBlockedFrame, simSpeedMultiplier: 2 },
      0.016,
      false,
    );
    expect(ffVfx.bubbleDeforms).toHaveLength(0);
  });
});
