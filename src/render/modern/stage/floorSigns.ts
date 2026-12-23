import { Matrix4, Mesh, PlaneGeometry } from "three";
import { AimRibbon } from "../aimRibbon.js";
import { arenaTileToWorld } from "../cameraPlanner.js";
import type { PushPath } from "../pushPath.js";
import { InstanceBatch } from "./instanceBatch.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

const MAX_TELEGRAPHS = 195;
/** A fusion takes three Jewels. */
const MAX_AIM_RIPPLES = 3;

const transform = new Matrix4();

/** What the floor tells the player: which tiles are in danger, and where a push goes. */
export class FloorSigns implements StageView {
  private readonly stage: Stage;
  private readonly telegraphs: InstanceBatch;
  private readonly aimRibbon = new AimRibbon();
  private readonly aimThread: Mesh;
  private readonly aimRipples: InstanceBatch;

  constructor(stage: Stage) {
    this.stage = stage;
    const { scene, materials } = stage;
    this.telegraphs = new InstanceBatch(scene, {
      name: "instanced_telegraphs",
      geometry: new PlaneGeometry(0.9, 0.9),
      material: materials.telegraphFissure,
      max: MAX_TELEGRAPHS,
      tinted: true,
    });
    this.aimThread = new Mesh(this.aimRibbon.geometry, materials.aimThread);
    this.aimThread.name = "vfx_push_aim_thread";
    this.aimThread.visible = false;
    this.aimThread.frustumCulled = false;
    scene.add(this.aimThread);
    this.aimRipples = new InstanceBatch(scene, {
      name: "vfx_push_aim_ripples",
      geometry: new PlaneGeometry(0.88, 0.88).rotateX(-Math.PI / 2),
      material: materials.aimTargetRipple,
      max: MAX_AIM_RIPPLES,
    });
  }

  sync({ plan, inShot }: StageFrame): void {
    this.telegraphs.fill(plan.floorTelegraphs, ({ x, y, z, color }) => ({
      x,
      y,
      z,
      pitch: -Math.PI / 2,
      color,
    }));
    this.showPush(inShot ? null : plan.pushPath);
  }

  rehearse(rehearsal: Rehearsal): void {
    rehearsal.batch(this.telegraphs);
    rehearsal.batch(this.aimRipples);
    rehearsal.object(this.aimThread);
  }

  dispose(): void {
    this.aimRibbon.dispose();
  }

  /** Show where the Bubble in front of Pip goes, and which Jewels fuse when it gets there. */
  private showPush(path: PushPath | null): void {
    this.aimThread.visible = path !== null;
    if (path !== null) {
      const fuses = path.fusion.length > 0;
      this.stage.materials.setAimTint(
        fuses ? "fusion" : path.bounces ? "bounce" : "plain",
      );
      this.aimRibbon.lay(path);
      const size = fuses ? 1.25 : 1;
      for (const tile of fuses ? path.fusion : path.out.slice(-1)) {
        const { x, y, z } = arenaTileToWorld(tile.x, tile.y, 0.034);
        this.aimRipples.addMatrix(
          transform.makeScale(size, 1, size).setPosition(x, y, z),
        );
      }
    }
    this.aimRipples.commit();
  }
}
