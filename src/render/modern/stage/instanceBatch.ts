import {
  DynamicDrawUsage,
  Euler,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
} from "three";
import { linearColor } from "../linearColor.js";

export interface InstanceBatchOptions {
  readonly name: string;
  readonly geometry: BufferGeometry;
  readonly material: Material;
  /** Whatever is added after this many is left out. */
  readonly max: number;
  /** Every instance has its own colour. */
  readonly tinted?: boolean;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
  readonly hideWhenEmpty?: boolean;
}

/** Where an instance stands. It is not turned and has its own size unless this says so. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly pitch?: number;
  readonly yaw?: number;
  readonly roll?: number;
  /** One size for all sides, or one for each. */
  readonly scale?: number | readonly [x: number, y: number, z: number];
  readonly color?: string;
}

const matrix = new Matrix4();
const position = new Vector3();
const rotation = new Quaternion();
const euler = new Euler();
const size = new Vector3();

/** Many copies of one model, drawn at once. Laid out anew whenever one of them changes. */
export class InstanceBatch {
  readonly mesh: InstancedMesh;
  readonly tinted: boolean;
  private readonly max: number;
  private readonly hideWhenEmpty: boolean;
  private used = 0;

  constructor(scene: Scene, options: InstanceBatchOptions) {
    const { geometry, material, max, name } = options;
    const mesh = new InstancedMesh(geometry, material, max);
    mesh.name = name;
    mesh.count = 0;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.mesh = mesh;
    this.max = max;
    this.tinted = options.tinted ?? false;
    this.hideWhenEmpty = options.hideWhenEmpty ?? false;
  }

  get isEmpty(): boolean {
    return this.mesh.count === 0;
  }

  /** Swap the model of all copies. */
  setGeometry(geometry: BufferGeometry): void {
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
  }

  /** Replace all copies by one for each item. */
  fill<T>(
    items: readonly T[],
    place: (item: T, index: number) => Placement,
  ): void {
    for (const item of items) {
      if (this.used >= this.max) break;
      this.add(place(item, this.used));
    }
    this.commit();
  }

  /** Add a copy to the next layout, which `commit` shows. */
  add(at: Placement): void {
    const { scale = 1, color } = at;
    position.set(at.x, at.y, at.z);
    rotation.setFromEuler(euler.set(at.pitch ?? 0, at.yaw ?? 0, at.roll ?? 0));
    if (typeof scale === "number") {
      size.setScalar(scale);
    } else {
      size.set(...scale);
    }
    this.addMatrix(matrix.compose(position, rotation, size), color);
  }

  addMatrix(transform: Matrix4, color?: string): void {
    if (this.used >= this.max) return;
    this.mesh.setMatrixAt(this.used, transform);
    if (color !== undefined) {
      this.mesh.setColorAt(this.used, linearColor(color));
    }
    this.used += 1;
  }

  /** Show what was added since the last time, and nothing else. */
  commit(): void {
    const { mesh } = this;
    mesh.count = this.used;
    this.used = 0;
    if (this.hideWhenEmpty) {
      mesh.visible = mesh.count > 0;
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) {
      mesh.instanceColor.needsUpdate = true;
    }
  }
}
