import { MeshStandardMaterial, type Object3D } from "three";
import type { ToyMaterial } from "../toyModels.js";
import type { SharedTslMaterials } from "../tslMaterials.js";
import { OwnMaterials, lightCharacter, meshesOf } from "./modelMaterials.js";

/** What the author of a model says about the surface of a part, in its `userData`. */
const SURFACE_TAGS = [
  "bronzeMap",
  "coralNormalMap",
  "volcanicMap",
  "chromatophore",
  "squidMantle",
] as const;
type SurfaceTag = (typeof SURFACE_TAGS)[number];

/**
 * Dresses a pooled model: toy parts wear the shared toy materials, and every other part
 * that changes with the game gets a copy of its own.
 */
export class TaggedMaterials {
  private readonly own = new OwnMaterials();
  private readonly byTag = new Map<SurfaceTag, Set<MeshStandardMaterial>>();

  constructor(root: Object3D, materials: SharedTslMaterials) {
    for (const part of meshesOf(root)) {
      const toy = part.userData.toyMaterial as ToyMaterial | undefined;
      if (toy !== undefined) {
        part.material = materials[toy];
        continue;
      }
      const authored = part.material;
      if (!(authored instanceof MeshStandardMaterial)) continue;
      const tags = SURFACE_TAGS.filter((tag) => part.userData[tag] === true);
      const worn =
        tags.length > 0 || part.name === "jewel_aura"
          ? this.own.copyOf(authored)
          : authored;
      part.material = worn;
      for (const tag of tags) {
        const tagged = this.byTag.get(tag) ?? new Set();
        this.byTag.set(tag, tagged.add(worn));
      }
      lightCharacter(worn, materials);
    }
  }

  with(tag: SurfaceTag): MeshStandardMaterial[] {
    return [...(this.byTag.get(tag) ?? [])];
  }

  dispose(): void {
    this.own.dispose();
  }
}
