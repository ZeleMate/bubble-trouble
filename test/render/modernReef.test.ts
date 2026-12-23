import type { BufferGeometry } from "three";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  CAUSTIC_PEAK,
  createCausticTexture,
  traceCaustics,
} from "../../src/render/modern/causticTexture.js";
import {
  MeshSketch,
  fractalNoise3,
  mixShade,
  smoothRamp,
} from "../../src/render/modern/meshSketch.js";
import {
  REEF_PROP_KINDS,
  createReefPropGeometry,
} from "../../src/render/modern/reefGeometry.js";
import {
  REEF_PROP_HEIGHTS,
  planReef,
} from "../../src/render/modern/reefPlanner.js";
import {
  ALL_RUIN_ARCHITECTURES,
  createArchesGeometry,
  createColumnBaseGeometry,
  createColumnCapitalGeometry,
  createColumnShaftGeometry,
  createColumnStumpGeometry,
  createFloorSlabGeometry,
  createInnerWallGeometry,
  createKerbGeometry,
  createShrineLampGeometries,
  createTerraceGeometry,
  getRuinArchitecture,
} from "../../src/render/modern/ruinGeometry.js";
import {
  TERRACE_HALF_X,
  createSeabedGeometry,
  distanceFromTerrace,
  seabedHeight,
} from "../../src/render/modern/seabedTerrain.js";
import { ALL_LEVEL_THEMES } from "../../src/render/retro/seabedBackgrounds.js";

function triangles(geometry: BufferGeometry): number {
  return (
    (geometry.getIndex()?.count ?? geometry.getAttribute("position").count) / 3
  );
}

function bounds(geometry: BufferGeometry): {
  readonly min: Vector3;
  readonly max: Vector3;
} {
  geometry.computeBoundingBox();
  const { boundingBox } = geometry;
  if (boundingBox === null) throw new Error("Expected bounds");
  return boundingBox;
}

/** Finite numbers everywhere, and normals of length one. */
function expectSound(geometry: BufferGeometry, name: string): void {
  for (const key of ["position", "normal", "color", "uv"]) {
    const values = Array.from(geometry.getAttribute(key).array);
    expect(values.every(Number.isFinite), `${name} ${key}`).toBe(true);
  }
  const normal = geometry.getAttribute("normal");
  const point = new Vector3();
  let flat = 0;
  for (let i = 0; i < normal.count; i += 1) {
    if (Math.abs(point.fromBufferAttribute(normal, i).length() - 1) > 0.01) {
      flat += 1;
    }
  }
  expect(flat / normal.count, `${name} normals`).toBeLessThan(0.02);
}

describe("reef props", () => {
  it.each(REEF_PROP_KINDS)(
    "sculpts %s to its planned height, and lighter for the distance",
    (kind) => {
      const full = createReefPropGeometry(kind, "full");
      const light = createReefPropGeometry(kind, "light");
      expectSound(full, kind);
      expectSound(light, kind);
      expect(triangles(light)).toBeLessThan(triangles(full));
      expect(triangles(full)).toBeLessThan(4000);
      const { min, max } = bounds(full);
      // The planner clears sight lines with this height.
      expect(max.y).toBeLessThanOrEqual(REEF_PROP_HEIGHTS[kind] * 1.02);
      expect(max.y).toBeGreaterThan(REEF_PROP_HEIGHTS[kind] * 0.6);
      expect(min.y).toBeLessThan(0.05);
      full.dispose();
      light.dispose();
    },
  );
});

describe("giant clam", () => {
  it("shows the outside of both shells and keeps the mantle inside", () => {
    const geometry = createReefPropGeometry("clam", "light");
    const position = geometry.getAttribute("position");
    const index = geometry.getIndex();
    // Two shells of an outer sheet and a mantle, 18 by 4 quads each.
    const perSheet = 18 * 4 * 2;
    const facesUp = [0, 1, 2, 3].map((sheet) => {
      let area = 0;
      for (let t = sheet * perSheet; t < (sheet + 1) * perSheet; t += 1) {
        const [a, b, c] = [0, 1, 2].map((corner) =>
          new Vector3().fromBufferAttribute(
            position,
            index?.getX(t * 3 + corner) ?? t * 3 + corner,
          ),
        );
        if (a === undefined || b === undefined || c === undefined) continue;
        area += b.sub(a).cross(c.sub(a)).y;
      }
      return area > 0;
    });
    expect(facesUp).toEqual([true, false, false, true]);
  });
});

