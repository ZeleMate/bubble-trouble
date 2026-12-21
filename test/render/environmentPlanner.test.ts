import {
  BoxGeometry,
  BufferAttribute,
  CatmullRomCurve3,
  Vector3,
  type BufferGeometry,
} from "three";
import { describe, expect, it } from "vitest";
import {
  createAbyssalSeabedBowlGeometry,
  createAnemoneRosetteGeometry,
  createBishopLoftGeometry,
  createBrokenArchGeometry,
  createFlutedColumnGeometry,
  createKelpRibbonGeometry,
  createMantaGeometry,
  createPearlClamGeometry,
  createReefFishGeometry,
  createSanctuaryBrazierGeometries,
  createStaghornCoralGeometry,
  createStrataLedgeGeometry,
  createTableCoralGeometry,
  createTemplePlinthGeometry,
  normalizeAndMergeGeometries,
} from "../../src/render/modern/environmentGeometry.js";
import {
  computeCameraPose,
  createInitialCameraState,
  isWithinThirdPersonReach,
  projectWorldPointToNdc,
  type CameraPose,
} from "../../src/render/modern/cameraPlanner.js";
import {
  SANCTUARY_BRAZIER_COORDS,
  aimGodRay,
  computeFlagstoneVariation,
  planBrazierCelebrationBubbles,
  planCathedralEnvironment,
  planDistantWildlife,
  planPlanktonMotes,
  planSanctuaryBraziers,
  startleWildlife,
} from "../../src/render/modern/environmentPlanner.js";
import { getModernThemePalette } from "../../src/render/modern/palette3d.js";
import type { LevelTheme } from "../../src/sim/index.js";

const ALL_THEMES: readonly LevelTheme[] = [
  "act1_shallows",
  "act2_coral",
  "act3_kelp",
  "act4_abyss",
  "showcase_biolum",
  "showcase_volcanic",
];

function assertValidGeometry(geo: BufferGeometry): void {
  const pos = geo.attributes.position;
  const normal = geo.attributes.normal;
  const uv = geo.attributes.uv;
  expect(pos).toBeDefined();
  expect(normal).toBeDefined();
  expect(uv).toBeDefined();
  if (pos === undefined || normal === undefined) {
    throw new Error("Expected position and normal attributes");
  }
  expect(pos.count).toBeGreaterThan(0);
  for (let i = 0; i < pos.count; i += 1) {
    expect(Number.isFinite(pos.getX(i))).toBe(true);
    expect(Number.isFinite(pos.getY(i))).toBe(true);
    expect(Number.isFinite(pos.getZ(i))).toBe(true);
    expect(Number.isFinite(normal.getX(i))).toBe(true);
    expect(Number.isFinite(normal.getY(i))).toBe(true);
    expect(Number.isFinite(normal.getZ(i))).toBe(true);
  }
}

