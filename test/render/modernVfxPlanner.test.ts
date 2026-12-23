import { Window } from "happy-dom";
import {
  AnimationClip,
  Box3,
  BoxGeometry,
  DirectionalLight,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Light,
  PointLight,
  Sprite,
  Matrix4,
  Vector3,
  type Material,
  type Object3D,
  type BufferGeometry,
  type PerspectiveCamera,
  type Scene,
} from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { uniform } from "three/tsl";
import { describe, expect, it, vi } from "vitest";
import { createArenaLighting } from "../../src/render/modern/arenaLighting.js";
import {
  worldToArenaTile,
  arenaTileToWorld,
  yawForCardinalDir,
  CAMERA_FOV_DEG,
} from "../../src/render/modern/cameraPlanner.js";
import { planLoosePlate } from "../../src/render/modern/bossDrama.js";
import { PUFFS_PER_TILE } from "../../src/render/modern/blastPuffs.js";
import { ModernRenderer } from "../../src/render/modern/modernRenderer.js";
import { GlbModelRegistry } from "../../src/render/modern/modelRegistry.js";
import {
  getModernThemePalette,
  resolveQualityPreset,
  type ModernThemePalette,
} from "../../src/render/modern/palette3d.js";
import {
  type AimTint,
  createSharedTslMaterials,
  type SharedTslMaterials,
} from "../../src/render/modern/tslMaterials.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
  planModernScene,
} from "../../src/render/modern/vfxPlanner3d.js";
import type { ModernRenderBackend } from "../../src/render/modern/webgpuPipeline.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type ActionShotCue,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  type RestingBubble,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ACT1_CLASSIC_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";

function createFakeMaterials(): {
  /** How often the water has moved. */
  ripples: { count: number };
  glow: { peak: number; pearlPeak: number };
  mirror: { peak: number };
  /** The colour of the way of a pushed Bubble. */
  aim: { tint: AimTint | null };
  ghost: { opacity: number; byAgent: boolean };
  /** Materials of characters that bring their own light. */
  lit: Set<Material>;
  materials: SharedTslMaterials;
  isDisposed: () => boolean;
  getUpdateCount: () => number;
} {
  let disposed = false;
  let updates = 0;
  const ripples = { count: 0 };
  const glow = { peak: 0, pearlPeak: 0 };
  const mirror = { peak: 0 };
  const lit = new Set<Material>();
  const aim: { tint: AimTint | null } = { tint: null };
  const ghost = { opacity: 0, byAgent: false };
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
  const floor = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const wall = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const innerWall = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const reefSolid = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const reefFlora = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const seabedSand = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const toyGlow = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const airBead = new MeshBasicMaterial({ color: "#ffffff" }) as never;
  const canopy = new MeshBasicMaterial({ color: "#ffffff" }) as never;
  const godRay = new MeshBasicMaterial({ color: "#ffffff" }) as never;
  const current = new MeshBasicMaterial({ color: "#74F2FF" }) as never;
  const biolum = new MeshStandardMaterial({ color: "#38F2D6" }) as never;
  const aimThread = new MeshBasicMaterial({ color: "#6BF4FF" }) as never;
  const ghostPip = new MeshBasicMaterial({ color: "#8CD8FF" }) as never;
  const ghostDepth = new MeshBasicMaterial() as never;
  const aimTargetRipple = new MeshBasicMaterial({ color: "#6BF4FF" }) as never;
  const telegraphFissure = new MeshBasicMaterial({ color: "#FF4D29" }) as never;
  const finGossamerSss = new MeshStandardMaterial({
    color: "#FFD280",
  }) as never;
  const urchinSpineSss = new MeshStandardMaterial({
    color: "#22192E",
  }) as never;
  const krakenVolcanicMantle = new MeshStandardMaterial({
    color: "#ffffff",
    vertexColors: true,
  }) as never;
  const magmaCaldera = new MeshBasicMaterial({ color: "#FF5A1F" }) as never;

  const uCamPos = uniform(new Vector3(0, 24, 24));
  const uPipPos = uniform(new Vector3(0, 0.45, 4));

  const materials: SharedTslMaterials = {
    uCamPos,
    uPipPos,
    cameraRayFadeNode: uCamPos.length(),
    bubblePearl: bubbleTiers[0],
    trappedShell: bubbleTiers[0],
    incubatingShell: bubbleTiers[1],
    getBubbleTierMaterial(remainingBounces) {
      if (remainingBounces >= 3) return bubbleTiers[3];
      if (remainingBounces === 2) return bubbleTiers[2];
      if (remainingBounces === 1) return bubbleTiers[1];
      return bubbleTiers[0];
    },
    reefCausticsFloor: floor,
    reefCausticsWall: wall,
    reefCausticsInnerWall: innerWall,
    sunlight: uCamPos,
    reefSolid,
    reefFlora,
    seabedSand,
    planktonGlow: airBead,
    fireball: toyGlow,
    airBead,
    toyGlow,
    mine: toyGlow,
    bounceRing: toyGlow,
    snellsWindowCanopy: canopy,
    godRayCurtain: godRay,
    mantaGlide: reefSolid,
    fishSwim: reefSolid,
    aimThread,
    ghostPip,
    ghostDepth,
    aimTargetRipple,
    telegraphFissure,
    finGossamerSss,
    urchinSpineSss,
    krakenVolcanicMantle,
    magmaCaldera,
    currentFlow: current,
    biolumEmissive: biolum,
    setCameraRayTargets: (camPos, pipPos) => {
      uCamPos.value.set(camPos.x, camPos.y, camPos.z);
      uPipPos.value.set(pipPos.x, pipPos.y, pipPos.z);
    },
    setAimTint: (tint) => {
      aim.tint = tint;
    },
    setGhost: (opacity, _sway, _phase, byAgent) => {
      ghost.opacity = opacity;
      ghost.byAgent = byAgent;
    },
    setReefPulses: () => undefined,
    setRipples: () => {
      ripples.count += 1;
    },
    setStoneGlow: (texels) => {
      glow.peak = Math.max(...texels);
    },
    lightCharacter: (material) => {
      lit.add(material);
    },
    createKrakenHide: () => krakenVolcanicMantle,
    setKrakenHeat: () => undefined,
    setFloorMirror: (texels) => {
      mirror.peak = Math.max(...texels);
    },
    setPearlGlow: (texels) => {
      glow.pearlPeak = Math.max(...texels);
    },
    setSunlight: () => undefined,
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
      (innerWall as unknown as MeshStandardMaterial).dispose();
      (reefSolid as unknown as MeshStandardMaterial).dispose();
      (reefFlora as unknown as MeshStandardMaterial).dispose();
      (seabedSand as unknown as MeshStandardMaterial).dispose();
      (toyGlow as unknown as MeshStandardMaterial).dispose();
      (airBead as unknown as MeshBasicMaterial).dispose();
      (canopy as unknown as MeshBasicMaterial).dispose();
      (godRay as unknown as MeshBasicMaterial).dispose();
      (aimThread as unknown as MeshBasicMaterial).dispose();
      (aimTargetRipple as unknown as MeshBasicMaterial).dispose();
      (telegraphFissure as unknown as MeshBasicMaterial).dispose();
      (finGossamerSss as unknown as MeshStandardMaterial).dispose();
      (urchinSpineSss as unknown as MeshStandardMaterial).dispose();
      (krakenVolcanicMantle as unknown as MeshStandardMaterial).dispose();
      (magmaCaldera as unknown as MeshBasicMaterial).dispose();
      (current as unknown as MeshBasicMaterial).dispose();
      (biolum as unknown as MeshStandardMaterial).dispose();
    },
  };

  return {
    ripples,
    glow,
    mirror,
    lit,
    aim,
    ghost,
    materials,
    isDisposed: () => disposed,
    getUpdateCount: () => updates,
  };
}

