import {
  Box3,
  BufferGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  Mesh,
  Texture,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ModelAssetMetrics } from "../modelManifest.js";

const TEXTURE_PROPS = [
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "emissiveMap",
  "aoMap",
  "alphaMap",
] as const;

function meshesIn(root: Object3D): readonly Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((part) => {
    if (part instanceof Mesh) {
      meshes.push(part as Mesh);
    }
  });
  return meshes;
}

function materialsOf({ material }: Mesh): readonly Material[] {
  return Array.isArray(material) ? material : [material];
}

function texturesOf(material: Material): readonly Texture[] {
  const props = material as Partial<
    Record<(typeof TEXTURE_PROPS)[number], unknown>
  >;
  return TEXTURE_PROPS.map((prop) => props[prop]).filter(
    (value) => value instanceof Texture,
  );
}

/** Free all that the meshes under `root` hold on the GPU. */
export function disposeObject3DResources(root: Object3D): void {
  const meshes = meshesIn(root);
  const materials = new Set(meshes.flatMap(materialsOf));
  const owned = new Set<{ dispose(): void }>([
    ...meshes.filter((mesh) => mesh instanceof InstancedMesh),
    ...[...materials].flatMap(texturesOf),
    ...materials,
    ...meshes.map(({ geometry }) => geometry),
  ]);
  for (const item of owned) {
    item.dispose();
  }
}

/** What counts towards the budget of a model: triangles, size in the world and texture size. */
export function measureObject3DMetrics(root: Object3D): ModelAssetMetrics {
  const meshes = meshesIn(root);
  const shared = new Set<BufferGeometry>();
  let triangles = 0;
  for (const mesh of meshes) {
    const { geometry } = mesh;
    const corners = geometry.getIndex() ?? geometry.attributes.position;
    const count = Math.floor((corners?.count ?? 0) / 3);
    if (mesh instanceof InstancedMesh) {
      triangles += count * mesh.count;
    } else if (!shared.has(geometry)) {
      shared.add(geometry);
      triangles += count;
    }
  }

  const sides = meshes
    .flatMap(materialsOf)
    .flatMap(texturesOf)
    .flatMap(({ image }) => {
      const size = image as
        { readonly width?: unknown; readonly height?: unknown } | undefined;
      return [size?.width, size?.height];
    });
  const maxTextureDim = sides.reduce<number>(
    (largest, side) =>
      typeof side === "number" ? Math.max(largest, side) : largest,
    0,
  );

  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root, true);
  const { x, y, z } = box.getSize(new Vector3());
  return { triangles, bounds: { x, y, z }, maxTextureDim };
}

/**
 * Flatten a model into one geometry for instancing, with every node transform baked in.
 * A .glb override carries its scale and pivot in those nodes and may consist of several meshes.
 * Returns null when the model has no mesh.
 */
export function bakeModelGeometry(root: Object3D): BufferGeometry | null {
  root.updateMatrixWorld(true);
  const parts = meshesIn(root).map((mesh) =>
    mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
  );
  const [first] = parts;
  if (first === undefined || parts.length === 1) {
    return first ?? null;
  }
  return mergeGeometries(parts.map(withSharedAttributes), false);
}

/** Merging needs the same attributes on every part. The shared materials use only these. */
function withSharedAttributes(part: BufferGeometry): BufferGeometry {
  const flat = part.index === null ? part : part.toNonIndexed();
  const { position, normal, uv } = flat.attributes;
  const vertexCount = position?.count ?? 0;
  const out = new BufferGeometry();
  const copy = (
    attribute: typeof position,
    itemSize: number,
  ): Float32BufferAttribute => {
    const values: number[] = [];
    for (let i = 0; i < vertexCount; i += 1) {
      for (let c = 0; c < itemSize; c += 1) {
        values.push(attribute?.getComponent(i, c) ?? 0);
      }
    }
    return new Float32BufferAttribute(values, itemSize);
  };
  out.setAttribute("position", copy(position, 3));
  out.setAttribute("uv", copy(uv, 2));
  if (normal === undefined) {
    out.computeVertexNormals();
  } else {
    out.setAttribute("normal", copy(normal, 3));
  }
  return out;
}
