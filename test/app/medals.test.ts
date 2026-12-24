import { describe, expect, it } from "vitest";

import type { StorageLike } from "../../src/app/hudState.js";
import { MEDALS_STORAGE_KEY, MedalCase } from "../../src/app/medals.js";
import {
  createInitialRunState,
  stepSimulation,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS, CLASSIC_01 } from "../../src/sim/levels/act1.js";
import { arenaGrid } from "../support/arena.js";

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
  bounces: 0,
  multiplier: 1,
});

const observe = (
  medals: MedalCase,
  before: RunState,
  events: readonly SimEvent[],
  byPlayer: boolean,
): void => {
  medals.observe(before, { state: before, events }, byPlayer);
};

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
    observe(medals, stateAt(0), events, true);
    observe(medals, stateAt(1, timeLeft), [cleared], true);
    const fresh = medals
      .view(stateAt(2), true)
      .filter(({ status }) => status === "new");
    expect(fresh).toHaveLength(won);
  });

  it("collects the Medals of a Level over several Runs and keeps them", () => {
    const storage = memoryStorage();
    const medals = new MedalCase(storage);
    observe(medals, stateAt(0, 0.1), [cleared], true);
    expect(statuses(medals, 1)).toBe("swift:missing safe:new double:missing");

    // Another Run: what was new is now simply won.
    observe(medals, stateAt(0), [died, crushed(2)], true);
    expect(statuses(medals, 1)).toBe("swift:missing safe:won double:missing");
    observe(medals, stateAt(1, 0.1), [cleared], true);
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
    observe(medals, stateAt(0), [], false);
    observe(medals, stateAt(1), [], true);
    expect(statuses(medals, 2)).toBe("");
    observe(medals, stateAt(2), [cleared], true);
    expect(storage.value()).toBeNull();

    // The next Run is the player's own again.
    observe(medals, stateAt(0), [cleared], true);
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
    expect(read(`{"${LEVEL_ID}":["safe"],"classic-02":7}`)).toBe(
      "swift:missing safe:won double:missing",
    );
    expect(read(`["double"]`)).toBe(none);
    expect(read("{broken")).toBe(none);
  });

  it("keeps what another tab or a later version has saved", () => {
    const storage = memoryStorage(`{"${LEVEL_ID}":["shiny"]}`);
    const medals = new MedalCase(storage);
    storage.setItem(
      MEDALS_STORAGE_KEY,
      `{"${LEVEL_ID}":["shiny","double"],"showcase-01":["safe"]}`,
    );
    observe(medals, stateAt(0, 0.1), [cleared], true);
    expect(storage.value()).toEqual({
      [LEVEL_ID]: ["shiny", "double", "safe"],
      "showcase-01": ["safe"],
    });
  });

  it.each([
    { name: "one blast", enemyXs: [4, 6], double: "new" },
    { name: "a blast with one Enemy", enemyXs: [4, 12], double: "missing" },
  ])("judges Double for $name of the real rules", ({ enemyXs, double }) => {
    const levels = [
      {
        ...CLASSIC_01,
        grid: arenaGrid(["", "", "", "", "", ".....D", "", "", "", "P"]),
        enemies: enemyXs.map((x) => ({
          archetype: "urchin" as const,
          x,
          y: 5,
        })),
        rulesOverrides: { readyTicks: 0, urchinSpeed: 0.0001 },
      },
    ];
    const initial = createInitialRunState(levels, { mode: "classic", seed: 1 });
    // Light the fuse without a push.
    let state: RunState = {
      ...initial,
      arena: {
        ...initial.arena,
        bubbles: {
          ...initial.arena.bubbles,
          resting: initial.arena.bubbles.resting.map((row) =>
            row.map((bubble) =>
              bubble === null ? null : { ...bubble, fuseTicksRemaining: 2 },
            ),
          ),
        },
      },
    };
    const medals = new MedalCase(null);
    let kills = 0;
    for (let i = 0; i < 40; i += 1) {
      const stepped = stepSimulation(state, { move: null, push: false });
      kills += stepped.events.filter((e) => e.type === "enemyCrushed").length;
      medals.observe(
        state,
        i === 39 && state.phase === "playing"
          ? { ...stepped, events: [...stepped.events, cleared] }
          : stepped,
        true,
      );
      state = stepped.state;
    }
    expect(kills).toBe(enemyXs.filter((x) => x < 7).length);
    expect(
      medals.view(state, true).find(({ kind }) => kind === "double")?.status,
    ).toBe(double);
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
    observe(medals, stateAt(0), [cleared], true);
    observe(medals, stateAt(0), [], true);
    expect(statuses(medals, 1)).toBe("swift:won safe:won double:missing");
    expect(MEDALS_STORAGE_KEY).toBe("tide_poppers_medals_v1");
  });
});
