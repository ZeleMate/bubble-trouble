import {
  Mesh,
  MeshStandardMaterial,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import type { SharedTslMaterials } from "../tslMaterials.js";

interface ReliefMaps {
  readonly normalMap: Texture;
  readonly roughnessMap: Texture;
}

interface ReliefRoughness {
  readonly high: number;
  readonly balanced: number;
}

/** The fine relief of some materials. Only High quality shows it. */
export class Relief {
  private readonly materials: readonly MeshStandardMaterialLike[];
  private readonly maps: ReliefMaps;
  private readonly roughness: ReliefRoughness | null;
  private isShown: boolean | null = null;

  constructor(
    materials: readonly MeshStandardMaterialLike[],
    maps: ReliefMaps,
    roughness: ReliefRoughness | null = null,
  ) {
    this.materials = materials;
    this.maps = maps;
    this.roughness = roughness;
  }

  show(isHigh: boolean): void {
    if (this.isShown === isHigh) return;
    this.isShown = isHigh;
    for (const material of this.materials) {
      material.normalMap = isHigh ? this.maps.normalMap : null;
      material.roughnessMap = isHigh ? this.maps.roughnessMap : null;
      if (this.roughness !== null) {
        material.roughness = isHigh
          ? this.roughness.high
          : this.roughness.balanced;
      }
      material.needsUpdate = true;
    }
  }
}

/** What standard materials with and without shader nodes have in common. */
export type MeshStandardMaterialLike = Pick<
  MeshStandardMaterial,
  | "normalMap"
  | "roughnessMap"
  | "roughness"
  | "needsUpdate"
  | "emissiveIntensity"
>;

/** Copies of shared materials that belong to one model, so that it can glow or fade alone. */
export class OwnMaterials {
  private readonly bySource = new Map<Material, Material>();
  private readonly replaced = new Set<Material>();

  /** This model's copy of `source`. It is the same one each time. */
  copyOf<T extends Material>(source: T): T {
    let copy = this.bySource.get(source) as T | undefined;
    if (copy === undefined) {
      copy = source.clone();
      this.bySource.set(source, copy);
    }
    return copy;
  }

  /** Give a part another material. `disposeReplaced` frees the one it had. */
  wear(part: Mesh, material: Material): void {
    for (const old of [part.material].flat()) {
      if (old !== material) this.replaced.add(old);
    }
    part.material = material;
  }

  disposeReplaced(): void {
    for (const material of this.replaced) material.dispose();
    this.replaced.clear();
  }

  dispose(): void {
    for (const copy of this.bySource.values()) copy.dispose();
  }
}

/** Light a character's skin and eyes. Copies of a material lose this, so light the copy. */
export function lightCharacter(
  material: MeshStandardMaterial,
  materials: SharedTslMaterials,
): void {
  const part: unknown = material.userData.characterPart;
  if (part === "body" || part === "eye") {
    materials.lightCharacter(material, part);
  }
}

export function meshesOf(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((part) => {
    if (part instanceof Mesh) meshes.push(part as Mesh);
  });
  return meshes;
}

/** The mesh with this name, if the model has one. A custom `.glb` may leave parts out. */
export function findMesh(root: Object3D, name: string): Mesh | null {
  const found = root.getObjectByName(name);
  return found instanceof Mesh ? found : null;
}

/** Give thin fins their glowing skin, as a copy that belongs to this model. */
export function wearFins(
  fins: readonly Mesh[],
  materials: SharedTslMaterials,
  own: OwnMaterials,
): void {
  if (fins.length === 0) return;
  const skin = own.copyOf(materials.finGossamerSss);
  for (const fin of fins) own.wear(fin, skin);
  own.disposeReplaced();
}

export function findFins(root: Object3D): Mesh[] {
  return meshesOf(root).filter((part) => part.userData.gossamerFin === true);
}
