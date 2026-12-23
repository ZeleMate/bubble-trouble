import { Vector3 } from "three";
import {
  clamp,
  dot,
  float,
  length,
  max,
  mix,
  positionWorld,
  smoothstep,
  uniform,
} from "three/tsl";
import type { Node, UniformNode } from "three/webgpu";
import type { Vec3Tuple } from "../cameraPlanner.js";

/** How close to the line of sight something starts to fade, in tiles. */
const FADE_RADIUS = 1.45;
const MIN_OPACITY = 0.18;

/** The line of sight from the camera to Pip. */
export interface CameraRay {
  readonly cameraPosition: UniformNode<"vec3">;
  /** Opacity that keeps Pip in view behind Bubbles and walls, also from a low camera. */
  readonly fade: Node<"float">;
  readonly aim: (camera: Vec3Tuple, pip: Vec3Tuple) => void;
}

export function createCameraRay(): CameraRay {
  const cameraPosition = uniform(new Vector3(0, 24, 24));
  const pipPosition = uniform(new Vector3(0, 0.45, 4));
  const toPip = pipPosition.sub(cameraPosition);
  const lengthSq = max(dot(toPip, toPip), float(0.0001));
  /** 0 at the camera and 1 at Pip. */
  const along = dot(positionWorld.sub(cameraPosition), toPip).div(lengthSq);
  const closest = cameraPosition.add(toPip.mul(clamp(along, 0.0, 1.0)));
  const between = smoothstep(0.06, 0.16, along).mul(
    smoothstep(0.95, 0.8, along),
  );
  const nearness = smoothstep(
    FADE_RADIUS,
    FADE_RADIUS * 0.32,
    length(positionWorld.sub(closest)),
  ).mul(between);
  return {
    cameraPosition,
    fade: mix(float(1.0), float(MIN_OPACITY), nearness),
    aim(camera, pip) {
      cameraPosition.value.set(camera.x, camera.y, camera.z);
      pipPosition.value.set(pip.x, pip.y, pip.z);
    },
  };
}
