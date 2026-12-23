import { SphereGeometry } from "three";
import {
  createMantaGeometry,
  createReefFishGeometry,
} from "../environmentGeometry.js";
import {
  planDistantWildlife,
  planPlanktonMotes,
} from "../environmentPlanner.js";
import { InstanceBatch } from "./instanceBatch.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

const MAX_PLANKTON_MOTES = 64;
const MAX_MANTAS = 4;
const MAX_REEF_FISH = 96;

/** Whoever lives out in the reef and minds its own business. */
export class Wildlife implements StageView {
  private readonly plankton: InstanceBatch;
  private readonly mantas: InstanceBatch;
  private readonly fish: InstanceBatch;

  constructor({ scene, materials }: Stage) {
    this.plankton = new InstanceBatch(scene, {
      name: "instanced_plankton_motes",
      geometry: new SphereGeometry(1, 12, 8),
      material: materials.planktonGlow,
      max: MAX_PLANKTON_MOTES,
      tinted: true,
    });
    this.mantas = new InstanceBatch(scene, {
      name: "instanced_manta_rays",
      geometry: createMantaGeometry(),
      material: materials.mantaGlide,
      max: MAX_MANTAS,
      tinted: true,
    });
    this.fish = new InstanceBatch(scene, {
      name: "instanced_reef_fish",
      geometry: createReefFishGeometry(),
      material: materials.fishSwim,
      max: MAX_REEF_FISH,
      tinted: true,
    });
  }

  sync({ plan, palette }: StageFrame): void {
    const { elapsedSec, wildlifeScareSec, suppressMotion } = plan;
    const { mantas, reefFish } = planDistantWildlife(
      elapsedSec,
      wildlifeScareSec,
      suppressMotion,
    );
    const { reefTints } = palette;
    this.mantas.fill(mantas, ({ x, y, z, yaw, roll, scale }) => ({
      x,
      y,
      z,
      yaw,
      roll,
      scale,
      color: palette.waterDeep,
    }));
    this.fish.fill(reefFish, ({ x, y, z, yaw, roll, scale, school }) => ({
      x,
      y,
      z,
      yaw,
      roll,
      scale,
      color: reefTints[school % reefTints.length] ?? palette.canopyColor,
    }));
    this.plankton.fill(
      planPlanktonMotes(palette, elapsedSec, suppressMotion),
      ({ x, y, z, scale, tint }) => ({ x, y, z, scale, color: tint }),
    );
  }

  rehearse(rehearsal: Rehearsal): void {
    for (const batch of [this.plankton, this.mantas, this.fish]) {
      rehearsal.batch(batch);
    }
  }
}
