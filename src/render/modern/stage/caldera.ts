import { Mesh, MeshStandardMaterial, PlaneGeometry, PointLight } from "three";
import { createCalderaRimGeometry } from "../environmentGeometry.js";
import { Relief } from "./modelMaterials.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageLook, StageView } from "./stage.js";

/** Clear of the slab, whose top is at -0.04, and just below the flagstones. */
const RIFT_Y = -0.032;

/** The pool of lava that the Kraken sits in, in Levels that have one. */
export class Caldera implements StageView {
  private readonly stage: Stage;
  private readonly rift: Mesh;
  private readonly rim: Mesh;
  private readonly relief: Relief;
  private glow: PointLight | null = null;

  constructor(stage: Stage) {
    this.stage = stage;
    const { scene, materials, textures } = stage;
    this.rift = new Mesh(
      new PlaneGeometry(3.05, 3.05).rotateX(-Math.PI / 2),
      materials.magmaCaldera,
    );
    this.rift.name = "kraken_caldera_rift";
    this.rift.position.set(0, RIFT_Y, 0);
    this.rift.visible = false;

    const basalt = new MeshStandardMaterial({
      color: "#1B131D",
      roughness: 0.6,
      metalness: 0.25,
      emissiveMap: textures.volcanicBasalt.emissiveMap,
      emissive: "#FF5A18",
      emissiveIntensity: 0.85,
    });
    this.relief = new Relief([basalt], textures.volcanicBasalt);
    this.rim = new Mesh(createCalderaRimGeometry(), basalt);
    this.rim.name = "kraken_caldera_rim";
    this.rim.visible = false;
    scene.add(this.rift, this.rim);
  }

  dress({ isHigh }: StageLook): void {
    this.relief.show(isHigh);
  }

  sync({ plan, isHigh }: StageFrame): void {
    const { calderaCenter: center } = plan;
    this.rift.visible = center !== null;
    this.rim.visible = center !== null;
    if (center !== null) {
      this.rift.position.set(center.x, RIFT_Y, center.z);
      this.rim.position.set(center.x, 0, center.z);
    }
    if (center === null || !isHigh) {
      this.glow?.removeFromParent();
      this.glow?.dispose();
      this.glow = null;
      return;
    }
    this.glow ??= this.light();
    this.glow.intensity = plan.suppressMotion
      ? 4.2
      : 3.9 + 0.65 * Math.sin(plan.elapsedSec * 4.2);
    this.glow.position.set(center.x, 0.42, center.z);
  }

  rehearse(rehearsal: Rehearsal): void {
    rehearsal.object(this.rift);
    rehearsal.object(this.rim);
  }

  dispose(): void {
    this.glow?.dispose();
  }

  private light(): PointLight {
    const light = new PointLight("#FF5A1F", 4.2, 9.5, 1.7);
    light.name = "kraken_caldera_underlight";
    this.stage.scene.add(light);
    return light;
  }
}
