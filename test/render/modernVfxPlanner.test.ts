import { Window } from "happy-dom";
import {
  Color,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type PerspectiveCamera,
  type Scene,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { ModernRenderer } from "../../src/render/modern/modernRenderer.js";
import { GlbModelRegistry } from "../../src/render/modern/modelRegistry.js";
import type { SharedTslMaterials } from "../../src/render/modern/tslMaterials.js";
import {
  INITIAL_MODERN_VFX_STATE,
  SUPPORTED_MODERN_MODEL_IDS,
  advanceModernVfxState,
  planModernScene,
} from "../../src/render/modern/vfxPlanner3d.js";
import type { ModernRenderBackend } from "../../src/render/modern/webgpuPipeline.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  ACT1_CLASSIC_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";

function createFakeMaterials(): {
  materials: SharedTslMaterials;
  isDisposed: () => boolean;
  getUpdateCount: () => number;
} {
  let disposed = false;
  let updates = 0;
  const bubbleTiers = {
    0: new MeshPhysicalMaterial({
      color: "#E8F7FF",
      transparent: true,
    }) as never,
    1: new MeshPhysicalMaterial({
      color: "#3FA9F5",
      transparent: true,
    }) as never,
    2: new MeshPhysicalMaterial({
      color: "#B66CFF",
      transparent: true,
    }) as never,
    3: new MeshPhysicalMaterial({
      color: "#FFBE2E",
      transparent: true,
    }) as never,
  };
  const floor = new MeshStandardMaterial({ color: "#144B5E" }) as never;
  const wall = new MeshStandardMaterial({ color: "#2E8B8B" }) as never;
  const current = new MeshBasicMaterial({ color: "#74F2FF" }) as never;
  const biolum = new MeshStandardMaterial({ color: "#38F2D6" }) as never;

  const materials: SharedTslMaterials = {
    bubblePhysical: bubbleTiers[0],
    getBubbleTierMaterial(remainingBounces) {
      if (remainingBounces >= 3) return bubbleTiers[3];
      if (remainingBounces === 2) return bubbleTiers[2];
      if (remainingBounces === 1) return bubbleTiers[1];
      return bubbleTiers[0];
    },
    reefCausticsFloor: floor,
    reefCausticsWall: wall,
    currentFlow: current,
    biolumEmissive: biolum,
    update: () => {
      updates += 1;
    },
    dispose: () => {
      disposed = true;
      for (const m of Object.values(bubbleTiers)) {
        (m as unknown as MeshPhysicalMaterial).dispose();
      }
      (floor as unknown as MeshStandardMaterial).dispose();
      (wall as unknown as MeshStandardMaterial).dispose();
      (current as unknown as MeshBasicMaterial).dispose();
      (biolum as unknown as MeshStandardMaterial).dispose();
    },
  };

  return {
    materials,
    isDisposed: () => disposed,
    getUpdateCount: () => updates,
  };
}

function createFakeBackend(
  doc: Document,
  isWebGLFallback = false,
): {
  backend: ModernRenderBackend;
  calls: {
    render: number;
    applyOptions: number;
    setSize: number;
    dispose: number;
  };
} {
  const canvas = doc.createElement("canvas");
  const calls = { render: 0, applyOptions: 0, setSize: 0, dispose: 0 };

  const backend: ModernRenderBackend = {
    canvas,
    isWebGLFallback,
    applyOptions: () => {
      calls.applyOptions += 1;
    },
    render: () => {
      calls.render += 1;
    },
    setSize: () => {
      calls.setSize += 1;
    },
    dispose: () => {
      calls.dispose += 1;
      canvas.remove();
    },
  };

  return { backend, calls };
}

describe("Modern 3D VFX planner and ModernRenderer", () => {
  it("plans Showcase 3D scene instances, telegraphs, particles, bursts, and capped dynamic lights", () => {
    expect(SUPPORTED_MODERN_MODEL_IDS).toHaveLength(23);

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
    expect(highPlan.floorTiles.length + highPlan.innerWalls.length).toBe(
      15 * 13,
    );
    expect(highPlan.outerWalls).toHaveLength(17 * 15 - 15 * 13);
    expect(highPlan.currents.length).toBeGreaterThan(0);
    expect(highPlan.ammoSpawners).toHaveLength(4);
    expect(highPlan.floorTelegraphs.length).toBeGreaterThan(4);
    expect(highPlan.particles.length).toBeGreaterThan(10);
    expect(highPlan.dynamicLights.length).toBeLessThanOrEqual(8);
    expect(highPlan.boss?.hurtFlash).toBe(true);
    expect(highPlan.tentacles).toHaveLength(6);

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

  it("mounts ModernRenderer, hot-swaps options/resizes, renders Showcase & Classic frames, and disposes all GPU resources", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    Object.defineProperty(container, "clientWidth", {
      value: 1280,
      configurable: true,
    });
    Object.defineProperty(container, "clientHeight", {
      value: 720,
      configurable: true,
    });

    const fakeMats = createFakeMaterials();
    const fakeBackend = createFakeBackend(doc, false);
    const resizeRef: { cb: (() => void) | null } = { cb: null };
    const disconnectSpy = vi.fn();
    const captured: {
      scene: Scene | null;
      camera: PerspectiveCamera | null;
    } = {
      scene: null,
      camera: null,
    };
    let clockMs = 1000;

    const registry = new GlbModelRegistry();
    const regDisposeSpy = vi.spyOn(registry, "dispose");

    const renderer = new ModernRenderer({
      modelRegistry: registry,
      nowMs: () => clockMs,
      createBackend: (_el, scene, camera) => {
        captured.scene = scene;
        captured.camera = camera;
        return Promise.resolve(fakeBackend.backend);
      },
      createMaterials: () => fakeMats.materials,
      observeResize: (_el, cb) => {
        resizeRef.cb = cb;
        return disconnectSpy;
      },
    });

    await renderer.mount(container);
    expect(container.querySelector("canvas")).toBe(fakeBackend.backend.canvas);
    expect(captured.scene).not.toBeNull();
    expect(captured.camera?.fov).toBe(32);

    const classicBase = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    renderer.render({
      prevState: classicBase,
      currState: { ...classicBase, tick: 1, phase: "playing" },
      alpha: 0.5,
      events: [],
    });
    expect(fakeBackend.calls.render).toBe(1);
    expect(fakeMats.getUpdateCount()).toBe(1);

    // Advance clock and render Showcase Boss Arena with PEARL drifter & tentacles
    clockMs += 16.67;
    const bossBase = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 2,
      startLevelIndex: 2,
    });
    if (bossBase.arena.boss === undefined) {
      throw new Error("Expected boss");
    }
    const bossPlaying: RunState = {
      ...bossBase,
      tick: 20,
      phase: "playing",
      arena: {
        ...bossBase.arena,
        drifters: [
          {
            entityId: 950,
            kind: "pearl",
            letter: "P",
            x: 4,
            y: 9,
            spawnTick: 1,
          },
        ],
        boss: {
          ...bossBase.arena.boss,
          hp: 2,
          phase: 2,
          shieldTicks: 20,
          slamState: {
            status: "striking",
            activeLanes: ["N"],
            ticksRemaining: 6,
          },
        },
      },
    };
    renderer.render({
      prevState: bossBase,
      currState: bossPlaying,
      alpha: 0.25,
      events: [
        {
          type: "bossDamaged",
          tick: 20,
          hpRemaining: 2,
          source: "ricochet_bubble",
          x: 7,
          y: 5,
        },
      ],
    });
    expect(fakeBackend.calls.render).toBe(2);
    expect(captured.scene?.background).toBeInstanceOf(Color);

    // Subsequent render with boss defeated + entities cleared prunes pooled objects cleanly
    clockMs += 16.67;
    const clearedBossState: RunState = {
      ...bossPlaying,
      tick: 21,
      arena: {
        ...bossPlaying.arena,
        drifters: [],
        enemies: [],
        inkTraps: [],
        bubbles: {
          resting: bossPlaying.arena.bubbles.resting.map((row) =>
            row.map(() => null),
          ),
          sliding: [],
        },
        boss: {
          ...bossBase.arena.boss,
          hp: 0,
          slamState: { status: "idle", activeLanes: [], ticksRemaining: 0 },
        },
      },
    };
    renderer.render({
      prevState: bossPlaying,
      currState: clearedBossState,
      alpha: 0.5,
      events: [],
    });
    expect(fakeBackend.calls.render).toBe(3);

    // Re-render Classic theme after Showcase theme + spawn new sliding bubble replacing an ID's modelId
    const classicReenter: RunState = {
      ...classicBase,
      tick: 25,
      phase: "playing",
      arena: {
        ...classicBase.arena,
        bubbles: {
          resting: classicBase.arena.bubbles.resting,
          sliding: [
            {
              entityId: 999,
              kind: "bounce2",
              x: 3,
              y: 3,
              dir: "right",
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
    renderer.render({
      prevState: classicBase,
      currState: classicReenter,
      alpha: 0.5,
      events: [],
    });
    // Reuse same entityId=999 with a different bubble kind to exercise pool replacement
    renderer.render({
      prevState: classicReenter,
      currState: {
        ...classicReenter,
        tick: 26,
        arena: {
          ...classicReenter.arena,
          bubbles: {
            resting: classicReenter.arena.bubbles.resting,
            sliding: [
              {
                entityId: 999,
                kind: "jewel",
                x: 3,
                y: 3,
                dir: "right",
                remainingBounces: 0,
                launchGraceTicks: 0,
                startMultiplier: 1,
                slideKills: 0,
                currentDeflections: 0,
              },
            ],
          },
        },
      },
      alpha: 0.5,
      events: [],
    });
    expect(fakeBackend.calls.render).toBe(5);

    // Toggle camera mode, quality, and reducedMotion via setOptions
    renderer.setOptions({
      ...DEFAULT_RENDERER_OPTIONS,
      cameraMode: "overhead",
      quality: "balanced",
      reducedMotion: true,
    });
    expect(fakeBackend.calls.applyOptions).toBeGreaterThanOrEqual(2);
    expect(fakeBackend.calls.render).toBe(6);

    // Trigger ResizeObserver
    resizeRef.cb?.();
    expect(fakeBackend.calls.setSize).toBe(1);

    // Remount cleans up previous backend before mounting new one
    await renderer.mount(container);
    expect(fakeBackend.calls.dispose).toBe(1);

    // Dispose tears down GPU resources, disconnects resize, removes canvas
    renderer.dispose();
    expect(fakeBackend.calls.dispose).toBe(2);
    expect(fakeMats.isDisposed()).toBe(true);
    expect(disconnectSpy).toHaveBeenCalledTimes(2);
    expect(container.querySelector("canvas")).toBeNull();
    // Owned vs injected registry: injected stays managed by caller, test owned path too
    expect(regDisposeSpy).not.toHaveBeenCalled();
    registry.dispose();

    // Post-dispose calls are safe no-ops
    renderer.render({
      prevState: classicBase,
      currState: classicBase,
      alpha: 0,
      events: [],
    });
    renderer.setOptions(DEFAULT_RENDERER_OPTIONS);
    renderer.dispose();
    expect(fakeBackend.calls.dispose).toBe(2);

    // Owned GlbModelRegistry & dispose during async mount
    const lateRef: { resolve: ((b: ModernRenderBackend) => void) | null } = {
      resolve: null,
    };
    const lateBackend = createFakeBackend(doc, true);
    const ownedRenderer = new ModernRenderer({
      loadManifestOnMount: true,
      createBackend: () =>
        new Promise((resolve) => {
          lateRef.resolve = resolve;
        }),
      createMaterials: () => createFakeMaterials().materials,
    });
    const mountPromise = ownedRenderer.mount(container);
    ownedRenderer.dispose();
    lateRef.resolve?.(lateBackend.backend);
    await mountPromise;
    expect(lateBackend.calls.dispose).toBeLessThanOrEqual(1);

    win.close();
  });
});
