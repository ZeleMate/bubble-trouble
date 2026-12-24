import { describe, expect, it } from "vitest";

import { createDailyReef } from "../../src/app/dailyLevels.js";
import {
  HIGH_SCORE_STORAGE_KEY,
  deriveHudSnapshot,
  readHighScore,
  writeHighScore,
  type StorageLike,
} from "../../src/app/hudState.js";
import { TRICK_LEVELS } from "../../src/app/trickLevels.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type RunState,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";
import type { ShowcaseRunState } from "../../src/sim/types.js";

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

  it("tells how a Daily Reef went", () => {
    const { levels, seed } = createDailyReef("2026-12-23");
    const base = createInitialRunState(levels, { mode: "classic", seed });
    const banner = (
      phase: RunState["phase"],
      daily: { bestScore: number | null; streak: number } | null,
    ): string[] => {
      const hud = deriveHudSnapshot({ ...base, phase, score: 9000 }, 0, {
        paused: false,
        muted: false,
        daily,
      });
      expect(hud.actLabel).toBe("DAILY REEF");
      return [hud.banner.title, hud.banner.subtitle];
    };
    expect(banner("run_won", { bestScore: 8000, streak: 3 })).toEqual([
      "DAILY REEF CLEAR!",
      "SCORE 9,000 · NEW BEST! · 3 DAYS IN A ROW",
    ]);
    expect(banner("run_won", { bestScore: null, streak: 1 })[1]).toBe(
      "SCORE 9,000",
    );
    expect(banner("game_over", { bestScore: 9500, streak: 3 })).toEqual([
      "GAME OVER",
      "SCORE 9,000 · TODAY'S BEST 9,500",
    ]);
    // An Agent or a Replay played it.
    expect(banner("run_won", null)[1]).toBe("FINAL SCORE 9,000");
    expect(banner("game_over", null)[1]).toBe("SCORE 9,000");
  });

  it("shows the Medals of a Level at its start, at its end and while paused", () => {
    const medals = [
      { kind: "safe", label: "NO LIFE LOST", status: "new" },
    ] as const;
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const shown = (phase: RunState["phase"], paused = false): number =>
      deriveHudSnapshot({ ...base, phase }, 0, { paused, muted: false, medals })
        .banner.medals.length;
    expect(shown("ready")).toBe(1);
    expect(shown("level_clear")).toBe(1);
    expect(shown("playing", true)).toBe(1);
    expect(shown("playing")).toBe(0);
    expect(shown("game_over")).toBe(0);
    expect(shown("run_won")).toBe(0);
  });

  it("names the best time at the start of a Level and compares it at the end", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const subtitle = (
      phase: RunState["phase"],
      ticks: number | null,
      bestTicks: number | null,
      agentTicks: number | null = null,
    ): string =>
      deriveHudSnapshot({ ...base, phase }, 0, {
        paused: false,
        muted: false,
        levelTime: { ticks, bestTicks },
        agentTicks,
      }).banner.subtitle;
    expect(subtitle("ready", null, null)).toBe("READY!");
    expect(subtitle("ready", null, 1260)).toBe("READY! · BEST 21.0 S");
    expect(subtitle("level_clear", 1446, null)).toBe("SCORE 0 · 24.1 S");
    expect(subtitle("level_clear", 1446, 1260)).toBe(
      "SCORE 0 · 24.1 S · BEST 21.0 S",
    );
    expect(subtitle("level_clear", 1200, 1260)).toBe(
      "SCORE 0 · 20.0 S · NEW BEST!",
    );
    // The Agent has cleared the Level too.
    expect(subtitle("ready", null, null, 900)).toBe("READY! · AGENT 15.0 S");
    expect(subtitle("ready", null, 1260, 900)).toBe(
      "READY! · BEST 21.0 S · AGENT 15.0 S",
    );
    expect(subtitle("level_clear", 1200, 1260, 900)).toBe(
      "SCORE 0 · 20.0 S · NEW BEST! · AGENT 15.0 S",
    );
    expect(subtitle("level_clear", 840, null, 900)).toBe(
      "SCORE 0 · 14.0 S · AGENT BEATEN!",
    );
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
      medals: [],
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
    expect(wonHud.banner.title).toBe("ACT 1 COMPLETE!");
    expect(wonHud.banner.position).toBe("center_modal");
    expect(wonHud.banner.actionLabel).toBe("PLAY AGAIN");

    const fullCampaignState = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
      mode: "classic",
      seed: 1,
      startLevelIndex: CLASSIC_CAMPAIGN_LEVELS.length - 1,
    });
    const fullCampaignWonHud = deriveHudSnapshot(
      { ...fullCampaignState, phase: "run_won", score: 9000 },
      1250,
      { paused: false, muted: false },
    );
    expect(fullCampaignWonHud.banner.title).toBe("CAMPAIGN COMPLETE!");
    expect(fullCampaignWonHud.actLabel).toBe("ACT 4");
    expect(fullCampaignWonHud.levelLabel).toBe("LV 12/12");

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
    expect(showcaseEdgeHud.actLabel).toBe("SHOWCASE");
    expect(showcaseEdgeHud.levelName).toBe(playingLow.levelId);
    expect(showcaseEdgeHud.timePercent).toBe(0);
    expect(showcaseEdgeHud.highScore).toBe(1250);
    expect(showcaseEdgeHud.mode).toBe("showcase");
    expect(showcaseEdgeHud.boss).toBeNull();

    // Showcase Kraken boss HUD snapshot + SHOWCASE COMPLETE! win banner
    const bossRun = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 1,
      startLevelIndex: 2,
    });
    if (bossRun.mode !== "showcase" || bossRun.arena.boss === undefined) {
      throw new Error("Expected boss on showcase-03");
    }
    const activeBossHud = deriveHudSnapshot(
      {
        ...bossRun,
        phase: "playing",
        arena: {
          ...bossRun.arena,
          boss: { ...bossRun.arena.boss, hp: 2, phase: 2, shieldTicks: 30 },
        },
      },
      5000,
      { paused: false, muted: false },
    );
    expect(activeBossHud.boss).toEqual({
      hp: 2,
      maxHp: 3,
      phase: 2,
      shielded: true,
    });

    const showcaseWinHud = deriveHudSnapshot(
      { ...bossRun, phase: "run_won" },
      5000,
      { paused: false, muted: false },
    );
    expect(showcaseWinHud.banner.title).toBe("SHOWCASE COMPLETE!");
  });
});

