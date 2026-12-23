import { MeshBasicMaterial, PlaneGeometry } from "three";
import { InstanceBatch } from "./instanceBatch.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

const MAX_SHADOWS = 64;

/** The soft dark spot under everyone who stands in the Arena. */
export class ContactShadows implements StageView {
  private readonly spots: InstanceBatch;

  constructor({ scene, textures }: Stage) {
    this.spots = new InstanceBatch(scene, {
      name: "instanced_actor_contact_shadows",
      geometry: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      material: new MeshBasicMaterial({
        map: textures.contactShadow,
        color: "#ffffff",
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
      }),
      max: MAX_SHADOWS,
    });
  }

  sync({ plan: { pip, enemies, drifters, tentacles } }: StageFrame): void {
    const addSpot = (
      { x, z }: { readonly x: number; readonly z: number },
      size: number,
    ): void => {
      this.spots.add({ x, y: 0.012, z, scale: [size, 1, size] });
    };
    if (pip.alpha > 0.05) addSpot(pip, 0.72 * pip.scale);
    for (const enemy of enemies) {
      addSpot(enemy, (0.74 * enemy.scale) / (1 + enemy.y));
    }
    for (const drifter of drifters) addSpot(drifter, 0.64);
    for (const tentacle of tentacles) addSpot(tentacle, 0.78);
    this.spots.commit();
  }

  rehearse(rehearsal: Rehearsal): void {
    rehearsal.batch(this.spots);
  }
}
