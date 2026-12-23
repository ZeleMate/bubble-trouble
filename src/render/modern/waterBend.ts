import {
  projectWorldPointToNdc,
  type CameraPose,
  type Vec3Tuple,
} from "./cameraPlanner.js";
import type { PlannedReefPulse } from "./reefPulse.js";

/** A pressure wave as the picture shows it: a ring that shifts what is behind it. */
export interface WaterBend {
  /** Middle of the ring, from the top left corner of the picture (0) to the far side (1). */
  readonly u: number;
  readonly v: number;
  /** Radius of the ring in picture heights. */
  readonly radius: number;
  /** How far the picture is shifted at most, in picture heights. */
  readonly shift: number;
}

/** Shift of a wave with a `bend` of 1. */
const FULL_SHIFT = 0.017;

/** Never bend the picture more than this, however many waves meet, so that every tile stays where Pip expects it. */
export const MAX_WATER_SHIFT = 0.024;

/** Height above the floor at which a wave starts. */
const WAVE_HEIGHT = 0.4;

/**
 * Work out what the waves in the water do to the picture. A wave is a growing ball around
 * the place where it started, and the water bends light at its edge. Once it has rolled
 * past the camera there is nothing left to see.
 */
export function planWaterBends(
  pulses: readonly PlannedReefPulse[],
  pose: CameraPose,
  aspect: number,
): readonly WaterBend[] {
  const heightsPerSlope = 0.5 / Math.tan((pose.fovDeg * Math.PI) / 360);
  // The camera rolls while it shakes, and the picture turns the other way.
  const cos = Math.cos(pose.shakeRollRad);
  const sin = Math.sin(pose.shakeRollRad);
  const bends: WaterBend[] = [];
  for (const { x, z, radius, bend } of pulses) {
    const middle: Vec3Tuple = { x, y: WAVE_HEIGHT, z };
    const distance = Math.hypot(
      x - pose.position.x,
      WAVE_HEIGHT - pose.position.y,
      z - pose.position.z,
    );
    const at = projectWorldPointToNdc(middle, pose, aspect);
    if (bend <= 0 || radius >= distance || at.z <= pose.near) {
      continue;
    }
    bends.push({
      u: ((at.x * aspect * cos + at.y * sin) / aspect) * 0.5 + 0.5,
      v: 0.5 - (at.y * cos - at.x * aspect * sin) * 0.5,
      radius:
        (radius / Math.sqrt(distance * distance - radius * radius)) *
        heightsPerSlope,
      shift: bend * FULL_SHIFT,
    });
  }
  const total = bends.reduce((sum, { shift }) => sum + shift, 0);
  const share = Math.min(1, MAX_WATER_SHIFT / Math.max(total, 1e-6));
  return bends.map((ring) => ({ ...ring, shift: ring.shift * share }));
}
