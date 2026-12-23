import {
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import type { PlannedBubble3d } from "../vfxPlanner3d.js";
import { bakedGeometry } from "./arenaStone.js";
import { BubbleModel } from "./bubbleModel.js";
import { BUBBLE_RADIUS, BubbleRolls } from "./bubbleRolls.js";
import { InstanceBatch } from "./instanceBatch.js";
import { ModelPool } from "./modelPool.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

/** One for every tile. */
const MAX_BUBBLES = 195;
const Y_AXIS = new Vector3(0, 1, 0);

const transform = new Matrix4();
const part = new Matrix4();
const position = new Vector3();
const rotation = new Quaternion();
const size = new Vector3();

/**
 * Where a clear Bubble is and how it is rolled. The squash comes last, so it follows the
 * way that the Bubble moves in, and not the side that is up.
 */
function placeRolled(b: PlannedBubble3d, roll: Quaternion): Matrix4 {
  position.set(b.x, b.y, b.z);
  rotation.setFromAxisAngle(Y_AXIS, b.yaw);
  size.set(b.scaleX, b.scaleY, b.scaleZ);
  transform.compose(position, rotation, size);
  if (b.yaw !== 0) transform.multiply(part.makeRotationY(-b.yaw));
  return transform
    .multiply(
      part.makeRotationFromQuaternion(roll).setPosition(0, BUBBLE_RADIUS, 0),
    )
    .multiply(part.makeTranslation(0, -BUBBLE_RADIUS, 0));
}

/** The light or shade that a Bubble throws on the floor. */
function puddleColor({ modelId, fuseLit }: PlannedBubble3d): string {
  switch (modelId) {
    case "jewel":
      return "#8EFFEA";
    case "dynamite_std":
    case "dynamite_super":
      return fuseLit ? "#FFAE78" : "#8FA0B4";
    default:
      // A pearl lets no light through, so it only darkens the floor under it.
      return "#08141E";
  }
}

/** Every Bubble, Jewel and mine. The clear ones are many, so they are drawn at once. */
export class Bubbles implements StageView {
  private readonly stage: Stage;
  private readonly clear: InstanceBatch;
  private readonly puddles: InstanceBatch;
  private readonly models: ModelPool<BubbleModel>;
  private readonly rolls = new BubbleRolls();

  constructor(stage: Stage) {
    this.stage = stage;
    const { scene, materials, textures, models } = stage;
    this.clear = new InstanceBatch(scene, {
      name: "instanced_clear_bubbles",
      geometry: bakedGeometry(
        models,
        "bubble_clear",
        new SphereGeometry(BUBBLE_RADIUS, 20, 12).translate(
          0,
          BUBBLE_RADIUS,
          0,
        ),
      ),
      material: materials.getBubbleTierMaterial(0),
      max: MAX_BUBBLES,
      castShadow: true,
    });
    this.puddles = new InstanceBatch(scene, {
      name: "instanced_bubble_caustic_puddles",
      geometry: new PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2),
      material: new MeshBasicMaterial({
        map: textures.bubbleCausticPuddle,
        color: "#ffffff",
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
      max: MAX_BUBBLES,
      tinted: true,
    });
    this.models = new ModelPool(
      stage,
      (instance) => new BubbleModel(stage, instance),
    );
  }

  sync(frame: StageFrame): void {
    const { bubbles, suppressMotion } = frame.plan;
    this.puddles.fill(bubbles, (b) => ({
      x: b.x,
      y: 0.015,
      z: b.z,
      yaw: b.yaw,
      scale: [0.96 * b.scaleX, 1, 0.96 * b.scaleZ],
      color: puddleColor(b),
    }));
    for (const bubble of bubbles) {
      const roll = this.rolls.follow(bubble, suppressMotion);
      if (bubble.modelId === "bubble_clear") {
        this.clear.addMatrix(placeRolled(bubble, roll));
      } else {
        this.models
          .use(bubble.entityId, bubble.modelId)
          .show(bubble, roll, frame);
      }
    }
    this.clear.commit();
    this.models.endFrame();
    this.rolls.endFrame();
  }

  rehearse(rehearsal: Rehearsal): void {
    const { materials } = this.stage;
    rehearsal.batch(this.clear);
    rehearsal.batch(this.puddles);
    const shell = new SphereGeometry(0.01, 4, 4);
    for (const bounces of [1, 2, 3]) {
      rehearsal.material(shell, materials.getBubbleTierMaterial(bounces));
    }
    rehearsal.material(
      new TorusGeometry(0.01, 0.002, 4, 6),
      new MeshBasicMaterial({ color: "#ffffff", transparent: true }),
    );
    // Both can turn up in the middle of a Level, as new ammo.
    this.models.rehearse(rehearsal, ["dynamite_super", "bubble_bounce_3"]);
  }

  dispose(): void {
    this.models.dispose();
  }
}
