import { DirectionalLight, PointLight, Vector3 } from "three";
import { lights } from "three/tsl";
import type { Node as ShaderNode } from "three/webgpu";
import {
  SteadyRimLight,
  SteadySkyLight,
  SteadySunLight,
} from "../arenaLighting.js";
import type { Stage, StageFrame, StageLook, StageView } from "./stage.js";

const MAX_DYNAMIC_LIGHTS = 8;
/** Direction from the scene to the sun. It stands to one side, so everything gets a shape. */
const SUN_POSITION = new Vector3(11.5, 19, 6.5);

/** The key light. `dress` sets its colour, intensity and shadow switch. */
function createSunLight(
  shadowMapSize: number,
  sunlight: ShaderNode<"vec3">,
): DirectionalLight {
  const sun: DirectionalLight & { colorNode?: ShaderNode<"vec3"> } =
    new SteadySunLight();
  // Waves focus the light before it reaches the reef.
  sun.colorNode = sunlight;
  sun.position.copy(SUN_POSITION);
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 60;
  // Covers the Arena and the gardens next to it.
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 13;
  sun.shadow.camera.bottom = -13;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  return sun;
}

/** Daylight for everything, and a few lamps for what blazes in the Arena. */
export class ArenaLights implements StageView {
  private readonly stage: Stage;
  private readonly sky = new SteadySkyLight();
  private readonly rim = new SteadyRimLight();
  private readonly lamps: readonly PointLight[];
  private sun: DirectionalLight;

  constructor(stage: Stage, { preset }: StageLook) {
    this.stage = stage;
    this.sun = createSunLight(preset.shadowMapSize, stage.materials.sunlight);
    this.rim.position.set(-9, 8, -11);
    this.lamps = Array.from({ length: MAX_DYNAMIC_LIGHTS }, () => {
      const lamp = new PointLight("#ffffff", 0, 6, 2);
      lamp.visible = false;
      return lamp;
    });
    stage.scene.add(this.sky, this.sun, this.rim, ...this.lamps);
    this.lightReef();
  }

  dress({ palette, preset }: StageLook): void {
    const { scene, materials } = this.stage;
    if (this.sun.shadow.mapSize.width !== preset.shadowMapSize) {
      // Replace the light instead of resizing its shadow map. Three.js draws a shadow once
      // per animation frame, so a second draw in that frame skips the resize but still
      // binds the old texture, and static meshes keep it after it is destroyed.
      const previous = this.sun;
      this.sun = createSunLight(preset.shadowMapSize, materials.sunlight);
      scene.add(this.sun);
      previous.removeFromParent();
      previous.dispose();
      this.lightReef();
    }
    this.sky.color.set(palette.ambientSkyColor);
    this.sky.groundColor.set(palette.ambientGroundColor);
    this.sky.intensity = palette.ambientIntensity;
    this.sun.color.set(palette.sunColor);
    this.sun.intensity = palette.sunIntensity;
    this.sun.castShadow = preset.shadowsEnabled;
    materials.setSunlight(this.sun.color, palette.sunIntensity, SUN_POSITION);
    this.rim.color.set(palette.rimLightColor);
    this.rim.intensity = palette.rimLightIntensity;
  }

  sync({ plan, preset }: StageFrame): void {
    for (const [i, lamp] of this.lamps.entries()) {
      const spec = plan.dynamicLights[i];
      // Every visible light costs time on every pixel of the Arena, even when it is dark.
      // The count may change during play: `DynamicLighting` does not recompile for it.
      lamp.visible = i < preset.maxDynamicLights && spec !== undefined;
      if (spec === undefined || !lamp.visible) {
        lamp.intensity = 0;
        continue;
      }
      lamp.position.set(spec.x, spec.y, spec.z);
      lamp.color.set(spec.color);
      lamp.intensity = spec.intensity;
      lamp.distance = spec.distance;
    }
  }

  dispose(): void {
    for (const light of [this.sky, this.sun, this.rim, ...this.lamps]) {
      light.dispose();
    }
  }

  /**
   * The lamps and blasts of the Arena hardly reach the reef, but every light costs time on
   * every pixel it covers. So the reef only gets daylight.
   */
  private lightReef(): void {
    const { materials } = this.stage;
    const daylight = lights([this.sky, this.sun, this.rim]);
    for (const material of [
      materials.reefSolid,
      materials.reefFlora,
      materials.seabedSand,
      materials.mantaGlide,
      materials.fishSwim,
    ]) {
      material.lightsNode = daylight;
      material.needsUpdate = true;
    }
  }
}
