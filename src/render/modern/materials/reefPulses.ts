import { Color, Vector4 } from "three";
import {
  exp,
  float,
  length,
  normalize,
  positionLocal,
  positionWorld,
  uniform,
  vec2,
  vec3,
} from "three/tsl";
import type { Node, UniformNode } from "three/webgpu";
import {
  MAX_REEF_PULSES,
  REEF_PULSE_WIDTH,
  type PlannedReefPulse,
} from "../reefPulse.js";

/** Waves of light that big moments send over the Arena and through the reef. */
export interface ReefPulses {
  /** How brightly the waves light this point. */
  readonly light: Node<"float">;
  /** The same in the colours of the waves. */
  readonly glow: Node<"vec3">;
  /** How far the waves push something soft that grows here. */
  readonly push: Node<"vec3">;
  readonly set: (pulses: readonly PlannedReefPulse[]) => void;
}

export function createReefPulses(): ReefPulses {
  const waves = Array.from({ length: MAX_REEF_PULSES }, () => ({
    /** x, z, radius and strength. */
    place: uniform(new Vector4(0, 0, 0, 0)),
    color: uniform(new Color(0, 0, 0)),
  }));
  const frontAt = (
    at: Node<"vec2">,
    place: UniformNode<"vec4">,
  ): Node<"float"> => {
    const offset = length(at.sub(place.xy)).sub(place.z).div(REEF_PULSE_WIDTH);
    return exp(offset.mul(offset).negate()).mul(place.w);
  };
  let glow: Node<"vec3"> = vec3(0, 0, 0);
  let light: Node<"float"> = float(0);
  let push: Node<"vec3"> = vec3(0, 0, 0);
  for (const { place, color } of waves) {
    const front = frontAt(vec2(positionWorld.x, positionWorld.z), place);
    light = light.add(front);
    glow = glow.add(color.mul(front));
    // A passing wave pushes everything soft outwards.
    const root = vec2(positionLocal.x, positionLocal.z);
    const away = normalize(root.sub(place.xy).add(0.001));
    const force = frontAt(root, place);
    push = push.add(vec3(away.x.mul(force), 0, away.y.mul(force)));
  }
  return {
    light,
    glow,
    push,
    set(pulses) {
      for (const [i, { place, color }] of waves.entries()) {
        const pulse = pulses[i];
        place.value.set(
          pulse?.x ?? 0,
          pulse?.z ?? 0,
          pulse?.radius ?? 0,
          pulse?.strength ?? 0,
        );
        color.value.set(pulse?.color ?? "#000000");
      }
    },
  };
}
