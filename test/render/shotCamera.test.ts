import { describe, expect, it } from "vitest";
import {
  FLY_IN_DURATION_SEC,
  advanceCameraState,
  computeCameraPose,
  createInitialCameraState,
  arenaTileToWorld,
  isWithinThirdPersonReach,
  projectWorldPointToNdc,
  viewDistance,
  type CameraPose,
} from "../../src/render/modern/cameraPlanner.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type ActionShotCue,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createInitialRunState,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

const ASPECT = 16 / 9;
/** The black bars cover 9% of the picture at the top and at the bottom. */
const VISIBLE_Y = 1 - 0.18;
const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
  mode: "classic",
  seed: 1,
});

function frame(actionShot?: ActionShotCue): RenderFrame {
  return {
    prevState: state,
    currState: state,
    alpha: 1,
    events: [],
    ...(actionShot === undefined ? {} : { actionShot }),
  };
}

function film(cue: ActionShotCue): CameraPose {
  const camera = advanceCameraState(
    createInitialCameraState("diorama"),
    frame(cue),
    1 / 60,
    DEFAULT_RENDERER_OPTIONS,
  );
  return computeCameraPose(camera, ASPECT, false);
}

describe("camera of a shot", () => {
  it("keeps every hit in the picture, clear of the bars and of tall scenery", () => {
    for (const dir of ["up", "down", "left", "right"] as const) {
      for (const blast of [false, true]) {
        for (let x = 0; x < ARENA_WIDTH; x += 1) {
          for (let y = 0; y < ARENA_HEIGHT; y += 1) {
            const target = { x, y };
            // Around the hit and after it. On the way there the Bubble is what counts.
            for (const progress of [0.5, 1]) {
              const pose = film({
                target,
                subject: target,
                dir,
                blast,
                progress,
                timeScale: 1,
              });
              const seen = projectWorldPointToNdc(
                arenaTileToWorld(x, y, 0.45),
                pose,
                ASPECT,
              );
              expect(Math.abs(seen.x)).toBeLessThan(0.9);
              expect(Math.abs(seen.y)).toBeLessThan(VISIBLE_Y);
              expect(
                isWithinThirdPersonReach(pose.position.x, pose.position.z, 0),
              ).toBe(true);
              // It looks towards the arches and the water.
              expect(pose.lookAt.z).toBeLessThan(pose.position.z);
            }
          }
        }
      }
    }
  });

  it("shows a Bubble on its way together with where it is going", () => {
    for (const [dir, subject] of [
      ["right", { x: 4, y: 5 }],
      ["left", { x: 12, y: 5 }],
      ["up", { x: 8, y: 8 }],
      ["down", { x: 8, y: 2 }],
    ] as const) {
      const pose = film({
        target: { x: 8, y: 5 },
        subject,
        dir,
        blast: false,
        progress: 0,
        timeScale: 1,
      });
      for (const { x, y } of [subject, { x: 8, y: 5 }]) {
        const seen = projectWorldPointToNdc(
          arenaTileToWorld(x, y, 0.45),
          pose,
          ASPECT,
        );
        expect(Math.abs(seen.x)).toBeLessThan(0.95);
        expect(Math.abs(seen.y)).toBeLessThan(0.95);
      }
    }
  });

  it("glides during the shot and cuts back to the camera of play", () => {
    const cue: ActionShotCue = {
      target: { x: 10, y: 5 },
      subject: { x: 3, y: 5 },
      dir: "right",
      blast: false,
      progress: 0,
      timeScale: 0.5,
    };
    let camera = createInitialCameraState("diorama");
    const before = computeCameraPose(camera, ASPECT, false);
    let last: CameraPose | null = null;
    for (let i = 0; i <= 60; i += 1) {
      camera = advanceCameraState(
        camera,
        frame({
          ...cue,
          subject: { x: 3 + (7 * i) / 60, y: 5 },
          progress: i / 60,
        }),
        1 / 120,
        DEFAULT_RENDERER_OPTIONS,
      );
      const pose = computeCameraPose(camera, ASPECT, false);
      if (last !== null) {
        expect(
          Math.hypot(
            pose.position.x - last.position.x,
            pose.position.y - last.position.y,
            pose.position.z - last.position.z,
          ),
        ).toBeLessThan(0.25);
      }
      last = pose;
    }
    camera = advanceCameraState(camera, frame(), 1, DEFAULT_RENDERER_OPTIONS);
    expect(camera.shot).toBeNull();
    expect(computeCameraPose(camera, ASPECT, false).fovDeg).toBe(before.fovDeg);

    // The shot shows an older Tick. That must not start the fly-in of a new Level.
    const later = { ...state, tick: 500 };
    let end = advanceCameraState(
      { ...camera, lastTick: 500 },
      frame(cue),
      1 / 60,
      DEFAULT_RENDERER_OPTIONS,
    );
    end = advanceCameraState(
      end,
      { ...frame(), prevState: later, currState: later },
      1 / 60,
      DEFAULT_RENDERER_OPTIONS,
    );
    expect(end.flyInElapsedSec).toBe(FLY_IN_DURATION_SEC);

    // Drawing the same moment again moves nothing.
    const mid = advanceCameraState(
      camera,
      frame(cue),
      1 / 60,
      DEFAULT_RENDERER_OPTIONS,
    );
    const moved = frame({ ...cue, subject: { x: 9, y: 5 } });
    expect(
      advanceCameraState(mid, moved, 0, DEFAULT_RENDERER_OPTIONS).shot?.focus,
    ).toEqual(mid.shot?.focus);

    const still = advanceCameraState(camera, frame(cue), 1 / 60, {
      ...DEFAULT_RENDERER_OPTIONS,
      reducedMotion: true,
    });
    expect(still.shot).toBeNull();
  });

  it("measures the distance to the action along the line of sight", () => {
    const pose = film({
      target: { x: 8, y: 5 },
      subject: { x: 8, y: 5 },
      dir: "up",
      blast: false,
      progress: 0,
      timeScale: 1,
    });
    expect(viewDistance(pose.position, pose)).toBeCloseTo(0);
    expect(viewDistance(pose.lookAt, pose)).toBeCloseTo(
      Math.hypot(
        pose.lookAt.x - pose.position.x,
        pose.lookAt.y - pose.position.y,
        pose.lookAt.z - pose.position.z,
      ),
    );
  });
});
