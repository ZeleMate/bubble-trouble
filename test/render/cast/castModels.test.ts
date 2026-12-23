import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type BufferAttribute,
  type Material,
  type Object3D,
} from "three";
import { describe, expect, it, vi } from "vitest";
import {
  computeVertexNormalsFast,
  createSoftBody,
  createTentacle,
  createWeldedSphere,
} from "../../../src/render/cast/castParts.js";
import {
  BUBBLE_SHELL_RADIUS,
  createAmmoSpawnerModel,
  createBubbleShell,
  createCurrentModel,
  createDrifterModel,
  createDriftUrchinModel,
  createDynamiteModel,
  createHatchingShell,
  createInkSquidModel,
  createInkTrapModel,
  createJewelModel,
  createKrakenModel,
  createKrakenShieldModel,
  createKrakenTentacleModel,
  createPearlShell,
  createPhongCastMaterial,
  createPinchCrabModel,
  createPipModel,
  createVoltJellyModel,
  disposeCastObject,
  smoothstep,
  type CastMaterialFactory,
  type CastModel,
  type CastPose,
  type CastSurface,
} from "../../../src/render/cast/index.js";
import { measureObject3DMetrics } from "../../../src/render/modern/proceduralModels.js";

/** Every vertex in world space, so two poses can be compared. */
function worldVertices(root: Object3D): number[] {
  root.updateMatrixWorld(true);
  const out: number[] = [];
  const point = new Vector3();
  root.traverse((object) => {
    if (object instanceof Mesh) {
      const mesh = object as Mesh;
      const position = mesh.geometry.getAttribute(
        "position",
      ) as BufferAttribute;
      for (let i = 0; i < position.count; i += 1) {
        point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        out.push(point.x, point.y, point.z);
      }
    }
  });
  return out;
}

function largestMove(
  model: CastModel,
  from: Partial<CastPose>,
  to: Partial<CastPose>,
): number {
  model.pose(from);
  const before = worldVertices(model.root);
  model.pose(to);
  const after = worldVertices(model.root);
  return before.reduce(
    (max, value, i) => Math.max(max, Math.abs(value - (after[i] ?? 0))),
    0,
  );
}

const CAST: readonly (readonly [
  string,
  (material?: CastMaterialFactory) => CastModel,
])[] = [
  ["Pip", createPipModel],
  ["Drift Urchin", createDriftUrchinModel],
  ["Pinch Crab", createPinchCrabModel],
  ["Ink Squid", createInkSquidModel],
  ["Volt Jelly", createVoltJellyModel],
];

