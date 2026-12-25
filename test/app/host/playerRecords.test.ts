import { describe, expect, it, vi } from "vitest";

import { createDailyReef } from "../../../src/app/dailyLevels.js";
import {
  PlayerRecords,
  REACHED_LEVELS_STORAGE_KEY,
  type Driver,
} from "../../../src/app/host/playerRecords.js";
import { TRICK_LEVELS } from "../../../src/app/trickLevels.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../../../src/sim/index.js";
import { memoryStorage } from "../../support/storage.js";

const LEVELS = { classic: CLASSIC_CAMPAIGN_LEVELS, showcase: SHOWCASE_LEVELS };
const TODAY = "2026-12-25";

function playing(levels: readonly LevelDefinition[], tick = 0): RunState {
  const state = createInitialRunState(levels, { mode: "classic", seed: 1 });
  return { ...state, phase: "playing", tick };
}

function setup(storage = memoryStorage()) {
  const records = new PlayerRecords(storage, () => TODAY);
  /** Clear a Level in two Ticks. Returns the state after the last hit. */
  const clear = (
    levels: readonly LevelDefinition[],
    drivers: readonly [Driver, Driver],
    after: Partial<Pick<RunState, "phase" | "score">> = {},
  ): RunState => {
    const first = playing(levels);
    const second = playing(levels, 1);
    const cleared: SimEvent = {
      type: "levelCleared",
      tick: 1,
      levelId: first.levelId,
      timeBonus: 0,
      score: 0,
    };
    const last: RunState = {
      ...playing(levels, 2),
      phase: "level_clear",
      score: 500,
      ...after,
    };
    records.beginRun();
    records.observe(first, { state: second, events: [] }, drivers[0]);
    records.observe(second, { state: last, events: [cleared] }, drivers[1]);
    return last;
  };
  const entry = (levelId: string) =>
    records
      .board(LEVELS, null)
      .entries.find(({ level }) => level.id === levelId);
  return { records, clear, entry };
}

describe("PlayerRecords", () => {
  it("keeps a clear by the player for the next visit", () => {
    const storage = memoryStorage();
    const { clear } = setup(storage);
    clear(CLASSIC_CAMPAIGN_LEVELS, ["player", "player"]);

    const { records, entry } = setup(storage);
    expect(records.highScore).toBe(500);
    expect(entry("classic-01")?.bestText).toBe("0.0 S");
    expect(entry("classic-01")?.medals.filter(({ won }) => won)).toHaveLength(
      2,
    );
    expect(entry("classic-02")?.open).toBe(true);
  });

  it.each<{ drivers: [Driver, Driver]; highScore: number }>([
    { drivers: ["agent", "agent"], highScore: 500 },
    { drivers: ["agent", "player"], highScore: 500 },
    { drivers: ["player", "agent"], highScore: 500 },
    { drivers: ["replay", "replay"], highScore: 0 },
  ])(
    "gives the player nothing for a clear by $drivers",
    ({ drivers, highScore }) => {
      const { records, clear, entry } = setup();
      const last = clear(CLASSIC_CAMPAIGN_LEVELS, drivers);
      expect(records.highScore).toBe(highScore);
      expect(entry("classic-01")?.bestText).toBeNull();
      expect(entry("classic-01")?.medals.some(({ won }) => won)).toBe(false);
      expect(entry("classic-02")?.open).toBe(false);
      const isAgentRun = drivers.every((driver) => driver === "agent");
      expect(records.levelView(last, "agent")).toMatchObject({
        medals: [],
        levelTime: null,
        agentTicks: isAgentRun ? 2 : null,
      });
    },
  );

  it("writes a reached Level once, not on every Tick", () => {
    const storage = memoryStorage();
    const setItem = vi.spyOn(storage, "setItem");
    const { records } = setup(storage);
    for (let tick = 0; tick < 5; tick += 1) {
      const state = playing(CLASSIC_CAMPAIGN_LEVELS, tick + 1);
      records.observe(
        playing(CLASSIC_CAMPAIGN_LEVELS, tick),
        { state, events: [] },
        "player",
      );
    }
    expect(setItem.mock.calls.map(([key]) => key)).toEqual([
      REACHED_LEVELS_STORAGE_KEY,
    ]);
  });

  it("races the other Ghost when the chosen one has no clear", () => {
    const { records, clear } = setup();
    clear(CLASSIC_CAMPAIGN_LEVELS, ["agent", "agent"]);
    records.beginRun();
    const start = playing(CLASSIC_CAMPAIGN_LEVELS);
    const next = {
      ...playing(CLASSIC_CAMPAIGN_LEVELS, 1),
      arena: { ...start.arena, pip: { ...start.arena.pip, x: 1, y: 1 } },
    };
    records.observe(start, { state: next, events: [] }, "player");
    expect(records.ghostAt(next, 0, "player", "best")?.byAgent).toBe(true);
    expect(records.ghostAt(next, 0, "player", "agent")?.byAgent).toBe(true);
    expect(records.ghostAt(next, 0, "player", "off")).toBeNull();
    expect(records.ghostAt(next, 0, "replay", "best")).toBeNull();
  });

  it("notes the end of a Daily Reef once, for the player only", () => {
    const { levels } = createDailyReef(TODAY);
    const { records, clear } = setup();
    const byAgent = clear(levels, ["player", "agent"], { phase: "run_won" });
    expect(records.levelView(byAgent, "player").daily).toBeNull();
    expect(records.board(LEVELS, null).daily.bestScore).toBeNull();

    const won = clear(levels, ["player", "player"], { phase: "run_won" });
    records.observe(won, { state: { ...won, tick: 3 }, events: [] }, "player");
    expect(records.levelView(won, "player").daily).toEqual({
      bestScore: null,
      streak: 1,
    });
    expect(records.board(LEVELS, null).daily).toEqual({
      bestScore: 500,
      streak: 1,
    });
    records.beginRun();
    expect(records.levelView(won, "player").daily).toBeNull();
  });

  it("counts only pushes in a Trick Shot", () => {
    const { records, clear } = setup();
    expect(records.nextTrickIndex()).toBe(0);
    const last = clear(TRICK_LEVELS, ["player", "player"]);
    expect(records.nextTrickIndex()).toBe(1);
    expect(records.highScore).toBe(0);
    expect(records.levelView(last, "player")).toMatchObject({
      medals: [],
      levelTime: null,
      trick: { solved: 1, missed: false },
    });
    expect(records.levelView(last, "agent").trick).toBeNull();
    expect(records.isTrickRetryDue(last)).toBe(false);
  });
});
