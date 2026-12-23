import {
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  SphereGeometry,
} from "three";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../../sim/index.js";
import { AIR_PER_TILE, PUFFS_PER_TILE } from "../blastPuffs.js";
import type { ParticleShape } from "../burstPlanner.js";
import { planBrazierCelebrationBubbles } from "../environmentPlanner.js";
import { createShardGeometry, createStarGeometry } from "../impactArt.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import { InstanceBatch } from "./instanceBatch.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

/** Fire on every tile at once, and as much smoke again. Fire comes first in the plan. */
const MAX_PUFFS = ARENA_WIDTH * ARENA_HEIGHT * PUFFS_PER_TILE * 2;
/** Enough for air from every tile of the Arena on top of everything else. */
const MAX_AIR_BEADS = 448 + ARENA_WIDTH * ARENA_HEIGHT * AIR_PER_TILE;
const MAX_TOYS = 192;

interface Speck {
  readonly shape?: ParticleShape;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly color: string;
  readonly turn?: number;
}

/** The fire and smoke of blasts, and everything small that flies or floats. */
export class Particles implements StageView {
  private readonly puffs: InstanceBatch;
  /** What the shader of a puff reads: heat, erosion and seed. */
  private readonly puffState = new InstancedBufferAttribute(
    new Float32Array(MAX_PUFFS * 3),
    3,
  );
  private readonly specks: Readonly<Record<ParticleShape, InstanceBatch>>;

  constructor({ scene, materials }: Stage) {
    this.puffState.setUsage(DynamicDrawUsage);
    this.puffs = new InstanceBatch(scene, {
      name: "instanced_explosions",
      geometry: new IcosahedronGeometry(1, 4).setAttribute(
        "puff",
        this.puffState,
      ),
      material: materials.fireball,
      max: MAX_PUFFS,
      hideWhenEmpty: true,
    });
    const toys = {
      material: materials.toyGlow,
      max: MAX_TOYS,
      tinted: true,
      hideWhenEmpty: true,
    };
    this.specks = {
      bead: new InstanceBatch(scene, {
        name: "instanced_particles",
        geometry: new SphereGeometry(0.5, 12, 9),
        material: materials.airBead,
        max: MAX_AIR_BEADS,
        tinted: true,
        hideWhenEmpty: true,
      }),
      ember: new InstanceBatch(scene, {
        ...toys,
        name: "instanced_embers",
        geometry: new SphereGeometry(0.5, 8, 6),
      }),
      star: new InstanceBatch(scene, {
        ...toys,
        name: "instanced_stars",
        geometry: createStarGeometry(),
      }),
      shard: new InstanceBatch(scene, {
        ...toys,
        name: "instanced_shards",
        geometry: createShardGeometry(),
      }),
    };
    // Marks on the floor lie under the gas of a blast, and air rises in front of it.
    this.puffs.mesh.renderOrder = 1;
    this.specks.bead.mesh.renderOrder = 1;
  }

  sync({ plan, shrineLamps }: StageFrame): void {
    this.puffs.fill(
      plan.puffs,
      ({ x, y, z, seed, scale, heat, erosion }, i) => {
        this.puffState.setXYZ(i, heat, erosion, seed);
        return { x, y, z, yaw: seed, scale };
      },
    );
    this.puffState.needsUpdate = true;

    for (const particle of plan.particles) this.addSpeck(particle);
    for (const { x, y, z, radius } of plan.ambientBubbles) {
      const scale = radius * 1.4;
      this.addSpeck({
        x,
        y,
        z,
        scale,
        color: MODERN_ENTITY_COLORS.bubbleClear,
      });
    }
    for (const { x, y, z, scale } of planBrazierCelebrationBubbles(
      shrineLamps,
      plan.elapsedSec,
      plan.suppressMotion,
    )) {
      this.addSpeck({ x, y, z, scale, color: "#74F2FF" });
    }
    for (const batch of Object.values(this.specks)) batch.commit();
  }

  rehearse(rehearsal: Rehearsal): void {
    rehearsal.batch(this.puffs);
    this.puffState.setXYZ(0, 1, 0, 0);
    this.puffState.needsUpdate = true;
    for (const batch of Object.values(this.specks)) rehearsal.batch(batch);
  }

  private addSpeck({ shape = "bead", turn = 0, ...speck }: Speck): void {
    this.specks[shape].add({
      ...speck,
      pitch: turn * 0.6,
      yaw: turn,
      roll: turn * 0.35,
    });
  }
}