describe("reef planner", () => {
  it.each(ALL_LEVEL_THEMES)("plants a rich reef around %s", (theme) => {
    const reef = planReef(theme);
    expect(planReef(theme)).toEqual(reef);
    const all = REEF_PROP_KINDS.flatMap((kind) => reef[kind]);
    expect(all.length).toBeGreaterThan(250);
    expect(all.length).toBeLessThan(1400);
    const quadrants = new Set(
      all.map(({ x, z }) => `${String(x > 0)}${String(z > 0)}`),
    );
    expect(quadrants.size).toBe(4);
    expect(new Set(all.map((prop) => prop.tint)).size).toBeGreaterThan(5);
    for (const { x, z, scale } of all) {
      // Nothing grows where Pip swims.
      expect(Math.abs(x) > 8 || Math.abs(z) > 5.5).toBe(true);
      expect(scale).toBeGreaterThan(0);
    }
  });

  it("gives every biome its own growth", () => {
    expect(planReef("act3_kelp").kelp.length).toBeGreaterThan(
      planReef("act1_shallows").kelp.length,
    );
    expect(planReef("showcase_volcanic").kelp).toHaveLength(0);
  });

  it("replaces starfish with clean-room nautilus shells on non-volcanic sand", () => {
    expect(REEF_PROP_KINDS as readonly string[]).not.toContain("starfish");
    expect(REEF_PROP_KINDS).toContain("nautilus");
    expect(planReef("act1_shallows").nautilus.length).toBeGreaterThan(0);
    expect(planReef("showcase_volcanic").nautilus).toHaveLength(0);
  });
});

describe("seabed", () => {
  it("meets the terrace, drops for the reef and climbs to hills", () => {
    expect(distanceFromTerrace(0, 0)).toBe(0);
    expect(distanceFromTerrace(TERRACE_HALF_X + 3, 0)).toBeCloseTo(3);
    expect(seabedHeight(TERRACE_HALF_X, 0)).toBeCloseTo(-0.62, 1);
    expect(seabedHeight(TERRACE_HALF_X + 7, 0)).toBeLessThan(-0.7);
    const far = [0, 1, 2, 3, 4, 5].map((i) =>
      seabedHeight(Math.cos(i) * 55, Math.sin(i) * 55),
    );
    expect(Math.min(...far)).toBeGreaterThan(1);
  });

  it("has no steps between neighbouring points", () => {
    for (let x = -40; x < 40; x += 0.5) {
      const step = seabedHeight(x + 0.5, 14) - seabedHeight(x, 14);
      expect(Math.abs(step)).toBeLessThan(0.45);
    }
  });

  it("faces up", () => {
    const geometry = createSeabedGeometry(24);
    expectSound(geometry, "seabed");
    const normal = geometry.getAttribute("normal");
    for (let i = 0; i < normal.count; i += 1) {
      expect(normal.getY(i)).toBeGreaterThan(0.3);
    }
    geometry.dispose();
  });
});

