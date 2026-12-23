import { DirectionalLight, HemisphereLight, type Scene } from "three";
import { DynamicLighting } from "three/addons/lighting/DynamicLighting.js";
import { PointLight } from "three/webgpu";

/** Room for every blast light, the four lamps and the glow under the Kraken. */
const MAX_POINT_LIGHTS = 16;

/**
 * Lights that never switch off. `DynamicLighting` only takes over lights of exactly
 * three's own classes, so these keep their usual shader code: they have nothing to gain
 * from a loop, its version of the sky light shades the Arena slightly differently, and it
 * would drop the caustics that the sun carries whenever shadows are off.
 */
export class SteadySunLight extends DirectionalLight {}
export class SteadySkyLight extends HemisphereLight {}
export class SteadyRimLight extends DirectionalLight {}

/**
 * Lighting that loops over the point lights that are on, so a blast light costs nothing
 * while it is off and may switch on during play without a new shader.
 */
export function createArenaLighting(scene: Scene): DynamicLighting {
  const lighting = new DynamicLighting({ maxPointLights: MAX_POINT_LIGHTS });
  // Shaders do change with the first point light a scene ever has. On `balanced` that
  // would be the first blast, so show the scene one before anything is compiled.
  lighting.getNode(scene).setLights([new PointLight()]);
  return lighting;
}
