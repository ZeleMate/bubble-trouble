import { describe, expect, it } from "vitest";

import {
  HIGH_SCORE_STORAGE_KEY,
  deriveHudSnapshot,
  readHighScore,
  writeHighScore,
  type StorageLike,
} from "../../src/app/hudState.js";
import {
  ACT1_CLASSIC_LEVELS,
  createInitialRunState,
  type RunState,
  type ShowcaseRunState,
} from "../../src/sim/index.js";

describe("HUD state helpers and high-score persistence", () => {
  it("reads and writes high score safely across valid, corrupt, and failing storage", () => {
    const store = new Map<string, string>();
    const memoryStorage: StorageLike = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v);
      },
    };

    expect(readHighScore(null)).toBe(0);
    expect(readHighScore(memoryStorage)).toBe(0);

    expect(writeHighScore(4321.9, memoryStorage)).toBe(4321);
    expect(readHighScore(memoryStorage)).toBe(4321);

    store.set(HIGH_SCORE_STORAGE_KEY, "-12");
    expect(readHighScore(memoryStorage)).toBe(0);

    store.set(HIGH_SCORE_STORAGE_KEY, "not-a-number");
    expect(readHighScore(memoryStorage)).toBe(0);

    const brokenStorage: StorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readHighScore(brokenStorage)).toBe(0);
    expect(writeHighScore(100, brokenStorage)).toBe(100);
    expect(writeHighScore(Number.NaN, null)).toBe(0);
  });

  it("derives HUD counters, P-E-A-R-L progress, low-time flag, and non-obscuring vs modal banners", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });

    const readyHud = deriveHudSnapshot(base, 500, {
      paused: false,
      muted: false,
    });
    expect(readyHud.scoreText).toBe("0");
    expect(readyHud.highScoreText).toBe("500");
    expect(readyHud.livesText).toBe("x3");
    expect(readyHud.actLabel).toBe("ACT 1");
    expect(readyHud.levelLabel).toBe("LV 1/3");
    expect(readyHud.levelName).toBe("Tidepool Warmup");
    expect(readyHud.banner).toEqual({
      kind: "ready",
      position: "top_strip",
      title: "LEVEL 1 · TIDEPOOL WARMUP",
      subtitle: "READY!",
      showAction: false,
      actionLabel: "",
    });

    const playingLow: RunState = {
      ...base,
      phase: "playing",
      score: 1250,
      bonusMultiplier: 3,
      pearlProgress: ["P", "E", "A"],
      arena: {
        ...base.arena,
        levelTicksRemaining: 12 * 60,
      },
    };
    const lowHud = deriveHudSnapshot(playingLow, 500, {
      paused: false,
      muted: true,
    });
    expect(lowHud.highScore).toBe(1250);
    expect(lowHud.bonusMultiplierText).toBe("x3");
    expect(lowHud.lowTime).toBe(true);
    expect(lowHud.timeSeconds).toBe(12);
    expect(lowHud.timePercent).toBe(20);
    expect(lowHud.muted).toBe(true);
    expect(lowHud.pearlSlots).toEqual([
      { letter: "P", collected: true },
      { letter: "E", collected: true },
      { letter: "A", collected: true },
      { letter: "R", collected: false },
      { letter: "L", collected: false },
    ]);
    expect(lowHud.banner.kind).toBe("none");

    const pausedHud = deriveHudSnapshot(playingLow, 1250, {
      paused: true,
      muted: false,
    });
    expect(pausedHud.banner.kind).toBe("paused");
    expect(pausedHud.banner.position).toBe("center_modal");
    expect(pausedHud.banner.actionLabel).toBe("RESUME");

    const clearHud = deriveHudSnapshot(
      { ...playingLow, phase: "level_clear" },
      1250,
      { paused: false, muted: false },
    );
    expect(clearHud.banner.kind).toBe("level_clear");
    expect(clearHud.banner.position).toBe("top_strip");

    const wonHud = deriveHudSnapshot(
      { ...playingLow, phase: "run_won" },
      1250,
      { paused: false, muted: false },
    );
    expect(wonHud.banner.kind).toBe("run_won");
    expect(wonHud.banner.position).toBe("center_modal");
    expect(wonHud.banner.actionLabel).toBe("PLAY AGAIN");

    const overHud = deriveHudSnapshot(
      { ...playingLow, phase: "game_over" },
      1250,
      { paused: false, muted: false },
    );
    expect(overHud.banner.kind).toBe("game_over");
    expect(overHud.banner.position).toBe("center_modal");

    // Showcase fallback, invalid stored high score, zero parTicks, missing level metadata
    const showcaseState: ShowcaseRunState = {
      ...playingLow,
      mode: "showcase",
      levelIndex: 99,
      arena: { ...playingLow.arena, parTicks: 0 },
    };
    const showcaseEdgeHud = deriveHudSnapshot(showcaseState, Number.NaN, {
      paused: false,
      muted: false,
    });
    expect(showcaseEdgeHud.actLabel).toBe("ACT 1");
    expect(showcaseEdgeHud.levelName).toBe(playingLow.levelId);
    expect(showcaseEdgeHud.timePercent).toBe(0);
    expect(showcaseEdgeHud.highScore).toBe(1250);
  });
});
