import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  CAMERA_FOV_DEG,
  FLY_IN_DURATION_SEC,
  OPENING_SWOOP_SEC,
  advanceCameraState,
  computeCameraPose,
  createInitialCameraState,
  isWithinThirdPersonReach,
  projectWorldPointToNdc,
  type ModernCameraState,
} from "../../src/render/modern/cameraPlanner.js";
import { turnToward } from "../../src/render/modern/castPosePlanner.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
  planModernScene,
  type PlannedPip3d,
} from "../../src/render/modern/vfxPlanner3d.js";
import {
  TITLE_EMBLEM_HEIGHT,
  TITLE_EMBLEM_WIDTH,
} from "../../src/render/retro/titleScreenArt.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import { SHOWCASE_LEVELS, createInitialRunState } from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

const ASPECT = 16 / 9;
const FRAME_SEC = 1 / 60;
const classic = createInitialRunState(ACT1_CLASSIC_LEVELS, {
  mode: "classic",
  seed: 1,
});
const showcase = createInitialRunState(SHOWCASE_LEVELS, {
  mode: "showcase",
  seed: 1,
});

function still(state = classic, openingShot = false): RenderFrame {
  return {
    prevState: state,
    currState: state,
    alpha: 1,
    events: [],
    ...(openingShot ? { openingShot } : {}),
  };
}

function run(
  from: ModernCameraState,
  frame: RenderFrame,
  seconds: number,
  reducedMotion = false,
): ModernCameraState {
  let state = from;
  for (let t = 0; t < seconds; t += FRAME_SEC) {
    state = advanceCameraState(state, frame, FRAME_SEC, {
      ...DEFAULT_RENDERER_OPTIONS,
      reducedMotion,
    });
  }
  return state;
}

