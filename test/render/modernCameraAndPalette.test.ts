import { Color } from "three";
import { describe, expect, it } from "vitest";
import {
  CAMERA_FOV_DEG,
  CAMERA_NEAR,
  DIORAMA_PITCH_DEG,
  FLY_IN_DURATION_SEC,
  MAX_FOV_PUNCH_DEG,
  OVERHEAD_PITCH_DEG,
  THIRD_PERSON_FOV_DEG,
  THIRD_PERSON_PITCH_DEG,
  advanceCameraState,
  arenaTileToWorld,
  computeCameraDistance,
  computeCameraPose,
  computeEventFovPunch,
  computeEventTrauma,
  createInitialCameraState,
  projectWorldPointToNdc,
  worldToArenaTile,
  yawForCardinalDir,
  type ModernCameraState,
} from "../../src/render/modern/cameraPlanner.js";
import {
  BUBBLE_PEARLS,
  DYNAMITE_HULLS,
  MODERN_ENTITY_COLORS,
  MODERN_THEME_PALETTES,
  QUALITY_PRESETS,
  characterFill,
  getModernBounceColor,
  getModernThemePalette,
  luminance,
  pearlVeils,
  resolveQualityPreset,
  resolveSceneResolutionScale,
} from "../../src/render/modern/palette3d.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  nextCameraMode,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type LevelTheme,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

const THIRD_PERSON_OPTIONS = {
  ...DEFAULT_RENDERER_OPTIONS,
  cameraMode: "third_person" as const,
};

