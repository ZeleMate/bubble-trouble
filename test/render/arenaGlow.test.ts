import { Color } from "three";
import { describe, expect, it } from "vitest";
import {
  ArenaGlow,
  BOUNCE_ALBEDO,
  GLOW_COLS,
  GLOW_ROWS,
  STONE_YIELD,
  planGlowSources,
  type GlowSource,
} from "../../src/render/modern/arenaGlow.js";
import {
  BUBBLE_PEARLS,
  MODERN_ENTITY_COLORS,
  MODERN_THEME_PALETTES,
  luminance,
} from "../../src/render/modern/palette3d.js";
import type {
  PlannedBoss3d,
  PlannedBubble3d,
  PlannedDrifter3d,
  PlannedEnemy3d,
} from "../../src/render/modern/vfxPlanner3d.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../src/sim/index.js";

const LAMP: GlowSource = {
  x: 0,
  z: 0,
  color: "#ffffff",
  strength: 1,
  reach: 2,
};

/** Red, green and blue of the light at a place. */
function lightAt(
  glow: ArenaGlow,
  x: number,
  z: number,
): readonly [number, number, number] {
  const col = Math.floor((x / ARENA_WIDTH + 0.5) * GLOW_COLS);
  const row = Math.floor((z / ARENA_HEIGHT + 0.5) * GLOW_ROWS);
  const i = (row * GLOW_COLS + col) * 4;
  const read = (channel: number): number => glow.texels[i + channel] ?? NaN;
  return [read(0), read(1), read(2)];
}

type GlowPlan = Parameters<typeof planGlowSources>[0];

function planOf(parts: Partial<GlowPlan>): GlowPlan {
  return {
    bubbles: [],
    enemies: [],
    drifters: [],
    boss: null,
    explosions: [],
    ...parts,
  };
}

function bubble(
  modelId: PlannedBubble3d["modelId"],
  fuseUrgency?: number,
  remainingBounces = 0,
): PlannedBubble3d {
  return {
    modelId,
    x: 1,
    z: 2,
    fuseLit: fuseUrgency !== undefined,
    fuseUrgency: fuseUrgency ?? 0,
    remainingBounces,
  } as PlannedBubble3d;
}

describe("ArenaGlow", () => {
  it("fades to nothing at the reach of a light", () => {
    const glow = new ArenaGlow();
    glow.paint([LAMP]);
    const [middle] = lightAt(glow, 0.1, 0.1);
    const [near] = lightAt(glow, 1.1, 0.1);
    expect(middle).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(0);
    expect(lightAt(glow, 2.4, 0.1)).toEqual([0, 0, 0]);
    expect(lightAt(glow, 0.1, -2.4)).toEqual([0, 0, 0]);
  });

  it("keeps the colour of a light and mixes the colours of two", () => {
    const glow = new ArenaGlow();
    const red = { ...LAMP, color: "#ff0000" };
    const blue = { ...LAMP, x: 1, color: "#0000ff" };
    glow.paint([red]);
    const [r, g, b] = lightAt(glow, 0.1, 0.1);
    expect(r).toBeGreaterThan(50);
    expect([g, b]).toEqual([0, 0]);
    glow.paint([red, blue]);
    expect(lightAt(glow, 0.6, 0.1).every((c, i) => i === 1 || c > 20)).toBe(
      true,
    );
  });

  it("never wraps around, however many lights there are", () => {
    const glow = new ArenaGlow();
    const [one] = (glow.paint([LAMP]), lightAt(glow, 0.1, 0.1));
    const [many] =
      (glow.paint(Array.from({ length: 40 }, () => LAMP)),
      lightAt(glow, 0.1, 0.1));
    expect(many).toBeGreaterThan(one);
    expect(many).toBeLessThanOrEqual(255);
  });

  it("stays inside the picture and forgets the last frame", () => {
    const glow = new ArenaGlow();
    const corner = { ...LAMP, x: ARENA_WIDTH / 2, z: -ARENA_HEIGHT / 2 };
    glow.paint([corner]);
    expect(
      lightAt(glow, ARENA_WIDTH / 2 - 0.1, 0.1 - ARENA_HEIGHT / 2)[0],
    ).toBeGreaterThan(50);
    expect(
      lightAt(glow, 0.1 - ARENA_WIDTH / 2, 0.1 - ARENA_HEIGHT / 2)[0],
    ).toBe(0);
    glow.paint([]);
    expect(Math.max(...glow.texels)).toBe(0);
  });
});

