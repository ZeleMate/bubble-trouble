import {
  type Mesh,
  MeshStandardMaterial,
  type MeshBasicMaterial,
  type Object3D,
  type Quaternion,
  type TorusGeometry,
} from "three";
import type { ModelInstance } from "../modelRegistry.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import { mineSparkPoint } from "../toyModels.js";
import type { PlannedBubble3d } from "../vfxPlanner3d.js";
import { BUBBLE_RADIUS } from "./bubbleRolls.js";
import { Relief, findMesh } from "./modelMaterials.js";
import type { PooledModel } from "./modelPool.js";
import type { Stage, StageFrame } from "./stage.js";
import { createStatusRing } from "./statusRing.js";
import { TaggedMaterials } from "./taggedMaterials.js";

/** How long a ring takes to fly off a Bounce Bubble, and how much it grows on the way. */
const RING_FLIGHT_SEC = 0.34;
const RING_FLIGHT = 1.1;

/** Whether it is one of our own parts. Those of a custom `.glb` stay where its author put them. */
function isToy(part: Object3D): boolean {
  return part.userData.toyMaterial !== undefined;
}

/** The model of a Bubble, Jewel or mine that is not drawn in the batch of clear Bubbles. */
export class BubbleModel implements PooledModel {
  readonly instance: ModelInstance;
  private readonly stage: Stage;
  private readonly tagged: TaggedMaterials;
  private readonly bronze: Relief;
  private readonly shell: Mesh | null;
  private readonly bounceRings: readonly (Object3D | undefined)[];
  private readonly hollowRing: Mesh<TorusGeometry, MeshBasicMaterial>;
  private readonly jewel: {
    readonly core: Mesh | null;
    readonly filigree: Object3D | undefined;
    readonly aura: Mesh | null;
  };
  private readonly mine: {
    readonly hull: Object3D | undefined;
    readonly spark: Object3D | undefined;
    readonly superRing: Object3D | undefined;
  };
  /** Whose rings these were in the last picture. */
  private ringsOf: number | null = null;

  constructor(stage: Stage, instance: ModelInstance) {
    this.stage = stage;
    this.instance = instance;
    const { root, subGroups } = instance;
    this.hollowRing = createStatusRing(root, BUBBLE_RADIUS);
    this.hollowRing.material.color.set(MODERN_ENTITY_COLORS.bubbleHollowRing);
    this.tagged = new TaggedMaterials(root, stage.materials);
    this.bronze = new Relief(
      this.tagged.with("bronzeMap"),
      stage.textures.bronze,
      { high: 1, balanced: 0.28 },
    );
    this.shell = findMesh(root, "bubble_shell");
    this.bounceRings = [1, 2, 3].map((i) =>
      subGroups.limbs?.getObjectByName(`bounce_pip_${String(i)}`),
    );
    this.jewel = {
      core: findMesh(root, "jewel_core"),
      filigree: root.getObjectByName("jewel_filigree"),
      aura: findMesh(root, "jewel_aura"),
    };
    this.mine = {
      hull: root.getObjectByName("mine_hull"),
      spark: root.getObjectByName("mine_spark"),
      superRing: root.getObjectByName("mine_super_ring"),
    };
  }

  show(bubble: PlannedBubble3d, roll: Quaternion, frame: StageFrame): void {
    const { root, subGroups } = this.instance;
    root.position.set(bubble.x, bubble.y, bubble.z);
    root.rotation.set(0, bubble.yaw, 0);
    root.scale.set(bubble.scaleX, bubble.scaleY, bubble.scaleZ);
    if (this.shell !== null) {
      this.shell.material = this.stage.materials.getBubbleTierMaterial(
        bubble.remainingBounces,
      );
      if (bubble.modelId.startsWith("bubble_")) {
        this.shell.quaternion.copy(roll);
      }
    }
    this.bronze.show(frame.isHigh);
    if (bubble.modelId === "jewel") this.shine(bubble, frame);
    this.burnFuse(bubble, frame);
    this.turnBounceRings(bubble, frame);
    if (subGroups.telegraph !== null) {
      subGroups.telegraph.visible = bubble.fuseLit;
    }
    this.hollowRing.visible = bubble.bouncePipCount === -1;
  }

