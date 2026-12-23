import { DoubleSide, MeshStandardMaterial } from "three";
import type { PearlLetter } from "../../../sim/index.js";
import type { ModelInstance } from "../modelRegistry.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import { createPearlDecalTexture } from "../models/pearlDecal.js";
import { findMesh } from "./modelMaterials.js";
import { ModelPool, type PooledModel } from "./modelPool.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

/** A model that is shown as it is. */
function plainModel(instance: ModelInstance): PooledModel {
  return { instance, dispose: () => undefined };
}

/** The letters on the Pearls. All Pearls with the same letter share one material. */
class PearlLetters {
  private readonly materials = new Map<PearlLetter, MeshStandardMaterial>();

  write(pearl: ModelInstance, letter: PearlLetter): void {
    const decal = findMesh(pearl.root, "pearl_decal");
    if (decal !== null) decal.material = this.materialOf(letter);
  }

  dispose(): void {
    for (const material of this.materials.values()) {
      material.map?.dispose();
      material.dispose();
    }
  }

  private materialOf(letter: PearlLetter): MeshStandardMaterial {
    let material = this.materials.get(letter);
    if (material === undefined) {
      material = new MeshStandardMaterial({
        map: createPearlDecalTexture(letter),
        transparent: true,
        emissive: MODERN_ENTITY_COLORS.pearlGold,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        side: DoubleSide,
      });
      this.materials.set(letter, material);
    }
    return material;
  }
}

/** What lies or floats about for Pip to touch: Ink Traps and Drifters. */
export class FloorItems implements StageView {
  private readonly inkTraps: ModelPool<PooledModel>;
  private readonly drifters: ModelPool<PooledModel>;
  private readonly letters = new PearlLetters();

  constructor(stage: Stage) {
    this.inkTraps = new ModelPool(stage, plainModel);
    this.drifters = new ModelPool(stage, plainModel);
  }

  sync({ plan }: StageFrame): void {
    for (const trap of plan.inkTraps) {
      const { instance } = this.inkTraps.use(trap.entityId, "ink_trap");
      instance.root.position.set(trap.x, trap.y, trap.z);
      instance.root.rotation.set(0, trap.yaw, 0);
      const { limbs } = instance.subGroups;
      if (limbs !== null) limbs.rotation.y = trap.spinRad;
    }
    this.inkTraps.endFrame();

    for (const drifter of plan.drifters) {
      const { entityId, modelId, letter } = drifter;
      const { instance } = this.drifters.use(entityId, modelId);
      instance.root.position.set(drifter.x, drifter.y, drifter.z);
      instance.root.rotation.set(0, drifter.spinRad, 0);
      if (letter !== null) this.letters.write(instance, letter);
    }
    this.drifters.endFrame();
  }

  rehearse(rehearsal: Rehearsal): void {
    this.inkTraps.rehearse(rehearsal, ["ink_trap"]);
    const [pearl] = this.drifters.rehearse(rehearsal, [
      "drifter_pearl",
      "drifter_freeze",
      "drifter_invis",
    ]);
    if (pearl !== undefined) this.letters.write(pearl.instance, "P");
  }

  dispose(): void {
    this.inkTraps.dispose();
    this.drifters.dispose();
    this.letters.dispose();
  }
}