describe("ArenaGlow on what stands in the light", () => {
  it("paints again only when a light changed, or for new materials", () => {
    const glow = new ArenaGlow();
    expect(glow.paint([LAMP])).toBe(true);
    expect(glow.paint([{ ...LAMP }])).toBe(false);
    expect(glow.paint([{ ...LAMP, x: 0.1 }])).toBe(true);
    expect(glow.paint([])).toBe(true);
    glow.forget();
    expect(glow.paint([])).toBe(true);
  });

  it.each(Object.values(MODERN_THEME_PALETTES))(
    "keeps clear Bubbles 3:1 brighter than the lit floor of $theme",
    ({ floorPrimary, floorAlt }) => {
      const glow = new ArenaGlow();
      const brightness = (hex: string): number => {
        const { r, g, b } = new Color(hex);
        return luminance(r, g, b);
      };
      const lights = (["jewel", "dynamite_super"] as const).map((modelId) => [
        bubble(modelId),
      ]);
      const floor = Math.max(brightness(floorPrimary), brightness(floorAlt));
      const lit = [bubble("dynamite_std", 1)];
      const cluster = [0, 1, 2].map((x) => ({ ...bubble("jewel"), x }));
      // As many lights of one colour as it takes to reach the limit.
      const floods = [
        "jewel",
        "jellyBody",
        "pearlGold",
        "freezeCyan",
        "invisViolet",
        "krakenGlow",
        "blastLight",
      ] as const;
      const scenes = [
        ...[...lights, lit, cluster].map((bubbles) =>
          planGlowSources(planOf({ bubbles })),
        ),
        ...floods.map((name) => [
          {
            x: 1,
            z: 2,
            color: MODERN_ENTITY_COLORS[name],
            strength: 50,
            reach: 5,
          },
        ]),
      ];
      for (const sources of scenes) {
        glow.paint(sources);
        // The next tile, where another Bubble can stand.
        const [r, g, b] = lightAt(glow, 1.1, 3.1).map((byte) => byte / 255) as [
          number,
          number,
          number,
        ];
        const stone = floor * (1 - STONE_YIELD * Math.max(r, g, b));
        const light = luminance(r, g, b) * (stone + BOUNCE_ALBEDO);
        const contrast =
          (brightness(BUBBLE_PEARLS[0].core) + 0.05) / (stone + light + 0.05);
        expect(contrast, sources[0]?.color).toBeGreaterThanOrEqual(3);
      }
    },
  );
});

describe("planGlowSources", () => {
  it("lights nothing around clear Bubbles", () => {
    const plan = planOf({ bubbles: [bubble("bubble_clear")] });
    expect(planGlowSources(plan)).toEqual([]);
  });

  it.each(["jewel", "dynamite_std", "dynamite_super"] as const)(
    "lights the stone around a %s",
    (modelId) => {
      const [source] = planGlowSources(planOf({ bubbles: [bubble(modelId)] }));
      expect(source).toMatchObject({ x: 1, z: 2 });
      expect(source?.strength).toBeGreaterThan(0);
    },
  );

  it("shows the bounces that a Bounce Bubble has left, and nothing once spent", () => {
    const at = (left: number): GlowSource | undefined =>
      planGlowSources(
        planOf({ bubbles: [bubble("bubble_bounce_3", undefined, left)] }),
      )[0];
    for (const left of [1, 2, 3] as const) {
      expect(at(left)?.color).toBe(BUBBLE_PEARLS[left].core);
      expect(at(left)?.stoneOnly).toBe(true);
    }
    expect(at(0)).toBeUndefined();
  });

  it("makes a fuse burn brighter towards the end", () => {
    const at = (urgency: number): GlowSource | undefined =>
      planGlowSources(
        planOf({ bubbles: [bubble("dynamite_std", urgency)] }),
      )[0];
    expect(at(0)?.color).toBe(MODERN_ENTITY_COLORS.blastLight);
    expect(at(1)?.strength).toBeGreaterThan(at(0)?.strength ?? NaN);
    expect(at(1)?.reach).toBeGreaterThan(at(0)?.reach ?? NaN);
  });

  it("lights active Volt Jellies only", () => {
    const enemy = (archetype: string, lifecycle: string): PlannedEnemy3d =>
      ({ archetype, lifecycle, x: 0, z: 0 }) as PlannedEnemy3d;
    const enemies = [
      enemy("jelly", "active"),
      enemy("jelly", "eliminated"),
      enemy("crab", "active"),
    ];
    expect(planGlowSources(planOf({ enemies }))).toHaveLength(1);
  });

  it("gives every kind of Drifter its own colour", () => {
    const drifters = ["drifter_pearl", "drifter_freeze", "drifter_invis"].map(
      (modelId) => ({ modelId, x: 0, z: 0 }) as PlannedDrifter3d,
    );
    const colors = planGlowSources(planOf({ drifters })).map((s) => s.color);
    expect(new Set(colors).size).toBe(3);
  });

  it("flares up when the Kraken is hurt, and lights blasts", () => {
    const boss = {
      x: 0,
      z: 0,
      phase: 1,
      hurtFlash: false,
      presence: 1,
    } as PlannedBoss3d;
    const strength = (hurtFlash: boolean): number =>
      planGlowSources(planOf({ boss: { ...boss, hurtFlash } }))[0]?.strength ??
      NaN;
    expect(strength(true)).toBeGreaterThan(strength(false));
    const blast = (scale: number): GlowSource | undefined =>
      planGlowSources(
        planOf({
          explosions: [
            { x: 3, y: 0, z: 1, scale, isCore: true, color: "#ffffff" },
          ],
        }),
      )[0];
    expect(blast(1)).toMatchObject({
      x: 3,
      z: 1,
      color: MODERN_ENTITY_COLORS.blastLight,
    });
    // It dies down with the fire.
    expect(blast(0.56)?.strength).toBeLessThan((blast(1)?.strength ?? 0) / 5);
  });
});
