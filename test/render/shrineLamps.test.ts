import { describe, expect, it } from "vitest";
import { planSanctuaryBraziers } from "../../src/render/modern/environmentPlanner.js";
import { getModernThemePalette } from "../../src/render/modern/palette3d.js";
import { planLampSparks } from "../../src/render/modern/scene/planLampSparks.js";
import {
  SLEEPING_LAMPS,
  advanceShrineLamps,
  restingLamps,
  type ShrineLamp,
} from "../../src/render/modern/shrineLamps.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
  planModernScene,
} from "../../src/render/modern/vfxPlanner3d.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  createInitialRunState,
  type BonusMultiplier,
} from "../../src/sim/index.js";

const DT = 1 / 60;

/** Let the lamps run and note when each one woke. */
function run(
  from: readonly ShrineLamp[],
  multiplier: BonusMultiplier,
  sec: number,
): { lamps: readonly ShrineLamp[]; wokeAt: Map<number, number> } {
  let lamps = from;
  const wokeAt = new Map<number, number>();
  for (let t = 0; t < sec; t += DT) {
    const next = advanceShrineLamps(lamps, multiplier, DT);
    lamps = next.lamps;
    for (const index of next.woken) {
      expect(wokeAt.has(index)).toBe(false);
      wokeAt.set(index, t);
    }
  }
  return { lamps, wokeAt };
}

const awake = (lamps: readonly ShrineLamp[]) =>
  lamps.map((lamp) => (lamp.lit === 1 ? "x" : lamp.lit === 0 ? "." : "~"));

describe("the pearls that show the multiplier", () => {
  it("wakes one pearl per step", () => {
    for (const multiplier of [1, 2, 3, 4, 5] as const) {
      const { lamps, wokeAt } = run(SLEEPING_LAMPS, multiplier, 3);
      expect(lamps).toEqual(restingLamps(multiplier));
      expect(wokeAt.size).toBe(multiplier - 1);
    }
    expect(awake(restingLamps(3))).toEqual(["x", "x", ".", "."]);
  });

  it("wakes them one after the other when the multiplier jumps", () => {
    const { wokeAt } = run(SLEEPING_LAMPS, 5, 2);
    const times = [0, 1, 2, 3].map((i) => wokeAt.get(i) ?? NaN);
    expect(times[0]).toBe(0);
    for (let i = 1; i < 4; i += 1) {
      expect((times[i] ?? 0) - (times[i - 1] ?? 0)).toBeGreaterThan(0.1);
    }
    expect(times[3]).toBeLessThan(0.8);
  });

  it("lets all of them fade together when the multiplier is lost", () => {
    const fading = run(restingLamps(5), 1, 0.6);
    expect(awake(fading.lamps)).toEqual(["~", "~", "~", "~"]);
    expect(run(fading.lamps, 1, 1).lamps).toEqual(SLEEPING_LAMPS);
  });

  it("sends sparks up from pearls that are awake, higher when all are", () => {
    const top = (multiplier: BonusMultiplier) =>
      Math.max(
        ...planLampSparks(restingLamps(multiplier), 1.3).map((s) => s.y),
      );
    expect(planLampSparks(SLEEPING_LAMPS, 1.3)).toEqual([]);
    expect(planLampSparks(restingLamps(2), 1.3)).toHaveLength(5);
    expect(planLampSparks(restingLamps(5), 1.3)).toHaveLength(20);
    expect(top(5)).toBeGreaterThan(top(4) + 0.5);
    expect(planLampSparks(restingLamps(5), 1.3, 2)).toHaveLength(12);
  });

  it("never lets a spark jump while the pearls fade", () => {
    let lamps = restingLamps(5);
    let before = planLampSparks(lamps, 1);
    // The clock stands still, so only the fade itself can move them.
    for (let i = 0; i < 90; i += 1) {
      lamps = advanceShrineLamps(lamps, 1, DT).lamps;
      const now = planLampSparks(lamps, 1);
      now.forEach((spark, n) => {
        expect(Math.abs(spark.y - (before[n]?.y ?? NaN))).toBeLessThan(0.05);
      });
      before = now;
    }
    expect(before).toEqual([]);
  });

  it("keeps an awake pearl apart from a sleeping one, also in a celebration", () => {
    const palette = getModernThemePalette("act1_shallows");
    for (const celebration of [0, 2]) {
      const [first, , , last] = planSanctuaryBraziers(
        palette,
        restingLamps(2),
        celebration,
        false,
        1,
        true,
      );
      expect(first?.glow).toBeGreaterThan((last?.glow ?? 0) + 1.5);
      expect(first?.flameColor).not.toBe(last?.flameColor);
      expect(first?.flameScale).toBeGreaterThan(last?.flameScale ?? 0);
    }
  });
});

describe("the pearls in the picture", () => {
  const base = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
    mode: "classic",
    seed: 7,
  });
  const frame = (tick: number, multiplier: BonusMultiplier): RenderFrame => {
    const state = {
      ...base,
      tick,
      phase: "playing" as const,
      bonusMultiplier: multiplier,
    };
    return { prevState: state, currState: state, alpha: 1, events: [] };
  };
  const advance = (
    prev: typeof INITIAL_MODERN_VFX_STATE,
    next: RenderFrame,
    calm = false,
  ) => advanceModernVfxState(prev, next, DT, calm);

  it("greets a pearl with stars, and only when it wakes", () => {
    const before = advance(INITIAL_MODERN_VFX_STATE, frame(1, 2));
    expect(before.lamps).toEqual(restingLamps(2));
    expect(before.bursts).toEqual([]);

    const after = advance(before, frame(2, 3));
    expect(after.bursts).toHaveLength(1);
    expect(after.lamps[1]?.flare).toBe(1);
    expect(advance(after, frame(3, 3)).bursts).toHaveLength(1);
  });

  it("shows the multiplier at once, without sparks, under reduced motion", () => {
    const before = advance(INITIAL_MODERN_VFX_STATE, frame(1, 1), true);
    const next = frame(2, 5);
    const after = advance(before, next, true);
    expect(after.lamps).toEqual(restingLamps(5));
    expect(after.bursts).toEqual([]);
    const plan = planModernScene(
      next,
      after,
      { ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true },
      true,
    );
    expect(plan.lamps).toEqual(restingLamps(5));
    expect(plan.particles).toEqual([]);
  });

  it("starts another Run with the pearls as they are, not with a fade", () => {
    const high = advance(INITIAL_MODERN_VFX_STATE, frame(50, 5));
    expect(advance(high, frame(1, 1)).lamps).toEqual(SLEEPING_LAMPS);
  });
});