describe("ruins", () => {
  it("builds the Arena out of sound stone", () => {
    const lamp = createShrineLampGeometries();
    for (const [name, geometry] of Object.entries({
      floor: createFloorSlabGeometry(),
      kerb: createKerbGeometry(),
      wall: createInnerWallGeometry(),
      terrace: createTerraceGeometry(),
      ...lamp,
    })) {
      expect(triangles(geometry), name).toBeGreaterThan(20);
      geometry.computeBoundingSphere();
      expect(Number.isFinite(geometry.boundingSphere?.radius), name).toBe(true);
      geometry.dispose();
    }
    // Pip and the Bubbles stand on y = 0.
    expect(bounds(createFloorSlabGeometry()).max.y).toBeCloseTo(0, 2);
  });

  it("maps every biome theme to one of the five ruin architectures", () => {
    expect(ALL_RUIN_ARCHITECTURES).toEqual([
      "temple",
      "basalt",
      "shipwreck",
      "crystal",
      "obsidian",
    ]);
    expect(ALL_LEVEL_THEMES.map((theme) => getRuinArchitecture(theme))).toEqual(
      ["temple", "basalt", "shipwreck", "crystal", "crystal", "obsidian"],
    );
  });

  it.each(ALL_RUIN_ARCHITECTURES)(
    "builds sound, lighter-distance column parts for %s within bounds and budget",
    (architecture) => {
      const specs = [
        {
          name: "base",
          create: createColumnBaseGeometry,
          checkBounds: (min: Vector3, max: Vector3) => {
            expect(min.y).toBeLessThanOrEqual(0.01);
            expect(max.y).toBeGreaterThanOrEqual(1.02);
            expect(max.y).toBeLessThanOrEqual(1.15);
          },
        },
        {
          name: "shaft",
          create: createColumnShaftGeometry,
          checkBounds: (min: Vector3, max: Vector3) => {
            expect(min.y).toBeCloseTo(0, 2);
            expect(max.y).toBeCloseTo(1, 2);
          },
        },
        {
          name: "capital",
          create: createColumnCapitalGeometry,
          checkBounds: (min: Vector3, max: Vector3) => {
            expect(min.y).toBeLessThanOrEqual(-0.05);
            expect(max.y).toBeLessThanOrEqual(1.48);
          },
        },
        {
          name: "stump",
          create: createColumnStumpGeometry,
          checkBounds: (min: Vector3, max: Vector3) => {
            expect(min.y).toBeLessThanOrEqual(-0.4);
            expect(max.y).toBeLessThanOrEqual(0.85);
          },
        },
      ] as const;

      for (const { name, create, checkBounds } of specs) {
        const full = create("full", architecture);
        const light = create("light", architecture);
        expectSound(full, `${architecture}.${name}.full`);
        expectSound(light, `${architecture}.${name}.light`);
        expect(
          triangles(full),
          `${architecture}.${name}.full tris`,
        ).toBeLessThanOrEqual(2200);
        expect(triangles(light), `${architecture}.${name} lod`).toBeLessThan(
          triangles(full),
        );
        const { min, max } = bounds(full);
        checkBounds(min, max);
        if (architecture === "crystal" || architecture === "obsidian") {
          const uv = full.getAttribute("uv");
          let maxGlow = 0;
          for (let i = 0; i < uv.count; i += 1) {
            maxGlow = Math.max(maxGlow, uv.getX(i));
          }
          expect(maxGlow, `${architecture}.${name} glow`).toBeGreaterThan(0.3);
        }
        full.dispose();
        light.dispose();
      }
    },
  );

  describe.each(["full", "light"] as const)("in %s detail", (detail) => {
    const vertices = (geometry: BufferGeometry) => {
      const position = geometry.getAttribute("position");
      const color = geometry.getAttribute("color");
      const uv = geometry.getAttribute("uv");
      return Array.from({ length: position.count }, (_, i) => ({
        x: position.getX(i),
        y: position.getY(i),
        z: position.getZ(i),
        red: color.getX(i),
        blue: color.getZ(i),
        glow: uv.getX(i),
      }));
    };

    it("keeps all five lava veins in the foot of an obsidian column", () => {
      const lava = vertices(createColumnBaseGeometry(detail, "obsidian"))
        .filter((v) => v.glow > 1 && Math.hypot(v.x, v.z) > 0.1)
        .map((v) => Math.round((Math.atan2(v.z, v.x) / Math.PI) * 180));
      expect(new Set(lava.map((a) => (a === -180 ? 180 : a))).size).toBe(5);
    });

    it("breaks no lava vein along an obsidian shaft", () => {
      const rows = new Map<number, number>();
      for (const v of vertices(createColumnShaftGeometry(detail, "obsidian"))) {
        rows.set(v.y, (rows.get(v.y) ?? 0) + (v.glow > 1 ? 1 : 0));
      }
      expect(Math.min(...rows.values())).toBeGreaterThanOrEqual(5);
    });

    it("keeps the iron band of a broken mast", () => {
      const iron = vertices(createColumnStumpGeometry(detail, "shipwreck"));
      expect(iron.some((v) => v.blue > v.red)).toBe(true);
    });

    it("cleaves broken crystal without a spike in the middle", () => {
      const middle = vertices(createColumnStumpGeometry(detail, "crystal"))
        .filter((v) => Math.hypot(v.x, v.z) < 0.05)
        .map((v) => v.y);
      expect(Math.max(...middle) - Math.min(...middle)).toBeLessThan(0.05);
    });

    it("leans crystal shards outwards on every side", () => {
      const tips = vertices(createColumnBaseGeometry(detail, "crystal")).filter(
        (v) => v.y > 0.4 && v.y < 1 && Math.hypot(v.x, v.z) > 1.02,
      );
      expect(tips.some((v) => v.z > 0.8)).toBe(true);
      expect(tips.some((v) => v.z < -0.8)).toBe(true);
    });

    it("darkens the faces of crystal against its edges", () => {
      const foot = vertices(createColumnBaseGeometry(detail, "crystal"))
        .filter((v) => v.y < -0.15 && Math.hypot(v.x, v.z) > 0.5)
        .map((v) => v.glow);
      expect(Math.max(...foot) - Math.min(...foot)).toBeGreaterThan(0.2);
    });
  });

  it("gives every ruin architecture a distinct shaft silhouette", () => {
    const signatures = ALL_RUIN_ARCHITECTURES.map((architecture) => {
      const shaft = createColumnShaftGeometry("full", architecture);
      const { min, max } = bounds(shaft);
      const sig = `${String(triangles(shaft))}:${min.x.toFixed(3)}:${max.x.toFixed(3)}:${max.z.toFixed(3)}`;
      shaft.dispose();
      return sig;
    });
    expect(new Set(signatures).size).toBe(ALL_RUIN_ARCHITECTURES.length);
  });

  it.each(ALL_RUIN_ARCHITECTURES)(
    "spans sound arches from springing line to crown for %s",
    (architecture) => {
      const empty = createArchesGeometry([], "#c8c0b0", architecture);
      expect(triangles(empty)).toBe(0);
      empty.dispose();

      const arch = { x: 0, y: 6, z: 0, yaw: 0, span: 5, height: 2 };
      const geometry = createArchesGeometry([arch], "#c8c0b0", architecture);
      expectSound(geometry, `${architecture}.arch`);
      const { min, max } = bounds(geometry);
      expect(max.x - min.x).toBeGreaterThan(4.9);
      expect(max.x - min.x).toBeLessThan(7.2);
      expect(max.y).toBeGreaterThan(7.9);
      expect(min.y).toBeGreaterThan(5);
      if (architecture === "crystal" || architecture === "obsidian") {
        const uv = geometry.getAttribute("uv");
        let maxGlow = 0;
        for (let i = 0; i < uv.count; i += 1) {
          maxGlow = Math.max(maxGlow, uv.getX(i));
        }
        expect(maxGlow, `${architecture}.arch glow`).toBeGreaterThan(0.3);
      }
      geometry.dispose();
    },
  );
});