describe("360° Cathedral Environment & Reactivity Planner", () => {
  it("computes bounded deterministic flagstone variations", () => {
    const a = computeFlagstoneVariation(-3.5, 2.5);
    const b = computeFlagstoneVariation(-3.5, 2.5);
    expect(a).toEqual(b);

    for (let x = -7.5; x <= 7.5; x += 1) {
      for (let z = -5; z <= 5; z += 1) {
        const v = computeFlagstoneVariation(x, z);
        expect(Math.abs(v.dy)).toBeLessThanOrEqual(0.009);
        expect(Math.abs(v.rx)).toBeLessThanOrEqual(0.012);
        expect(Math.abs(v.rz)).toBeLessThanOrEqual(0.012);
        expect([0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]).toContain(v.yaw);
      }
    }
  });

  it("surrounds all 4 quadrants with colonnades, ledges, seated flora, and biome differentiation", () => {
    for (const theme of ALL_THEMES) {
      const layout = planCathedralEnvironment(theme);
      expect(planCathedralEnvironment(theme)).toBe(layout);
      expect(layout.columns.length).toBeGreaterThanOrEqual(24);
      expect(layout.arches.length).toBeGreaterThanOrEqual(6);
      expect(layout.strataLedges.length).toBeGreaterThanOrEqual(20);
      expect(layout.godRays).toHaveLength(8);

      // All 4 quadrants covered by columns & ledges for 360° Q/E orbiting
      const quadrants = new Set<string>();
      for (const col of layout.columns) {
        quadrants.add(`${col.x >= 0 ? "+" : "-"}${col.z >= 0 ? "+" : "-"}`);
        expect(Math.hypot(col.x / 1.15, col.z)).toBeGreaterThan(10);
      }
      expect(quadrants.size).toBe(4);

      const ledgeTops = new Set(layout.strataLedges.map((l) => l.yTop));
      for (const prop of [
        ...layout.staghornCorals,
        ...layout.tableCorals,
        ...layout.anemones,
        ...layout.pearlClams,
      ]) {
        expect(ledgeTops.has(prop.y)).toBe(true);
        expect(prop.y).toBeLessThan(0);
      }
    }

    const kelpLayout = planCathedralEnvironment("act3_kelp");
    const shallowsLayout = planCathedralEnvironment("act1_shallows");
    const volcanicLayout = planCathedralEnvironment("showcase_volcanic");
    expect(kelpLayout.kelpCurtains.length).toBeGreaterThan(
      shallowsLayout.kelpCurtains.length,
    );
    expect(volcanicLayout.kelpCurtains).toHaveLength(0);
  });

  it("scales sanctuary braziers with multiplier, flares on celebration, and respects suppressMotion", () => {
    expect(SANCTUARY_BRAZIER_COORDS).toHaveLength(4);
    const palette = getModernThemePalette("act1_shallows");

    const mult1 = planSanctuaryBraziers(palette, 1, 0, false, 1.0, false);
    const mult5 = planSanctuaryBraziers(palette, 5, 0, false, 1.0, false);
    const celeb = planSanctuaryBraziers(palette, 2, 2.0, false, 1.0, false);
    const clearCalm = planSanctuaryBraziers(palette, 1, 0, true, 1.0, false);
    const reduced = planSanctuaryBraziers(palette, 3, 2.0, true, 5.0, true);

    expect(mult5[0]?.lightIntensity).toBeGreaterThan(
      mult1[0]?.lightIntensity ?? 0,
    );
    expect(celeb[0]?.flameColor).not.toBe(mult1[0]?.flameColor);
    expect(celeb[0]?.bubbleColumnActive).toBe(true);
    expect(clearCalm[0]?.bubbleColumnActive).toBe(true);
    expect(mult1[0]?.bubbleColumnActive).toBe(false);
    expect(reduced[0]?.bubbleColumnActive).toBe(false);

    const bubblesActive = planBrazierCelebrationBubbles(celeb, 1.2, false);
    expect(bubblesActive.length).toBe(32);
    expect(planBrazierCelebrationBubbles(mult1, 1.2, false)).toHaveLength(0);
    expect(planBrazierCelebrationBubbles(celeb, 1.2, true)).toHaveLength(0);
  });

  it("animates distant wildlife & plankton motes, darts on scareSec, and freezes under suppressMotion", () => {
    const calm0 = planDistantWildlife(0, 0, false);
    const calm2 = planDistantWildlife(2.0, 0, false);
    const scared = planDistantWildlife(2.0, 1.9, false);
    const frozen = planDistantWildlife(5.0, 2.5, true);

    expect(calm0.mantas).toHaveLength(3);
    expect(calm0.reefFish).toHaveLength(24);
    expect(frozen).toEqual(calm0);

    const m2 = calm2.mantas[0];
    const ms = scared.mantas[0];
    if (m2 === undefined || ms === undefined) {
      throw new Error("Expected manta");
    }
    // Startled rays climb, startled schools spread out.
    expect(ms.y).toBeGreaterThan(m2.y);
    const width = (fish: readonly { x: number; z: number }[]): number => {
      const reach = fish.map(({ x, z }) => Math.hypot(x, z));
      return Math.max(...reach) - Math.min(...reach);
    };
    expect(width(scared.reefFish.slice(0, 3))).toBeGreaterThan(
      width(calm2.reefFish.slice(0, 3)),
    );

    const palette = getModernThemePalette("showcase_biolum");
    const motes0 = planPlanktonMotes(palette, 0, false);
    const motes1 = planPlanktonMotes(palette, 3.0, false);
    const motesFrozen = planPlanktonMotes(palette, 3.0, true);
    expect(motes0).toHaveLength(48);
    expect(motesFrozen).toEqual(motes0);
    expect(motes1[0]?.y).not.toBe(motes0[0]?.y);
  });

  it("builds valid sculpted geometries and Bishop-frame lofts without NaN attributes", () => {
    // Vertical curve exercises the |tangent.y| >= 0.9 reference-axis branch
    const verticalCurve = new CatmullRomCurve3([
      new Vector3(0, 0, 0),
      new Vector3(0, 0.5, 0),
      new Vector3(0.05, 1.0, 0),
    ]);
    const loft = createBishopLoftGeometry(
      verticalCurve,
      6,
      5,
      (t) => 0.2 - t * 0.1,
    );
    assertValidGeometry(loft);
    loft.dispose();

    const braziers = createSanctuaryBrazierGeometries();
    const geos = [
      createTemplePlinthGeometry(),
      createAbyssalSeabedBowlGeometry(),
      createFlutedColumnGeometry(),
      createBrokenArchGeometry(),
      braziers.pedestalGeo,
      braziers.bronzeRingGeo,
      braziers.flameGeo,
      createStrataLedgeGeometry(),
      createStaghornCoralGeometry(),
      createTableCoralGeometry(),
      createAnemoneRosetteGeometry(),
      createPearlClamGeometry(),
      createKelpRibbonGeometry(),
      createMantaGeometry(),
      createReefFishGeometry(),
    ];
    for (const geo of geos) {
      assertValidGeometry(geo);
      geo.dispose();
    }

    // Exercise non-indexed fallback branches (missing normal/uv + extra attributes stripped)
    const bareGeo = new BoxGeometry(1, 1, 1).toNonIndexed();
    bareGeo.deleteAttribute("normal");
    bareGeo.deleteAttribute("uv");
    const posAttr = bareGeo.attributes.position;
    if (posAttr !== undefined) {
      bareGeo.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(posAttr.count * 3), 3),
      );
    }
    const mergedBare = normalizeAndMergeGeometries([bareGeo]);
    assertValidGeometry(mergedBare);
    expect(mergedBare.attributes.color).toBeUndefined();
    mergedBare.dispose();
  });

  it("shapes tapered fish with a forked tail and rays with wide flat wings", () => {
    const size = (geo: BufferGeometry): Vector3 => {
      geo.computeBoundingBox();
      return geo.boundingBox?.getSize(new Vector3()) ?? new Vector3();
    };
    /** Height of the body between two points along its length. */
    const heightAt = (geo: BufferGeometry, from: number, to: number) => {
      const pos = geo.getAttribute("position");
      let top = 0;
      for (let i = 0; i < pos.count; i += 1) {
        if (pos.getZ(i) >= from && pos.getZ(i) <= to) {
          top = Math.max(top, Math.abs(pos.getY(i)));
        }
      }
      return top;
    };

    const fish = createReefFishGeometry();
    expect(size(fish).z).toBeGreaterThan(size(fish).y * 2);
    expect(size(fish).y).toBeGreaterThan(size(fish).x * 2);
    expect(heightAt(fish, 0.25, 0.3)).toBeLessThan(0.05);
    expect(heightAt(fish, -0.3, -0.26)).toBeLessThan(0.05);
    expect(heightAt(fish, -0.45, -0.4)).toBeGreaterThan(0.12);
    fish.dispose();

    const manta = createMantaGeometry();
    expect(size(manta).x).toBeGreaterThan(size(manta).y * 5);
    expect(size(manta).x).toBeGreaterThan(3);
    manta.dispose();
  });

  it("swims nose first, outside the reach of the third-person camera", () => {
    for (const time of [0, 7.3, 31]) {
      const now = planDistantWildlife(time, 0, false);
      const next = planDistantWildlife(time + 0.02, 0, false);
      for (const kind of ["mantas", "reefFish"] as const) {
        now[kind].forEach((animal, i) => {
          const after = next[kind][i];
          if (after === undefined) {
            throw new Error("Expected the same animals");
          }
          const dx = after.x - animal.x;
          const dz = after.z - animal.z;
          const forward =
            (Math.sin(animal.yaw) * dx + Math.cos(animal.yaw) * dz) /
            Math.hypot(dx, dz);
          expect(forward).toBeGreaterThan(0.98);
          expect(isWithinThirdPersonReach(animal.x, animal.z, 2)).toBe(false);
        });
      }
    }
  });

  it("startles wildlife without a jump, also when blasts follow each other", () => {
    const step = 1 / 60;
    let scareSec = 0;
    let before = planDistantWildlife(0, scareSec, false);
    let highest = 0;
    for (let frame = 1; frame < 400; frame += 1) {
      scareSec = Math.max(0, scareSec - step);
      if (frame === 10 || frame === 40 || frame === 100 || frame === 190) {
        scareSec = startleWildlife(scareSec);
      }
      const now = planDistantWildlife(frame * step, scareSec, false);
      for (const kind of ["mantas", "reefFish"] as const) {
        now[kind].forEach((animal, i) => {
          const last = before[kind][i];
          if (last === undefined) {
            throw new Error("Expected the same animals");
          }
          const { x, y, z } = animal;
          expect(Math.hypot(x - last.x, y - last.y, z - last.z)).toBeLessThan(
            0.25,
          );
        });
      }
      highest = Math.max(highest, now.mantas[0]?.y ?? 0);
      before = now;
    }
    expect(highest).toBeGreaterThan(6);
  });

  it("turns light shafts to the camera and closes those on the viewer's side", () => {
    const ray = { x: 6, y: 6, z: -10, width: 4, height: 20 };
    const north = { x: 0, z: -1 };
    const seen = aimGodRay(ray, { x: 0, z: 12 }, north);
    // The shaft's face points at the camera, and it leans away from the middle.
    expect(Math.sin(seen.yaw) * -6 + Math.cos(seen.yaw) * 22).toBeCloseTo(
      Math.hypot(6, 22),
    );
    expect(seen.lean).toBeGreaterThan(0);
    expect(seen.opening).toBe(1);
    expect(aimGodRay({ ...ray, x: -6 }, { x: 0, z: 12 }, north).lean).toBe(
      -seen.lean,
    );
    expect(aimGodRay({ ...ray, z: 10 }, { x: 0, z: 12 }, north).opening).toBe(
      0,
    );
  });
});

