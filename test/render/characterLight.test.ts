import { Mesh, MeshStandardMaterial, type Material, type Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { CastSurface } from "../../src/render/cast/castModel.js";
import {
  buildSharedCastActor,
  createModernCastMaterialFactory,
} from "../../src/render/modern/proceduralModels.js";

const surface = (role: CastSurface["role"]): CastSurface => ({
  role,
  color: "#ff8800",
  gloss: 0.5,
});

describe("light that characters bring along", () => {
  it("knows the body and the eyes of Pip and every Enemy", () => {
    for (const id of [
      "pip",
      "drift_urchin",
      "pinch_crab",
      "ink_squid",
      "volt_jelly",
    ] as const) {
      const create = createModernCastMaterialFactory(id);
      const partOf = (role: CastSurface["role"]): unknown =>
        create(surface(role)).userData.characterPart;
      expect(partOf("skin")).toBe("body");
      expect(partOf("shell")).toBe("body");
      expect(partOf("spine")).toBe("body");
      expect(partOf("eye")).toBe("eye");
      // These have a light of their own.
      expect(partOf("fin")).toBeUndefined();
      expect(partOf("glow")).toBeUndefined();
      // A copy knows it too, so that the copy can be lit.
      const copy = create(surface("eye")).clone();
      expect(copy).toBeInstanceOf(MeshStandardMaterial);
      expect(copy.userData.characterPart).toBe("eye");
    }
  });

  it("leaves the Kraken and other things alone", () => {
    const create = createModernCastMaterialFactory("abyssal_kraken");
    expect(create(surface("skin")).userData.characterPart).toBeUndefined();
  });

  it("puts a window light in each eye that can be seen from above", () => {
    const glints: Vector3[] = [];
    buildSharedCastActor("pinch_crab").root.traverse((obj) => {
      if (
        obj instanceof Mesh &&
        (obj.material as Material).userData.characterPart === "glint"
      ) {
        glints.push(obj.scale);
      }
    });
    expect(glints).toHaveLength(2);
    for (const scale of glints) {
      expect(scale.x).toBeCloseTo(0.3);
      expect(scale.y).toBeGreaterThan(1.5);
      expect(scale.z).toBe(scale.y);
    }
  });
});
