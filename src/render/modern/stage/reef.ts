import { BufferGeometry, Mesh } from "three";
import {
  FLORA_KINDS,
  REEF_PROP_KINDS,
  createReefPropGeometry,
  type ReefDetail,
  type ReefPropKind,
} from "../reefGeometry.js";
import { planReef, type PlannedReefProp } from "../reefPlanner.js";
import { createSeabedGeometry, distanceFromTerrace } from "../seabedTerrain.js";
import { InstanceBatch } from "./instanceBatch.js";
import type { Stage, StageLook, StageView } from "./stage.js";

/** Reef within this distance of the terrace is drawn in full detail and casts shadows. */
const CLOSE_REEF = 4.5;

/** The living reef around the Arena, and the seabed that it grows on. */
export class Reef implements StageView {
  private readonly stage: Stage;
  private readonly seabed: Mesh;
  private props: InstanceBatch[] = [];
  private seabedIsHigh: boolean | null = null;

  constructor(stage: Stage) {
    this.stage = stage;
    this.seabed = new Mesh(new BufferGeometry(), stage.materials.seabedSand);
    this.seabed.name = "cathedral_seabed_bowl";
    this.seabed.receiveShadow = true;
    stage.scene.add(this.seabed);
  }

  /** Balanced only shows what stands close by. */
  dress({ palette, isHigh }: StageLook): void {
    if (this.seabedIsHigh !== isHigh) {
      this.seabedIsHigh = isHigh;
      this.seabed.geometry.dispose();
      this.seabed.geometry = createSeabedGeometry(isHigh ? 150 : 72);
    }
    for (const { mesh } of this.props) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.props = [];
    const planned = planReef(palette.theme);
    for (const kind of REEF_PROP_KINDS) {
      const isClose = ({ x, z }: PlannedReefProp): boolean =>
        distanceFromTerrace(x, z) < CLOSE_REEF;
      const items = planned[kind];
      this.plant(
        kind,
        items.filter(isClose),
        isHigh ? "full" : "light",
        isHigh,
      );
      if (isHigh) {
        // Out here the water blurs detail, and the shadow map has ended.
        const far = items.filter((item) => !isClose(item));
        this.plant(kind, far, "light", false);
      }
    }
  }

  private plant(
    kind: ReefPropKind,
    items: readonly PlannedReefProp[],
    detail: ReefDetail,
    castShadow: boolean,
  ): void {
    if (items.length === 0) return;
    const { scene, materials } = this.stage;
    const batch = new InstanceBatch(scene, {
      name: `instanced_reef_${kind}_${detail}`,
      geometry: createReefPropGeometry(kind, detail),
      material: FLORA_KINDS.has(kind)
        ? materials.reefFlora
        : materials.reefSolid,
      max: items.length,
      tinted: true,
      castShadow,
      receiveShadow: true,
    });
    batch.fill(items, ({ x, y, z, yaw, scale, stretch, tint }) => ({
      x,
      y,
      z,
      yaw,
      scale: [scale, scale * stretch, scale],
      color: tint,
    }));
    this.props.push(batch);
  }
}
