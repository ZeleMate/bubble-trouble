import {
  Mesh,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Scene,
} from "three";
import type { InstanceBatch } from "./instanceBatch.js";

/** Far below the Arena, and too small to see. */
const OFFSTAGE_Y = -50;
export const REHEARSAL_SIZE = 0.0001;

/** Draw it even where the camera doesn't look, so that its shaders are built. */
export function neverCull(root: Object3D): void {
  root.traverse((obj) => {
    obj.frustumCulled = false;
  });
}

/**
 * Shows everything once, out of sight, while the Arena is still loading. The shaders are
 * built then, and the first blast or Pearl of a Run doesn't stutter.
 */
export class Rehearsal {
  private readonly scene: Scene;
  private readonly endings: (() => void)[] = [];

  constructor(scene: Scene) {
    this.scene = scene;
  }

  /** Do this once the picture is drawn. */
  afterwards(ending: () => void): void {
    this.endings.push(ending);
  }

  batch(batch: InstanceBatch): void {
    if (!batch.isEmpty) return;
    const { mesh } = batch;
    const { visible } = mesh;
    batch.add({
      x: 0,
      y: OFFSTAGE_Y,
      z: 0,
      scale: REHEARSAL_SIZE,
      ...(batch.tinted ? { color: "#ffffff" } : {}),
    });
    batch.commit();
    mesh.visible = true;
    this.afterwards(() => {
      mesh.count = 0;
      mesh.visible = visible;
    });
  }

  /** An object that is back where it was afterwards. */
  object(obj: Object3D): void {
    const { visible, frustumCulled } = obj;
    const position = obj.position.clone();
    const scale = obj.scale.clone();
    obj.position.set(0, OFFSTAGE_Y, 0);
    obj.scale.setScalar(REHEARSAL_SIZE);
    obj.frustumCulled = false;
    obj.visible = true;
    this.afterwards(() => {
      obj.position.copy(position);
      obj.scale.copy(scale);
      obj.frustumCulled = frustumCulled;
      obj.visible = visible;
    });
  }

  /** A model with all its parts. Whoever shows it next puts it in its place. */
  model(root: Object3D): void {
    root.position.set(0, OFFSTAGE_Y, 0);
    root.scale.setScalar(REHEARSAL_SIZE);
    root.visible = true;
    root.traverse((part) => {
      const { frustumCulled } = part;
      part.frustumCulled = false;
      this.afterwards(() => {
        part.frustumCulled = frustumCulled;
      });
    });
    this.afterwards(() => {
      root.scale.setScalar(1);
    });
  }

  /** A material that no object wears yet. Its stand-in stays, so its shader stays too. */
  material(geometry: BufferGeometry, material: Material): void {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(0, OFFSTAGE_Y, 0);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.afterwards(() => {
      mesh.visible = false;
    });
  }

  run(draw: () => void): void {
    draw();
    for (const ending of this.endings) ending();
  }
}
