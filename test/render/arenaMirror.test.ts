import { Color } from "three";
import { describe, expect, it } from "vitest";
import {
  ArenaMirror,
  MIRROR_COLS,
  MIRROR_GLANCING,
  MIRROR_ROWS,
  planMirroredBodies,
  type MirroredBody,
} from "../../src/render/modern/arenaMirror.js";
import {
  BUBBLE_PEARLS,
  DYNAMITE_HULLS,
  MODERN_ENTITY_COLORS,
  MODERN_THEME_PALETTES,
  luminance,
} from "../../src/render/modern/palette3d.js";
import type {
  PlannedBoss3d,
  PlannedBubble3d,
  PlannedDrifter3d,
  PlannedEnemy3d,
  PlannedInkTrap3d,
  PlannedPip3d,
  PlannedTentacle3d,
} from "../../src/render/modern/vfxPlanner3d.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../src/sim/index.js";

const BODY: MirroredBody = { x: 0, z: 0, color: "#ffffff", radius: 0.4 };

function redAt(mirror: ArenaMirror, x: number, z: number): number {
  const col = Math.floor((x / ARENA_WIDTH + 0.5) * MIRROR_COLS);
  const row = Math.floor((z / ARENA_HEIGHT + 0.5) * MIRROR_ROWS);
  return mirror.texels[(row * MIRROR_COLS + col) * 4] ?? NaN;
}

type MirrorPlan = Parameters<typeof planMirroredBodies>[0];

function planOf(parts: Partial<MirrorPlan>): MirrorPlan {
  const pip = { x: 5, z: 5, alpha: 1, scale: 1 } as PlannedPip3d;
  return {
    bubbles: [],
    enemies: [],
    inkTraps: [],
    drifters: [],
    boss: null,
    tentacles: [],
    pip,
    ...parts,
  };
}

describe("ArenaMirror", () => {
  it("paints a body with a soft rim where it stands", () => {
    const mirror = new ArenaMirror();
    expect(mirror.paint([BODY])).toBe(true);
    expect(redAt(mirror, 0.05, 0.05)).toBe(255);
    const rim = redAt(mirror, 0.44, 0.05);
    expect(rim).toBeGreaterThan(0);
    expect(rim).toBeLessThan(255);
    expect(redAt(mirror, 0.7, 0.05)).toBe(0);
  });

  it("does not add up bodies in one place, and stays inside the picture", () => {
    const mirror = new ArenaMirror();
    mirror.paint([BODY, { ...BODY, color: "#808080" }]);
    expect(redAt(mirror, 0.05, 0.05)).toBe(255);
    mirror.paint([{ ...BODY, x: ARENA_WIDTH / 2, z: ARENA_HEIGHT / 2 }]);
    expect(redAt(mirror, 0.05, 0.05)).toBe(0);
    expect(redAt(mirror, ARENA_WIDTH / 2 - 0.2, ARENA_HEIGHT / 2 - 0.2)).toBe(
      255,
    );
    // Black at the rim, which is what the floor sees past it.
    expect(redAt(mirror, ARENA_WIDTH / 2 - 0.05, ARENA_HEIGHT / 2 - 0.2)).toBe(
      0,
    );
    expect(redAt(mirror, 0.2 - ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 0.2)).toBe(
      0,
    );
  });

  it("paints again only when something moved, or for new materials", () => {
    const mirror = new ArenaMirror();
    mirror.paint([BODY]);
    expect(mirror.paint([{ ...BODY }])).toBe(false);
    expect(mirror.paint([{ ...BODY, x: 0.1 }])).toBe(true);
    expect(mirror.paint([])).toBe(true);
    mirror.forget();
    expect(mirror.paint([])).toBe(true);
  });
});

