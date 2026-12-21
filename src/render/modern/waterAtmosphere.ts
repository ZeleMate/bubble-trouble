import { Color } from "three";
import {
  abs,
  cameraPosition,
  exp,
  float,
  fog,
  length,
  max,
  min,
  mix,
  normalWorldGeometry,
  positionWorld,
  smoothstep,
  uniform,
  vec2,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { ARENA_WORLD_DEPTH, ARENA_WORLD_WIDTH } from "./cameraPlanner.js";
import type { ModernThemePalette } from "./palette3d.js";

/** The seabed drops away below this height, so fog thickens from here down. */
export const FOG_FLOOR_Y = -0.4;
/** Going down one unit hides as much as going out this many. */
export const FOG_DEPTH_GAIN = 3.2;

/** Water dome and fog that follow the active theme. */
export interface WaterAtmosphere {
  readonly backgroundNode: Node<"vec3">;
  readonly fogNode: Node<"vec4">;
  setPalette(palette: ModernThemePalette): void;
}

/**
 * How much fog covers a point, from 0 (clear) to 1. It counts the distance outside the
 * walled Arena, not the distance to the camera, so a raised camera sees the board as
 * clearly as a low one. The shader below mirrors this function.
 */
export function waterFogFactor(
  point: { readonly x: number; readonly y: number; readonly z: number },
  cameraDistance: number,
  density: number,
): number {
  const outside = Math.hypot(
    Math.max(Math.abs(point.x) - ARENA_WORLD_WIDTH / 2, 0),
    Math.max(Math.abs(point.z) - ARENA_WORLD_DEPTH / 2, 0),
  );
  const depth = Math.max(FOG_FLOOR_Y - point.y, 0) * FOG_DEPTH_GAIN;
  // Scenery between the lens and the Arena has little water in front of it.
  const water = Math.min(outside + depth, cameraDistance);
  return 1 - Math.exp(-density * water);
}

/**
 * Build the water around the Arena: a dome that is bright overhead and deep below, and
 * fog that fades scenery into the dome colour behind it, so no horizon line shows.
 */
export function createWaterAtmosphere(
  initialPalette: ModernThemePalette,
): WaterAtmosphere {
  const uZenith = uniform(new Color(initialPalette.waterZenith));
  const uHorizon = uniform(new Color(initialPalette.waterHorizon));
  const uDeep = uniform(new Color(initialPalette.waterDeep));
  const uDensity = uniform(initialPalette.fogDensity);

  /** Water colour for a view direction, given its height from -1 (down) to 1 (up). */
  const waterColor = (up: Node<"float">): Node<"vec3"> =>
    mix(
      mix(uDeep, uHorizon, smoothstep(-0.8, 0.12, up)),
      uZenith,
      smoothstep(0.02, 0.8, up),
    );

  const outside = length(
    max(
      abs(vec2(positionWorld.x, positionWorld.z)).sub(
        vec2(ARENA_WORLD_WIDTH / 2, ARENA_WORLD_DEPTH / 2),
      ),
      0.0,
    ),
  );
  const depth = max(float(FOG_FLOOR_Y).sub(positionWorld.y), 0.0).mul(
    FOG_DEPTH_GAIN,
  );
  const fromCamera = positionWorld.sub(cameraPosition);
  const cameraDistance = length(fromCamera);
  const water = min(outside.add(depth), cameraDistance);
  const factor = exp(uDensity.mul(water).negate()).oneMinus();

  return {
    backgroundNode: waterColor(normalWorldGeometry.y),
    fogNode: fog(waterColor(fromCamera.y.div(cameraDistance)), factor),
    setPalette(palette) {
      uZenith.value.set(palette.waterZenith);
      uHorizon.value.set(palette.waterHorizon);
      uDeep.value.set(palette.waterDeep);
      uDensity.value = palette.fogDensity;
    },
  };
}
