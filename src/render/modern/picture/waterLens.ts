import { Vector4 } from "three";
import {
  exp,
  float,
  length,
  max,
  screenSize,
  screenUV,
  uniform,
  vec2,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { MAX_REEF_PULSES } from "../reefPulse.js";
import type { WaterBend } from "../waterBend.js";

/** How strongly the front of a pressure wave catches the light. */
const CREST_LIGHT = 14;

/** Bends the finished picture where pressure waves pass through the water. */
export interface WaterLens {
  /** Where the picture is read from at each point. */
  readonly at: Node<"vec2">;
  /** How much light the waves gather there. */
  readonly gathered: Node<"float">;
  /** Bend the pictures from now on. */
  readonly bend: (bends: readonly WaterBend[]) => void;
}

export function createWaterLens(): WaterLens {
  /** Middle, radius and shift of each wave. */
  const waves = Array.from({ length: MAX_REEF_PULSES }, () =>
    uniform(new Vector4(0, 0, 0, 0)),
  );
  // Work in picture heights, or a ring would be an ellipse on a wide screen.
  const perHeight = vec2(screenSize.x.div(screenSize.y), 1);
  let at: Node<"vec2"> = screenUV;
  let gathered: Node<"float"> = float(1);
  for (const wave of waves) {
    const away = screenUV.sub(wave.xy).mul(perHeight);
    const distance = max(length(away), 1e-4);
    // The front gets wider as it spreads out.
    const offset = distance.sub(wave.z).div(wave.z.mul(0.16).add(0.022));
    const front = exp(offset.mul(offset).negate());
    at = at.sub(away.div(distance).div(perHeight).mul(front).mul(wave.w));
    // Light at the edge of the front, shade just behind it.
    gathered = gathered.add(front.mul(offset).mul(wave.w).mul(CREST_LIGHT));
  }
  return {
    at,
    gathered,
    bend(bends) {
      for (const [i, wave] of waves.entries()) {
        const bend = bends[i];
        wave.value.set(
          bend?.u ?? 0,
          bend?.v ?? 0,
          bend?.radius ?? 0,
          bend?.shift ?? 0,
        );
      }
    },
  };
}