describe("the HUD of a Trick Shot", () => {
  const trick = {
    pushes: 2,
    pushesLeft: 1,
    missed: false,
    solved: 3,
    total: 10,
  };
  const start = createInitialRunState(TRICK_LEVELS, {
    mode: "classic",
    seed: 1,
    startLevelIndex: 2,
  });
  const snapshot = (
    phase: RunState["phase"],
    patch: Partial<typeof trick> = {},
    paused = false,
  ) =>
    deriveHudSnapshot({ ...start, phase }, 0, {
      paused,
      muted: false,
      trick: { ...trick, ...patch },
    });

  it("belongs to a course of its own and counts the pushes", () => {
    const { course, pushes, actLabel, levelLabel } = snapshot("playing");
    expect([course, actLabel, levelLabel]).toEqual([
      "tricks",
      "TRICK SHOTS",
      "LV 3/10",
    ]);
    expect(pushes).toMatchObject({ pushes: 2, pushesLeft: 1 });
  });

  it.each([
    [
      "ready",
      {},
      "TRICK SHOT 3 · ROUND THE CORNER",
      "CLEAR IT WITH 2 PUSHES · R: TRY AGAIN",
    ],
    [
      "ready",
      { pushes: 1 },
      "TRICK SHOT 3 · ROUND THE CORNER",
      "CLEAR IT WITH 1 PUSH · R: TRY AGAIN",
    ],
    ["playing", {}, "", ""],
    ["playing", { missed: true }, "OUT OF PUSHES!", "ONCE MORE…"],
    ["player_dying", { missed: true }, "OUCH!", "ONCE MORE…"],
    ["level_clear", {}, "WHAT A SHOT!", "3 OF 10 SOLVED"],
    ["run_won", {}, "LAST TRICK SHOT DONE!", "3 OF 10 SOLVED"],
    ["run_won", { solved: 10 }, "ALL TRICK SHOTS SOLVED!", "10 OF 10 SOLVED"],
  ] as const)("says in %s with %o: %s", (phase, patch, title, subtitle) => {
    const { banner } = snapshot(phase, patch);
    expect([banner.title, banner.subtitle]).toEqual([title, subtitle]);
    expect(banner.showAction).toBe(phase === "run_won");
  });

  it("has no clock and no high score, whoever plays", () => {
    const agentRun = deriveHudSnapshot(
      { ...start, phase: "run_won", score: 900 },
      50,
      { paused: false, muted: false },
    );
    expect(agentRun.banner.title).toBe("LAST TRICK SHOT DONE!");
    expect(agentRun.highScore).toBe(50);
    expect(agentRun.hasClock).toBe(false);
    expect(agentRun.lowTime).toBe(false);
  });

  it("can be paused", () => {
    expect(snapshot("playing", {}, true).banner.kind).toBe("paused");
  });
});
