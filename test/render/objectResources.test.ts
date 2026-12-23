import {
  BoxGeometry,
  DataTexture,
  Group,
  InstancedMesh,
  Mesh,
  MeshPhysicalMaterial,
} from "three";
import { describe, expect, it, vi } from "vitest";
import {
  disposeObject3DResources,
  measureObject3DMetrics,
} from "../../src/render/modern/objectResources.js";

const BOX_TRIANGLES = 12;

function textureOf(side: number): DataTexture {
  return new DataTexture(new Uint8Array(side * side * 4), side, side);
}

describe("resources of a model", () => {
  it("counts a geometry once for every mesh that draws it", () => {
    const box = new BoxGeometry();
    const material = new MeshPhysicalMaterial();
    const root = new Group();
    root.add(new Mesh(box, material), new Mesh(box, material));
    expect(measureObject3DMetrics(root).triangles).toBe(2 * BOX_TRIANGLES);

    root.add(new InstancedMesh(box, material, 5));
    expect(measureObject3DMetrics(root).triangles).toBe(7 * BOX_TRIANGLES);
  });

  it("measures and frees the textures in every slot of a material", () => {
    const small = textureOf(4);
    const large = textureOf(32);
    const root = new Mesh(
      new BoxGeometry(),
      new MeshPhysicalMaterial({ map: small, clearcoatNormalMap: large }),
    );
    expect(measureObject3DMetrics(root).maxTextureDim).toBe(32);

    const freed = vi.fn();
    small.addEventListener("dispose", freed);
    large.addEventListener("dispose", freed);
    disposeObject3DResources(root);
    expect(freed).toHaveBeenCalledTimes(2);
  });
});