  dispose(): void {
    this.tagged.dispose();
    this.hollowRing.geometry.dispose();
    this.hollowRing.material.dispose();
  }

  /** A Jewel glows when it lies next to another one. */
  private shine(
    { entityId, adjacentJewelLink: isLinked }: PlannedBubble3d,
    { plan: { elapsedSec, suppressMotion } }: StageFrame,
  ): void {
    const { core, filigree, aura } = this.jewel;
    if (core !== null) core.material = this.stage.materials.biolumEmissive;
    if (filigree !== undefined && !suppressMotion) {
      filigree.rotation.y = elapsedSec * 1.65 + entityId * 0.4;
      filigree.rotation.x = Math.sin(elapsedSec * 1.2) * 0.16;
    }
    if (aura?.material instanceof MeshStandardMaterial) {
      const beat = suppressMotion
        ? 0.8
        : 0.5 + 0.5 * Math.sin(elapsedSec * 6.5);
      const pulse = isLinked ? beat : 0;
      aura.scale.setScalar(1 + pulse * 0.1);
      aura.material.opacity = isLinked ? 0.12 + pulse * 0.1 : 0.08;
      aura.material.emissiveIntensity = isLinked ? 0.55 + pulse * 0.45 : 0.28;
    }
  }

  private burnFuse(
    { modelId, fuseLit, fuseUrgency, fuseFinalUrgency }: PlannedBubble3d,
    { plan: { elapsedSec, suppressMotion } }: StageFrame,
  ): void {
    if (modelId !== "dynamite_std" && modelId !== "dynamite_super") return;
    const { hull, spark, superRing } = this.mine;
    const sec = suppressMotion ? 0 : elapsedSec;
    if (hull !== undefined) hull.userData.burnt = fuseUrgency;
    if (spark !== undefined) spark.visible = fuseLit;
    if (spark !== undefined && isToy(spark)) {
      mineSparkPoint(modelId, fuseUrgency, spark.position);
      // Uneven steps make it crackle instead of spin.
      const crackle = Math.floor(sec * 24);
      spark.rotation.set(crackle * 1.7, crackle * 2.3, 0);
      spark.scale.setScalar(
        0.9 +
          fuseFinalUrgency * 0.5 +
          (suppressMotion ? 0 : 0.28 * Math.sin(crackle * 2.6)),
      );
    }
    if (superRing !== undefined && isToy(superRing)) {
      superRing.rotation.set(
        Math.sin(sec * 1.3) * 0.16,
        0,
        Math.cos(sec * 1.3) * 0.16,
      );
    }
  }

  /** A ring flies off with each bounce, and comes back once the Bubble rests. */
  private turnBounceRings(
    { entityId, bouncePipCount, isSliding }: PlannedBubble3d,
    { plan: { suppressMotion }, dtSec, jumped }: StageFrame,
  ): void {
    const isNew = jumped || this.ringsOf !== entityId;
    this.ringsOf = entityId;
    const step = dtSec / RING_FLIGHT_SEC;
    for (const [i, ring] of this.bounceRings.entries()) {
      if (ring === undefined) continue;
      const goal = i < bouncePipCount ? 0 : 1;
      const was: unknown = ring.userData.loose;
      const loose =
        isNew || suppressMotion || typeof was !== "number"
          ? goal
          : was + Math.max(-step, Math.min(step, goal - was));
      ring.userData.loose = loose;
      // One that flies off keeps the colour it had.
      ring.userData.tier = goal === 0 ? bouncePipCount : i + 1;
      if (isToy(ring)) {
        ring.visible = loose < 1;
        ring.scale.setScalar(1 + loose * RING_FLIGHT);
      } else {
        ring.visible = goal === 0;
      }
    }
    const { limbs } = this.instance.subGroups;
    if (limbs !== null && bouncePipCount !== 0 && !suppressMotion) {
      limbs.rotation.y += dtSec * (isSliding ? 4.2 : 0.7);
    }
  }
}