describe("planMirroredBodies", () => {
  it("shows every Bubble in its own colour", () => {
    const bubble = (
      modelId: PlannedBubble3d["modelId"],
      remainingBounces: number,
    ): PlannedBubble3d =>
      ({ modelId, remainingBounces, x: 0, z: 0, scale: 1 }) as PlannedBubble3d;
    const bubbles = [
      bubble("bubble_clear", 0),
      bubble("bubble_bounce_3", 3),
      bubble("bubble_bounce_3", 1),
      bubble("dynamite_std", 0),
      bubble("dynamite_super", 0),
      bubble("jewel", 0),
    ];
    expect(planMirroredBodies(planOf({ bubbles })).map((b) => b.color)).toEqual(
      [
        BUBBLE_PEARLS[0].core,
        BUBBLE_PEARLS[3].core,
        BUBBLE_PEARLS[1].core,
        DYNAMITE_HULLS.dynamite_std,
        DYNAMITE_HULLS.dynamite_super,
        MODERN_ENTITY_COLORS.jewel,
        // Pip.
        MODERN_ENTITY_COLORS.crabBody,
      ],
    );
  });

  it("shows Enemies by size, but not once they fly off", () => {
    const enemy = (lifecycle: string, scale: number): PlannedEnemy3d =>
      ({ archetype: "crab", lifecycle, scale, x: 0, z: 0 }) as PlannedEnemy3d;
    const bodies = planMirroredBodies(
      planOf({
        enemies: [
          enemy("active", 1),
          enemy("incubating", 0.3),
          enemy("eliminated", 1),
        ],
      }),
    );
    // And Pip.
    expect(bodies).toHaveLength(3);
    expect(bodies[1]?.radius).toBeLessThan((bodies[0]?.radius ?? 0) / 2);
  });

  it("shows everything else that stands in the Arena", () => {
    const at = { x: 0, z: 0 };
    const parts = {
      drifters: [{ modelId: "drifter_pearl", ...at } as PlannedDrifter3d],
      boss: { ...at, presence: 1 } as PlannedBoss3d,
      inkTraps: [at as PlannedInkTrap3d],
      tentacles: [at as PlannedTentacle3d],
    };
    expect(planMirroredBodies(planOf(parts))).toHaveLength(5);
  });

  it("fades and shrinks with Pip", () => {
    const peak = (alpha: number, scale: number): readonly number[] => {
      const pip = { x: 0, z: 0, alpha, scale } as PlannedPip3d;
      const bodies = planMirroredBodies(planOf({ pip }));
      const mirror = new ArenaMirror();
      mirror.paint(bodies);
      return [redAt(mirror, 0.05, 0.05), bodies[0]?.radius ?? NaN];
    };
    const [solid = NaN, full = NaN] = peak(1, 1);
    const [faint = NaN, same] = peak(0.5, 1);
    expect(faint).toBeCloseTo(solid / 2, -1);
    expect(same).toBe(full);
    expect(peak(1, 0.25)[1]).toBeCloseTo(full / 4);
  });

  it.each(Object.values(MODERN_THEME_PALETTES))(
    "keeps clear Bubbles 3:1 brighter than any reflection in $theme",
    ({ floorPrimary, floorAlt }) => {
      const brightness = (hex: string): number => {
        const { r, g, b } = new Color(hex);
        return luminance(r, g, b);
      };
      const pearl = brightness(BUBBLE_PEARLS[0].core);
      const floor = Math.max(brightness(floorPrimary), brightness(floorAlt));
      for (const color of [
        ...Object.values(BUBBLE_PEARLS).map(({ core }) => core),
        ...Object.values(DYNAMITE_HULLS),
        MODERN_ENTITY_COLORS.jewel,
        MODERN_ENTITY_COLORS.pearlGold,
        MODERN_ENTITY_COLORS.freezeCyan,
        MODERN_ENTITY_COLORS.invisViolet,
        MODERN_ENTITY_COLORS.jellyBody,
      ]) {
        const lit = floor + brightness(color) * MIRROR_GLANCING;
        expect((pearl + 0.05) / (lit + 0.05), color).toBeGreaterThanOrEqual(3);
      }
    },
  );
});