describe("caustics", () => {
  it("focuses light without making or losing any", () => {
    const size = 48;
    const light = traceCaustics(size, 160);
    const mean = light.reduce((sum, value) => sum + value, 0) / light.length;
    expect(mean).toBeCloseTo(1, 1);
    expect(Math.max(...light)).toBeGreaterThan(1.8);
    expect(Math.min(...light)).toBeLessThan(0.7);
    expect(CAUSTIC_PEAK).toBeGreaterThan(1);
  });

  it("repeats without a seam", () => {
    const size = 48;
    const light = traceCaustics(size, 160);
    const jump = (a: number, b: number): number => {
      let total = 0;
      for (let row = 0; row < size; row += 1) {
        total += Math.abs(
          (light[(row * size + a) * 3] ?? 0) -
            (light[(row * size + b) * 3] ?? 0),
        );
      }
      return total / size;
    };
    const inside = Array.from({ length: size - 1 }, (_, column) =>
      jump(column, column + 1),
    );
    expect(jump(size - 1, 0)).toBeLessThan(Math.max(...inside) * 1.2);
    const texture = createCausticTexture();
    expect(texture.generateMipmaps).toBe(true);
    texture.dispose();
  });
});

describe("mesh sketch", () => {
  it("closes tubes with a rounded tip and ignores paths that are too short", () => {
    const sketch = new MeshSketch();
    const trait = () => ({ shade: [1, 1, 1] as const });
    sketch.tube([new Vector3()], 6, () => 0.1, trait);
    expect(sketch.vertexCount).toBe(0);
    sketch.tube(
      [new Vector3(), new Vector3(0, 1, 0), new Vector3(0, 2, 0)],
      6,
      () => 0.1,
      trait,
    );
    const geometry = sketch.build();
    expect(bounds(geometry).max.y).toBeCloseTo(2.08);
    expectSound(geometry, "tube");
    geometry.dispose();
  });

  it("rounds a block without growing it, and moves only what comes after a mark", () => {
    const sketch = new MeshSketch();
    const shade = () => [1, 1, 1] as const;
    sketch.block([1, 1, 1], [0, 0, 0], 0.1, shade);
    const mark = sketch.vertexCount;
    sketch.block([1, 1, 1], [0, 0, 0], 0.1, shade);
    sketch.place(mark, (point) => point.setX(point.x + 5));
    const geometry = sketch.build();
    const { min, max } = bounds(geometry);
    expect(min.x).toBeCloseTo(-0.5);
    expect(max.x).toBeCloseTo(5.5);
    expect(max.y).toBeCloseTo(0.5);
    geometry.dispose();
  });

  it("writes optional glow values to uv.x on blocks", () => {
    const sketch = new MeshSketch();
    const shade = () => [1, 1, 1] as const;
    sketch.block([1, 1, 1], [0, 0, 0], 0.1, shade, 0, 0, 0.75);
    const geometry = sketch.build();
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i += 1) {
      expect(uv.getX(i)).toBeCloseTo(0.75);
    }
    geometry.dispose();
  });

  it("offers smooth helpers", () => {
    expect(smoothRamp(0, 1, -1)).toBe(0);
    expect(smoothRamp(0, 1, 0.5)).toBe(0.5);
    expect(smoothRamp(0, 1, 2)).toBe(1);
    expect(mixShade([0, 0, 0], [1, 2, 4], 0.5)).toEqual([0.5, 1, 2]);
    for (let i = 0; i < 50; i += 1) {
      const value = fractalNoise3(i * 0.37, i * 0.11, 2, 4);
      expect(Math.abs(value)).toBeLessThanOrEqual(1);
    }
  });
});
