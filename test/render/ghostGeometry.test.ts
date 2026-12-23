import {
  Box3,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  type BufferAttribute,
} from "three";
import { describe, expect, it } from "vitest";

import { buildGhostGeometry } from "../../src/render/modern/ghostGeometry.js";
import { GlbModelRegistry } from "../../src/render/modern/modelRegistry.js";
import { findModelSubGroups } from "../../src/render/modern/models/modelParts.js";

describe("ghost Pip", () => {
  it("is one mesh of Pip's size with light and dark parts", () => {
    const models = new GlbModelRegistry();
    const geometry = buildGhostGeometry(models);
    const { min, max } = new Box3().setFromBufferAttribute(
      geometry.getAttribute("position") as BufferAttribute,
    );
    expect(min.y).toBeGreaterThan(-0.05);
    expect(max.y).toBeLessThan(1.1);
    expect(max.x - min.x).toBeGreaterThan(0.4);
    expect(max.z - min.z).toBeLessThan(1.1);

    const shades = Array.from(geometry.getAttribute("ghostShade").array);
    expect(shades).toHaveLength(geometry.getAttribute("position").count);
    // Pupils, body and the whites of the eyes.
    expect(shades.some((shade) => shade < 0.25)).toBe(true);
    expect(shades.some((shade) => shade > 0.4 && shade < 0.75)).toBe(true);
    expect(shades.some((shade) => shade > 0.95)).toBe(true);
    // No more triangles than Pip.
    expect(geometry.getAttribute("position").count / 3).toBeLessThan(15_000);
    geometry.dispose();
    models.dispose();
  });

  it("copes with custom models without normals or without any mesh", () => {
    const bare = new BufferGeometry().setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    );
    const build = (root: Group) =>
      buildGhostGeometry({
        createInstance: () => ({
          modelId: "pip",
          root,
          isOverride: true,
          clips: [],
          subGroups: findModelSubGroups(root),
          dispose: () => undefined,
        }),
      });
    const drawn = build(
      new Group().add(new Mesh(bare, new MeshBasicMaterial())),
    );
    expect(drawn.getAttribute("normal").getZ(0)).toBe(1);
    expect(bare.hasAttribute("normal")).toBe(false);
    expect(build(new Group()).hasAttribute("position")).toBe(false);
  });
});
