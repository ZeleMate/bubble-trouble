import { describe, expect, it } from "vitest";

import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
  type ResolvedRendererOptions,
} from "../../src/render/renderer.js";
import type { GhostPip } from "../../src/render/ghost.js";
import { planRetroScene } from "../../src/render/retro/animationPlanner.js";
import {
  INITIAL_RETRO_VFX_STATE,
  advanceVfxState,
} from "../../src/render/retro/retroEffects.js";
import { RETRO_FOREGROUND_PALETTE } from "../../src/render/retro/palette.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type BubbleKind,
  type EnemyState,
  type RestingBubble,
  type RunState,
  type SimEvent,
  type SlidingBubble,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";
import { SHOWCASE_03 } from "../../src/sim/levels/showcase.js";

function withModifiedArena(
  base: RunState,
  mutateArena: (arena: RunState["arena"]) => RunState["arena"],
  topPatch?: Partial<Pick<RunState, "phase" | "tick" | "phaseTicksRemaining">>,
): RunState {
  return {
    ...base,
    ...topPatch,
    arena: mutateArena(base.arena),
  };
}

function emptyRestingGrid(): (RestingBubble | null)[][] {
  return Array.from({ length: ARENA_HEIGHT }, () =>
    Array.from({ length: ARENA_WIDTH }, () => null),
  );
}

