import { describe, expect, it } from "vitest";

import { LevelEnding } from "../../../src/app/host/levelEnding.js";
import { ReplaySession } from "../../../src/app/host/replaySession.js";
import { TickClock } from "../../../src/app/host/tickClock.js";
import {
  createInitialRunState,
  stepSimulation,
  type ClassicLevelDefinition,
  type Intent,
  type RunState,
} from "../../../src/sim/index.js";
import { CLASSIC_01 } from "../../../src/sim/levels/act1.js";
import { arenaGrid } from "../../support/arena.js";

const LEVEL_CLEAR_TICKS = 60;
/** One push clears it. */
const LEVEL: ClassicLevelDefinition = {
  ...CLASSIC_01,
  grid: arenaGrid(["", "", "", "", "", "Pc"]),
  enemies: [{ archetype: "urchin", x: 6, y: 5 }],
  rulesOverrides: {
    readyTicks: 0,
    levelClearTicks: LEVEL_CLEAR_TICKS,
    urchinSpeed: 0.0001,
  },
};
const PUSH: Intent = { move: "right", push: true };
const IDLE: Intent = { move: null, push: false };

function setup() {
  const conditions = { motion: true, waiting: false };
  const shown: boolean[] = [];
  const clock = new TickClock();
  const ending = new LevelEnding({
    clock,
    replay: new ReplaySession(),
    hasCameraMotion: () => conditions.motion,
    isRunWaiting: () => conditions.waiting,
    onShotVisible: (visible) => shown.push(visible),
  });
  /** Play until the Level is cleared, and on to its last Tick if asked to. */
  const play = (
    levels: readonly ClassicLevelDefinition[],
    toLastTick: boolean,
  ) => {
    let state: RunState = createInitialRunState(levels, {
      mode: "classic",
      seed: 1,
    });
    const isThere = (): boolean =>
      state.phase === "level_clear" &&
      (!toLastTick || state.phaseTicksRemaining <= 1);
    for (let i = 0; i < 400 && !isThere(); i += 1) {
      const intent = i === 0 ? PUSH : IDLE;
      const stepped = stepSimulation(state, intent);
      ending.record(state, intent, stepped);
      state = stepped.state;
    }
    expect(isThere()).toBe(true);
    return state;
  };
  return { ending, clock, conditions, shown, play };
}

const TWO_LEVELS = [LEVEL, { ...LEVEL, id: "classic-02" }];

describe("LevelEnding", () => {
  it("shows the best hit before the last Tick of a cleared Level, once", () => {
    const { ending, clock, shown, play } = setup();
    expect(ending.startShotIfDue(play(TWO_LEVELS, false))).toBe(false);
    ending.reset();

    const last = play(TWO_LEVELS, true);
    clock.accrue(1000);
    expect(ending.startShotIfDue(last)).toBe(true);
    expect([ending.inShot, clock.tickDue]).toEqual([true, false]);

    let frames = 0;
    while (ending.advanceShot(50) !== null) {
      frames += 1;
      expect(frames).toBeLessThan(400);
    }
    expect(frames).toBeGreaterThan(10);
    expect(shown).toEqual([true, false]);
    expect(ending.startShotIfDue(last)).toBe(false);
  });

  it("shows no shot without motion, and ends one when motion is turned off", () => {
    const { ending, conditions, play } = setup();
    const last = play(TWO_LEVELS, true);
    conditions.motion = false;
    expect(ending.startShotIfDue(last)).toBe(false);
    conditions.motion = true;
    expect(ending.startShotIfDue(last)).toBe(true);
    conditions.motion = false;
    expect(ending.advanceShot(16)).toBeNull();
    expect(ending.inShot).toBe(false);
  });

  it("counts down to the next Level only once no shot can come first", () => {
    const { ending, conditions, play } = setup();
    const state = play(TWO_LEVELS, false);
    expect(ending.nextLevelCue(state)).toEqual({});
    conditions.motion = false;
    const { nextLevelInSec } = ending.nextLevelCue(state);
    expect(nextLevelInSec).toBeCloseTo(state.phaseTicksRemaining / 60);
    conditions.waiting = true;
    expect(ending.nextLevelCue(state)).toEqual({});
  });

  it("counts down through a shot", () => {
    const { ending, play } = setup();
    const last = play(TWO_LEVELS, true);
    ending.startShotIfDue(last);
    const before = ending.nextLevelCue(last).nextLevelInSec ?? 0;
    ending.advanceShot(500);
    const after = ending.nextLevelCue(last).nextLevelInSec ?? 0;
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(before);
  });

  it("announces nothing after the last Level", () => {
    const { ending, conditions, play } = setup();
    conditions.motion = false;
    expect(ending.nextLevelCue(play([LEVEL], false))).toEqual({});
  });

  it("sounds the dive just before the next Level, or as it comes", () => {
    const { ending, conditions, play } = setup();
    const state = play(TWO_LEVELS, true);
    expect(ending.diveCue(state, false)).toEqual({});
    expect(ending.diveCue(state, true)).toEqual({ diveInSec: 0 });
    conditions.motion = false;
    expect(ending.diveCue(state, true)).toEqual({});
  });
});
