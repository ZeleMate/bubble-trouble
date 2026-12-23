import type { Color } from "three";
import {
  abs,
  dot,
  normalView,
  positionViewDirection,
  positionWorld,
  smoothstep,
  vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { LUMINANCE_WEIGHTS } from "../palette3d.js";

/** 1 where the surface looks straight at the camera, and 0 at its outline. */
export const facing = dot(normalView, positionViewDirection).abs().clamp(0, 1);

/** 1 inside the Arena, with a soft edge around it. */
export const insideArena = smoothstep(9.2, 7.9, abs(positionWorld.x)).mul(
  smoothstep(6.7, 5.4, abs(positionWorld.z)),
);

/** 1 on the floor, and 0 on everything that stands on it. */
export const onFloor = smoothstep(0.02, 0.1, positionWorld.y).oneMinus();

export function brightness(color: Node<"vec3">): Node<"float"> {
  return dot(color, vec3(...LUMINANCE_WEIGHTS));
}

/** A colour that never changes, as part of the shader. */
export function tintNode({ r, g, b }: Color): Node<"vec3"> {
  return vec3(r, g, b);
}
