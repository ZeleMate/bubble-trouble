import {
  Mesh,
  MeshStandardMaterial,
  PointLight,
  type BufferGeometry,
} from "three";
import { SANCTUARY_BRAZIER_COORDS } from "../environmentPlanner.js";
import { createShrineLampGeometries } from "../ruinGeometry.js";
import { InstanceBatch } from "./instanceBatch.js";
import type { Stage, StageFrame, StageLook, StageView } from "./stage.js";

/** The four lamps at the corners: a stone cup in a bronze collar with a glowing pearl. */
export class ShrineLampView implements StageView {
  private readonly stage: Stage;
  private readonly pedestals: InstanceBatch;
  private readonly pearls: readonly Mesh<
    BufferGeometry,
    MeshStandardMaterial
  >[];
  /** Only High quality has them. */
  private lights: readonly PointLight[] = [];

  constructor(stage: Stage) {
    this.stage = stage;
    const { scene, materials, textures } = stage;
    const { pedestalGeo, bronzeRingGeo, flameGeo } =
      createShrineLampGeometries();
    this.pedestals = new InstanceBatch(scene, {
      name: "instanced_shrine_pedestals",
      geometry: pedestalGeo,
      material: materials.reefSolid,
      max: SANCTUARY_BRAZIER_COORDS.length,
      tinted: true,
      castShadow: true,
      receiveShadow: true,
    });
    const bronze = new MeshStandardMaterial({
      color: "#B58246",
      metalness: 0.86,
      roughness: 1,
      normalMap: textures.bronze.normalMap,
      roughnessMap: textures.bronze.roughnessMap,
    });
    this.pearls = SANCTUARY_BRAZIER_COORDS.map(({ x, y, z }, i) => {
      const collar = new Mesh(bronzeRingGeo, bronze);
      collar.name = `sanctuary_brazier_bronze_${String(i)}`;
      collar.position.set(x, y, z);
      // Each pearl shines on its own, but all four share one shader.
      const pearl = new Mesh(
        flameGeo,
        new MeshStandardMaterial({ roughness: 0.2 }),
      );
      pearl.name = `sanctuary_brazier_flame_${String(i)}`;
      pearl.position.set(x, y, z);
      scene.add(collar, pearl);
      return pearl;
    });
  }

  dress({ palette, isHigh }: StageLook): void {
    this.pedestals.fill(SANCTUARY_BRAZIER_COORDS, ({ x, y, z }) => ({
      x,
      y,
      z,
      color: palette.colonnadeColor,
    }));
    for (const { material } of this.pearls) {
      material.color.set(palette.brazierColor);
      material.emissive.set(palette.brazierColor);
    }
    if (isHigh && this.lights.length === 0) {
      this.lights = SANCTUARY_BRAZIER_COORDS.map(({ x, y, z }, i) => {
        const light = new PointLight(palette.brazierColor, 1.15, 9, 2);
        light.name = `sanctuary_brazier_light_${String(i)}`;
        light.position.set(x, y + 0.85, z);
        this.stage.scene.add(light);
        return light;
      });
    } else if (!isHigh) {
      for (const light of this.lights) {
        light.removeFromParent();
        light.dispose();
      }
      this.lights = [];
    }
  }

  sync({ shrineLamps }: StageFrame): void {
    for (const [i, lamp] of shrineLamps.entries()) {
      const pearl = this.pearls[i];
      if (pearl !== undefined) {
        pearl.scale.setScalar(lamp.flameScale);
        pearl.material.color.set(lamp.flameColor);
        pearl.material.emissive.set(lamp.flameColor);
        pearl.material.emissiveIntensity = lamp.glow;
      }
      const light = this.lights[i];
      if (light !== undefined) {
        light.color.set(lamp.flameColor);
        light.intensity = lamp.lightIntensity;
        light.distance = lamp.lightDistance;
      }
    }
  }

  dispose(): void {
    for (const light of this.lights) light.dispose();
  }
}