/** Everything that grows on or stands around the reef, as points up its middle axis. */
function sceneryPoints(
  theme: LevelTheme,
): readonly { readonly plant: boolean; readonly points: Vector3[] }[] {
  const layout = planCathedralEnvironment(theme);
  const axis = (x: number, y: number, z: number, height: number): Vector3[] =>
    [0, 0.25, 0.5, 0.75, 1].map((t) => new Vector3(x, y + height * t, z));
  const reef = (
    items: readonly { x: number; y: number; z: number; scale: number }[],
    height: number,
  ) =>
    items.map(({ x, y, z, scale }) => ({
      plant: true,
      points: axis(x, y, z, height * scale),
    }));
  return [
    ...reef(layout.staghornCorals, 1.45),
    ...reef(layout.tableCorals, 1.05),
    ...reef(layout.anemones, 0.75),
    ...reef(layout.pearlClams, 0.95),
    ...layout.kelpCurtains.map(({ x, y, z, height }) => ({
      plant: true,
      points: axis(x, y, z, height),
    })),
    ...layout.columns.map(({ x, yBase, z, height }) => ({
      plant: false,
      points: axis(x, yBase, z, height),
    })),
  ];
}

describe("Clear framing", () => {
  const RADAR_PX = 156 + 24;
  const VIEWPORTS = [
    { width: 1280, height: 800 },
    { width: 1920, height: 1080 },
    { width: 1100, height: 820 },
  ];
  const PIP_SPOTS = [-7.5, -3.75, 0, 3.75, 7.5].flatMap((x) =>
    [-5, -2.5, 0, 2.5, 5].map((z) => ({ x, y: 0.45, z })),
  );
  const ORBIT_STEPS = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);

  /** What a point in the scenery gets in the way of, if anything. */
  function blocks(
    point: Vector3,
    pose: CameraPose,
    pip: { x: number; y: number; z: number },
    { width, height }: { width: number; height: number },
  ): "lens" | "Pip" | "radar" | null {
    const aspect = width / height;
    const seen = projectWorldPointToNdc(point, pose, aspect);
    if (seen.z <= 0 || Math.abs(seen.x) > 1 || Math.abs(seen.y) > 1) {
      return null;
    }
    if (seen.z < 1.5) {
      return "lens";
    }
    // The walled Arena hides what lies below its floor on the far side.
    if (point.y < 0) {
      const t = pose.position.y / (pose.position.y - point.y);
      const x = pose.position.x + (point.x - pose.position.x) * t;
      const z = pose.position.z + (point.z - pose.position.z) * t;
      if (Math.abs(x) < 9 && Math.abs(z) < 6.5) {
        return null;
      }
    }
    const target = projectWorldPointToNdc(pip, pose, aspect);
    const pipRadius =
      0.7 / (target.z * Math.tan((pose.fovDeg * Math.PI) / 360));
    if (
      seen.z < target.z &&
      Math.hypot((seen.x - target.x) * aspect, seen.y - target.y) < pipRadius
    ) {
      return "Pip";
    }
    return seen.x > 1 - (2 * RADAR_PX) / width &&
      seen.y < -1 + (2 * RADAR_PX) / height
      ? "radar"
      : null;
  }

  it.each(ALL_THEMES)(
    "keeps the lens, Pip and the Reef Radar clear at every orbit angle in %s",
    (theme) => {
      const scenery = sceneryPoints(theme);
      const found = new Set<string>();
      const look = (
        mode: "third_person" | "diorama",
        pip: { x: number; y: number; z: number },
        yaw: number,
      ): void => {
        for (const viewport of VIEWPORTS) {
          const pose = computeCameraPose(
            {
              ...createInitialCameraState(mode, true),
              followPos: pip,
              lookAhead: { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) },
              orbitYawRad: yaw,
            },
            viewport.width / viewport.height,
            true,
          );
          for (const { plant, points } of scenery) {
            for (const point of points) {
              const blocked = blocks(point, pose, pip, viewport);
              // The radar has its own dark disc. Stone, and in the low view reef no
              // higher than the floor, may show behind it. Taller plants may not.
              const fineBehindRadar =
                !plant || (mode === "third_person" && point.y <= 0.21);
              if (
                blocked !== null &&
                (blocked !== "radar" || !fineBehindRadar)
              ) {
                found.add(`${mode}: ${blocked}`);
              }
            }
          }
        }
      };
      for (const pip of PIP_SPOTS) {
        look("diorama", pip, 0);
        for (const yaw of ORBIT_STEPS) {
          look("third_person", pip, yaw);
        }
      }
      expect([...found]).toEqual([]);
    },
  );

  it("keeps columns out of the raised view of the Arena", () => {
    for (const theme of ALL_THEMES) {
      for (const { width, height } of VIEWPORTS) {
        const pose = computeCameraPose(
          createInitialCameraState("diorama", true),
          width / height,
          true,
        );
        for (const column of planCathedralEnvironment(theme).columns) {
          const top = {
            x: column.x,
            y: column.yBase + column.height,
            z: column.z,
          };
          // Where the line from the camera through the top of the column meets the floor.
          const t = pose.position.y / (pose.position.y - top.y);
          const x = pose.position.x + (top.x - pose.position.x) * t;
          const z = pose.position.z + (top.z - pose.position.z) * t;
          const inFront =
            column.z > 6.5 && top.y < pose.position.y && top.y > 0;
          expect(inFront && Math.abs(x) < 9 && z < 6.5).toBe(false);
        }
      }
    }
  });
});