describe.each(CAST)("shared cast model: %s", (_name, create) => {
  it("stays within Modern's planned 15,000-triangle hero limit", () => {
    const model = create();
    const { triangles } = measureObject3DMetrics(model.root);
    expect(triangles).toBeGreaterThan(1_000);
    expect(triangles).toBeLessThanOrEqual(15_000);
  });

  it("returns to the same shape after any other pose", () => {
    const model = create();
    const neutral = worldVertices(model.root);
    model.pose({
      heading: 2,
      phase: 0.4,
      lid: 0,
      lidTilt: 1,
      gazeX: 1,
      mouth: 1,
      puff: 1,
      raise: 1,
      glow: 1,
      squash: 0.3,
      lunge: 0.5,
      roll: 1,
      scale: 0.5,
    });
    model.pose({});
    worldVertices(model.root).forEach((value, i) => {
      expect(value).toBeCloseTo(neutral[i] ?? Number.NaN, 5);
    });
  });

  it("moves its whole body through a seamless cycle", () => {
    const model = create();
    expect(largestMove(model, { phase: 0 }, { phase: 0.25 })).toBeGreaterThan(
      0.1,
    );
    expect(largestMove(model, { phase: 0 }, { phase: 1 })).toBeLessThan(1e-4);
    expect(
      largestMove(
        model,
        { phase: 0, amplitude: 0 },
        { phase: 0.25, amplitude: 0 },
      ),
    ).toBeLessThan(1e-4);
  });

  it.each([
    ["eyelids", { lid: 0 }],
    ["eyelid tilt", { lidTilt: -0.5 }],
    ["sideways gaze", { gazeX: 0.5 }],
    ["upward gaze", { gazeY: 0.5 }],
    ["squash", { squash: -0.2 }],
    ["lunge", { lunge: 0.2 }],
    ["roll", { roll: 0.5 }],
    ["scale", { scale: 0.5 }],
    ["heading", { heading: 1 }],
  ] as const)("responds to %s", (_input, pose) => {
    expect(largestMove(create(), {}, pose)).toBeGreaterThan(0.05);
  });

  it("turns from facing right to facing away from the viewer", () => {
    const model = create();
    const ahead = new Vector3();
    const facing = (heading: number): Vector3 => {
      model.pose({ heading });
      model.root.updateMatrixWorld(true);
      return ahead.set(1, 0, 0).applyQuaternion(model.root.quaternion).clone();
    };
    expect(facing(0).x).toBeCloseTo(1);
    expect(facing(Math.PI / 2).z).toBeCloseTo(-1);
    expect(facing(-Math.PI / 2).z).toBeCloseTo(1);
  });

  it("builds every surface through the supplied material factory", () => {
    const surfaces: CastSurface[] = [];
    const model = create((surface) => {
      surfaces.push(surface);
      return new MeshStandardMaterial();
    });
    expect(new Set(surfaces.map(({ role }) => role))).toContain("eye");
    model.root.traverse((object) => {
      if (object instanceof Mesh) {
        expect((object as Mesh).material).toBeInstanceOf(MeshStandardMaterial);
      }
    });
  });

  it("releases each geometry and material once", () => {
    const model = create();
    const spies = new Set<ReturnType<typeof vi.spyOn>>();
    const seen = new Set<object>();
    model.root.traverse((object) => {
      if (object instanceof Mesh) {
        const mesh = object as Mesh;
        for (const item of [mesh.geometry, [mesh.material].flat()].flat()) {
          if (!seen.has(item)) {
            seen.add(item);
            spies.add(vi.spyOn(item, "dispose"));
          }
        }
      }
    });
    model.dispose();
    for (const spy of spies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
  });
});

describe("Pip's face", () => {
  it.each([
    ["mouth", { mouth: 1 }],
    ["cheeks", { puff: 1 }],
  ] as const)("moves the %s", (_part, pose) => {
    expect(largestMove(createPipModel(), {}, pose)).toBeGreaterThan(0.05);
  });
});

describe("attack poses", () => {
  it.each([
    ["Pinch Crab's claws open", createPinchCrabModel, { mouth: 1 }],
    ["Pinch Crab's claws rise", createPinchCrabModel, { raise: 1 }],
    ["Ink Squid's tentacles rise", createInkSquidModel, { raise: 1 }],
    ["Ink Squid swells", createInkSquidModel, { puff: 1 }],
    ["Ink Squid's ink charges", createInkSquidModel, { glow: 1 }],
    ["Volt Jelly sparks", createVoltJellyModel, { glow: 1 }],
    ["Volt Jelly's feelers rise", createVoltJellyModel, { raise: 1 }],
  ] as const)("%s", (_name, create, pose) => {
    expect(largestMove(create(), {}, pose)).toBeGreaterThan(0.1);
  });
});

describe.each([
  ["Ink Trap", createInkTrapModel],
  ["Jewel", createJewelModel],
  ["burning Dynamite", () => createDynamiteModel("std")],
  ["burning Super Dynamite", () => createDynamiteModel("super")],
  ["pearl letter", () => createDrifterModel("p")],
  ["freeze Drifter", () => createDrifterModel("freeze")],
  ["invisibility Drifter", () => createDrifterModel("invis")],
  ["Current", createCurrentModel],
  ["spawner pad", createAmmoSpawnerModel],
  ["Abyssal Kraken", createKrakenModel],
  ["Kraken shield", createKrakenShieldModel],
  ["Kraken tentacle", createKrakenTentacleModel],
] as const)("%s", (name, create) => {
  it("animates through a seamless loop and frees its resources", () => {
    const model = create();
    const lit = { glow: 1 };
    expect(
      largestMove(model, { ...lit, phase: 0 }, { ...lit, phase: 0.25 }),
    ).toBeGreaterThan(0.05);
    // The Jewel ends a quarter turn on, where its facets repeat.
    if (name !== "Jewel") {
      expect(
        largestMove(model, { ...lit, phase: 0 }, { ...lit, phase: 1 }),
      ).toBeLessThan(1e-4);
    }
    const { triangles } = measureObject3DMetrics(model.root);
    // There is only one Kraken, and it fills nine tiles.
    expect(triangles).toBeLessThanOrEqual(
      name === "Abyssal Kraken" ? 40_000 : 15_000,
    );
    expect(() => {
      model.dispose();
    }).not.toThrow();
  });
});

describe("Kraken tentacle", () => {
  it("rises out of the seabed, then whips over", () => {
    const model = createKrakenTentacleModel();
    const top = (pose: Partial<CastPose>): Vector3 => {
      model.pose({ amplitude: 0, ...pose });
      return new Box3().setFromObject(model.root).max;
    };
    const hidden = top({ raise: 0.1 });
    const upright = top({ raise: 1 });
    expect(upright.y).toBeGreaterThan(hidden.y + 0.7);
    // Bent over it reaches further forward.
    expect(top({ raise: 1, mouth: 1 }).z).toBeGreaterThanOrEqual(upright.z);
    expect(
      largestMove(model, { raise: 1 }, { raise: 1, mouth: 1 }),
    ).toBeGreaterThan(0.5);
    model.dispose();
  });
});

describe.each(["std", "super"] as const)("%s Dynamite", (kind) => {
  it("shows no fire and lies still until its fuse is lit", () => {
    const model = createDynamiteModel(kind);
    const hidden = (glow: number): Object3D[] => {
      model.pose({ glow });
      const nodes: Object3D[] = [];
      model.root.traverse((node) => {
        if (!node.visible) {
          nodes.push(node);
        }
      });
      return nodes;
    };
    expect(hidden(1)).toHaveLength(0);
    const fire = hidden(0);
    expect(fire).toHaveLength(1);
    fire[0]?.removeFromParent();
    expect(
      largestMove(model, { glow: 0, phase: 0 }, { glow: 0, phase: 0.25 }),
    ).toBeLessThan(1e-4);
    model.dispose();
  });
});

describe("Jewel facets", () => {
  it("look the same after the quarter turn that ends a loop", () => {
    const model = createJewelModel();
    const gem = model.root.getObjectByName("cast_jewel_gem") as Mesh;
    const position = gem.geometry.getAttribute("position");
    const color = gem.geometry.getAttribute("color");
    /** Every corner as rounded place and colour, in no particular order. */
    const corners = (turn: number): string[] =>
      Array.from({ length: position.count }, (_, i) =>
        [
          ...new Vector3()
            .fromBufferAttribute(position, i)
            .applyAxisAngle(new Vector3(0, 1, 0), turn)
            .toArray(),
          color.getX(i),
          color.getY(i),
          color.getZ(i),
        ]
          .map((value) => (Math.round(value * 1000) + 0).toString())
          .join(),
      ).sort();
    expect(corners(Math.PI / 2)).toEqual(corners(0));
    model.pose({ phase: 1 });
    expect(gem.rotation.y).toBeCloseTo(Math.PI / 2);
    model.dispose();
  });
});

describe("pearl shell", () => {
  it("fits inside the trapping Bubble's outline", () => {
    const shell = createPearlShell();
    const size = new Box3().setFromObject(shell).getSize(new Vector3());
    expect(size.x).toBeCloseTo(BUBBLE_SHELL_RADIUS * 2, 1);
    disposeCastObject(shell);
  });
});

describe("bubble shell", () => {
  it("clears and grows as an Enemy gets ready to hatch", () => {
    const surfaces: [CastSurface, Material][] = [];
    const egg = createHatchingShell((surface) => {
      const material = createPhongCastMaterial(surface);
      surfaces.push([surface, material]);
      return material;
    });
    const film = surfaces.find(([{ opacity }]) => opacity !== undefined)?.[1];
    egg.set(0, 0);
    const start = { opacity: film?.opacity ?? 0, size: egg.root.scale.x };
    egg.set(1, 0);
    expect(film?.transparent).toBe(true);
    expect(film?.opacity).toBeLessThan(start.opacity);
    expect(egg.root.scale.x).toBeGreaterThan(start.size);
    disposeCastObject(egg.root);
  });

  it("surrounds a creature drawn at the trapped scale", () => {
    const shell = createBubbleShell();
    const size = new Box3().setFromObject(shell).getSize(new Vector3());
    expect(size.x).toBeCloseTo(BUBBLE_SHELL_RADIUS * 2, 1);
    disposeCastObject(shell);
  });
});

describe("cast shading helpers", () => {
  it("steps smoothly in both directions", () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(0.5, -1, -1)).toBe(1);
  });

  it("keeps glints unlit so they stay pure white", () => {
    const glint = createPhongCastMaterial({
      role: "glint",
      color: "#ffffff",
      gloss: 1,
    });
    expect(glint.type).toBe("MeshBasicMaterial");
  });

  it("matches Three.js computeVertexNormals on indexed meshes and falls back on non-indexed ones", () => {
    const sphere = createWeldedSphere(16, 12);
    const refSphere = sphere.clone();
    refSphere.computeVertexNormals();
    computeVertexNormalsFast(sphere);

    const fastNorm = sphere.getAttribute("normal") as BufferAttribute;
    const refNorm = refSphere.getAttribute("normal") as BufferAttribute;
    expect(fastNorm.count).toBe(refNorm.count);
    for (let i = 0; i < fastNorm.array.length; i += 1) {
      expect(fastNorm.array[i]).toBeCloseTo(refNorm.array[i] ?? 0, 5);
    }

    const tentacle = createTentacle(
      {
        rootRadius: 0.2,
        tipRadius: 0.05,
        rootColor: "#ff0000",
        tipColor: "#00ff00",
        segments: 8,
        sides: 6,
      },
      createPhongCastMaterial,
    );
    tentacle.bend((t, out) => {
      out.set(t, Math.sin(t * Math.PI) * 0.4, Math.cos(t * Math.PI) * 0.2);
    });
    const refTentacle = tentacle.mesh.geometry.clone();
    refTentacle.computeVertexNormals();
    const tFast = tentacle.mesh.geometry.getAttribute(
      "normal",
    ) as BufferAttribute;
    const tRef = refTentacle.getAttribute("normal") as BufferAttribute;
    for (let i = 0; i < tFast.array.length; i += 1) {
      expect(tFast.array[i]).toBeCloseTo(tRef.array[i] ?? 0, 5);
    }

    const nonIndexed = new BoxGeometry(1, 1, 1).toNonIndexed();
    nonIndexed.deleteAttribute("normal");
    computeVertexNormalsFast(nonIndexed);
    expect(nonIndexed.getAttribute("normal")).toBeDefined();

    sphere.dispose();
    refSphere.dispose();
    tentacle.mesh.geometry.dispose();
    refTentacle.dispose();
    nonIndexed.dispose();
  });

  it("updates soft-body boundingSphere in place across large deformations", () => {
    const body = createSoftBody(16, 12);
    body.reshape((x, y, z, out) => {
      out.set(x, y, z);
    });
    const firstSphere = body.geometry.boundingSphere;
    expect(firstSphere).not.toBeNull();
    expect(firstSphere?.center.x).toBeCloseTo(0, 5);
    expect(firstSphere?.center.y).toBeCloseTo(0, 5);
    expect(firstSphere?.center.z).toBeCloseTo(0, 5);
    expect(firstSphere?.radius).toBeCloseTo(1, 5);

    body.reshape((x, y, z, out) => {
      out.set(x * 3 + 5, y * 2 - 2, z * 4 + 4);
    });
    const updatedSphere = body.geometry.boundingSphere;
    expect(updatedSphere).toBe(firstSphere);

    const refGeo = new BufferGeometry();
    refGeo.setAttribute("position", body.geometry.getAttribute("position"));
    refGeo.computeBoundingSphere();
    const refSphere = refGeo.boundingSphere;
    expect(refSphere).not.toBeNull();
    expect(updatedSphere?.center.x).toBeCloseTo(
      refSphere?.center.x ?? Number.NaN,
      5,
    );
    expect(updatedSphere?.center.y).toBeCloseTo(
      refSphere?.center.y ?? Number.NaN,
      5,
    );
    expect(updatedSphere?.center.z).toBeCloseTo(
      refSphere?.center.z ?? Number.NaN,
      5,
    );
    expect(updatedSphere?.radius).toBeCloseTo(
      refSphere?.radius ?? Number.NaN,
      5,
    );

    body.geometry.dispose();
    refGeo.dispose();
  });
});
