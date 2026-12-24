import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { decodePng } from "../../scripts/sprites/png.js";
import {
  getHudKrakenHpOrb,
  getHudKrakenIcon,
  getHudPipIcon,
  getKrakenHealthBar,
} from "../../src/render/retro/hud/hudIcons.js";
import {
  HUD_EDGE_COLOR,
  HUD_RAINBOW_COLORS,
  getHudGlyphBuffer,
  type HudGlyphChar,
} from "../../src/render/retro/hud/markerGlyphs.js";
import {
  HUD_LOW_TIME_ALT,
  HUD_LOW_TIME_PRIMARY,
  HUD_PEARL_COLLECTED_COLORS,
  HUD_PEARL_UNCOLLECTED_COLOR,
  HUD_SCRIM_COLOR,
  planRetroHud,
} from "../../src/render/retro/retroHud.js";
import {
  HUD_DIVIDER_Y,
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "../../src/render/retro/layoutPlanner.js";
import { hexToRgba } from "../../src/render/retro/palette.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  PEARL_LETTERS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type RunState,
} from "../../src/sim/index.js";

const ALL_CHARS: readonly HudGlyphChar[] = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "P",
  "E",
  "A",
  "R",
  "L",
  "x",
];

function countOpaqueAndEdgePixels(
  data: Uint8ClampedArray,
  edgeRgb: readonly [number, number, number],
): { opaque: number; edge: number } {
  let opaque = 0;
  let edge = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] ?? 0;
    if (a > 128) {
      opaque += 1;
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      if (
        Math.abs(r - edgeRgb[0]) <= 12 &&
        Math.abs(g - edgeRgb[1]) <= 12 &&
        Math.abs(b - edgeRgb[2]) <= 12
      ) {
        edge += 1;
      }
    }
  }
  return { opaque, edge };
}

