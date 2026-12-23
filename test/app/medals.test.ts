import { describe, expect, it } from "vitest";

import type { StorageLike } from "../../src/app/hudState.js";
import { MEDALS_STORAGE_KEY, MedalCase } from "../../src/app/medals.js";
import {
  ACT1_CLASSIC_LEVELS,
  createInitialRunState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";

const LEVEL_ID = "classic-01";

function memoryStorage(initial?: string): StorageLike & { value(): unknown } {
  let raw = initial ?? null;
  return {
    getItem: () => raw,
    setItem: (_key, value) => {
      raw = value;
    },
    value: () => (raw === null ? null : (JSON.parse(raw) as unknown)),
  };
}

function stateAt(tick: number, timeLeft = 1): RunState {
  const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
    mode: "classic",
    seed: 1,
  });
  return {
    ...state,
    tick,
    arena: {
      ...state.arena,
      levelTicksRemaining: Math.round(state.arena.parTicks * timeLeft),
    },
  };
}

const cleared: SimEvent = {
  type: "levelCleared",
  tick: 0,
  levelId: LEVEL_ID,
  timeBonus: 0,
  score: 0,
};
const died: SimEvent = {
  type: "pipDied",
  tick: 0,
  x: 0,
  y: 0,
  cause: "enemy",
};
const crushed = (comboCount: number): SimEvent => ({
  type: "enemyCrushed",
  tick: 0,
  entityId: 1,
  archetype: "urchin",
  x: 0,
  y: 0,
  points: 100,
  comboCount,
  multiplier: 1,
});

const statuses = (medals: MedalCase, tick: number, byPlayer = true): string =>
  medals
    .view(stateAt(tick), byPlayer)
    .map(({ kind, status }) => `${kind}:${status}`)
    .join(" ");

describe("Medals", () => {
  it("shows the goals of a Level before the first Tick", () => {
    const view = new MedalCase(null).view(stateAt(0), true);
    expect(view.map(({ label, status }) => [label, status])).toEqual([
      ["IN 30 S", "missing"],
      ["NO LIFE LOST", "missing"],
      ["TWO AT ONCE", "missing"],
    ]);
  });

  it.each([
    { name: "a perfect clear", timeLeft: 0.5, events: [crushed(2)], won: 3 },
    { name: "a slow clear", timeLeft: 0.49, events: [crushed(2)], won: 2 },
    { name: "a lost life", timeLeft: 0.9, events: [died, crushed(3)], won: 2 },
    { name: "single hits", timeLeft: 0.9, events: [crushed(1)], won: 2 },
    { name: "no goal met", timeLeft: 0, events: [died], won: 0 },
  ])("awards $won for $name", ({ timeLeft, events, won }) => {
    const medals = new MedalCase(null);
    medals.observe(stateAt(0), events, true);
    medals.observe(stateAt(1, timeLeft), [cleared], true);
    const fresh = medals
      .view(stateAt(2), true)
      .filter(({ status }) => status === "new");
    expect(fresh).toHaveLength(won);
  });

  it("collects the Medals of a Level over several Runs and keeps them", () => {
    const storage = memoryStorage();
    const medals = new MedalCase(storage);
    medals.observe(stateAt(0, 0.1), [cleared], true);
    expect(statuses(medals, 1)).toBe("swift:missing safe:new double:missing");

    // Another Run: what was new is now simply won.
    medals.observe(stateAt(0), [died, crushed(2)], true);
    expect(statuses(medals, 1)).toBe("swift:missing safe:won double:missing");
    medals.observe(stateAt(1, 0.1), [cleared], true);
    expect(statuses(medals, 2)).toBe("swift:missing safe:won double:new");

    expect(storage.value()).toEqual({ [LEVEL_ID]: ["safe", "double"] });
    expect(statuses(new MedalCase(storage), 0)).toBe(
      "swift:missing safe:won double:won",
    );
  });

  it("gives none for a Level that an Agent or a Replay drove, even in part", () => {
    const storage = memoryStorage();
    const medals = new MedalCase(storage);
    expect(statuses(medals, 0, false)).toBe("");
    medals.observe(stateAt(0), [], false);
    medals.observe(stateAt(1), [], true);
    expect(statuses(medals, 2)).toBe("");
    medals.observe(stateAt(2), [cleared], true);
    expect(storage.value()).toBeNull();

    // The next Run is the player's own again.
    medals.observe(stateAt(0), [cleared], true);
    expect(statuses(medals, 1)).toBe("swift:new safe:new double:missing");
  });

  it("reads only what it knows from the storage", () => {
    const read = (raw: string): string =>
      statuses(new MedalCase(memoryStorage(raw)), 0);
    const none = "swift:missing safe:missing double:missing";
    expect(read(`{"${LEVEL_ID}":["double","shiny","double"]}`)).toBe(
      "swift:missing safe:missing double:won",
    );
    expect(read(`{"${LEVEL_ID}":"double"}`)).toBe(none);
    expect(read(`["double"]`)).toBe(none);
    expect(read("{broken")).toBe(none);
  });

  it("still counts when the storage is blocked", () => {
    const medals = new MedalCase({
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    medals.observe(stateAt(0), [cleared], true);
    medals.observe(stateAt(0), [], true);
    expect(statuses(medals, 1)).toBe("swift:won safe:won double:missing");
    expect(MEDALS_STORAGE_KEY).toBe("tide_poppers_medals_v1");
  });
});