describe("retro animation, bounce pip, telegraph, and VFX planner", () => {
  it("draws the ghost in Pip's sprites, see-through and only when there is one", () => {
    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const ghostOf = (ghost?: GhostPip) =>
      planRetroScene(
        {
          prevState: state,
          currState: state,
          alpha: 0.5,
          events: [],
          ...(ghost === undefined ? {} : { ghost }),
        },
        INITIAL_RETRO_VFX_STATE,
        DEFAULT_RENDERER_OPTIONS,
      ).ghost;
    expect(ghostOf()).toBeNull();
    const swimming = ghostOf({
      x: 2.5,
      y: 3,
      facing: "left",
      moving: true,
      opacity: 1,
      byAgent: false,
    });
    expect(swimming).toMatchObject({
      spriteId: "pip_swim_h",
      flipX: true,
      x: 100,
      y: 120,
    });
    expect(swimming?.alpha).toBeLessThan(0.6);
    expect(swimming?.ring).toBeNull();
    const leaving = ghostOf({
      x: 2,
      y: 3,
      facing: "up",
      moving: false,
      opacity: 0.5,
      byAgent: true,
    });
    expect(leaving?.spriteId).toBe("pip_idle_up");
    // Green for the Agent.
    expect(leaving?.ring?.color).toBe("#6BFF7E");
    expect(leaving?.alpha).toBe((swimming?.alpha ?? 0) / 2);
  });

  it("plans every tile of the borderless 16x11 Arena across inner walls and checkerboard floor", () => {
    // Act 1 has no inner walls any more, so give classic-01 one at cell (1, 0).
    const [classic01] = ACT1_CLASSIC_LEVELS;
    if (classic01 === undefined) {
      throw new Error("classic-01 is missing");
    }
    const walled = {
      ...classic01,
      grid: classic01.grid.map((row, y) =>
        y === 0 ? `${row[0] ?? "."}#${row.slice(2)}` : row,
      ),
    };
    const state = createInitialRunState([walled], {
      mode: "classic",
      seed: 1,
    });
    const frame: RenderFrame = {
      prevState: state,
      currState: state,
      alpha: 0,
      events: [],
    };
    const scene = planRetroScene(
      frame,
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );

    expect(scene.tiles).toHaveLength(ARENA_WIDTH * ARENA_HEIGHT);
    expect(scene.tiles[0]).toMatchObject({
      spriteId: "tile_floor_act1_shallows",
      x: 0,
      y: 0,
      frameIndex: 0,
    });

    // The inner wall at cell (1, 0) sits directly at x=40, y=0 (zero outer wall border).
    const innerWall = scene.tiles.find((t) => t.x === 40 && t.y === 0);
    expect(innerWall?.spriteId).toBe("tile_wall_inner_act1_shallows");

    const floorA = scene.tiles.find((t) => t.x === 0 && t.y === 0);
    const floorB = scene.tiles.find((t) => t.x === 0 && t.y === 40);
    expect(floorA?.spriteId).toBe("tile_floor_act1_shallows");
    expect(floorA?.frameIndex).toBe(0);
    expect(floorB?.frameIndex).toBe(1);
  });

  it("plans decrementing Bounce Tier pips (3 -> 2 -> 1 -> hollow ring) and all bubble kinds", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 2,
    });
    const resting = emptyRestingGrid();
    const kinds: readonly BubbleKind[] = [
      "clear",
      "bounce1",
      "bounce2",
      "bounce3",
      "dynamite_std",
      "dynamite_super",
      "jewel",
    ];
    kinds.forEach((kind, idx) => {
      const row = resting[2];
      if (row !== undefined) {
        row[idx + 1] = {
          entityId: 100 + idx,
          kind,
          x: idx + 1,
          y: 2,
          ...(kind === "dynamite_std" ? { fuseTicksRemaining: 20 } : {}),
          ...(kind === "dynamite_super" ? { fuseTicksRemaining: 8 } : {}),
        };
      }
    });

    const sliding: SlidingBubble[] = [3, 2, 1, 0].map((rem, idx) => ({
      entityId: 200 + idx,
      kind: "bounce3",
      x: 3 + idx,
      y: 5,
      dir: "right",
      remainingBounces: rem,
      launchGraceTicks: 0,
      startMultiplier: 1,
      slideKills: 0,
      currentDeflections: 0,
    }));

    const curr = withModifiedArena(
      base,
      (arena) => ({
        ...arena,
        bubbles: { resting, sliding },
      }),
      { tick: 40, phase: "playing" },
    );

    const scene = planRetroScene(
      { prevState: curr, currState: curr, alpha: 0, events: [] },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );

    const slidingDraws = scene.bubbles.slice(-4);
    expect(slidingDraws.map((b) => b.bouncePips)).toEqual([
      {
        mode: "solid",
        count: 3,
        color: RETRO_FOREGROUND_PALETTE.bubbleBounce3,
      },
      {
        mode: "solid",
        count: 2,
        color: RETRO_FOREGROUND_PALETTE.bubbleBounce2,
      },
      {
        mode: "solid",
        count: 1,
        color: RETRO_FOREGROUND_PALETTE.bubbleBounce1,
      },
      {
        mode: "hollow_ring",
        count: 0,
        color: RETRO_FOREGROUND_PALETTE.bubbleClear,
      },
    ]);

    // Lit dynamite in final 30 ticks generates floor blast outlines (3x3 + 13-tile star)
    expect(scene.floorHighlights.length).toBeGreaterThanOrEqual(9 + 13);
    expect(scene.floorHighlights.every((h) => h.kind === "blast_outline")).toBe(
      true,
    );
  });

  it("plans enemy lifecycles, telegraphs, target-tile highlights, ink traps, drifters, and blasts", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 3,
    });
    const enemies: EnemyState[] = [
      {
        entityId: 10,
        archetype: "urchin",
        state: "incubating",
        x: 3,
        y: 3,
        dir: "left",
        stateTicks: 30,
        cooldownTicks: 0,
      },
      {
        entityId: 11,
        archetype: "crab",
        state: "active",
        x: 5,
        y: 5,
        dir: "right",
        stateTicks: 0,
        cooldownTicks: 0,
        telegraphKind: "push",
        telegraphTicksRemaining: 10,
        pushTarget: { x: 6, y: 5 },
      },
      {
        entityId: 12,
        archetype: "squid",
        state: "active",
        x: 7,
        y: 6,
        dir: "right",
        stateTicks: 0,
        cooldownTicks: 0,
        telegraphKind: "spit",
        telegraphTicksRemaining: 12,
      },
      {
        entityId: 13,
        archetype: "jelly",
        state: "trapped",
        x: 9,
        y: 6,
        dir: "up",
        stateTicks: 30,
        cooldownTicks: 0,
      },
      {
        entityId: 14,
        archetype: "crab",
        state: "active",
        x: 4,
        y: 8,
        dir: "up",
        stateTicks: 0,
        cooldownTicks: 0,
      },
      {
        entityId: 15,
        archetype: "jelly",
        state: "active",
        x: 10,
        y: 8,
        dir: "left",
        stateTicks: 0,
        cooldownTicks: 0,
        telegraphKind: "push",
        telegraphTicksRemaining: 5,
        pushTarget: { x: 9, y: 8 },
      },
    ];

    const curr = withModifiedArena(
      base,
      (arena) => ({
        ...arena,
        enemies,
        inkTraps: [
          {
            entityId: 30,
            x: 5,
            y: 9,
            dir: "left",
            hasBounced: false,
            ownerId: 12,
          },
        ],
        drifters: [
          {
            entityId: 40,
            kind: "pearl",
            letter: "P",
            x: 2,
            y: 10,
            spawnTick: 10,
          },
          { entityId: 41, kind: "freeze", x: 3, y: 10, spawnTick: 10 },
          { entityId: 42, kind: "invis", x: 4, y: 10, spawnTick: 10 },
        ],
        explosions: [
          { x: 6, y: 9, ticksRemaining: 10, isCore: true },
          { x: 7, y: 9, ticksRemaining: 5, isCore: false },
        ],
      }),
      { tick: 15, phase: "playing" },
    );

    const normalScene = planRetroScene(
      { prevState: curr, currState: curr, alpha: 0.5, events: [] },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );

    expect(normalScene.enemies.map((e) => e.spriteId)).toEqual([
      "urchin_incubating",
      "crab_telegraph_h",
      "squid_spit_telegraph_h",
      "jelly_trapped",
      "crab_move_up",
      "jelly_telegraph_h",
    ]);
    expect(normalScene.enemies[3]?.x).toBe(9 * 40 + 1);
    expect(
      normalScene.floorHighlights.some((h) => h.kind === "push_target"),
    ).toBe(true);
    expect(
      normalScene.floorHighlights.some((h) => h.kind === "spit_lane"),
    ).toBe(true);
    expect(normalScene.inkTraps[0]).toMatchObject({
      spriteId: "ink_trap",
      flipX: true,
    });
    expect(normalScene.drifters.map((d) => d.spriteId)).toEqual([
      "drifter_pearl_p",
      "drifter_freeze",
      "drifter_invis",
    ]);
    expect(normalScene.explosions.map((e) => e.spriteId)).toEqual([
      "vfx_blast_core",
      "vfx_blast_arm",
    ]);

    const reducedOpts: ResolvedRendererOptions = {
      ...DEFAULT_RENDERER_OPTIONS,
      reducedMotion: true,
    };
    const reducedScene = planRetroScene(
      { prevState: curr, currState: curr, alpha: 0.5, events: [] },
      INITIAL_RETRO_VFX_STATE,
      reducedOpts,
    );
    expect(reducedScene.enemies[3]?.trappedWarningRing).toBe(true);
    expect(reducedScene.enemies[3]?.x).toBe(9 * 40);
  });

  it("plans Pip movement, pushing, dying, invis/invuln, and reduced-motion status rings", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 4,
    });

    const movingPrev = withModifiedArena(base, (a) => ({
      ...a,
      pip: { ...a.pip, x: 7, y: 10, facing: "left" },
    }));
    const movingCurr = withModifiedArena(
      movingPrev,
      (a) => ({
        ...a,
        pip: { ...a.pip, x: 6.9, y: 10, facing: "left", invisTicks: 50 },
      }),
      { tick: 6, phase: "playing" },
    );

    const swimScene = planRetroScene(
      {
        prevState: movingPrev,
        currState: movingCurr,
        alpha: 0.5,
        events: [{ type: "pipMoved", tick: 6, x: 6.9, y: 10, dir: "left" }],
      },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(swimScene.pip.spriteId).toBe("pip_swim_h");
    expect(swimScene.pip.flipX).toBe(true);
    expect(swimScene.pip.alpha).toBe(0.85);

    const swimDown = planRetroScene(
      {
        prevState: movingPrev,
        currState: withModifiedArena(
          movingPrev,
          (a) => ({
            ...a,
            pip: { ...a.pip, y: 10.1, facing: "down", invisTicks: 200 },
          }),
          { tick: 7, phase: "playing" },
        ),
        alpha: 0.5,
        events: [],
      },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(swimDown.pip.spriteId).toBe("pip_swim_down");
    expect(swimDown.pip.alpha).toBe(0.45);

    const swimUp = planRetroScene(
      {
        prevState: movingPrev,
        currState: withModifiedArena(
          movingPrev,
          (a) => ({
            ...a,
            pip: { ...a.pip, y: 9.9, facing: "up", invulnTicks: 15 },
          }),
          { tick: 8, phase: "playing" },
        ),
        alpha: 0.5,
        events: [],
      },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(swimUp.pip.spriteId).toBe("pip_swim_up");
    expect(swimUp.pip.alpha).toBe(0.5);

    const pushCurr = withModifiedArena(
      base,
      (a) => ({
        ...a,
        pip: { ...a.pip, facing: "up", pushCooldownTicks: 8, invulnTicks: 20 },
      }),
      { tick: 8, phase: "playing" },
    );
    const pushReduced = planRetroScene(
      { prevState: pushCurr, currState: pushCurr, alpha: 0, events: [] },
      INITIAL_RETRO_VFX_STATE,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
    );
    expect(pushReduced.pip.spriteId).toBe("pip_push_up");
    expect(pushReduced.pip.statusRingColor).toBe(
      RETRO_FOREGROUND_PALETTE.pipPrimary,
    );

    const pushDown = planRetroScene(
      {
        prevState: base,
        currState: withModifiedArena(base, (a) => ({
          ...a,
          pip: {
            ...a.pip,
            facing: "down",
            pushCooldownTicks: 8,
            invisTicks: 100,
          },
        })),
        alpha: 0,
        events: [],
      },
      INITIAL_RETRO_VFX_STATE,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
    );
    expect(pushDown.pip.spriteId).toBe("pip_push_down");
    expect(pushDown.pip.statusRingColor).toBe(
      RETRO_FOREGROUND_PALETTE.invisViolet,
    );

    const pushH = planRetroScene(
      {
        prevState: base,
        currState: withModifiedArena(base, (a) => ({
          ...a,
          pip: { ...a.pip, facing: "right", pushCooldownTicks: 8 },
        })),
        alpha: 0,
        events: [],
      },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(pushH.pip.spriteId).toBe("pip_push_h");

    // Enemy bubble pushes or chain fuse lighting must not trigger Pip's push animation
    const enemyPushEvents: SimEvent[] = [
      {
        type: "bubblePushed",
        tick: 10,
        entityId: 777,
        kind: "clear",
        x: 2,
        y: 2,
        dir: "right",
      },
      {
        type: "dynamiteFuseLit",
        tick: 10,
        entityId: 778,
        kind: "dynamite_std",
        x: 3,
        y: 2,
        fuseTicks: 10,
      },
    ];
    const idleDuringEnemyPush = planRetroScene(
      {
        prevState: base,
        currState: { ...base, tick: 10, phase: "playing" },
        alpha: 0,
        events: enemyPushEvents,
      },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(idleDuringEnemyPush.pip.spriteId).toBe("pip_idle_up");

    const dyingState = withModifiedArena(
      base,
      (a) => ({ ...a, pip: { ...a.pip, alive: false } }),
      { phase: "player_dying", phaseTicksRemaining: 10 },
    );
    const dyingScene = planRetroScene(
      { prevState: dyingState, currState: dyingState, alpha: 0, events: [] },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(dyingScene.pip.spriteId).toBe("pip_dying");
    expect(dyingScene.pip.frameIndex).toBe(3);
  });

  it("covers active urchin/crab_h/squid/jelly, squid push telegraph, and reducedMotion animations", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 6,
    });
    const enemies: EnemyState[] = [
      {
        entityId: 1,
        archetype: "urchin",
        state: "active",
        x: 2,
        y: 2,
        dir: "right",
        stateTicks: 0,
        cooldownTicks: 0,
      },
      {
        entityId: 2,
        archetype: "crab",
        state: "active",
        x: 4,
        y: 2,
        dir: "left",
        stateTicks: 0,
        cooldownTicks: 0,
      },
      {
        entityId: 3,
        archetype: "squid",
        state: "active",
        x: 6,
        y: 2,
        dir: "down",
        stateTicks: 0,
        cooldownTicks: 0,
      },
      {
        entityId: 4,
        archetype: "jelly",
        state: "active",
        x: 8,
        y: 2,
        dir: "up",
        stateTicks: 0,
        cooldownTicks: 0,
      },
      {
        entityId: 5,
        archetype: "squid",
        state: "active",
        x: 10,
        y: 2,
        dir: "left",
        stateTicks: 0,
        cooldownTicks: 0,
        telegraphKind: "push",
        telegraphTicksRemaining: 6,
        pushTarget: { x: 9, y: 2 },
      },
    ];

    const state = withModifiedArena(
      base,
      (a) => ({
        ...a,
        enemies,
        inkTraps: [
          {
            entityId: 50,
            x: 3,
            y: 4,
            dir: "right",
            hasBounced: false,
            ownerId: 3,
          },
        ],
        drifters: [
          {
            entityId: 60,
            kind: "pearl",
            letter: "E",
            x: 5,
            y: 5,
            spawnTick: 1,
          },
        ],
      }),
      { tick: 25, phase: "playing" },
    );

    const reduced = planRetroScene(
      { prevState: state, currState: state, alpha: 0, events: [] },
      INITIAL_RETRO_VFX_STATE,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
    );

    expect(reduced.enemies.map((e) => e.spriteId)).toEqual([
      "urchin_move_h",
      "crab_move_h",
      "squid_move",
      "jelly_move_up",
      "squid_push_telegraph_h",
    ]);
    expect(reduced.enemies.every((e) => e.frameIndex === 0)).toBe(true);
    expect(reduced.inkTraps[0]?.frameIndex).toBe(0);
    expect(reduced.drifters[0]?.spriteId).toBe("drifter_pearl_e");
  });

  it("advances and expires transient VFX and resets on level transitions", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 5,
    });
    const events: SimEvent[] = [
      {
        type: "bubblePopped",
        tick: 1,
        entityId: 3,
        kind: "clear",
        x: 4,
        y: 4,
        points: 1,
        reason: "blocked_push",
      },
      {
        type: "bubblePushBlocked",
        tick: 1,
        entityId: 4,
        kind: "bounce1",
        x: 5,
        y: 5,
        dir: "right",
      },
      {
        type: "jewelFused",
        tick: 1,
        tiles: [
          { x: 2, y: 2 },
          { x: 3, y: 2 },
          { x: 4, y: 2 },
        ],
        points: 10000,
        pattern: "interior_line",
      },
    ];

    let vfx = advanceVfxState(INITIAL_RETRO_VFX_STATE, {
      prevState: base,
      currState: { ...base, tick: 1 },
      alpha: 0,
      events,
    });
    expect(vfx.effects).toHaveLength(5);
    expect(vfx.nudges).toHaveLength(1);

    const scene = planRetroScene(
      { prevState: base, currState: { ...base, tick: 1 }, alpha: 0, events },
      vfx,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(scene.vfx).toHaveLength(5);

    for (let i = 0; i < 20; i += 1) {
      vfx = advanceVfxState(vfx, {
        prevState: base,
        currState: { ...base, tick: 2 + i },
        alpha: 0,
        events: [],
      });
    }
    expect(vfx.effects).toHaveLength(0);
    expect(vfx.nudges).toHaveLength(0);

    // Level transition clears active VFX immediately
    vfx = advanceVfxState(vfx, {
      prevState: base,
      currState: { ...base, tick: 25 },
      alpha: 0,
      events,
    });
    const nextLevel = advanceVfxState(vfx, {
      prevState: base,
      currState: { ...base, levelId: "classic-02", tick: 0 },
      alpha: 0,
      events: [],
    });
    expect(nextLevel.effects).toHaveLength(0);
    expect(nextLevel.nudges).toHaveLength(0);
  });

  it("plans Showcase currents, ammo spawners, 3-phase Kraken sprites, hurt flash, shield, and tentacles", () => {
    const base = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 1,
      startLevelIndex: 2,
    });
    expect(base.mode).toBe("showcase");
    if (base.mode !== "showcase" || base.arena.boss === undefined) {
      throw new Error("Expected showcase-03 boss state");
    }

    const phase2State: RunState = {
      ...base,
      tick: 12,
      phase: "playing",
      arena: {
        ...base.arena,
        boss: {
          ...base.arena.boss,
          hp: 2,
          phase: 2,
          shieldTicks: 10,
          slamState: {
            status: "telegraphing",
            activeLanes: ["N", "E"],
            ticksRemaining: 30,
          },
        },
      },
    };

    const hitEvents: SimEvent[] = [
      {
        type: "currentDeflect",
        tick: 12,
        entityId: 1,
        x: 3,
        y: 3,
        fromDir: "right",
        toDir: "down",
        deflections: 1,
      },
      {
        type: "bossDamaged",
        tick: 12,
        hpRemaining: 2,
        source: "ricochet_bubble",
        x: 7,
        y: 5,
      },
    ];

    const vfx = advanceVfxState(INITIAL_RETRO_VFX_STATE, {
      prevState: base,
      currState: phase2State,
      alpha: 0,
      events: hitEvents,
    });
    expect(vfx.bossHurtFlashFrames).toBeGreaterThan(0);

    const telegraphScene = planRetroScene(
      {
        prevState: phase2State,
        currState: phase2State,
        alpha: 0,
        events: hitEvents,
      },
      vfx,
      DEFAULT_RENDERER_OPTIONS,
    );

    expect(telegraphScene.currents.length).toBeGreaterThan(0);
    expect(telegraphScene.ammoSpawners).toHaveLength(
      SHOWCASE_03.boss?.ammoSpawners.length ?? -1,
    );
    expect(telegraphScene.boss).toMatchObject({
      spriteId: "kraken_phase2",
      hp: 2,
      maxHp: 3,
      hurtFlash: true,
    });
    expect(telegraphScene.boss?.shield?.spriteId).toBe("kraken_shield");
    expect(
      telegraphScene.tentacles.some(
        (t) => t.spriteId === "kraken_tentacle_telegraph",
      ),
    ).toBe(true);
    expect(
      telegraphScene.floorHighlights.some(
        (h) => h.kind === "tentacle_telegraph",
      ),
    ).toBe(true);

    // Phase 3 striking + defeated boss VFX
    const strikeState: RunState = {
      ...phase2State,
      tick: 15,
      arena: {
        ...phase2State.arena,
        boss: {
          ...base.arena.boss,
          hp: 1,
          phase: 3,
          shieldTicks: 40,
          slamState: {
            status: "striking",
            activeLanes: ["S"],
            ticksRemaining: 6,
          },
        },
      },
    };
    const reducedOpts: ResolvedRendererOptions = {
      ...DEFAULT_RENDERER_OPTIONS,
      reducedMotion: true,
    };
    const strikeScene = planRetroScene(
      { prevState: strikeState, currState: strikeState, alpha: 0, events: [] },
      INITIAL_RETRO_VFX_STATE,
      reducedOpts,
    );
    expect(strikeScene.boss?.spriteId).toBe("kraken_phase3");
    expect(strikeScene.currents.every((c) => c.frameIndex === 0)).toBe(true);
    expect(
      strikeScene.tentacles.some((t) => t.spriteId === "kraken_tentacle_slam"),
    ).toBe(true);
    expect(
      strikeScene.floorHighlights.some((h) => h.kind === "tentacle_slam"),
    ).toBe(true);

    const defeatedState: RunState = {
      ...strikeState,
      tick: 20,
      arena: {
        ...strikeState.arena,
        boss: { ...base.arena.boss, hp: 0, phase: 3 },
      },
    };
    const defeatEvents: SimEvent[] = [
      { type: "bossDefeated", tick: 20, score: 10000 },
    ];
    const defeatVfx = advanceVfxState(vfx, {
      prevState: strikeState,
      currState: defeatedState,
      alpha: 0,
      events: defeatEvents,
    });
    const defeatScene = planRetroScene(
      {
        prevState: defeatedState,
        currState: defeatedState,
        alpha: 0,
        events: defeatEvents,
      },
      defeatVfx,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(defeatScene.ammoSpawners).toEqual([]);
    expect(defeatScene.boss).toBeNull();
    expect(defeatScene.tentacles).toHaveLength(0);

    // Ink Squid spit telegraph LOS stops cleanly at active 3x3 Kraken footprint rather than drawing through it
    const squidPos = { x: 4, y: 6 };
    const spitBeforeBoss: RunState = {
      ...base,
      tick: 10,
      phase: "playing",
      arena: {
        ...base.arena,
        enemies: [
          {
            entityId: 91,
            archetype: "squid",
            state: "active",
            x: squidPos.x,
            y: squidPos.y,
            dir: "right",
            stateTicks: 0,
            cooldownTicks: 0,
            telegraphKind: "spit",
            telegraphTicksRemaining: 10,
          },
        ],
      },
    };
    const spitScene = planRetroScene(
      {
        prevState: spitBeforeBoss,
        currState: spitBeforeBoss,
        alpha: 0,
        events: [],
      },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    const spitHighlights = spitScene.floorHighlights.filter(
      (h) => h.kind === "spit_lane",
    );
    // Kraken sits at x=6..8, y=5..7 so only (5, 6) highlights before stopping at shell
    expect(spitHighlights).toHaveLength(1);
    expect(spitHighlights[0]?.x).toBe(5 * 40);
    expect(spitHighlights[0]?.y).toBe(6 * 40);
  });

  it("plans Act 2–4 themes, crab_move_v orientation, and late-campaign enemies/bubbles cleanly", () => {
    const scenarios = [
      { levelId: "classic-05", floorSprite: "tile_floor_act2_coral" },
      { levelId: "classic-08", floorSprite: "tile_floor_act3_kelp" },
      { levelId: "classic-12", floorSprite: "tile_floor_act4_abyss" },
    ] as const;

    for (const scenario of scenarios) {
      const idx = CLASSIC_CAMPAIGN_LEVELS.findIndex(
        (l) => l.id === scenario.levelId,
      );
      const state = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
        mode: "classic",
        seed: 7,
        startLevelIndex: idx,
      });

      const scene = planRetroScene(
        {
          prevState: state,
          currState: { ...state, tick: 12 },
          alpha: 0,
          events: [],
        },
        INITIAL_RETRO_VFX_STATE,
        DEFAULT_RENDERER_OPTIONS,
      );

      expect(scene.tiles.some((t) => t.spriteId === scenario.floorSprite)).toBe(
        true,
      );
      expect(scene.bubbles.length).toBeGreaterThan(0);
    }

    // Verify vertical crab enemy selects crab_move_v on classic-08
    const c08Idx = CLASSIC_CAMPAIGN_LEVELS.findIndex(
      (l) => l.id === "classic-08",
    );
    const c08 = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
      mode: "classic",
      seed: 1,
      startLevelIndex: c08Idx,
    });
    const vertCrabState = withModifiedArena(c08, (arena) => ({
      ...arena,
      enemies: arena.enemies.map((e) =>
        e.archetype === "crab"
          ? { ...e, dir: "down" as const, state: "active" as const }
          : e,
      ),
    }));
    const c08Scene = planRetroScene(
      {
        prevState: vertCrabState,
        currState: { ...vertCrabState, tick: 10 },
        alpha: 0,
        events: [],
      },
      INITIAL_RETRO_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(c08Scene.enemies.some((e) => e.spriteId === "crab_move_v")).toBe(
      true,
    );
  });

  it("plans 1996 arcade VFX (starbursts, scatter stars, score popups, capture rings, ambient bubbles, silhouettes) and suppresses cleanly under reducedMotion and fast-forward", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 11,
    });
    const playing: RunState = {
      ...base,
      tick: 20,
      phase: "playing",
      arena: {
        ...base.arena,
        enemies: [
          {
            entityId: 301,
            archetype: "crab",
            state: "incubating",
            x: 4,
            y: 4,
            dir: "right",
            stateTicks: 30,
            cooldownTicks: 0,
          },
          {
            entityId: 302,
            archetype: "jelly",
            state: "trapped",
            x: 6,
            y: 4,
            dir: "left",
            stateTicks: 40,
            cooldownTicks: 0,
          },
        ],
      },
    };

    const events: SimEvent[] = [
      {
        type: "bubblePopped",
        tick: 20,
        entityId: 10,
        kind: "clear",
        x: 2,
        y: 3,
        points: 50,
        reason: "blocked_push",
      },
      {
        type: "enemyCrushed",
        tick: 20,
        entityId: 302,
        archetype: "jelly",
        x: 6,
        y: 4,
        points: 400,
        comboCount: 2,
        bounces: 0,
        multiplier: 2,
      },
      {
        type: "enemyTrapped",
        tick: 20,
        entityId: 303,
        archetype: "squid",
        x: 8,
        y: 5,
        source: "ink_trap",
      },
      {
        type: "jewelFused",
        tick: 20,
        tiles: [
          { x: 5, y: 5 },
          { x: 5, y: 6 },
        ],
        points: 800,
        pattern: "edge",
      },
      {
        type: "drifterCollected",
        tick: 20,
        entityId: 400,
        kind: "pearl",
        x: 9,
        y: 3,
        points: 500,
        letter: "L",
        pearlCompleted: true,
      },
      {
        type: "dynamiteDetonated",
        tick: 20,
        entityId: 401,
        kind: "dynamite_super",
        x: 7,
        y: 7,
        blastTiles: [{ x: 7, y: 7 }],
      },
      {
        type: "pipDied",
        tick: 20,
        x: 7,
        y: 10,
        cause: "enemy",
      },
    ];

    const vfx1 = advanceVfxState(
      INITIAL_RETRO_VFX_STATE,
      {
        prevState: playing,
        currState: playing,
        alpha: 0,
        events,
      },
      DEFAULT_RENDERER_OPTIONS,
    );
    // One frame in, only the starbursts show; the stars follow a few frames later.
    const nextFrame = {
      prevState: playing,
      currState: { ...playing, tick: 21 },
      alpha: 0,
      events: [],
    };
    const early = planRetroScene(
      nextFrame,
      advanceVfxState(vfx1, nextFrame, DEFAULT_RENDERER_OPTIONS),
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(early.starbursts.length).toBeGreaterThanOrEqual(4);
    expect(early.scatterStars).toHaveLength(0);

    // A slow frame that lasts six 60ths of a second moves effects on by six frames.
    const vfx2 = advanceVfxState(vfx1, nextFrame, DEFAULT_RENDERER_OPTIONS, 6);
    expect(vfx2.starbursts.every((s) => s.ageFrames === 6)).toBe(true);
    expect(vfx2.ambientTick).toBe(vfx1.ambientTick + 6);
    const scene = planRetroScene(
      {
        prevState: playing,
        currState: { ...playing, tick: 21 },
        alpha: 0,
        events: [],
      },
      vfx2,
      DEFAULT_RENDERER_OPTIONS,
    );

    expect(scene.starbursts.length).toBeGreaterThanOrEqual(4);
    expect(scene.scatterStars.length).toBeGreaterThanOrEqual(10);
    // Every star of a hit has the same colour.
    const colorsByHit = new Map<string, Set<string>>();
    for (const star of vfx2.stars) {
      const hit = `${String(star.originX)},${String(star.originY)}`;
      colorsByHit.set(
        hit,
        (colorsByHit.get(hit) ?? new Set<string>()).add(star.color),
      );
    }
    expect(colorsByHit.size).toBeGreaterThanOrEqual(4);
    expect([...colorsByHit.values()].every((c) => c.size === 1)).toBe(true);
    expect(scene.scorePopups.map((p) => p.points)).toEqual([50, 400, 800, 500]);
    // Score pop-ups start above the hit, clear of its starburst.
    expect(early.scorePopups[1]?.y).toBeLessThanOrEqual(4 * 40 + 20 - 20);
    expect(scene.flashes.some((f) => f.kind === "white_burst")).toBe(true);
    expect(scene.flashes.some((f) => f.kind === "capture_ring")).toBe(true);
    expect(scene.ambientBubbles.length).toBeGreaterThan(0);
    // Neighbouring air bubbles wobble out of step.
    expect(
      new Set(scene.ambientBubbles.map((b) => b.wobbleStep)).size,
    ).toBeGreaterThan(3);
    expect(
      scene.enemies.find((e) => e.silhouetteMode === "incubating")
        ?.silhouetteArchetype,
    ).toBe("crab");
    expect(
      scene.enemies.find((e) => e.silhouetteMode === "trapped")
        ?.silhouetteArchetype,
    ).toBe("jelly");

    // Reduced motion suppresses scatter stars, starbursts, flashes, and ambient drift, keeping static score popups
    const reducedOpts: ResolvedRendererOptions = {
      ...DEFAULT_RENDERER_OPTIONS,
      reducedMotion: true,
    };
    const reducedVfx = advanceVfxState(
      INITIAL_RETRO_VFX_STATE,
      { prevState: playing, currState: playing, alpha: 0, events },
      reducedOpts,
    );
    const reducedScene = planRetroScene(
      { prevState: playing, currState: playing, alpha: 0, events: [] },
      reducedVfx,
      reducedOpts,
    );
    expect(reducedScene.starbursts).toHaveLength(0);
    expect(reducedScene.scatterStars).toHaveLength(0);
    expect(reducedScene.flashes).toHaveLength(0);
    expect(reducedScene.ambientBubbles).toHaveLength(0);
    expect(reducedScene.scorePopups.length).toBe(4);

    // Replay fast-forward (> 1x) suppresses transient noisy VFX and ambient drift cleanly
    const ffVfx = advanceVfxState(
      vfx2,
      {
        prevState: playing,
        currState: { ...playing, tick: 22 },
        alpha: 0,
        events,
        simSpeedMultiplier: 4,
      },
      DEFAULT_RENDERER_OPTIONS,
    );
    const ffScene = planRetroScene(
      {
        prevState: playing,
        currState: { ...playing, tick: 22 },
        alpha: 0,
        events: [],
        simSpeedMultiplier: 4,
      },
      ffVfx,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(ffScene.starbursts).toHaveLength(0);
    expect(ffScene.scatterStars).toHaveLength(0);
    expect(ffScene.flashes).toHaveLength(0);
    expect(ffScene.scorePopups).toHaveLength(0);
    expect(ffScene.ambientBubbles).toHaveLength(0);
  });
});