/** Smallest buffer inspectGlbBuffer() accepts: a header and an empty JSON chunk. */
function encodeEmptyGlb(): ArrayBuffer {
  const buffer = new ArrayBuffer(24);
  const view = new DataView(buffer);
  [0x46546c67, 2, 24, 4, 0x4e4f534a].forEach((word, i) => {
    view.setUint32(i * 4, word, true);
  });
  new Uint8Array(buffer, 20).set(new TextEncoder().encode("{}  "));
  return buffer;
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
  envThemes: ModernThemePalette["theme"][];
  /** How many waves bend each picture. */
  waterBends: number[];
  /** Whether bubbles hide each picture. */
  dives: boolean[];
} {
  const canvas = doc.createElement("canvas");
  const calls = { render: 0, applyOptions: 0, setSize: 0, dispose: 0 };
  const envThemes: ModernThemePalette["theme"][] = [];
  const waterBends: number[] = [];
  const dives: boolean[] = [];

  const backend: ModernRenderBackend = {
    canvas,
    isWebGLFallback,
    maxAnisotropy: 8,
    applyOptions: () => {
      calls.applyOptions += 1;
    },
    setEnvironmentTheme: (palette) => {
      envThemes.push(palette.theme);
    },
    setWaterBends: (bends) => {
      waterBends.push(bends.length);
    },
    setDive: (curtain) => {
      dives.push(curtain !== null);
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

  return { backend, calls, envThemes, waterBends, dives };
}

describe("Modern 3D VFX planner and ModernRenderer", () => {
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

  it(
    "mounts ModernRenderer, hot-swaps options/resizes, renders Showcase & Classic frames, and disposes all GPU resources",
    { timeout: 30_000 },
    async () => {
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
      expect(container.querySelector("canvas")).toBe(
        fakeBackend.backend.canvas,
      );
      expect(captured.scene).not.toBeNull();
      // Mounts in the default raised view.
      expect(captured.camera?.fov).toBe(CAMERA_FOV_DEG);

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
      // Pip and the Enemies are lit, in the very materials that they wear.
      const worn = new Set<Material>();
      captured.scene?.traverse((obj) => {
        const material: unknown = obj instanceof Mesh ? obj.material : null;
        if (material instanceof MeshStandardMaterial) {
          const part: unknown = material.userData.characterPart;
          if (part === "body" || part === "eye") {
            worn.add(material);
          }
        }
      });
      expect(worn.size).toBeGreaterThan(4);
      expect([...worn].every((material) => fakeMats.lit.has(material))).toBe(
        true,
      );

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
      // A new Kraken shows its shield and a tentacle once, too small to see, so that the first
      // hit and the first slam don't have to build shaders.
      const sizeOf = (name: string): number | null => {
        const prop = captured.scene?.getObjectByName(name);
        let shown = prop !== undefined;
        prop?.traverseAncestors((above) => {
          shown &&= above.visible;
        });
        return shown && prop?.visible === true
          ? prop.getWorldScale(new Vector3()).y
          : null;
      };
      const bossWaiting = { ...bossBase, phase: "playing" as const };
      const rehearsed: (number | null)[][] = [];
      for (let i = 0; i < 2; i += 1) {
        renderer.render({
          prevState: bossWaiting,
          currState: bossWaiting,
          alpha: 0.25,
          events: [],
        });
        rehearsed.push([
          sizeOf("cast_kraken_shield"),
          sizeOf("cast_kraken_tentacle"),
        ]);
      }
      expect(Math.max(...(rehearsed[0] ?? []).map((v) => v ?? 1))).toBeLessThan(
        0.001,
      );
      expect(rehearsed[1]).toEqual([null, null]);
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
      expect(fakeBackend.calls.render).toBe(4);
      expect(captured.scene?.backgroundNode).toBeDefined();
      expect(captured.scene?.fogNode).toBeDefined();
      expect(fakeBackend.envThemes).toEqual([
        "act1_shallows",
        "showcase_volcanic",
      ]);
      expect(
        captured.scene?.getObjectByName("cathedral_temple_plinth"),
      ).toBeDefined();
      expect(
        captured.scene?.getObjectByName("cathedral_overhead_canopy"),
      ).toBeDefined();
      expect(
        captured.scene?.getObjectByName("instanced_cathedral_columns"),
      ).toBeInstanceOf(InstancedMesh);
      expect(
        captured.scene?.getObjectByName("sanctuary_brazier_bronze_0"),
      ).toBeInstanceOf(Mesh);
      expect(fakeMats.materials.uPipPos.value.z).toBeCloseTo(
        arenaTileToWorld(bossPlaying.arena.pip.x, bossPlaying.arena.pip.y, 0.45)
          .z,
        4,
      );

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
        events: [
          {
            type: "bossDamaged",
            tick: 21,
            hpRemaining: 0,
            source: "ricochet_bubble",
            x: 7,
            y: 5,
          },
          { type: "bossDefeated", tick: 21, score: 50000 },
        ],
      });
      expect(fakeBackend.calls.render).toBe(5);
      // Only the plate that has just broken off is still there.
      const platesShown = [1, 2, 3].map(
        (i) =>
          captured.scene?.getObjectByName(`armor_plate_${String(i)}`)?.visible,
      );
      expect(platesShown).toEqual([true, false, false]);
      // The Kraken sinks, but the plate stays up in the water and turns on its own.
      const heightOf = (name: string): number =>
        captured.scene?.getObjectByName(name)?.getWorldPosition(new Vector3())
          .y ?? NaN;
      const standing = heightOf("kraken_mantle");
      const homeHeight = heightOf("armor_plate_1");
      for (let i = 0; i < 20; i += 1) {
        clockMs += 50;
        renderer.render({
          prevState: clearedBossState,
          currState: clearedBossState,
          alpha: 0.5,
          events: [],
        });
      }
      const sunk = standing - heightOf("kraken_mantle");
      expect(sunk).toBeGreaterThan(0.2);
      const plate = captured.scene?.getObjectByName("armor_plate_1");
      const unit = plate?.parent?.getWorldScale(new Vector3()).y ?? NaN;
      const flown = heightOf("armor_plate_1") - homeHeight;
      expect(
        Math.abs(flown - (planLoosePlate(1)?.up ?? NaN) * unit),
      ).toBeLessThan(0.12);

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
      expect(fakeBackend.calls.render).toBe(27);

      // Toggle camera mode, quality, and reducedMotion via setOptions
      renderer.setOptions({
        ...DEFAULT_RENDERER_OPTIONS,
        cameraMode: "overhead",
        quality: "balanced",
        reducedMotion: true,
      });
      expect(fakeBackend.calls.applyOptions).toBeGreaterThanOrEqual(2);
      expect(fakeBackend.calls.render).toBe(28);

      // Balanced quality detaches brazier PointLights while keeping wildlife/plankton counts & emissive flames live;
      // toggling back to high restores PointLights and reactive brazier intensity/color flares.
      expect(
        captured.scene?.getObjectByName("sanctuary_brazier_light_0"),
      ).toBeUndefined();
      const mantasInst = captured.scene?.getObjectByName(
        "instanced_manta_rays",
      );
      const fishInst = captured.scene?.getObjectByName("instanced_reef_fish");
      const planktonInst = captured.scene?.getObjectByName(
        "instanced_plankton_motes",
      );
      expect(mantasInst).toBeInstanceOf(InstancedMesh);
      expect(fishInst).toBeInstanceOf(InstancedMesh);
      expect(planktonInst).toBeInstanceOf(InstancedMesh);
      if (
        mantasInst instanceof InstancedMesh &&
        fishInst instanceof InstancedMesh &&
        planktonInst instanceof InstancedMesh
      ) {
        expect(mantasInst.count).toBe(3);
        expect(fishInst.count).toBe(92);
        expect(planktonInst.count).toBe(48);
      }

      const baseFlameHex = (
        (
          captured.scene?.getObjectByName("sanctuary_brazier_flame_0") as
            Mesh | undefined
        )?.material as MeshStandardMaterial | undefined
      )?.emissive.getHexString();
      renderer.setOptions({
        ...DEFAULT_RENDERER_OPTIONS,
        cameraMode: "overhead",
        quality: "high",
        reducedMotion: false,
      });
      const restoredLight = captured.scene?.getObjectByName(
        "sanctuary_brazier_light_0",
      );
      expect(restoredLight).toBeInstanceOf(PointLight);
      const baseIntensity =
        restoredLight instanceof PointLight ? restoredLight.intensity : 0;

      clockMs += 16.67;
      const flaredState: RunState = {
        ...bossPlaying,
        score: 1200,
        bonusMultiplier: 5,
      };
      renderer.render({
        prevState: bossPlaying,
        currState: flaredState,
        alpha: 0.5,
        events: [
          {
            type: "jewelFused",
            tick: 20,
            tiles: [{ x: 5, y: 5 }],
            points: 500,
            pattern: "edge",
          },
        ],
      });
      if (restoredLight instanceof PointLight) {
        expect(restoredLight.intensity).toBeGreaterThan(baseIntensity);
      }
      const flaredFlameMat = (
        captured.scene?.getObjectByName("sanctuary_brazier_flame_0") as
          Mesh | undefined
      )?.material as MeshStandardMaterial | undefined;
      expect(flaredFlameMat?.emissive.getHexString()).not.toBe(baseFlameHex);

      // Each pearl shines on its own: at x3 two are awake and two asleep.
      clockMs += 16.67;
      const pearlsAtThree: RunState = {
        ...bossPlaying,
        tick: bossPlaying.tick - 1,
        bonusMultiplier: 3,
      };
      renderer.render({
        prevState: pearlsAtThree,
        currState: pearlsAtThree,
        alpha: 1,
        events: [],
      });
      const glows = [0, 1, 2, 3].map((i) => {
        const pearl = captured.scene?.getObjectByName(
          `sanctuary_brazier_flame_${String(i)}`,
        );
        return pearl instanceof Mesh &&
          pearl.material instanceof MeshStandardMaterial
          ? pearl.material.emissiveIntensity
          : NaN;
      });
      expect(Math.min(...glows.slice(0, 2))).toBeGreaterThan(
        Math.max(...glows.slice(2)) + 1,
      );

      // The bright window and the light shafts stay under reduced motion, ahead of the viewer.
      renderer.setOptions({
        ...DEFAULT_RENDERER_OPTIONS,
        cameraMode: "third_person",
        reducedMotion: true,
      });
      const sunWindow = captured.scene?.getObjectByName(
        "cathedral_overhead_canopy",
      );
      expect(sunWindow?.visible).toBe(true);
      const toWindow = new Vector3()
        .subVectors(
          sunWindow?.position ?? new Vector3(),
          captured.camera?.position ?? new Vector3(),
        )
        .setY(0)
        .normalize();
      const viewDirection = new Vector3();
      captured.camera?.getWorldDirection(viewDirection);
      expect(toWindow.dot(viewDirection)).toBeGreaterThan(0.95);
      const shafts = Array.from({ length: 8 }, (_, i) =>
        captured.scene?.getObjectByName(`cathedral_god_ray_${String(i)}`),
      );
      expect(shafts.every((shaft) => shaft?.visible === true)).toBe(true);
      expect(
        shafts.filter((shaft) => (shaft?.scale.x ?? 0) > 3).length,
      ).toBeGreaterThanOrEqual(3);

      // Trigger ResizeObserver
      resizeRef.cb?.();
      expect(fakeBackend.calls.setSize).toBe(1);

      // The seabed, columns and terrace follow the quality setting during play.
      const verticesOf = (name: string): number => {
        const part = captured.scene?.getObjectByName(name);
        if (!(part instanceof Mesh)) {
          throw new Error(`Expected a mesh called ${name}`);
        }
        const { geometry } = part as Mesh;
        return geometry.getAttribute("position").count;
      };
      const terraceCastsShadow = (): boolean | undefined =>
        captured.scene?.getObjectByName("cathedral_temple_plinth")?.castShadow;
      const frameAt = (quality: "high" | "balanced"): number[] => {
        renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality });
        return [
          verticesOf("cathedral_seabed_bowl"),
          verticesOf("instanced_cathedral_columns"),
        ];
      };
      const [seabedHigh = 0, columnHigh = 0] = frameAt("high");
      expect(terraceCastsShadow()).toBe(true);
      const [seabedLight = 0, columnLight = 0] = frameAt("balanced");
      expect(terraceCastsShadow()).toBe(false);
      expect(seabedLight).toBeLessThan(seabedHigh / 2);
      expect(columnLight).toBeLessThan(columnHigh);
      expect(frameAt("high")).toEqual([seabedHigh, columnHigh]);

      // Fire on every tile of the Arena still shows on every tile.
      renderer.render({
        prevState: classicBase,
        currState: {
          ...classicBase,
          tick: 30,
          phase: "playing",
          arena: {
            ...classicBase.arena,
            explosions: Array.from(
              { length: ARENA_WIDTH * ARENA_HEIGHT },
              (_, i) => ({
                x: i % ARENA_WIDTH,
                y: Math.floor(i / ARENA_WIDTH),
                isCore: false,
                ticksRemaining: 5,
              }),
            ),
          },
        },
        alpha: 0,
        events: [],
      });
      const fire = captured.scene?.getObjectByName("instanced_explosions");
      expect(fire instanceof InstancedMesh ? fire.count : 0).toBe(
        ARENA_WIDTH * ARENA_HEIGHT * PUFFS_PER_TILE,
      );

      // Its light falls on the stone.
      expect(fakeMats.glow.peak).toBeGreaterThan(80);
      expect(fakeMats.glow.pearlPeak).toBeGreaterThan(80);

      // The floor mirrors what stands on it.
      expect(fakeMats.mirror.peak).toBeGreaterThan(80);

      // A blast bends the picture.
      expect(fakeBackend.waterBends.at(-1)).toBe(0);
      const stirred = fakeMats.ripples.count;
      renderer.render({
        prevState: classicBase,
        currState: classicBase,
        alpha: 0,
        events: [
          {
            type: "dynamiteDetonated",
            tick: classicBase.tick,
            entityId: 7,
            kind: "dynamite_std",
            x: 5,
            y: 5,
            blastTiles: [{ x: 5, y: 5 }],
          },
        ],
      });
      expect(fakeBackend.waterBends.at(-1)).toBe(1);
      expect(fakeMats.ripples.count).toBe(stirred + 1);
      // Less motion makes the water flat, once.
      renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true });
      renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true });
      expect(fakeMats.ripples.count).toBe(stirred + 2);
      renderer.setOptions(DEFAULT_RENDERER_OPTIONS);

      // Bubbles hide the change to the next Level, unless motion is reduced.
      expect(fakeBackend.dives.at(-1)).toBe(false);
      const almostOver = {
        prevState: classicBase,
        currState: { ...classicBase, phase: "level_clear" as const },
        alpha: 0,
        events: [],
        nextLevelInSec: 0.1,
      };
      renderer.render(almostOver);
      expect(fakeBackend.dives.at(-1)).toBe(true);
      // Another setting draws the same picture again, bubbles included.
      renderer.setOptions(DEFAULT_RENDERER_OPTIONS);
      expect(fakeBackend.dives.at(-1)).toBe(true);
      renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true });
      renderer.render(almostOver);
      expect(fakeBackend.dives.at(-1)).toBe(false);
      renderer.setOptions(DEFAULT_RENDERER_OPTIONS);

      // Waves don't follow the player into another Level or back in time.
      const hit: SimEvent = {
        type: "bubbleStopped",
        tick: classicBase.tick,
        entityId: 7,
        x: 5,
        y: 5,
      } as unknown as SimEvent;
      const show = (state: RunState, events: readonly SimEvent[]): void => {
        renderer.render({
          prevState: state,
          currState: state,
          alpha: 0,
          events,
        });
      };
      show(classicBase, [hit]);
      expect(fakeMats.ripples.count).toBe(stirred + 3);
      const earlier = { ...classicBase, tick: classicBase.tick - 1 };
      show(earlier, []);
      expect(fakeMats.ripples.count).toBe(stirred + 4);
      show(earlier, []);
      expect(fakeMats.ripples.count).toBe(stirred + 4);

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
    },
  );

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

  it(
    "exercises ModernRenderer entity sync, bossShieldMesh disposal, instanced colors/wall caps, and mount staleness races",
    { timeout: 30_000 },
    async () => {
      const win = new Window();
      const doc = win.document as unknown as Document;
      const container = doc.createElement("div"); // 0x0 clientWidth/clientHeight exercises the fallback viewport size
      const captured: { scene: Scene | null } = { scene: null };
      const resizeCallbacks: (() => void)[] = [];
      const roDisconnect = vi.fn();

      class FakeResizeObserver {
        constructor(cb: () => void) {
          resizeCallbacks.push(cb);
        }
        observe(): void {
          /* mock */
        }
        disconnect(): void {
          roDisconnect();
        }
      }
      vi.stubGlobal("ResizeObserver", FakeResizeObserver);

      try {
        const fakeMats = createFakeMaterials();
        const fakeBackend = createFakeBackend(doc, false);
        const renderer = new ModernRenderer({
          createBackend: (_el, scene) => {
            captured.scene = scene;
            return Promise.resolve(fakeBackend.backend);
          },
          createMaterials: () => fakeMats.materials,
        });

        // setOptions before mount() and reducedMotion=true + cameraMode="diorama"
        renderer.setOptions({
          ...DEFAULT_RENDERER_OPTIONS,
          reducedMotion: true,
          cameraMode: "diorama",
        });
        await renderer.mount(container);

        // Resize before first frame (lastFrame === null)
        resizeCallbacks[0]?.();
        expect(fakeBackend.calls.setSize).toBe(1);

        const scene = captured.scene;
        expect(scene).not.toBeNull();
        if (scene === null) {
          throw new Error("Expected scene");
        }

        // Verify wall caps remain intact on instanced walls & base colors on instanced materials are #ffffff
        const outerWalls = scene.getObjectByName("instanced_outer_walls");
        const innerWalls = scene.getObjectByName("instanced_inner_walls");
        const explosionsInst = scene.getObjectByName("instanced_explosions");
        expect(outerWalls).toBeInstanceOf(InstancedMesh);
        expect(innerWalls).toBeInstanceOf(InstancedMesh);
        expect(explosionsInst).toBeInstanceOf(InstancedMesh);
        if (
          outerWalls instanceof InstancedMesh &&
          innerWalls instanceof InstancedMesh &&
          explosionsInst instanceof InstancedMesh
        ) {
          const outerGeo = outerWalls.geometry as BufferGeometry;
          const innerGeo = innerWalls.geometry as BufferGeometry;
          outerGeo.computeBoundingBox();
          innerGeo.computeBoundingBox();
          const outerBox = outerGeo.boundingBox ?? new Box3();
          const innerBox = innerGeo.boundingBox ?? new Box3();
          expect(outerBox.max.y).toBeCloseTo(0.24, 4);
          expect(innerBox.max.y).toBeCloseTo(0.68, 4);
          expect(
            (outerWalls.material as MeshStandardMaterial).color.getHexString(),
          ).toBe("ffffff");
          expect(
            (
              explosionsInst.material as MeshStandardMaterial
            ).color.getHexString(),
          ).toBe("ffffff");
        }

        // Also verify real createSharedTslMaterials keeps caustic InstancedMesh base colors white across updates
        const realMats = createSharedTslMaterials(
          getModernThemePalette("act1_shallows"),
          resolveQualityPreset("high", false),
        );
        expect(realMats.reefCausticsFloor.color.getHexString()).toBe("ffffff");
        expect(realMats.reefCausticsWall.color.getHexString()).toBe("ffffff");
        realMats.update(
          1.5,
          getModernThemePalette("showcase_volcanic"),
          resolveQualityPreset("balanced", true),
        );
        expect(realMats.reefCausticsFloor.color.getHexString()).toBe("ffffff");
        expect(realMats.reefCausticsWall.color.getHexString()).toBe("ffffff");
        realMats.dispose();

        // Render rich frame exercising explosions, hollow-ring bubble, squid tentacles, trapped (warn/normal), incubating, inkTraps, pip move/push, calm boss
        const bossBase = createInitialRunState(SHOWCASE_LEVELS, {
          mode: "showcase",
          seed: 3,
          startLevelIndex: 2,
        });
        if (bossBase.arena.boss === undefined) {
          throw new Error("Expected boss");
        }

        const richState1: RunState = {
          ...bossBase,
          tick: 2,
          phase: "playing",
          arena: {
            ...bossBase.arena,
            pip: {
              ...bossBase.arena.pip,
              x: bossBase.arena.pip.x + 1,
              pushCooldownTicks: 0,
            },
            bubbles: {
              resting: bossBase.arena.bubbles.resting,
              sliding: [
                {
                  entityId: 701,
                  kind: "bounce1",
                  x: 4,
                  y: 5,
                  dir: "right",
                  remainingBounces: 0, // hollow ring branch!
                  launchGraceTicks: 0,
                  startMultiplier: 1,
                  slideKills: 0,
                  currentDeflections: 0,
                },
              ],
            },
            enemies: [
              {
                entityId: 710,
                archetype: "squid",
                state: "active",
                x: 9,
                y: 3,
                dir: "down",
                stateTicks: 0,
                cooldownTicks: 0,
                telegraphKind: "spit",
                telegraphTicksRemaining: 5,
              },
              {
                entityId: 711,
                archetype: "crab",
                state: "trapped",
                x: 3,
                y: 8,
                dir: "left",
                stateTicks: 5, // trappedWarning: true
                cooldownTicks: 0,
              },
              {
                entityId: 712,
                archetype: "crab",
                state: "trapped",
                x: 4,
                y: 8,
                dir: "right",
                stateTicks: 100, // trappedWarning: false
                cooldownTicks: 0,
              },
              {
                entityId: 713,
                archetype: "urchin",
                state: "incubating",
                x: 1,
                y: 2,
                dir: "up",
                stateTicks: 25,
                cooldownTicks: 0,
              },
            ],
            inkTraps: [
              {
                entityId: 720,
                x: 9,
                y: 4,
                dir: "down",
                hasBounced: true,
                ownerId: 710,
              },
            ],
            explosions: [
              { x: 5, y: 6, ticksRemaining: 4, isCore: true },
              { x: 6, y: 6, ticksRemaining: 4, isCore: false },
            ],
            boss: {
              ...bossBase.arena.boss,
              hp: 2,
              phase: 2,
              shieldTicks: 15,
              slamState: { status: "idle", activeLanes: [], ticksRemaining: 0 },
            },
          },
        };

        renderer.render({
          prevState: bossBase,
          currState: richState1,
          alpha: 0.5,
          events: [{ type: "pipMoved", tick: 2, x: 7, y: 10, dir: "right" }],
        });

        // Second frame with Pip pushing (animState === "push")
        renderer.render({
          prevState: richState1,
          currState: {
            ...richState1,
            tick: 3,
            arena: {
              ...richState1.arena,
              pip: { ...richState1.arena.pip, pushCooldownTicks: 7 },
            },
          },
          alpha: 0.5,
          events: [],
        });

        // Verify bossShieldMesh geometry and material are explicitly disposed on teardown
        const bossRoot = scene.getObjectByName("abyssal_kraken");
        expect(bossRoot).toBeDefined();
        const shieldGroup = bossRoot?.getObjectByName("cast_kraken_shield");
        expect(shieldGroup).toBeDefined();
        const shieldMeshes: {
          readonly geometry: BufferGeometry;
          readonly material: MeshBasicMaterial | MeshStandardMaterial;
        }[] = [];
        shieldGroup?.traverse((obj) => {
          if (
            obj instanceof Mesh &&
            (obj.material instanceof MeshBasicMaterial ||
              obj.material instanceof MeshStandardMaterial)
          ) {
            shieldMeshes.push({
              geometry: obj.geometry as BufferGeometry,
              material: obj.material,
            });
          }
        });
        const shieldMesh = shieldMeshes[0];
        expect(shieldMesh).toBeDefined();
        if (shieldMesh === undefined) {
          throw new Error("Expected cast_kraken_shield mesh");
        }
        const shieldGeoDisposeSpy = vi.spyOn(shieldMesh.geometry, "dispose");
        const shieldMatDisposeSpy = vi.spyOn(shieldMesh.material, "dispose");

        renderer.dispose();
        expect(shieldGeoDisposeSpy).toHaveBeenCalledTimes(1);
        expect(shieldMatDisposeSpy).toHaveBeenCalledTimes(1);
        expect(roDisconnect).toHaveBeenCalledTimes(1);
      } finally {
        vi.unstubAllGlobals();
      }

      // Exercise defaultObserveResize when ResizeObserver is undefined + createBackend rejection cleanup
      vi.stubGlobal("ResizeObserver", undefined);
      try {
        const failingRenderer = new ModernRenderer({
          createBackend: () => Promise.reject(new Error("GPU init failed")),
        });
        await expect(failingRenderer.mount(container)).rejects.toThrow(
          "GPU init failed",
        );

        // isMountStale() right after createBackend (loadManifestOnMount: false)
        const pendingBackendGate: {
          resolve: ((b: ModernRenderBackend) => void) | null;
        } = { resolve: null };
        const staleBackend = createFakeBackend(doc, false);
        const staleRenderer = new ModernRenderer({
          loadManifestOnMount: false,
          createBackend: () =>
            new Promise((resolve) => {
              pendingBackendGate.resolve = resolve;
            }),
          createMaterials: () => createFakeMaterials().materials,
        });
        const staleMount = staleRenderer.mount(container);
        await vi.waitFor(() => {
          expect(pendingBackendGate.resolve).not.toBeNull();
        });
        staleRenderer.dispose();
        pendingBackendGate.resolve?.(staleBackend.backend);
        await staleMount;
        expect(staleBackend.calls.dispose).toBe(1);

        // Remount race: second mount() invalidates first mount() after createBackend
        const firstGate: {
          resolve: ((b: ModernRenderBackend) => void) | null;
        } = { resolve: null };
        const firstBackend = createFakeBackend(doc, false);
        const secondBackend = createFakeBackend(doc, false);
        let backendCall = 0;
        const raceRenderer = new ModernRenderer({
          createBackend: () => {
            backendCall += 1;
            if (backendCall === 1) {
              return new Promise((resolve) => {
                firstGate.resolve = resolve;
              });
            }
            return Promise.resolve(secondBackend.backend);
          },
          createMaterials: () => createFakeMaterials().materials,
        });
        const mount1 = raceRenderer.mount(container);
        await vi.waitFor(() => {
          expect(firstGate.resolve).not.toBeNull();
        });
        const mount2 = raceRenderer.mount(container);
        firstGate.resolve?.(firstBackend.backend);
        await Promise.all([mount1, mount2]);
        expect(firstBackend.calls.dispose).toBe(1);
        expect(secondBackend.calls.dispose).toBe(0);
        expect(container.querySelector("canvas")).toBe(
          secondBackend.backend.canvas,
        );
        raceRenderer.dispose();

        // isMountStale() right before container.replaceChildren(...)
        const postScaffoldBackend = createFakeBackend(doc, false);
        const freshContainer = doc.createElement("div");
        let selfRef: ModernRenderer | null = null;
        const postScaffoldRenderer = new ModernRenderer({
          createBackend: () => Promise.resolve(postScaffoldBackend.backend),
          createMaterials: () => {
            selfRef?.dispose();
            return createFakeMaterials().materials;
          },
        });
        selfRef = postScaffoldRenderer;
        await postScaffoldRenderer.mount(freshContainer);
        expect(postScaffoldBackend.calls.dispose).toBe(1);
        expect(freshContainer.querySelector("canvas")).toBeNull();

        // extractModelGeo fallback when registry returns empty Group
        const emptyReg = new GlbModelRegistry();
        vi.spyOn(emptyReg, "createInstance").mockImplementation((modelId) => ({
          modelId,
          root: new Group(),
          isOverride: false,
          clips: [],
          subGroups: {
            body: null,
            limbs: null,
            telegraph: null,
            armorPlates: null,
            eyes: null,
            tentacles: null,
          },
          dispose: () => undefined,
        }));
        const fallbackGeoBackend = createFakeBackend(doc, false);
        const fallbackGeoRenderer = new ModernRenderer({
          modelRegistry: emptyReg,
          createBackend: () => Promise.resolve(fallbackGeoBackend.backend),
          createMaterials: () => createFakeMaterials().materials,
        });
        await fallbackGeoRenderer.mount(freshContainer);
        fallbackGeoRenderer.dispose();
        emptyReg.dispose();
      } finally {
        vi.unstubAllGlobals();
      }

      win.close();
    },
  );

  it("moves the camera relative to Pip through the fly-in, the camera blend, and a resize", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    const size = { w: 1280, h: 720 };
    Object.defineProperty(container, "clientWidth", { get: () => size.w });
    Object.defineProperty(container, "clientHeight", { get: () => size.h });
    const { backend } = createFakeBackend(doc, false);
    const captured: { camera: PerspectiveCamera | null } = { camera: null };
    const resizeRef: { cb: (() => void) | null } = { cb: null };
    let clockMs = 0;
    const renderer = new ModernRenderer({
      loadManifestOnMount: false,
      options: { ...DEFAULT_RENDERER_OPTIONS, cameraMode: "diorama" },
      nowMs: () => clockMs,
      createBackend: (_el, _scene, camera) => {
        captured.camera = camera;
        return Promise.resolve(backend);
      },
      createMaterials: () => createFakeMaterials().materials,
      observeResize: (_el, cb) => {
        resizeRef.cb = cb;
        return () => undefined;
      },
    });
    await renderer.mount(container);

    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const playFor = (sec: number): void => {
      for (let t = 0; t < sec; t += 0.05) {
        clockMs += 50;
        renderer.render({
          prevState: state,
          currState: state,
          alpha: 1,
          events: [],
        });
      }
    };
    const pip = arenaTileToWorld(state.arena.pip.x, state.arena.pip.y, 0.45);
    const distanceToPip = (): number =>
      captured.camera?.position.distanceTo(pip) ?? Number.NaN;

    playFor(0.05);
    const flyInStart = distanceToPip();
    playFor(1.6);
    const diorama = distanceToPip();
    expect(flyInStart - diorama).toBeGreaterThan(5);

    renderer.setOptions({
      ...DEFAULT_RENDERER_OPTIONS,
      cameraMode: "overhead",
    });
    playFor(0.5);
    const overhead = distanceToPip();
    expect(Math.abs(overhead - diorama)).toBeGreaterThan(0.1);

    // A narrow viewport pulls the camera back to keep the Arena in view.
    size.w = 480;
    resizeRef.cb?.();
    expect(distanceToPip()).toBeGreaterThan(overhead + 5);

    renderer.dispose();
    win.close();
  });

  it("films a shot of the Level close up, in focus and in slow motion", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const { backend } = createFakeBackend(doc, false);
    const focuses: (number | undefined)[] = [];
    const captured: { camera: PerspectiveCamera | null } = { camera: null };
    let clockMs = 0;
    const renderer = new ModernRenderer({
      loadManifestOnMount: false,
      nowMs: () => clockMs,
      createBackend: (_el, _scene, camera) => {
        captured.camera = camera;
        return Promise.resolve({
          ...backend,
          render: (focus?: number) => {
            focuses.push(focus);
          },
        });
      },
      createMaterials: () => createFakeMaterials().materials,
    });
    await renderer.mount(doc.createElement("div"));
    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const draw = (actionShot?: ActionShotCue): void => {
      clockMs += 16;
      renderer.render({
        prevState: state,
        currState: state,
        alpha: 1,
        events: [],
        ...(actionShot === undefined ? {} : { actionShot }),
      });
    };
    draw();
    expect(focuses.at(-1)).toBeUndefined();

    const hit = { x: 8, y: 5 };
    draw({
      target: hit,
      subject: hit,
      dir: "right",
      blast: false,
      progress: 0.5,
      timeScale: 0.22,
    });
    const distance =
      captured.camera?.position.distanceTo(arenaTileToWorld(hit.x, hit.y)) ??
      Number.NaN;
    expect(distance).toBeLessThan(6);
    expect(focuses.at(-1)).toBeGreaterThan(distance - 1);
    expect(focuses.at(-1)).toBeLessThan(distance + 1);

    draw();
    expect(focuses.at(-1)).toBeUndefined();
    renderer.dispose();
    win.close();
  });

  it("loads the override manifest by default, warns and falls back without it, and bakes override transforms into instanced tiles", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const fetchMock = vi.fn<typeof fetch>(() =>
      // Vite answers unknown paths with index.html and status 200.
      Promise.resolve(new Response("<!doctype html>", { status: 200 })),
    );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {
      // Silence expected fallback warning.
    });
    const errorSpy = vi.spyOn(console, "error");
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { backend } = createFakeBackend(doc, false);
      const renderer = new ModernRenderer({
        createBackend: () => Promise.resolve(backend),
        createMaterials: () => createFakeMaterials().materials,
      });
      const container = doc.createElement("div");
      await renderer.mount(container);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]?.[0]).toBe("/assets/models/manifest.json");
      expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
      expect(container.querySelector("canvas")).toBe(backend.canvas);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("using procedural 3D models"),
      );
      expect(errorSpy).not.toHaveBeenCalled();
      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }

    // The override's node sits off-centre and is scaled by its manifest entry.
    const registry = new GlbModelRegistry({
      fetchFn: (url) =>
        Promise.resolve(
          url.endsWith("manifest.json")
            ? Response.json({
                schemaVersion: 1,
                models: {
                  tile_wall_inner: {
                    src: "/assets/models/wall.glb",
                    scale: 0.5,
                    yOffset: 0.1,
                  },
                },
              })
            : new Response(encodeEmptyGlb()),
        ),
      parseGlbFn: () => {
        const mesh = new Mesh(new BoxGeometry(1, 1, 1));
        mesh.position.set(3, 4, 5);
        // A second part on top, without the index, normals and UVs the first one has.
        const cap = new Mesh(new BoxGeometry(0.5, 0.5, 0.5).toNonIndexed());
        cap.geometry.deleteAttribute("normal");
        cap.geometry.deleteAttribute("uv");
        cap.position.set(3, 4.75, 5);
        const scene = new Group();
        scene.add(mesh, cap);
        return Promise.resolve({ scene, animations: [] });
      },
    });
    const captured: { scene: Scene | null } = { scene: null };
    const { backend } = createFakeBackend(doc, false);
    const renderer = new ModernRenderer({
      modelRegistry: registry,
      createBackend: (_el, scene) => {
        captured.scene = scene;
        return Promise.resolve(backend);
      },
      createMaterials: () => createFakeMaterials().materials,
    });
    await renderer.mount(doc.createElement("div"));
    expect(registry.hasOverride("tile_wall_inner")).toBe(true);
    const walls = captured.scene?.getObjectByName("instanced_inner_walls");
    if (!(walls instanceof InstancedMesh)) {
      throw new Error("Expected instanced inner walls");
    }
    const geometry = walls.geometry as BufferGeometry;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    expect(box?.min.x).toBeCloseTo(-0.25);
    expect(box?.min.y).toBeCloseTo(0.1);
    expect(box?.min.z).toBeCloseTo(-0.25);
    expect(box?.max.x).toBeCloseTo(0.25);
    expect(box?.max.y).toBeCloseTo(0.85);
    expect(geometry.getAttribute("position").count).toBe(2 * 36);
    expect(geometry.getAttribute("normal").count).toBe(2 * 36);
    expect(box?.max.z).toBeCloseTo(0.25);
    renderer.dispose();
    registry.dispose();
    win.close();
  });

  it("frees the backend when the materials can't be built", async () => {
    const doc = new Window().document as unknown as Document;
    const fakeBackend = createFakeBackend(doc, false);
    const renderer = new ModernRenderer({
      loadManifestOnMount: false,
      createBackend: () => Promise.resolve(fakeBackend.backend),
      createMaterials: () => {
        throw new Error("no shaders");
      },
    });
    const container = doc.createElement("div");
    await expect(renderer.mount(container)).rejects.toThrow("no shaders");
    expect(fakeBackend.calls.dispose).toBe(1);
    expect(container.querySelector("canvas")).toBeNull();
    renderer.dispose();
  });

  it("keeps the ghost in the picture when only the options change", async () => {
    const doc = new Window().document as unknown as Document;
    const fakeBackend = createFakeBackend(doc, false);
    let scene: Scene | null = null;
    const renderer = new ModernRenderer({
      loadManifestOnMount: false,
      createBackend: (_el, created) => {
        scene = created;
        return Promise.resolve(fakeBackend.backend);
      },
      createMaterials: () => createFakeMaterials().materials,
      observeResize: () => () => undefined,
    });
    await renderer.mount(doc.createElement("div"));
    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    renderer.render({
      prevState: state,
      currState: state,
      alpha: 0,
      events: [],
      ghost: {
        x: 2,
        y: 3,
        facing: "left",
        moving: true,
        opacity: 0.4,
        byAgent: false,
      },
    });
    renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "balanced" });
    const drawn = scene as Scene | null;
    expect(drawn?.getObjectByName("ghost_pip")?.visible).toBe(true);
    renderer.dispose();
  });

  it("never resizes a drawn shadow map when the quality changes", async () => {
    const doc = new Window().document as unknown as Document;
    const fakeBackend = createFakeBackend(doc, false);
    const drawnSizes = new Map<DirectionalLight, number>();
    const disposed: DirectionalLight[] = [];
    const sizePerDraw: number[][] = [];

    const renderer = new ModernRenderer({
      createBackend: (_el, scene) =>
        Promise.resolve({
          ...fakeBackend.backend,
          render: () => {
            const suns: DirectionalLight[] = [];
            scene.traverse((obj) => {
              if (obj instanceof DirectionalLight && obj.castShadow) {
                suns.push(obj);
              }
            });
            for (const sun of suns) {
              if (!drawnSizes.has(sun)) {
                drawnSizes.set(sun, sun.shadow.mapSize.width);
                sun.addEventListener("dispose", () => disposed.push(sun));
              }
              // Resizing in place can leave static meshes on a destroyed texture.
              expect(sun.shadow.mapSize.width).toBe(drawnSizes.get(sun));
            }
            sizePerDraw.push(suns.map((sun) => sun.shadow.mapSize.width));
          },
        }),
      createMaterials: () => createFakeMaterials().materials,
      observeResize: () => () => undefined,
    });

    await renderer.mount(doc.createElement("div"));
    renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "high" });
    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    renderer.render({
      prevState: state,
      currState: state,
      alpha: 0,
      events: [],
    });
    // Each call redraws at once, so all of these can share one animation frame.
    renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "balanced" });
    renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "balanced" });
    renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "high" });

    expect(sizePerDraw).toEqual([[2048], [1024], [1024], [2048]]);
    const suns = [...drawnSizes.keys()];
    expect(suns).toHaveLength(3);
    expect(disposed).toEqual(suns.slice(0, 2));

    renderer.dispose();
    expect(disposed).toEqual(suns);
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

  it("renders score popups, capture rings, white bursts, and ambient bubbles in ModernRenderer and disposes cleanly", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    const captured: { scene: Scene | null } = { scene: null };
    const { backend } = createFakeBackend(doc, false);

    vi.stubGlobal("document", doc);
    try {
      const renderer = new ModernRenderer({
        loadManifestOnMount: false,
        createBackend: (_el, scene) => {
          captured.scene = scene;
          return Promise.resolve(backend);
        },
        createMaterials: () => createFakeMaterials().materials,
        observeResize: () => () => undefined,
      });
      await renderer.mount(container);

      const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 12,
      });
      renderer.render({
        prevState: base,
        currState: { ...base, tick: 10, phase: "playing" },
        alpha: 0,
        events: [
          {
            type: "enemyCrushed",
            tick: 10,
            entityId: 201,
            archetype: "crab",
            x: 5,
            y: 5,
            points: 400,
            comboCount: 2,
            bounces: 0,
            multiplier: 2,
          },
          {
            type: "enemyTrapped",
            tick: 10,
            entityId: 202,
            archetype: "jelly",
            x: 6,
            y: 5,
            source: "freeze",
          },
        ],
      });

      const scene = captured.scene;
      expect(scene).not.toBeNull();
      const rings: Object3D[] = [];
      const bursts: Object3D[] = [];
      const popups: Sprite[] = [];
      scene?.traverse((obj) => {
        if (obj.name === "vfx_capture_ring") {
          rings.push(obj);
        } else if (obj.name === "vfx_white_burst") {
          bursts.push(obj);
        } else if (obj instanceof Sprite && obj.name === "vfx_score_popup") {
          popups.push(obj as Sprite);
        }
      });

      expect(rings).toHaveLength(2);
      expect(rings[0]?.visible).toBe(true);
      expect(bursts).toHaveLength(1);
      expect(bursts[0]?.visible).toBe(true);
      expect(popups).toHaveLength(1);
      expect(popups[0]?.visible).toBe(true);
      expect(popups[0]?.material.map).not.toBeNull();

      // Next fast-forward render hides pooled VFX objects cleanly
      renderer.render({
        prevState: base,
        currState: { ...base, tick: 11, phase: "playing" },
        alpha: 0,
        events: [],
        simSpeedMultiplier: 2,
      });
      expect(rings[0]?.visible).toBe(false);
      expect(bursts[0]?.visible).toBe(false);
      expect(popups[0]?.visible).toBe(false);

      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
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

  it("burns down the fuse of Dynamite and lets the rings of a Bounce Bubble fly off", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    let scene: Scene | null = null;
    let nowMs = 0;
    vi.stubGlobal("document", doc);
    try {
      const renderer = new ModernRenderer({
        loadManifestOnMount: false,
        nowMs: () => nowMs,
        options: { ...DEFAULT_RENDERER_OPTIONS, quality: "high" },
        createBackend: (_el, created) => {
          scene = created;
          return Promise.resolve(createFakeBackend(doc, false).backend);
        },
        createMaterials: () => createFakeMaterials().materials,
        observeResize: () => () => undefined,
      });
      await renderer.mount(doc.createElement("div"));
      const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 7,
      });

      // The spark eats the fuse, and a mine that isn't lit has none.
      const showToys = (
        resting: RunState["arena"]["bubbles"]["resting"][number][number],
        sliding: RunState["arena"]["bubbles"]["sliding"] = [],
        tick = 1,
      ): void => {
        const state: RunState = {
          ...base,
          phase: "playing",
          tick,
          arena: {
            ...base.arena,
            bubbles: {
              resting: base.arena.bubbles.resting.map((row, ry) =>
                row.map((_, rx) => (ry === 4 && rx === 4 ? resting : null)),
              ),
              sliding,
            },
          },
        };
        nowMs += 100;
        renderer.render({
          prevState: state,
          currState: state,
          alpha: 1,
          events: [],
        });
      };
      const mine = (fuseTicksRemaining?: number) =>
        ({
          entityId: 912,
          kind: "dynamite_super",
          x: 4,
          y: 4,
          ...(fuseTicksRemaining === undefined ? {} : { fuseTicksRemaining }),
        }) as const;
      const partOf = (name: string): Object3D => {
        const found = scene?.getObjectByName(name);
        if (found === undefined) {
          throw new Error(`Expected ${name}`);
        }
        return found;
      };
      showToys(mine());
      expect(partOf("mine_spark").visible).toBe(false);
      expect(partOf("mine_hull").userData.burnt).toBe(0);
      showToys(mine(90));
      const top = partOf("mine_spark").position.y;
      expect(partOf("mine_spark").visible).toBe(true);
      showToys(mine(45));
      expect(partOf("mine_hull").userData.burnt).toBeCloseTo(0.5);
      expect(partOf("mine_spark").position.y).toBeLessThan(top - 0.1);

      // A ring flies off with a bounce, in the colour it had, and comes back at rest.
      const gold = { entityId: 920, kind: "bounce3" } as const;
      const slide = (remainingBounces: number) =>
        [
          {
            ...gold,
            x: 6,
            y: 6,
            dir: "right",
            remainingBounces,
            launchGraceTicks: 0,
            startMultiplier: 1,
            slideKills: 0,
            currentDeflections: 0,
          },
        ] as const;
      const rings = () =>
        [1, 2, 3].map((i) => partOf(`bounce_pip_${String(i)}`));
      showToys(null, slide(3));
      expect(rings().map((r) => r.userData.loose as number)).toEqual([0, 0, 0]);
      showToys(null, slide(2));
      const [first, , last] = rings();
      expect(first?.userData).toMatchObject({ loose: 0, tier: 2 });
      expect(last?.userData.tier).toBe(3);
      expect(last?.userData.loose).toBeGreaterThan(0);
      expect(last?.userData.loose).toBeLessThan(1);
      expect(last?.scale.x).toBeGreaterThan(1);
      for (let i = 0; i < 8; i += 1) showToys(null, slide(2));
      expect(last?.visible).toBe(false);
      for (let i = 0; i < 8; i += 1) showToys({ ...gold, x: 4, y: 4 });
      expect(rings().map((r) => r.visible)).toEqual([true, true, true]);
      expect(last?.scale.x).toBe(1);

      // After a jump back in time they are in place at once.
      showToys(null, slide(1), 9);
      showToys(null, slide(1), 10);
      showToys(null, slide(3), 2);
      expect(rings().map((r) => r.userData.loose as number)).toEqual([0, 0, 0]);

      // The parts of a custom model stay where its author put them.
      const spark = partOf("mine_spark");
      const authored = rings()[2];
      delete spark.userData.toyMaterial;
      delete authored?.userData.toyMaterial;
      spark.position.set(1, 2, 3);
      authored?.scale.setScalar(0.5);
      showToys(mine(45), slide(3));
      expect(spark.position.toArray()).toEqual([1, 2, 3]);
      expect(authored?.scale.x).toBe(0.5);
      expect(authored?.visible).toBe(true);

      // With reduced motion it is simply gone.
      renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true });
      showToys(null, slide(1));
      expect(rings().map((r) => r.visible)).toEqual([true, false, false]);

      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
  });

  it("batches resting Clear Bubbles and caustic floor puddles via InstancedMesh and toggles bronze PBR maps across presets", async () => {
    const fakeMats = createFakeMaterials();
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    const captured: { scene: Scene | null } = { scene: null };
    const { backend } = createFakeBackend(doc, false);

    vi.stubGlobal("document", doc);
    try {
      const renderer = new ModernRenderer({
        loadManifestOnMount: false,
        options: { ...DEFAULT_RENDERER_OPTIONS, quality: "high" },
        createBackend: (_el, scene) => {
          captured.scene = scene;
          return Promise.resolve(backend);
        },
        createMaterials: () => fakeMats.materials,
        observeResize: () => () => undefined,
      });
      await renderer.mount(container);

      const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 7,
      });
      const restingRows = base.arena.bubbles.resting.map((row, ry) =>
        row.map((_, rx): (typeof row)[number] => {
          if (ry === 5 && rx === 4) {
            return { entityId: 910, kind: "clear", x: 4, y: 5 };
          }
          if (ry === 5 && rx === 8) {
            return { entityId: 911, kind: "clear", x: 8, y: 5 };
          }
          if (ry === 4 && rx === 4) {
            return {
              entityId: 912,
              kind: "dynamite_super",
              x: 4,
              y: 4,
              fuseTicksRemaining: 12,
            };
          }
          if (ry === 3 && rx === 3) {
            return { entityId: 913, kind: "jewel", x: 3, y: 3 };
          }
          if (ry === 3 && rx === 4) {
            return { entityId: 914, kind: "jewel", x: 4, y: 3 };
          }
          if (ry === 2 && rx === 6) {
            return { entityId: 915, kind: "bounce1", x: 6, y: 2 };
          }
          return null;
        }),
      );
      const currState: RunState = {
        ...base,
        tick: 10,
        phase: "playing",
        arena: {
          ...base.arena,
          walls: base.arena.walls.map((r) => r.map(() => false)),
          pip: { ...base.arena.pip, x: 3, y: 5, facing: "right", alive: true },
          bubbles: { resting: restingRows, sliding: [] },
        },
      };
      renderer.render({
        prevState: base,
        currState,
        alpha: 0,
        events: [],
      });

      const scene = captured.scene;
      expect(scene).not.toBeNull();
      const clearInst = scene?.getObjectByName("instanced_clear_bubbles");
      const puddleInst = scene?.getObjectByName(
        "instanced_bubble_caustic_puddles",
      );
      const aimThread = scene?.getObjectByName("vfx_push_aim_thread");
      const aimRipple = scene?.getObjectByName("vfx_push_aim_ripples");
      const filigree = scene?.getObjectByName("jewel_filigree");

      expect(clearInst).toBeInstanceOf(InstancedMesh);
      if (!(clearInst instanceof InstancedMesh)) {
        throw new Error("Expected instanced_clear_bubbles InstancedMesh");
      }
      expect(clearInst.count).toBeGreaterThanOrEqual(2);

      expect(puddleInst).toBeInstanceOf(InstancedMesh);
      if (!(puddleInst instanceof InstancedMesh)) {
        throw new Error(
          "Expected instanced_bubble_caustic_puddles InstancedMesh",
        );
      }
      expect(puddleInst.count).toBeGreaterThanOrEqual(6);

      expect(scene?.getObjectByName("ghost_pip")?.visible).toBe(false);
      renderer.render({
        prevState: currState,
        currState,
        alpha: 0,
        events: [],
        ghost: {
          x: 9,
          y: 5,
          facing: "left",
          moving: true,
          opacity: 0.5,
          byAgent: true,
        },
      });
      const ghost = scene?.getObjectByName("ghost_pip");
      expect(ghost?.visible).toBe(true);
      expect(ghost?.position.x).toBeCloseTo(arenaTileToWorld(9, 5, 0).x);
      expect(ghost?.rotation.y).toBeCloseTo(yawForCardinalDir("left"));
      expect(fakeMats.ghost).toEqual({ opacity: 0.5, byAgent: true });

      expect(aimThread?.visible).toBe(true);
      if (!(aimRipple instanceof InstancedMesh)) {
        throw new Error("Expected vfx_push_aim_ripples InstancedMesh");
      }
      expect(aimRipple.count).toBe(1);
      expect(fakeMats.aim.tint).toBe("plain");

      // A Jewel that will fuse gets a ring, and so do the two that it meets.
      const jewels = base.arena.bubbles.resting.map(
        (row): (RestingBubble | null)[] => row.map(() => null),
      );
      const met = [
        [4, 5],
        [9, 4],
        [9, 3],
        [10, 5],
      ] as const;
      for (const [i, [x, y]] of met.entries()) {
        const row = jewels[y];
        if (row !== undefined) {
          const kind = i < 3 ? "jewel" : "clear";
          row[x] = { entityId: 970 + i, kind, x, y };
        }
      }
      const fusing: RunState = {
        ...currState,
        arena: {
          ...currState.arena,
          bubbles: { resting: jewels, sliding: [] },
        },
      };
      const aimed = { prevState: fusing, alpha: 1, events: [] };
      renderer.render({ ...aimed, currState: fusing });
      expect(fakeMats.aim.tint).toBe("fusion");
      expect(aimRipple.count).toBe(3);
      const rings = Array.from({ length: 3 }, (_, i) => {
        const matrix = new Matrix4();
        aimRipple.getMatrixAt(i, matrix);
        const { x, z } = new Vector3().setFromMatrixPosition(matrix);
        return worldToArenaTile(x, z);
      });
      expect(rings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ x: 9, y: 5 }),
          expect.objectContaining({ x: 9, y: 4 }),
          expect.objectContaining({ x: 9, y: 3 }),
        ]),
      );
      const asleep: RunState = { ...fusing, phase: "ready" };
      renderer.render({ ...aimed, currState: asleep });
      expect(aimRipple.count).toBe(0);
      expect(aimThread?.visible).toBe(false);
      renderer.render({ prevState: base, currState, alpha: 0, events: [] });

      expect(filigree).toBeInstanceOf(Mesh);
      if (
        !(filigree instanceof Mesh) ||
        !(filigree.material instanceof MeshStandardMaterial)
      ) {
        throw new Error("Expected jewel_filigree MeshStandardMaterial");
      }
      expect(filigree.material.normalMap).not.toBeNull();
      expect(filigree.material.roughnessMap).not.toBeNull();

      // Balanced does without the bronze maps.
      renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "balanced" });
      expect(filigree.material.normalMap).toBeNull();
      expect(filigree.material.roughnessMap).toBeNull();

      renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "high" });
      expect(filigree.material.normalMap).not.toBeNull();

      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
  });

  it("plans caldera magma cutout, bossPhaseChanged shatter bursts, Pip cavitation, and drives AnimationMixer on override clips", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    const captured: { scene: Scene | null } = { scene: null };
    const { backend } = createFakeBackend(doc, false);

    const bossBase = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 17,
      startLevelIndex: 2,
    });
    const prevMove: RunState = {
      ...bossBase,
      tick: 24,
      phase: "playing",
    };
    const currPlay: RunState = {
      ...prevMove,
      tick: 25,
      arena: {
        ...prevMove.arena,
        pip: { ...prevMove.arena.pip, x: prevMove.arena.pip.x + 0.5 },
        enemies: [
          {
            entityId: 991,
            archetype: "squid",
            state: "active",
            x: 3,
            y: 3,
            dir: "down",
            stateTicks: 0,
            cooldownTicks: 0,
            telegraphKind: "spit",
            telegraphTicksRemaining: 10,
          },
          {
            entityId: 992,
            archetype: "crab",
            state: "trapped",
            x: 5,
            y: 3,
            dir: "right",
            stateTicks: 15,
            cooldownTicks: 0,
          },
        ],
      },
    };

    const vfx = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      {
        prevState: prevMove,
        currState: currPlay,
        alpha: 0.5,
        events: [{ type: "bossPhaseChanged", tick: 25, phase: 2 }],
      },
      0.016,
      false,
    );
    const plan = planModernScene(
      { prevState: prevMove, currState: currPlay, alpha: 0.5, events: [] },
      vfx,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );
    expect(plan.calderaCenter).not.toBeNull();
    expect(vfx.bursts.some((b) => b.kind === "boss_hit")).toBe(true);
    // Pip cavitation micro-bubbles + Squid ink wisp particles included
    expect(plan.particles.length).toBeGreaterThan(2);

    vi.stubGlobal("document", doc);
    try {
      const fakeReg = new GlbModelRegistry();
      const origCreate = fakeReg.createInstance.bind(fakeReg);
      const overrideReg = {
        load: () => Promise.resolve({ overriddenCount: 1, warnings: [] }),
        dispose: () => {
          fakeReg.dispose();
        },
        createInstance: (id: Parameters<typeof origCreate>[0]) => {
          const baseInst = origCreate(id);
          if (id === "pip" || id === "ink_squid" || id === "abyssal_kraken") {
            const track = new NumberKeyframeTrack(
              ".position[y]",
              [0, 1],
              [0, 0.2],
            );
            return {
              ...baseInst,
              isOverride: true,
              clips: [new AnimationClip("move", 1, [track])],
            };
          }
          return baseInst;
        },
      };

      const renderer = new ModernRenderer({
        loadManifestOnMount: false,
        modelRegistry: overrideReg,
        options: { ...DEFAULT_RENDERER_OPTIONS, quality: "high" },
        createBackend: (_el, scene) => {
          captured.scene = scene;
          return Promise.resolve(backend);
        },
        createMaterials: () => createFakeMaterials().materials,
        observeResize: () => () => undefined,
      });
      await renderer.mount(container);

      renderer.render({
        prevState: prevMove,
        currState: currPlay,
        alpha: 0.5,
        events: [{ type: "bossPhaseChanged", tick: 25, phase: 2 }],
      });

      const scene = captured.scene;
      expect(scene).not.toBeNull();
      const rift = scene?.getObjectByName("kraken_caldera_rift");
      const rim = scene?.getObjectByName("kraken_caldera_rim");
      const underLight = scene?.getObjectByName("kraken_caldera_underlight");
      const shadowInst = scene?.getObjectByName(
        "instanced_actor_contact_shadows",
      );
      const squidMantle = scene?.getObjectByName("squid_mantle");
      let visibleTrappedBubbles = 0;
      scene?.traverse((obj) => {
        if (obj.name === "enemy_trapped_bubble" && obj.visible) {
          visibleTrappedBubbles += 1;
        }
      });

      expect(rift?.visible).toBe(true);
      expect(rim?.visible).toBe(true);
      expect(underLight).toBeInstanceOf(PointLight);
      expect(shadowInst).toBeInstanceOf(InstancedMesh);
      if (!(shadowInst instanceof InstancedMesh)) {
        throw new Error("Expected instanced_actor_contact_shadows");
      }
      expect(shadowInst.count).toBeGreaterThanOrEqual(3);

      expect(squidMantle).toBeInstanceOf(Mesh);
      if (
        !(squidMantle instanceof Mesh) ||
        !(squidMantle.material instanceof MeshStandardMaterial)
      ) {
        throw new Error("Expected squid_mantle MeshStandardMaterial");
      }
      expect(squidMantle.material.vertexColors).toBe(true);
      expect(squidMantle.material.emissiveIntensity).toBeGreaterThan(0.9);
      expect(visibleTrappedBubbles).toBe(1);

      // Switching to balanced detaches calderaUnderLight
      renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "balanced" });
      expect(
        scene?.getObjectByName("kraken_caldera_underlight"),
      ).toBeUndefined();

      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
  });

  it("isolates per-instance squid chromatophore glow and syncs Pip fin alpha/invisibility independently", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    const captured: { scene: Scene | null } = { scene: null };
    const { backend } = createFakeBackend(doc, false);

    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 9,
      startLevelIndex: 1,
    });

    const nodeFinMat = new MeshStandardNodeMaterial({
      color: "#FFD280",
      emissive: "#FF8C42",
      emissiveIntensity: 0.42,
      transparent: true,
      opacity: 0.78,
    });
    const fakeBundle = createFakeMaterials();
    const matsWithNodeFin = {
      ...fakeBundle.materials,
      finGossamerSss: nodeFinMat,
    };

    const baseState: RunState = {
      ...base,
      tick: 12,
      phase: "playing",
      arena: {
        ...base.arena,
        pip: {
          ...base.arena.pip,
          x: 4,
          y: 6,
          facing: "right",
          alive: true,
          invisTicks: 0,
        },
        enemies: [
          {
            entityId: 9101,
            archetype: "squid",
            state: "active",
            x: 7,
            y: 4,
            dir: "down",
            stateTicks: 0,
            cooldownTicks: 0,
            telegraphKind: "spit",
            telegraphTicksRemaining: 6,
          },
          {
            entityId: 9102,
            archetype: "squid",
            state: "active",
            x: 10,
            y: 4,
            dir: "down",
            stateTicks: 0,
            cooldownTicks: 0,
          },
        ],
      },
    };

    vi.stubGlobal("document", doc);
    try {
      const renderer = new ModernRenderer({
        loadManifestOnMount: false,
        options: { ...DEFAULT_RENDERER_OPTIONS, quality: "high" },
        createBackend: (_el, scene) => {
          captured.scene = scene;
          return Promise.resolve(backend);
        },
        createMaterials: () => matsWithNodeFin,
        observeResize: () => () => undefined,
      });
      await renderer.mount(container);

      // Frame 1: Pip visible + squid A spitting while squid B is idle
      renderer.render({
        prevState: baseState,
        currState: baseState,
        alpha: 0,
        events: [],
      });

      const scene = captured.scene;
      expect(scene).not.toBeNull();
      if (scene === null) {
        throw new Error("Expected mounted Three.js Scene");
      }

      const mantles: MeshStandardMaterial[] = [];
      scene.traverse((obj) => {
        if (
          obj.name === "squid_mantle" &&
          obj instanceof Mesh &&
          obj.material instanceof MeshStandardMaterial
        ) {
          mantles.push(obj.material);
        }
      });
      expect(mantles).toHaveLength(2);
      const [matA, matB] = mantles;
      if (matA === undefined || matB === undefined) {
        throw new Error("Expected two squid mantle materials");
      }
      expect(matA).not.toBe(matB);
      const intensities = [matA.emissiveIntensity, matB.emissiveIntensity].sort(
        (a, b) => a - b,
      );
      expect(intensities[0]).toBeCloseTo(0.18, 2);
      expect(intensities[1]).toBeGreaterThan(0.95);

      const pipTail = scene.getObjectByName("pip_tail_fin_right");
      expect(pipTail).toBeInstanceOf(Mesh);
      if (
        !(pipTail instanceof Mesh) ||
        !(pipTail.material instanceof MeshStandardNodeMaterial)
      ) {
        throw new Error("Expected pip_tail_fin_right MeshStandardNodeMaterial");
      }
      expect(pipTail.material).not.toBe(nodeFinMat);
      expect(pipTail.material.opacity).toBeCloseTo(0.78, 2);

      // Frame 2: Pip invisible -> Pip fin opacity & emissive change, shared nodeFinMat stays untouched
      const invisState: RunState = {
        ...baseState,
        tick: 14,
        arena: {
          ...baseState.arena,
          pip: {
            ...baseState.arena.pip,
            invisTicks: 60,
          },
        },
      };
      renderer.render({
        prevState: baseState,
        currState: invisState,
        alpha: 0,
        events: [],
      });

      expect(pipTail.material.transparent).toBe(true);
      expect(pipTail.material.opacity).toBeLessThan(0.5);
      expect(`#${pipTail.material.emissive.getHexString()}`).toBe("#d6a8ff");
      expect(nodeFinMat.opacity).toBeCloseTo(0.78, 2);
      expect(`#${nodeFinMat.emissive.getHexString()}`).toBe("#ff8c42");

      renderer.dispose();
    } finally {
      nodeFinMat.dispose();
      vi.unstubAllGlobals();
      win.close();
    }
  });

  it("plans shockwave/scorch/frost_sweep flashes, sliding-bubble slipstreams, combo/fusion/pearl/boss callouts, and disposes scorch pools", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    const captured: { scene: Scene | null } = { scene: null };
    const { backend } = createFakeBackend(doc, false);

    const bossBase = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 12,
      startLevelIndex: 2,
    });
    const prevPlay: RunState = { ...bossBase, tick: 40, phase: "playing" };
    const currPlay: RunState = {
      ...prevPlay,
      tick: 41,
      arena: {
        ...prevPlay.arena,
        bubbles: {
          ...prevPlay.arena.bubbles,
          sliding: [
            {
              entityId: 999,
              kind: "dynamite_std",
              x: 4,
              y: 5,
              dir: "right",
              remainingBounces: 0,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
              fuseTicksRemaining: 8,
            },
          ],
        },
      },
    };

    const kineticEvents: SimEvent[] = [
      {
        type: "bubblePopped",
        tick: 41,
        entityId: 1,
        kind: "clear",
        x: 3,
        y: 3,
        reason: "blast",
        points: 50,
      },
      {
        type: "enemyCrushed",
        tick: 41,
        entityId: 2,
        archetype: "crab",
        x: 5,
        y: 4,
        points: 1000,
        comboCount: 5,
        bounces: 0,
        multiplier: 4,
      },
      {
        type: "dynamiteDetonated",
        tick: 41,
        entityId: 3,
        kind: "dynamite_super",
        x: 6,
        y: 4,
        blastTiles: [
          { x: 6, y: 4 },
          { x: 7, y: 4 },
        ],
      },
      {
        type: "jewelFused",
        tick: 41,
        tiles: [{ x: 8, y: 4 }],
        points: 10000,
        pattern: "interior_line",
      },
      {
        type: "drifterCollected",
        tick: 41,
        entityId: 4,
        kind: "freeze",
        x: 9,
        y: 4,
        points: 500,
        pearlCompleted: true,
      },
      {
        type: "bossDamaged",
        tick: 41,
        hpRemaining: 1,
        source: "ricochet_bubble",
        x: 7,
        y: 5,
      },
      { type: "bossSlam", tick: 41, lanes: ["N"], tiles: [{ x: 7, y: 5 }] },
      { type: "bossDefeated", tick: 41, score: 50000 },
    ];

    const vfx = advanceModernVfxState(
      INITIAL_MODERN_VFX_STATE,
      {
        prevState: prevPlay,
        currState: currPlay,
        alpha: 0,
        events: kineticEvents,
      },
      0.05,
      false,
    );
    const plan = planModernScene(
      { prevState: prevPlay, currState: currPlay, alpha: 0, events: [] },
      vfx,
      DEFAULT_RENDERER_OPTIONS,
      false,
    );

    expect(plan.captureFlashes.some((f) => f.kind === "shockwave")).toBe(true);
    expect(plan.captureFlashes.some((f) => f.kind === "scorch")).toBe(true);
    expect(plan.captureFlashes.some((f) => f.kind === "frost_sweep")).toBe(
      true,
    );
    expect(plan.scorePopups.some((p) => p.label === "MEGA ×5!")).toBe(true);
    expect(plan.scorePopups.some((p) => p.label === "+10,000 FUSION!")).toBe(
      true,
    );
    expect(plan.scorePopups.some((p) => p.label === "1-UP PEARL!")).toBe(true);
    expect(plan.scorePopups.some((p) => p.label === "ARMOR SHATTER!")).toBe(
      true,
    );
    expect(plan.scorePopups.some((p) => p.label === "KRAKEN VANQUISHED!")).toBe(
      true,
    );
    expect(plan.particles.length).toBeGreaterThan(10);

    vi.stubGlobal("document", doc);
    try {
      const renderer = new ModernRenderer({
        loadManifestOnMount: false,
        options: { ...DEFAULT_RENDERER_OPTIONS, quality: "high" },
        createBackend: (_el, scene) => {
          captured.scene = scene;
          return Promise.resolve(backend);
        },
        createMaterials: () => createFakeMaterials().materials,
        observeResize: () => () => undefined,
      });
      await renderer.mount(container);
      renderer.render({
        prevState: prevPlay,
        currState: currPlay,
        alpha: 0,
        events: kineticEvents,
      });
      const scene = captured.scene;
      expect(scene?.getObjectByName("vfx_blast_scorch")).toBeInstanceOf(Mesh);
      expect(scene?.getObjectByName("vfx_score_popup")).toBeDefined();
      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
  });

  it("shows only the dynamic lights that are lit, stabilizes Pip transparency, keeps clear bubbles instanced, reuses parked entries, and warms up pipelines", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    const captured: { scene: Scene | null } = { scene: null };
    const { backend, calls } = createFakeBackend(doc, false);
    const warmUp = vi.fn();
    backend.warmUp = warmUp;

    const baseReg = new GlbModelRegistry();
    const createInstanceSpy = vi.spyOn(baseReg, "createInstance");

    const base = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 1,
      startLevelIndex: 1,
    });
    /** The Arena with that many lit Dynamites in its third row. */
    const withFuses = (fuses: number): RunState["arena"]["bubbles"] => ({
      ...base.arena.bubbles,
      resting: base.arena.bubbles.resting.map((row, y) =>
        y === 2
          ? row.map((cell, x) =>
              x < fuses
                ? {
                    entityId: 700 + x,
                    kind: "dynamite_std" as const,
                    x,
                    y,
                    fuseTicksRemaining: 40,
                  }
                : cell,
            )
          : row,
      ),
    });

    vi.stubGlobal("document", doc);
    try {
      const renderer = new ModernRenderer({
        loadManifestOnMount: false,
        modelRegistry: baseReg,
        options: { ...DEFAULT_RENDERER_OPTIONS, quality: "high" },
        createBackend: (_el, scene) => {
          captured.scene = scene;
          return Promise.resolve(backend);
        },
        createMaterials: () => createFakeMaterials().materials,
        observeResize: () => () => undefined,
      });

      await renderer.mount(container);
      const scene = captured.scene;
      expect(scene).not.toBeNull();
      if (scene === null) {
        throw new Error("Expected mounted Three.js Scene");
      }

      // Mount-time warm-up ran once and restored dynamic VFX pools cleanly.
      expect(warmUp).toHaveBeenCalledTimes(1);
      expect(calls.render).toBe(0);
      const clearInst = scene.getObjectByName(
        "instanced_clear_bubbles",
      ) as InstancedMesh;
      const fireInst = scene.getObjectByName(
        "instanced_explosions",
      ) as InstancedMesh;
      expect(clearInst.count).toBe(0);
      expect(fireInst.count).toBe(0);
      expect(scene.getObjectByName("vfx_capture_ring")?.visible).toBe(false);
      expect(scene.getObjectByName("vfx_blast_scorch")?.visible).toBe(false);
      expect(scene.getObjectByName("vfx_white_burst")?.visible).toBe(false);
      expect(scene.getObjectByName("vfx_score_popup")?.visible).toBe(false);

      const getDynamicLights = (): PointLight[] => {
        const lights: PointLight[] = [];
        for (const child of scene.children) {
          if (child instanceof PointLight && child.name === "") {
            lights.push(child);
          }
        }
        return lights;
      };

      // A light that is off would still cost time on every pixel of the Arena.
      const countAt = (fuses: number) => {
        const state: RunState = {
          ...base,
          phase: "playing",
          arena: {
            ...base.arena,
            bubbles: withFuses(fuses),
          },
        };
        renderer.render({
          prevState: state,
          currState: state,
          alpha: 0,
          events: [],
        });
        const lights = getDynamicLights();
        return {
          visible: lights.filter((l) => l.visible).length,
          lit: lights.filter((l) => l.intensity > 0).length,
        };
      };
      expect(countAt(0)).toEqual({ visible: 1, lit: 1 });
      for (const meshName of [
        "instanced_floor_tiles",
        "instanced_outer_walls",
        "instanced_inner_walls",
        "instanced_clear_bubbles",
        "instanced_bubble_caustic_puddles",
        "instanced_actor_contact_shadows",
        "instanced_manta_rays",
        "instanced_reef_fish",
        "instanced_plankton_motes",
      ]) {
        const inst = scene.getObjectByName(meshName) as InstancedMesh;
        expect(inst.visible, meshName).toBe(true);
        expect(inst.count, meshName).toBeGreaterThan(0);
      }
      expect(countAt(7)).toEqual({ visible: 8, lit: 8 });
      expect(countAt(2)).toEqual({ visible: 3, lit: 3 });

      // With the lighting of the real backend, that count changes no shader.
      const lightsNode = createArenaLighting(scene).getNode(scene);
      const shaderKey = (fuses: number) => {
        countAt(fuses);
        const shown: Light[] = [];
        scene.traverseVisible((o) => {
          if (o instanceof Light) shown.push(o);
        });
        lightsNode.setLights(shown);
        return lightsNode.customCacheKey();
      };
      expect(shaderKey(3)).toBe(shaderKey(0));
      expect(lightsNode.getBuiltinLights()).toHaveLength(3);

      // Balanced quality shows at most 4 dynamic lights.
      countAt(6);
      renderer.setOptions({
        ...DEFAULT_RENDERER_OPTIONS,
        quality: "balanced",
      });
      const balLights = getDynamicLights();
      expect(balLights.filter((l) => l.visible)).toHaveLength(4);
      expect(balLights.filter((l) => !l.visible)).toHaveLength(4);

      // Pip materials stay transparent across normal, invuln blink, and invisibility.
      const pipHull = scene.getObjectByName("pip_hull") as Mesh;
      const pipHullMat = pipHull.material as MeshStandardMaterial;
      // The window lights in the eyes fade along.
      const glintMats: MeshBasicMaterial[] = [];
      pipHull.parent?.traverse((o) => {
        const mat: unknown = o instanceof Mesh ? o.material : null;
        if (
          mat instanceof MeshBasicMaterial &&
          mat.userData.characterPart === "glint"
        ) {
          glintMats.push(mat);
        }
      });
      expect(glintMats).toHaveLength(2);
      const renderPip = (
        tick: number,
        invulnTicks: number,
        invisTicks: number,
      ): void => {
        const s: RunState = {
          ...base,
          tick,
          phase: "playing",
          arena: {
            ...base.arena,
            pip: { ...base.arena.pip, invulnTicks, invisTicks },
          },
        };
        renderer.render({ prevState: s, currState: s, alpha: 0, events: [] });
      };
      renderPip(10, 0, 0);
      expect(pipHullMat.transparent).toBe(true);
      expect(pipHullMat.opacity).toBe(1);
      renderPip(12, 30, 0);
      expect(pipHullMat.transparent).toBe(true);
      expect(pipHullMat.opacity).toBe(1);
      renderPip(16, 30, 0);
      expect(pipHullMat.transparent).toBe(true);
      expect(pipHullMat.opacity).toBeCloseTo(0.55, 2);
      renderPip(18, 0, 200);
      expect(pipHullMat.transparent).toBe(true);
      expect(pipHullMat.opacity).toBeCloseTo(0.45, 2);
      for (const mat of glintMats) {
        expect(mat.transparent).toBe(true);
        expect(mat.opacity).toBeCloseTo(0.45, 2);
      }

      // Sliding clear bubble stays inside instanced_clear_bubbles.
      const slidingState: RunState = {
        ...base,
        tick: 20,
        phase: "playing",
        arena: {
          ...base.arena,
          bubbles: {
            resting: base.arena.bubbles.resting.map((row) =>
              row.map(() => null),
            ),
            sliding: [
              {
                entityId: 888,
                kind: "clear",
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
      };
      renderer.render({
        prevState: slidingState,
        currState: slidingState,
        alpha: 0,
        events: [],
      });
      expect(clearInst.count).toBe(1);

      // Despawning and respawning an ink_trap reuses the parked entry instead of calling createInstance again.
      const trapBase: RunState = { ...base, tick: 30, phase: "playing" };
      const withTrap = (entityId: number): RunState => ({
        ...trapBase,
        tick: 30 + entityId,
        arena: {
          ...trapBase.arena,
          inkTraps: [
            {
              entityId,
              ownerId: 1,
              x: 4,
              y: 4,
              dir: "right",
              hasBounced: false,
            },
          ],
        },
      });
      const countTrapCreates = (): number =>
        createInstanceSpy.mock.calls.filter(([id]) => id === "ink_trap").length;
      const beforeTrap = countTrapCreates();
      renderer.render({
        prevState: withTrap(1),
        currState: withTrap(1),
        alpha: 0,
        events: [],
      });
      renderer.render({
        prevState: trapBase,
        currState: trapBase,
        alpha: 0,
        events: [],
      });
      renderer.render({
        prevState: withTrap(2),
        currState: withTrap(2),
        alpha: 0,
        events: [],
      });
      // Already warmed once on mount, so neither spawn calls createInstance again.
      expect(countTrapCreates()).toBe(beforeTrap);

      renderer.dispose();
      baseReg.dispose();
    } finally {
      createInstanceSpy.mockRestore();
      vi.unstubAllGlobals();
      win.close();
    }
  });

  it("swaps column ruin architectures on biome change, reuses matching crystal columns, and rebuilds on quality change", async () => {
    const win = new Window();
    const doc = win.document as unknown as Document;
    const container = doc.createElement("div");
    const captured: { scene: Scene | null } = { scene: null };
    const { backend } = createFakeBackend(doc, false);

    const makeThemeState = (
      theme:
        | "act1_shallows"
        | "act2_coral"
        | "act4_abyss"
        | "showcase_biolum"
        | "showcase_volcanic",
    ): RunState => {
      const base = createInitialRunState(SHOWCASE_LEVELS, {
        mode: "showcase",
        seed: 1,
        startLevelIndex: 0,
      });
      return {
        ...base,
        arena: { ...base.arena, theme },
      };
    };

    vi.stubGlobal("document", doc);
    try {
      const renderer = new ModernRenderer({
        loadManifestOnMount: false,
        options: { ...DEFAULT_RENDERER_OPTIONS, quality: "high" },
        createBackend: (_el, scene) => {
          captured.scene = scene;
          return Promise.resolve(backend);
        },
        createMaterials: () => createFakeMaterials().materials,
        observeResize: () => () => undefined,
      });

      await renderer.mount(container);
      const scene = captured.scene;
      expect(scene).not.toBeNull();
      if (scene === null) {
        throw new Error("Expected mounted Three.js Scene");
      }
      const shaftInst = scene.getObjectByName(
        "instanced_cathedral_columns",
      ) as InstancedMesh;

      const renderTheme = (
        theme:
          | "act1_shallows"
          | "act2_coral"
          | "act4_abyss"
          | "showcase_biolum"
          | "showcase_volcanic",
      ) => {
        const s = makeThemeState(theme);
        renderer.render({ prevState: s, currState: s, alpha: 0, events: [] });
        return shaftInst.geometry;
      };

      const templeGeo = renderTheme("act1_shallows");
      const basaltGeo = renderTheme("act2_coral");
      expect(basaltGeo).not.toBe(templeGeo);

      const abyssCrystalGeo = renderTheme("act4_abyss");
      expect(abyssCrystalGeo).not.toBe(basaltGeo);

      // Same ruin architecture ("crystal") reuses the existing column geometry.
      const biolumCrystalGeo = renderTheme("showcase_biolum");
      expect(biolumCrystalGeo).toBe(abyssCrystalGeo);

      const obsidianGeo = renderTheme("showcase_volcanic");
      expect(obsidianGeo).not.toBe(abyssCrystalGeo);

      // Quality change rebuilds column geometries in the new detail level.
      renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, quality: "balanced" });
      const obsidianLightGeo = renderTheme("showcase_volcanic");
      expect(obsidianLightGeo).not.toBe(obsidianGeo);

      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
  });
});