describe("opening shot behind the Modern Title Screen", () => {
  it("drifts over the near edge of the Arena with Pip in the picture and nothing in front of the lens", () => {
    let state = createInitialCameraState("diorama");
    const xs: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      state = run(state, still(classic, true), 2);
      const pose = computeCameraPose(state, ASPECT, false);
      xs.push(pose.position.x);
      expect(pose.position.y).toBeGreaterThan(1.5);
      expect(
        isWithinThirdPersonReach(pose.position.x, pose.position.z, 0),
      ).toBe(true);
      const { pip } = planModernScene(
        still(classic, true),
        INITIAL_MODERN_VFX_STATE,
        DEFAULT_RENDERER_OPTIONS,
        false,
      );
      const seen = projectWorldPointToNdc(
        { x: pip.x, y: 0.45, z: pip.z },
        pose,
        ASPECT,
      );
      expect(Math.abs(seen.x)).toBeLessThan(0.6);
      // Between the menu and the bottom edge.
      expect(seen.y).toBeGreaterThan(-0.95);
      expect(seen.y).toBeLessThan(-0.5);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(3);
  });

  it("swoops down to the Arena without a jump, also when another Level starts", () => {
    for (const next of [classic, showcase]) {
      let state = run(
        createInitialCameraState("diorama"),
        still(classic, true),
        3,
      );
      let last = computeCameraPose(state, ASPECT, false).position;
      for (let t = 0; t < OPENING_SWOOP_SEC + 0.2; t += FRAME_SEC) {
        state = run(state, still(next), FRAME_SEC);
        const { position } = computeCameraPose(state, ASPECT, false);
        expect(
          Math.hypot(
            position.x - last.x,
            position.y - last.y,
            position.z - last.z,
          ),
        ).toBeLessThan(1);
        last = position;
      }
      expect(state.openingWeight).toBe(0);
      expect(state.openingSec).toBe(0);
      expect(state.flyInElapsedSec).toBe(FLY_IN_DURATION_SEC);
      expect(computeCameraPose(state, ASPECT, false).fovDeg).toBe(
        CAMERA_FOV_DEG,
      );
    }
  });

  it("holds still and cuts straight to the Arena under reduced motion", () => {
    const start = createInitialCameraState("diorama", true);
    const early = run(start, still(classic, true), 0.5, true);
    const late = run(early, still(classic, true), 5, true);
    expect(computeCameraPose(late, ASPECT, true)).toEqual(
      computeCameraPose(early, ASPECT, true),
    );
    expect(run(late, still(), FRAME_SEC / 2, true).openingWeight).toBe(0);
  });

  it("lets Pip face the player, hop now and then, and spin on every third hop", () => {
    const pipOver = (openingShot: boolean, reducedMotion: boolean) => {
      let vfx = INITIAL_MODERN_VFX_STATE;
      const frame = still(classic, openingShot);
      const seen: PlannedPip3d[] = [];
      for (let i = 0; i < 15 * 60; i += 1) {
        vfx = advanceModernVfxState(vfx, frame, FRAME_SEC, reducedMotion);
        seen.push(
          planModernScene(
            frame,
            vfx,
            { ...DEFAULT_RENDERER_OPTIONS, reducedMotion },
            false,
          ).pip,
        );
      }
      return seen;
    };
    const greeting = pipOver(true, false);
    expect(greeting[0]?.yaw).toBe(0);
    expect(Math.max(...greeting.map((pip) => pip.y))).toBeGreaterThan(0.2);
    expect(Math.max(...greeting.map((pip) => pip.yaw))).toBeGreaterThan(6);
    expect(Math.max(...pipOver(false, false).map((pip) => pip.y))).toBe(0);
    expect(new Set(pipOver(true, true).map((pip) => pip.y))).toEqual(
      new Set([0]),
    );
  });

  it(
    "has an emblem with twice the pixels and the same outline, reusing one studio across era switches",
    { timeout: 20_000 },
    async () => {
      const studiosMade = vi.fn();
      vi.doMock("../../src/render/retro/ray3d.js", async (importOriginal) => {
        const ray3d =
          await importOriginal<
            typeof import("../../src/render/retro/ray3d.js")
          >();
        const createStudioCanvas: typeof ray3d.createStudioCanvas = (w, h) => {
          studiosMade();
          return ray3d.createStudioCanvas(w, h);
        };
        return { ...ray3d, createStudioCanvas };
      });
      onTestFinished(() => {
        vi.doUnmock("../../src/render/retro/ray3d.js");
      });
      vi.resetModules();
      const firstSwitch =
        await import("../../src/render/retro/titleScreenArt.js");
      expect(studiosMade).toHaveBeenCalledTimes(0);
      const grainy = firstSwitch.renderTitleEmblemBuffer(1);
      expect(studiosMade).toHaveBeenCalledTimes(1);
      const fine = firstSwitch.renderTitleEmblemBuffer(2);
      expect(studiosMade).toHaveBeenCalledTimes(1);
      expect(fine.width).toBe(TITLE_EMBLEM_WIDTH * 2);
      expect(fine.height).toBe(TITLE_EMBLEM_HEIGHT * 2);
      expect(firstSwitch.renderTitleEmblemBuffer(2)).toBe(fine);

      const cover = (buf: typeof fine): number => {
        let solid = 0;
        for (let i = 3; i < buf.data.length; i += 4) {
          solid += (buf.data[i] ?? 0) > 200 ? 1 : 0;
        }
        return solid / (buf.width * buf.height);
      };
      expect(cover(fine)).toBeCloseTo(cover(grainy), 1);

      // Also verify starting cold in Modern then switching to Retro reuses the studio.
      studiosMade.mockClear();
      vi.resetModules();
      const reverseSwitch =
        await import("../../src/render/retro/titleScreenArt.js");
      const coldModern = reverseSwitch.renderTitleEmblemBuffer(2);
      expect(studiosMade).toHaveBeenCalledTimes(1);
      const retroAfterModern = reverseSwitch.renderTitleEmblemBuffer(1);
      expect(studiosMade).toHaveBeenCalledTimes(1);
      expect(coldModern.width).toBe(TITLE_EMBLEM_WIDTH * 2);
      expect(retroAfterModern.width).toBe(TITLE_EMBLEM_WIDTH);
    },
  );
});

describe("turnToward", () => {
  it("takes the short way round and is all but done within an eighth of a second", () => {
    let heading = Math.PI * 0.9;
    const target = -Math.PI * 0.9;
    const first = turnToward(heading, target, FRAME_SEC);
    expect(first).toBeGreaterThan(heading);
    for (let t = 0; t < 0.125; t += FRAME_SEC) {
      heading = turnToward(heading, target, FRAME_SEC);
    }
    expect(Math.cos(heading - target)).toBeGreaterThan(0.995);
  });

  it("always turns the same way when it has to go straight back, and waits when no time passes", () => {
    expect(turnToward(0, Math.PI, FRAME_SEC)).toBeGreaterThan(0);
    expect(turnToward(0, -Math.PI, FRAME_SEC)).toBeGreaterThan(0);
    expect(turnToward(1, 2, 0)).toBe(1);
  });
});
