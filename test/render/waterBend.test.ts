import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  arenaTileToWorld,
  type CameraPose,
} from "../../src/render/modern/cameraPlanner.js";
import type { PlannedReefPulse } from "../../src/render/modern/reefPulse.js";
import {
  MAX_WATER_SHIFT,
  planWaterBends,
} from "../../src/render/modern/waterBend.js";

/** A camera 10 tiles up and 10 back that looks at the middle of the Arena. */
const POSE: CameraPose = {
  position: { x: 0, y: 10.4, z: 10 },
  lookAt: { x: 0, y: 0.4, z: 0 },
  fovDeg: 40,
  near: 0.1,
  far: 100,
  pitchDeg: 45,
  yawRad: 0,
  distance: Math.hypot(10, 10),
  shakeRollRad: 0,
};
const ASPECT = 1.6;

function wave(changes: Partial<PlannedReefPulse> = {}): PlannedReefPulse {
  return {
    x: 0,
    z: 0,
    radius: 2,
    strength: 1,
    bend: 1,
    color: "#ffffff",
    ...changes,
  };
}

describe("water that bends the picture", () => {
  it("puts the ring where the wave started and lets it grow", () => {
    const [small] = planWaterBends([wave()], POSE, ASPECT);
    const [large] = planWaterBends([wave({ radius: 4 })], POSE, ASPECT);
    expect(small?.u).toBeCloseTo(0.5);
    expect(small?.v).toBeCloseTo(0.5);
    // A ball of radius 2, seen from 14.1 tiles away through a 40 degree lens.
    expect(small?.radius).toBeCloseTo(
      Math.tan(Math.asin(2 / Math.hypot(10, 10))) / (2 * Math.tan(Math.PI / 9)),
    );
    expect(large?.radius).toBeGreaterThan((small?.radius ?? 9) * 2);
  });

  it("measures from the top left corner of the picture", () => {
    const corner = arenaTileToWorld(0, 0);
    const [far] = planWaterBends([wave(corner)], POSE, ASPECT);
    expect(far?.u).toBeLessThan(0.5);
    expect(far?.v).toBeLessThan(0.5);
    const [near] = planWaterBends([wave({ x: 3, z: 3 })], POSE, ASPECT);
    expect(near?.u).toBeGreaterThan(0.5);
    expect(near?.v).toBeGreaterThan(0.5);
  });

  it("stays on the blast while the camera shakes", () => {
    const pulse = wave({ x: 5, z: 3 });
    const roll = 0.2;
    const camera = new PerspectiveCamera(POSE.fovDeg, ASPECT, 0.1, 100);
    camera.position.set(0, POSE.position.y, POSE.position.z);
    camera.lookAt(0, POSE.lookAt.y, 0);
    camera.rotateZ(roll);
    camera.updateMatrixWorld();
    const seen = new Vector3(5, 0.4, 3).project(camera);
    const [ring] = planWaterBends(
      [pulse],
      { ...POSE, shakeRollRad: roll },
      ASPECT,
    );
    expect(ring?.u).toBeCloseTo(seen.x * 0.5 + 0.5, 5);
    expect(ring?.v).toBeCloseTo(0.5 - seen.y * 0.5, 5);
  });

  it("shifts the picture by no more than a fraction of a tile", () => {
    const [soft] = planWaterBends([wave({ bend: 0.3 })], POSE, ASPECT);
    const [wild] = planWaterBends([wave({ bend: 50 })], POSE, ASPECT);
    expect(soft?.shift).toBeGreaterThan(0);
    expect(soft?.shift).toBeLessThan(MAX_WATER_SHIFT);
    expect(wild?.shift).toBeCloseTo(MAX_WATER_SHIFT);
    const crowd = planWaterBends([wave(), wave(), wave()], POSE, ASPECT);
    expect(crowd.reduce((sum, { shift }) => sum + shift, 0)).toBeCloseTo(
      MAX_WATER_SHIFT,
    );
  });

  it("leaves out waves that don't bend, have passed the camera or are behind it", () => {
    const unseen = [
      wave({ bend: 0 }),
      wave({ radius: 15 }),
      wave({ z: 30, radius: 1 }),
    ];
    expect(planWaterBends(unseen, POSE, ASPECT)).toEqual([]);
  });
});