describe("Modern 3D palette, quality matrix, and camera planner", () => {
  it("gives characters the colours back that the light of a biome lacks", () => {
    expect(characterFill(MODERN_THEME_PALETTES.act1_shallows)).toEqual([
      0.1, 0.1, 0.1,
    ]);
    // Turquoise light has little red, so Pip the orange fish needs it most there.
    const [red, green, blue] = characterFill(
      MODERN_THEME_PALETTES.showcase_biolum,
    );
    expect(red).toBeGreaterThan(0.4);
    expect(red).toBeGreaterThan(Math.max(green, blue) + 0.08);
    for (const palette of Object.values(MODERN_THEME_PALETTES)) {
      for (const fill of characterFill(palette)) {
        expect(fill).toBeGreaterThanOrEqual(0.1);
        expect(fill).toBeLessThan(0.52);
      }
    }
  });

  it("provides curated 3D palettes for all 6 themes, bounce colors, and WebGL2 quality fallback", () => {
    const themes: readonly LevelTheme[] = [
      "act1_shallows",
      "act2_coral",
      "act3_kelp",
      "act4_abyss",
      "showcase_biolum",
      "showcase_volcanic",
    ];
    for (const theme of themes) {
      const p = getModernThemePalette(theme);
      expect(p).toBe(MODERN_THEME_PALETTES[theme]);
      expect(p.waterZenith).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.waterHorizon).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.waterDeep).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.seabed).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.causticTint).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.brazierColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.iblZenithColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.iblHorizonColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.iblNadirColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.iblWarmBounceColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.iblCoolBounceColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.colonnadeColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.coralPrimary).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.coralAccent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.kelpColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.godRayColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.canopyColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect([
        "snells_window",
        "biolum_spores",
        "hydrothermal_plumes",
      ]).toContain(p.canopyKind);
      expect(p.fogDensity).toBeGreaterThan(0);
      expect(p.ambientIntensity).toBeGreaterThanOrEqual(0.4);
      expect(p.ambientIntensity).toBeLessThanOrEqual(0.7);
      expect(p.causticArenaGain).toBeLessThan(p.causticOuterGain);
      expect(p.toneMappingExposure).toBeGreaterThanOrEqual(1);
      expect(p.toneMappingExposure).toBeLessThanOrEqual(1.14);
    }

    expect(CAMERA_NEAR).toBe(0.2);

    expect(getModernBounceColor(4)).toBe(getModernBounceColor(3));
    expect(getModernBounceColor(2)).not.toBe(getModernBounceColor(1));
    expect(getModernBounceColor(1)).not.toBe(getModernBounceColor(0));

    expect(resolveQualityPreset("high", false)).toBe(QUALITY_PRESETS.high);
    expect(resolveQualityPreset("balanced", false)).toBe(
      QUALITY_PRESETS.balanced,
    );
    expect(resolveQualityPreset("high", true)).toBe(QUALITY_PRESETS.balanced);
    expect(QUALITY_PRESETS.high.maxDpr).toBe(2);
    // On a 2x display High draws 1.5 pixels per CSS pixel and upscales; 1x stays native.
    expect(resolveSceneResolutionScale(QUALITY_PRESETS.high, 2)).toBe(0.75);
    expect(resolveSceneResolutionScale(QUALITY_PRESETS.high, 1.25)).toBe(0.8);
    expect(resolveSceneResolutionScale(QUALITY_PRESETS.high, 1)).toBe(1);
    expect(resolveSceneResolutionScale(QUALITY_PRESETS.balanced, 1.5)).toBe(1);
    expect(QUALITY_PRESETS.high.shadowMapSize).toBe(2048);
    expect(QUALITY_PRESETS.high.gtaoResolutionScale).toBe(0.5);
    expect(QUALITY_PRESETS.high.gtaoSamples).toBe(8);
    expect(QUALITY_PRESETS.high.bloomStrength).toBe(0.36);
    expect(QUALITY_PRESETS.high.bloomRadius).toBe(0.44);
    expect(QUALITY_PRESETS.high.bloomThreshold).toBe(0.82);
    expect(QUALITY_PRESETS.high.maxDynamicLights).toBe(8);
    expect(QUALITY_PRESETS.balanced.maxDpr).toBe(1.5);
    expect(QUALITY_PRESETS.balanced.shadowMapSize).toBe(1024);
    expect(QUALITY_PRESETS.balanced.maxDynamicLights).toBe(4);
  });

  it("maps arena tile coordinates and cardinal yaws in right-handed Y-up space", () => {
    const middle = { x: (ARENA_WIDTH - 1) / 2, y: (ARENA_HEIGHT - 1) / 2 };
    const center = arenaTileToWorld(middle.x, middle.y, 0.5);
    expect(center).toEqual({ x: 0, y: 0.5, z: 0 });
    expect(worldToArenaTile(center.x, center.z)).toEqual(middle);

    const topLeft = arenaTileToWorld(0, 0);
    expect(topLeft).toEqual({ x: -middle.x, y: 0, z: -middle.y });
    expect(worldToArenaTile(topLeft.x, topLeft.z)).toEqual({ x: 0, y: 0 });

    expect(yawForCardinalDir("down")).toBe(0);
    expect(yawForCardinalDir("right")).toBeCloseTo(Math.PI / 2);
    expect(yawForCardinalDir("up")).toBeCloseTo(Math.PI);
    expect(yawForCardinalDir("left")).toBeCloseTo(-Math.PI / 2);
  });

  it("frames the full 18x13 arena within NDC bounds at 62° diorama and 85° overhead across aspect ratios", () => {
    const aspects = [16 / 9, 576 / 416, 0.85, Number.NaN];
    for (const aspect of aspects) {
      const safeAspect =
        Number.isFinite(aspect) && aspect > 0.25 ? aspect : 16 / 9;
      for (const mode of ["diorama", "overhead"] as const) {
        const camState = {
          ...createInitialCameraState(mode, true),
          flyInElapsedSec: FLY_IN_DURATION_SEC,
        };
        const pose = computeCameraPose(camState, aspect, true);
        expect(pose.fovDeg).toBe(CAMERA_FOV_DEG);
        expect(pose.pitchDeg).toBeCloseTo(
          mode === "diorama" ? DIORAMA_PITCH_DEG : OVERHEAD_PITCH_DEG,
          5,
        );
        expect(pose.distance).toBeGreaterThan(
          computeCameraDistance(safeAspect, pose.pitchDeg) * 0.99,
        );

        const corners = [
          arenaTileToWorld(-1, -1, 0.85),
          arenaTileToWorld(ARENA_WIDTH, -1, 0.85),
          arenaTileToWorld(-1, ARENA_HEIGHT, 0),
          arenaTileToWorld(ARENA_WIDTH, ARENA_HEIGHT, 0),
        ];
        for (const corner of corners) {
          const ndc = projectWorldPointToNdc(corner, pose, aspect);
          expect(Math.abs(ndc.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(ndc.y)).toBeLessThanOrEqual(1);
          expect(ndc.z).toBeGreaterThan(pose.near);
        }
      }
    }
  });

  it("sinks into the next Level from above, and only after the Level before it", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const at = (levelIndex: number): RenderFrame => {
      const state = {
        ...base,
        levelIndex,
        levelId: `classic-0${String(levelIndex)}`,
      };
      return { prevState: state, currState: state, alpha: 0, events: [] };
    };
    const cleared: RenderFrame = {
      ...at(1),
      currState: { ...at(1).currState, phase: "level_clear" },
    };
    for (const cameraMode of ["diorama", "third_person"] as const) {
      const options = { ...DEFAULT_RENDERER_OPTIONS, cameraMode };
      const enter = (levelIndex: number, reducedMotion = false, speed = 1) => {
        const opts = { ...options, reducedMotion };
        let state = createInitialCameraState(cameraMode, reducedMotion);
        state = advanceCameraState(state, at(1), 0.016, opts);
        state = advanceCameraState(state, cleared, 2, opts);
        const next = { ...at(levelIndex), simSpeedMultiplier: speed };
        return advanceCameraState(state, next, 0.016, opts);
      };
      const poseOf = (state: ModernCameraState) =>
        computeCameraPose(state, 16 / 9, false);
      const plain = poseOf(enter(0));
      let state = enter(2);
      const dive = poseOf(state);
      expect(dive.position.y).toBeGreaterThan(plain.position.y + 4);
      expect(dive.lookAt.y).toBeGreaterThan(plain.lookAt.y + 2);

      // It comes down without a bounce and is there before play starts.
      let height = dive.position.y;
      for (let i = 0; i < 76; i += 1) {
        state = advanceCameraState(state, at(2), 1 / 60, options);
        const { lookAt } = poseOf(state);
        expect(lookAt.y).toBeLessThanOrEqual(dive.lookAt.y);
        height = poseOf(state).position.y;
      }
      expect(height).toBeLessThan(dive.position.y - 2);
      expect(poseOf(state).lookAt.y).toBeCloseTo(
        cameraMode === "diorama" ? 0.12 : 1.98,
        3,
      );
      expect(enter(2, true).isDive).toBe(false);
      expect(enter(2, false, 2).isDive).toBe(false);
    }
  });

  it("executes 1.5s ready fly-in, smooth 62°<->85° transition, event trauma shake, and reducedMotion snap", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const frame0 = {
      prevState: base,
      currState: base,
      alpha: 0,
      events: [] as SimEvent[],
    };

    const dioramaOpts = {
      ...DEFAULT_RENDERER_OPTIONS,
      cameraMode: "diorama" as const,
    };
    let state = createInitialCameraState("diorama", false);
    state = advanceCameraState(state, frame0, 0.016, dioramaOpts);
    expect(state.flyInElapsedSec).toBeCloseTo(0.016, 4);

    const startPose = computeCameraPose(state, 16 / 9, false);
    expect(startPose.pitchDeg).toBeLessThan(DIORAMA_PITCH_DEG);
    expect(startPose.position.x).not.toBe(0);

    // Complete 1.5s fly-in
    for (let i = 0; i < 20; i += 1) {
      state = advanceCameraState(state, frame0, 0.1, dioramaOpts);
    }
    expect(state.flyInElapsedSec).toBe(FLY_IN_DURATION_SEC);
    const settledPose = computeCameraPose(state, 16 / 9, false);
    expect(settledPose.pitchDeg).toBeCloseTo(DIORAMA_PITCH_DEG, 4);
    expect(settledPose.position.x).toBeCloseTo(0, 4);

    // Blend to overhead and back
    const overheadOpts = {
      ...DEFAULT_RENDERER_OPTIONS,
      cameraMode: "overhead" as const,
    };
    state = advanceCameraState(state, frame0, 0.1, overheadOpts);
    expect(state.blendProgress).toBeGreaterThan(0);
    expect(state.blendProgress).toBeLessThan(1);
    for (let i = 0; i < 4; i += 1) {
      state = advanceCameraState(state, frame0, 0.1, overheadOpts);
    }
    expect(state.blendProgress).toBe(1);
    state = advanceCameraState(state, frame0, 0.1, dioramaOpts);
    expect(state.blendProgress).toBeLessThan(1);

    // Heavy SimEvents induce trauma shake that decays and resets on level/tick reset
    const heavyEvents: SimEvent[] = [
      {
        type: "enemyCrushed",
        tick: 1,
        entityId: 1,
        archetype: "urchin",
        x: 5,
        y: 5,
        points: 100,
        comboCount: 1,
        bounces: 0,
        multiplier: 1,
      },
      {
        type: "enemyCrushed",
        tick: 1,
        entityId: 2,
        archetype: "crab",
        x: 5,
        y: 5,
        points: 200,
        comboCount: 3,
        bounces: 0,
        multiplier: 2,
      },
      {
        type: "jewelFused",
        tick: 1,
        tiles: [{ x: 1, y: 1 }],
        points: 10000,
        pattern: "edge",
      },
      {
        type: "dynamiteDetonated",
        tick: 1,
        entityId: 4,
        kind: "dynamite_std",
        x: 4,
        y: 4,
        blastTiles: [],
      },
      {
        type: "dynamiteDetonated",
        tick: 1,
        entityId: 5,
        kind: "dynamite_super",
        x: 4,
        y: 4,
        blastTiles: [],
      },
      { type: "pipDied", tick: 1, x: 3, y: 3, cause: "enemy" },
      {
        type: "bossDamaged",
        tick: 1,
        hpRemaining: 2,
        source: "ricochet_bubble",
        x: 6,
        y: 5,
      },
      { type: "bossDefeated", tick: 1, score: 50000 },
    ];
    expect(computeEventTrauma(heavyEvents)).toBe(0.75);
    expect(
      computeEventTrauma([
        { type: "pipMoved", tick: 1, x: 2, y: 2, dir: "right" },
      ]),
    ).toBe(0);

    // Advance camera when already in playing phase and fly-in finished
    state = advanceCameraState(
      state,
      {
        prevState: base,
        currState: { ...base, phase: "playing", tick: 1 },
        alpha: 0,
        events: [],
      },
      0.016,
      dioramaOpts,
    );
    expect(state.flyInElapsedSec).toBe(FLY_IN_DURATION_SEC);

    state = advanceCameraState(
      state,
      {
        prevState: base,
        currState: { ...base, tick: 1 },
        alpha: 0,
        events: heavyEvents.slice(4, 5),
      },
      0.05,
      dioramaOpts,
    );
    expect(state.trauma).toBeGreaterThan(0.4);
    const shakenPose = computeCameraPose(state, 16 / 9, false);
    expect(Math.abs(shakenPose.shakeRollRad)).toBeGreaterThanOrEqual(0);

    // Level change resets fly-in and trauma
    state = advanceCameraState(
      state,
      {
        prevState: base,
        currState: { ...base, levelId: "classic-02", tick: 0 },
        alpha: 0,
        events: [],
      },
      0.016,
      dioramaOpts,
    );
    expect(state.trauma).toBe(0);
    expect(state.flyInElapsedSec).toBeCloseTo(0.016, 4);

    // ReducedMotion snaps camera instantly with zero trauma
    const reduced = advanceCameraState(
      state,
      {
        prevState: base,
        currState: { ...base, levelId: "classic-02", tick: 2 },
        alpha: 0,
        events: heavyEvents,
      },
      0.016,
      { ...overheadOpts, reducedMotion: true },
    );
    expect(reduced.trauma).toBe(0);
    expect(reduced.blendProgress).toBe(1);
    expect(reduced.flyInElapsedSec).toBe(FLY_IN_DURATION_SEC);
  });

  it("frames panoramic 18° 3rd-person follow-cam, Q/E 90° orbit, boss-pull, FOV punch, and nextCameraMode cycle", () => {
    expect(nextCameraMode("third_person")).toBe("diorama");
    expect(nextCameraMode("diorama")).toBe("overhead");
    expect(nextCameraMode("overhead")).toBe("third_person");

    const bossRun = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 3,
      startLevelIndex: 2,
    });
    const playingBoss = {
      ...bossRun,
      phase: "playing" as const,
      tick: 12,
      arena: {
        ...bossRun.arena,
        pip: { ...bossRun.arena.pip, x: 7, y: 10, facing: "right" as const },
      },
    };
    const frame = {
      prevState: playingBoss,
      currState: playingBoss,
      alpha: 0,
      events: [
        {
          type: "enemyCrushed" as const,
          tick: 12,
          entityId: 1,
          archetype: "crab" as const,
          x: 7,
          y: 5,
          points: 400,
          comboCount: 4,
          bounces: 0,
          multiplier: 2 as const,
        },
      ],
    };

    let state = createInitialCameraState("third_person", false);
    for (let i = 0; i < 20; i += 1) {
      state = advanceCameraState(
        state,
        { ...frame, events: i === 19 ? frame.events : [] },
        0.1,
        THIRD_PERSON_OPTIONS,
      );
    }
    const pose = computeCameraPose(state, 16 / 9, false);
    expect(pose.pitchDeg).toBeCloseTo(THIRD_PERSON_PITCH_DEG, 1);
    expect(pose.fovDeg).toBeGreaterThan(THIRD_PERSON_FOV_DEG);
    expect(pose.fovDeg).toBeLessThanOrEqual(
      THIRD_PERSON_FOV_DEG + MAX_FOV_PUNCH_DEG,
    );

    // Pip sits cleanly in the lower portion of the frame (NDC Y < 0)
    const pipWorld = arenaTileToWorld(7, 10, 0.45);
    const pipNdc = projectWorldPointToNdc(pipWorld, pose, 16 / 9);
    expect(pipNdc.y).toBeLessThan(0);
    expect(pipNdc.y).toBeGreaterThan(-0.95);

    // Orbit Q (+90° CCW) eases smoothly toward PI/2
    const orbited = advanceCameraState(state, { ...frame, events: [] }, 0.14, {
      ...DEFAULT_RENDERER_OPTIONS,
      cameraYawSteps: 1,
    });
    expect(orbited.orbitYawRad).toBeGreaterThan(0);
    expect(orbited.orbitYawRad).toBeLessThan(Math.PI * 0.5);

    // Reduced motion snaps orbit and zeroes FOV punch
    expect(computeEventFovPunch(frame.events)).toBeGreaterThan(1.5);
    const snapped = advanceCameraState(state, frame, 0.016, {
      ...DEFAULT_RENDERER_OPTIONS,
      reducedMotion: true,
      cameraYawSteps: -1,
    });
    expect(snapped.orbitYawRad).toBeCloseTo(-Math.PI * 0.5, 5);
    expect(snapped.fovPunchDeg).toBe(0);

    // Repeated Q presses (steps 0 -> 1 -> 2 -> 3 -> 0) step +90° across the ±PI seam without -270° unwind
    let cam = advanceCameraState(state, { ...frame, events: [] }, 0.5, {
      ...DEFAULT_RENDERER_OPTIONS,
      reducedMotion: true,
      cameraYawSteps: 2,
    });
    expect(Math.abs(cam.orbitYawRad)).toBeCloseTo(Math.PI, 5);

    for (const targetSteps of [3, 0, 1]) {
      const prevYaw = cam.orbitYawRad;
      cam = advanceCameraState(cam, { ...frame, events: [] }, 0.08, {
        ...DEFAULT_RENDERER_OPTIONS,
        cameraYawSteps: targetSteps,
      });
      const signedStep = Math.atan2(
        Math.sin(cam.orbitYawRad - prevYaw),
        Math.cos(cam.orbitYawRad - prevYaw),
      );
      expect(signedStep).toBeGreaterThan(0.1);
      expect(signedStep).toBeLessThan(Math.PI * 0.5);
      // Snap to target before next 90° increment
      cam = advanceCameraState(cam, { ...frame, events: [] }, 0.016, {
        ...DEFAULT_RENDERER_OPTIONS,
        reducedMotion: true,
        cameraYawSteps: targetSteps,
      });
    }
  });

  it.each(Object.values(MODERN_THEME_PALETTES))(
    "keeps every Bubble at least 3:1 brighter than the floor of $theme",
    (palette) => {
      const luminanceOf = (hex: string): number => {
        const { r, g, b } = new Color(hex);
        return luminance(r, g, b);
      };
      const floor = Math.max(
        luminanceOf(palette.floorPrimary),
        luminanceOf(palette.floorAlt),
      );
      for (const color of [
        ...Object.values(BUBBLE_PEARLS).map(({ core }) => core),
        ...Object.values(DYNAMITE_HULLS),
        MODERN_ENTITY_COLORS.jewel,
      ]) {
        const contrast = (luminanceOf(color) + 0.05) / (floor + 0.05);
        expect(contrast, color).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it.each(Object.values(BUBBLE_PEARLS))(
    "tints the pearl $core without making it any darker",
    ({ core, veil }) => {
      const { r, g, b } = new Color(core);
      const plain = luminance(r, g, b);
      const veils = Object.values(pearlVeils(core));
      expect(new Set(veils.map((c) => c.toArray().join())).size).toBe(4);
      for (const tint of veils) {
        const seen = new Color(1, 1, 1).lerp(tint, veil);
        expect(luminance(r * seen.r, g * seen.g, b * seen.b)).toBeCloseTo(
          plain,
          6,
        );
      }
    },
  );
});
