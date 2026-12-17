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
  createMantaSilhouetteGeometry,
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
  SANCTUARY_BRAZIER_COORDS,
  computeFlagstoneVariation,
  planBrazierCelebrationBubbles,
  planCathedralEnvironment,
  planDistantWildlife,
  planPlanktonMotes,
  planSanctuaryBraziers,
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
    const scared = planDistantWildlife(2.0, 2.5, false);
    const frozen = planDistantWildlife(5.0, 2.5, true);

    expect(calm0.mantas).toHaveLength(3);
    expect(calm0.reefFish).toHaveLength(24);
    expect(frozen).toEqual(calm0);

    const m2 = calm2.mantas[0];
    const ms = scared.mantas[0];
    if (m2 === undefined || ms === undefined) {
      throw new Error("Expected manta");
    }
    const calmRad = Math.hypot(m2.x, m2.z);
    const scaredRad = Math.hypot(ms.x, ms.z);
    expect(scaredRad).toBeGreaterThan(calmRad);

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
      createMantaSilhouetteGeometry(),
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
});