/** WCAG relative luminance of an sRGB colour with 0–255 channels. */
function luminance(r: number, g: number, b: number): number {
  const linear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

describe("retroHud marker glyphs, 3D icons, and layout planner", () => {
  it("bakes all 16 condensed marker glyphs deterministically with crisp thin #060812 edge", () => {
    const [er, eg, eb] = hexToRgba(HUD_EDGE_COLOR, 255);

    for (const ch of ALL_CHARS) {
      const tall = getHudGlyphBuffer(ch, "tall", -1, "#FF7A1A", false);
      expect(tall.width).toBe(22);
      expect(tall.height).toBe(32);

      const stats = countOpaqueAndEdgePixels(tall.data, [er, eg, eb]);
      expect(stats.opaque).toBeGreaterThan(40);
      expect(stats.edge).toBeGreaterThan(10);
      // Edge stays crisp & thin rather than overpowering the colored marker body.
      expect(stats.edge).toBeLessThan(stats.opaque);

      // Caching returns the identical PixelBuffer instance.
      expect(getHudGlyphBuffer(ch, "tall", -1, "#ff7a1a", false)).toBe(tall);
    }

    const compact = getHudGlyphBuffer("x", "compact", 0, "#F4FAFF", false);
    expect(compact.width).toBe(14);
    expect(compact.height).toBe(20);
    expect(
      countOpaqueAndEdgePixels(compact.data, [er, eg, eb]).opaque,
    ).toBeGreaterThan(15);

    const glowBuf = getHudGlyphBuffer("P", "tall", 1, "#2CEEFF", true);
    const plainBuf = getHudGlyphBuffer("P", "tall", 1, "#2CEEFF", false);
    expect(glowBuf).not.toBe(plainBuf);
    let glowOnlyPixels = 0;
    for (let i = 3; i < glowBuf.data.length; i += 4) {
      if ((glowBuf.data[i] ?? 0) > 0 && (plainBuf.data[i] ?? 0) === 0) {
        glowOnlyPixels += 1;
      }
    }
    expect(glowOnlyPixels).toBeGreaterThan(10);
  });

  it.each(["act1", "act2", "act3", "act4", "biolum", "volcanic"])(
    "keeps every HUD colour at 4.5:1 or more on the %s seabed",
    (theme) => {
      const [sr = 0, sg = 0, sb = 0, scrim = 0] = (
        HUD_SCRIM_COLOR.match(/[\d.]+/g) ?? []
      ).map(Number);
      const { width, height, data } = decodePng(
        readFileSync(resolve(`public/assets/sprites/seabed-${theme}.png`)),
      );
      const strip: number[] = [];
      for (let y = HUD_DIVIDER_Y + 3; y < LOGICAL_CANVAS_HEIGHT; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = ((y % height) * width + x) * 4;
          const under = (channel: number, over: number): number =>
            (data[i + channel] ?? 0) * (1 - scrim) + over * scrim;
          strip.push(luminance(under(0, sr), under(1, sg), under(2, sb)));
        }
      }
      strip.sort((a, b) => a - b);
      const brightFloor = strip[Math.floor(strip.length * 0.99)] ?? 1;

      for (const color of [
        ...HUD_RAINBOW_COLORS,
        ...HUD_PEARL_COLLECTED_COLORS,
        HUD_PEARL_UNCOLLECTED_COLOR,
        HUD_LOW_TIME_PRIMARY,
        HUD_LOW_TIME_ALT,
      ]) {
        const [r, g, b] = hexToRgba(color, 255);
        const contrast = (luminance(r, g, b) + 0.05) / (brightFloor + 0.05);
        expect(contrast, color).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it("bakes mini 3D Phong Pip icon, Kraken icons, and HP orbs deterministically", () => {
    const pip = getHudPipIcon();
    expect(pip.width).toBe(28);
    expect(pip.height).toBe(28);
    expect(getHudPipIcon()).toBe(pip);

    const krakenNormal = getHudKrakenIcon(false);
    const krakenShielded = getHudKrakenIcon(true);
    expect(krakenNormal.width).toBe(26);
    expect(krakenNormal.height).toBe(26);
    expect(krakenShielded.width).toBe(26);
    expect(krakenShielded.height).toBe(26);
    expect(getHudKrakenIcon(false)).toBe(krakenNormal);
    expect(krakenNormal.data).not.toEqual(krakenShielded.data);

    const orbActive = getHudKrakenHpOrb("active");
    const orbShielded = getHudKrakenHpOrb("shielded");
    const orbEmpty = getHudKrakenHpOrb("empty");
    expect(orbActive.width).toBe(14);
    expect(orbActive.height).toBe(14);
    expect(getHudKrakenHpOrb("active")).toBe(orbActive);
    expect(orbActive.data).not.toEqual(orbShielded.data);
    expect(orbActive.data).not.toEqual(orbEmpty.data);
  });

  it("carves a Kraken health bar with one gem per hit point", () => {
    const full = getKrakenHealthBar(3, 3, false);
    expect(getKrakenHealthBar(3, 3, false)).toBe(full);
    expect(getKrakenHealthBar(5, 5, false).width).toBeGreaterThan(full.width);
    // It has to fit under the 120 px sprite.
    expect(full.width).toBeLessThanOrEqual(120);

    /** Gems lit in one colour, counted by their bright centres. */
    const lit = (hp: number, shielded: boolean): number => {
      const bar = getKrakenHealthBar(hp, 3, shielded);
      return [0, 1, 2].filter((i) => {
        const at = (9 * bar.width + 9 + i * 15 + 7) * 4;
        const [r = 0, , b = 0] = bar.data.subarray(at, at + 4);
        return shielded ? b > 180 && b > r : r > 180 && r > b;
      }).length;
    };
    expect([3, 2, 1, 0].map((hp) => lit(hp, false))).toEqual([3, 2, 1, 0]);
    expect(lit(2, true)).toBe(2);
  });

  it("plans non-overlapping left-to-right zones inside 640x40 across all 15 shipped Levels", () => {
    const allLevels = [...CLASSIC_CAMPAIGN_LEVELS, ...SHOWCASE_LEVELS];
    expect(allLevels).toHaveLength(15);

    for (let idx = 0; idx < CLASSIC_CAMPAIGN_LEVELS.length; idx += 1) {
      const state = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
        mode: "classic",
        seed: 1,
        startLevelIndex: idx,
      });
      const plan = planRetroHud(
        { ...state, bonusMultiplier: 3, pearlProgress: ["P", "A", "L"] },
        { reducedMotion: false },
      );

      for (const draw of plan.draws) {
        expect(draw.x).toBeGreaterThanOrEqual(0);
        expect(draw.x + draw.buffer.width).toBeLessThanOrEqual(
          LOGICAL_CANVAS_WIDTH,
        );
        expect(draw.y).toBeGreaterThanOrEqual(HUD_DIVIDER_Y);
        expect(draw.y + draw.buffer.height).toBeLessThanOrEqual(
          LOGICAL_CANVAS_HEIGHT,
        );
      }

      // Check strict horizontal separation between distinct HUD zones.
      const zoneRanges = new Map<string, { minX: number; maxX: number }>();
      for (const draw of plan.draws) {
        const cur = zoneRanges.get(draw.zone);
        const minX = cur ? Math.min(cur.minX, draw.x) : draw.x;
        const maxX = cur
          ? Math.max(cur.maxX, draw.x + draw.buffer.width)
          : draw.x + draw.buffer.width;
        zoneRanges.set(draw.zone, { minX, maxX });
      }
      // The Renderer swaps the marked icon for the baked Pip.
      expect(plan.draws.filter(({ icon }) => icon === "pip")).toMatchObject([
        { buffer: getHudPipIcon(), zone: "lives" },
      ]);
      const order = ["lives", "score", "pearl", "time", "multiplier"] as const;
      for (let z = 0; z < order.length - 1; z += 1) {
        const leftKey = order[z];
        const rightKey = order[z + 1];
        const left =
          leftKey !== undefined ? zoneRanges.get(leftKey) : undefined;
        const right =
          rightKey !== undefined ? zoneRanges.get(rightKey) : undefined;
        expect(left).toBeDefined();
        expect(right).toBeDefined();
        if (left !== undefined && right !== undefined) {
          expect(left.maxX).toBeLessThanOrEqual(right.minX);
        }
      }

      // P-E-A-R-L is symmetrically centered around x = 320.
      const pearlRange = zoneRanges.get("pearl");
      expect(pearlRange).toBeDefined();
      if (pearlRange !== undefined) {
        expect((pearlRange.minX + pearlRange.maxX) / 2).toBe(320);
      }
    }

    for (let idx = 0; idx < SHOWCASE_LEVELS.length; idx += 1) {
      const state = createInitialRunState(SHOWCASE_LEVELS, {
        mode: "showcase",
        seed: 2,
        startLevelIndex: idx,
      });
      const plan = planRetroHud(
        { ...state, bonusMultiplier: 5, pearlProgress: [...PEARL_LETTERS] },
        { reducedMotion: false },
      );
      for (const draw of plan.draws) {
        expect(draw.x).toBeGreaterThanOrEqual(0);
        expect(draw.x + draw.buffer.width).toBeLessThanOrEqual(
          LOGICAL_CANVAS_WIDTH,
        );
        expect(draw.y).toBeGreaterThanOrEqual(HUD_DIVIDER_Y);
        expect(draw.y + draw.buffer.height).toBeLessThanOrEqual(
          LOGICAL_CANVAS_HEIGHT,
        );
      }
    }
  });

  it("handles score overflow, zero lives, P-E-A-R-L colors, low-time pulse vs reducedMotion, and Kraken HP variants", () => {
    const base = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 3,
      startLevelIndex: 2,
    });
    if (base.arena.boss === undefined) {
      throw new Error("Expected boss on showcase-03");
    }

    // 7-digit score, 0 lives, all PEARL collected, low time pulse off vs on, multiplier 4, shielded boss
    const lowTimeBase: RunState = {
      ...base,
      lives: 0,
      score: 1234567,
      bonusMultiplier: 4,
      pearlProgress: ["P", "E", "A", "R", "L"],
      tick: 0,
      arena: {
        ...base.arena,
        levelTicksRemaining: 9 * 60,
        boss: {
          ...base.arena.boss,
          hp: 2,
          maxHp: 3,
          shieldTicks: 30,
        },
      },
    };

    const planNormal0 = planRetroHud(lowTimeBase, { reducedMotion: false });
    const planNormal12 = planRetroHud(
      { ...lowTimeBase, tick: 12 },
      { reducedMotion: false },
    );
    const planReduced12 = planRetroHud(
      { ...lowTimeBase, tick: 12 },
      { reducedMotion: true },
    );

    const timeDraws0 = planNormal0.draws.filter((d) => d.zone === "time");
    const timeDraws12 = planNormal12.draws.filter((d) => d.zone === "time");
    const timeDrawsReduced = planReduced12.draws.filter(
      (d) => d.zone === "time",
    );

    expect(timeDraws0[0]?.buffer).toBe(
      getHudGlyphBuffer("9", "tall", 1, HUD_LOW_TIME_PRIMARY, true),
    );
    expect(timeDraws12[0]?.buffer).toBe(
      getHudGlyphBuffer("9", "tall", 1, HUD_LOW_TIME_ALT, true),
    );
    expect(timeDrawsReduced[0]?.buffer).toBe(
      getHudGlyphBuffer("9", "tall", 1, HUD_LOW_TIME_PRIMARY, true),
    );

    // P-E-A-R-L collected letters light up individually in rainbow colors
    const pearlDraws = planNormal0.draws.filter((d) => d.zone === "pearl");
    expect(pearlDraws).toHaveLength(5);
    for (let i = 0; i < PEARL_LETTERS.length; i += 1) {
      const letter = PEARL_LETTERS[i];
      const color = HUD_PEARL_COLLECTED_COLORS[i];
      if (letter === undefined || color === undefined) {
        throw new Error("Expected PEARL letter and color");
      }
      expect(pearlDraws[i]?.buffer).toBe(
        getHudGlyphBuffer(letter, "tall", i % 2 === 0 ? -1 : 1, color, true),
      );
    }

    // Score digits cycle HUD_RAINBOW_COLORS
    const scoreDraws = planNormal0.draws.filter((d) => d.zone === "score");
    expect(scoreDraws).toHaveLength(7);
    expect(scoreDraws[0]?.buffer).toBe(
      getHudGlyphBuffer("1", "tall", -1, HUD_RAINBOW_COLORS[0], false),
    );
    expect(scoreDraws[6]?.buffer).toBe(
      getHudGlyphBuffer("7", "tall", -1, HUD_RAINBOW_COLORS[0], false),
    );

    // Shielded boss orbs: 2 shielded + 1 empty
    const bossDraws = planNormal0.draws.filter((d) => d.zone === "boss");
    expect(bossDraws).toHaveLength(4);
    expect(bossDraws[0]?.buffer).toBe(getHudKrakenIcon(true));
    expect(bossDraws[1]?.buffer).toBe(getHudKrakenHpOrb("shielded"));
    expect(bossDraws[2]?.buffer).toBe(getHudKrakenHpOrb("shielded"));
    expect(bossDraws[3]?.buffer).toBe(getHudKrakenHpOrb("empty"));

    // Uncollected PEARL uses crisp off-white and unshielded boss uses active orbs; maxHp > 4 scales inside 628 px
    const uncollectedPlan = planRetroHud(
      {
        ...base,
        lives: 12,
        pearlProgress: [],
        arena: {
          ...base.arena,
          boss: {
            ...base.arena.boss,
            hp: 3,
            maxHp: 6 as unknown as typeof base.arena.boss.maxHp,
            shieldTicks: 0,
          },
        },
      },
      { reducedMotion: true },
    );
    const uncollectedPearl = uncollectedPlan.draws.filter(
      (d) => d.zone === "pearl",
    );
    expect(uncollectedPearl[0]?.buffer).toBe(
      getHudGlyphBuffer("P", "tall", -1, HUD_PEARL_UNCOLLECTED_COLOR, false),
    );
    const bigBossDraws = uncollectedPlan.draws.filter((d) => d.zone === "boss");
    expect(bigBossDraws).toHaveLength(7);
    expect(bigBossDraws[0]?.buffer).toBe(getHudKrakenIcon(false));
    expect(bigBossDraws[1]?.buffer).toBe(getHudKrakenHpOrb("active"));
    expect(bigBossDraws[6]?.buffer).toBe(getHudKrakenHpOrb("empty"));
    const lastOrb = bigBossDraws[6];
    expect(lastOrb).toBeDefined();
    if (lastOrb !== undefined) {
      expect(lastOrb.x + lastOrb.buffer.width).toBeLessThanOrEqual(628);
    }

    // Without a time bonus there is no clock.
    const unhurried = planRetroHud(
      { ...lowTimeBase, arena: { ...lowTimeBase.arena, parTimeBonus: 0 } },
      { reducedMotion: false },
    );
    expect(unhurried.draws.some((d) => d.zone === "time")).toBe(false);
  });
});
