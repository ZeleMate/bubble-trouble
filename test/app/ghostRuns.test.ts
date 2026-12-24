import { describe, expect, it } from "vitest";

import {
  AGENT_GHOSTS_STORAGE_KEY,
  EQUALLY_FAST_RULES,
  GHOSTS_STORAGE_KEY,
  GhostRuns,
} from "../../src/app/ghostRuns.js";
import type { StorageLike } from "../../src/app/hudState.js";
import {
  SIM_RULES_VERSION,
  createInitialRunState,
  stepSimulation,
  type CardinalDir,
  type RunState,
} from "../../src/sim/index.js";
import { CLASSIC_01 } from "../../src/sim/levels/act1.js";
import { arenaGrid } from "../support/arena.js";

/** Pip starts at (0, 5) with a Bubble and an Enemy to the right, in an empty Arena. */
const LEVELS = [
  {
    ...CLASSIC_01,
    grid: arenaGrid(["", "", "", "", "", "P...c"]),
    enemies: [{ archetype: "urchin" as const, x: 9, y: 5 }],
    rulesOverrides: { readyTicks: 10, urchinSpeed: 0.0001 },
  },
];
const start = (): RunState =>
  createInitialRunState(LEVELS, { mode: "classic", seed: 1 });

function memoryStorage(initial: string | null = null): StorageLike & {
  raw: string | null;
} {
  return {
    raw: initial,
    getItem() {
      return this.raw;
    },
    setItem(_key, value) {
      this.raw = value;
    },
  };
}

/** Wait, swim up to the Bubble and push it. Gives the states of the whole Level. */
function play(
  ghosts: GhostRuns,
  { wait = 0, byPlayer = true }: { wait?: number; byPlayer?: boolean } = {},
): RunState[] {
  const states = [start()];
  let state = start();
  for (let i = 0; i < 400 + wait && state.phase !== "level_clear"; i += 1) {
    const move: CardinalDir | null = i < 10 + wait ? null : "right";
    const stepped = stepSimulation(state, {
      move,
      push: state.arena.pip.x > 2.9,
    });
    ghosts.observe(state, stepped, byPlayer);
    state = stepped.state;
    states.push(state);
  }
  expect(state.phase).toBe("level_clear");
  return states;
}

const last = (states: readonly RunState[]): RunState =>
  states.at(-1) ?? start();

describe("Ghost Runs", () => {
  it("has nobody to race before the first clear, and times it", () => {
    const ghosts = new GhostRuns(null);
    expect(ghosts.timeOf(start(), true)).toEqual({
      ticks: null,
      bestTicks: null,
    });
    const states = play(ghosts);
    const time = ghosts.timeOf(last(states), true);
    // The `ready` phase doesn't count.
    expect(time?.ticks).toBe(states.length - 1 - 10);
    expect(time?.bestTicks).toBeNull();
    expect(ghosts.ghostAt(start(), 0, true)).toBeNull();
  });

  it("swims the way of the best Run next to a slower one", () => {
    const storage = memoryStorage();
    const fast = play(new GhostRuns(storage));
    // Read again from the storage, like after a reload.
    const ghosts = new GhostRuns(storage);
    let state = start();
    let seen = 0;
    for (const best of fast.slice(1)) {
      const stepped = stepSimulation(state, { move: null, push: false });
      ghosts.observe(state, stepped, true);
      state = stepped.state;
      const ghost = ghosts.ghostAt(state, 1, true);
      const { pip } = best.arena;
      if (state.phase !== "playing") {
        expect(ghost).toBeNull();
      } else if (pip.x < 0.35) {
        // It makes room for Pip.
        expect(ghost).toBeNull();
      } else if (ghost !== null) {
        seen += 1;
        expect(Math.abs(ghost.x - pip.x)).toBeLessThan(0.2);
        expect(ghost.y).toBe(5);
        expect(ghost.facing).toBe("right");
      }
    }
    expect(seen).toBeGreaterThan(20);

    // Between two Ticks it is between two places, and it leaves after its clear.
    for (let i = 0; i < 60; i += 1) {
      const stepped = stepSimulation(state, { move: null, push: false });
      ghosts.observe(state, stepped, true);
      state = stepped.state;
    }
    expect(ghosts.ghostAt(state, 1, true)).toBeNull();
  });

  it("keeps only the fastest clear", () => {
    const storage = memoryStorage();
    const ghosts = new GhostRuns(storage);
    const slow = ghosts.timeOf(last(play(ghosts, { wait: 40 })), true);
    const fast = ghosts.timeOf(last(play(ghosts)), true);
    expect(fast?.bestTicks).toBe(slow?.ticks);
    expect(fast?.ticks).toBe((slow?.ticks ?? 0) - 40);
    const saved = storage.raw;
    const slower = ghosts.timeOf(last(play(ghosts, { wait: 8 })), true);
    expect(slower?.bestTicks).toBe(fast?.ticks);
    expect(storage.raw).toBe(saved);
  });

  it("times a clear of more than five minutes, but doesn't keep it", () => {
    const storage = memoryStorage();
    const ghosts = new GhostRuns(storage);
    const states = play(ghosts, { wait: 5 * 60 * 60 });
    expect(ghosts.timeOf(last(states), true)?.ticks).toBeGreaterThan(18_000);
    expect(ghosts.timeOf(start(), true)?.bestTicks).toBeNull();
    expect(storage.raw).toBeNull();
  });

  it("takes no Run of an Agent or a Replay, and shows none during one", () => {
    const storage = memoryStorage();
    const ghosts = new GhostRuns(storage);
    const states = play(ghosts, { byPlayer: false });
    expect(storage.raw).toBeNull();
    expect(ghosts.timeOf(last(states), true)).toBeNull();
    play(ghosts);
    expect(storage.raw).not.toBeNull();
    expect(ghosts.timeOf(start(), false)).toBeNull();

    // Half way through a Run that somebody else takes over.
    let state = start();
    for (let i = 0; i < 40; i += 1) {
      const stepped = stepSimulation(state, { move: null, push: false });
      ghosts.observe(state, stepped, true);
      state = stepped.state;
    }
    expect(ghosts.ghostAt(state, 1, true)).not.toBeNull();
    expect(ghosts.ghostAt(state, 1, false)).toBeNull();
  });

  it("races the player against the Agent, whose clears are kept apart", () => {
    const store = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    };
    const player = new GhostRuns(storage);
    const agent = new GhostRuns(storage, AGENT_GHOSTS_STORAGE_KEY);
    // For the Agent's own book it is the one that counts.
    play(agent);
    expect([...store.keys()]).toEqual([AGENT_GHOSTS_STORAGE_KEY]);
    expect(player.bestTicksOf("classic-01")).toBeNull();

    let state = start();
    for (let i = 0; i < 40; i += 1) {
      const stepped = stepSimulation(state, { move: null, push: false });
      player.observe(state, stepped, true);
      agent.observe(state, stepped, false);
      state = stepped.state;
    }
    expect(player.ghostAt(state, 1, true)).toBeNull();
    expect(player.ghostAt(state, 1, true, agent)?.y).toBe(5);
    expect(player.ghostAt(state, 1, false, agent)).toBeNull();
  });

  it("counts a Level that was handed over before the clock started", () => {
    const agent = new GhostRuns(null);
    let state = start();
    for (let i = 0; i < 200 && state.phase !== "level_clear"; i += 1) {
      const stepped = stepSimulation(state, {
        move: i < 10 ? null : "right",
        push: state.arena.pip.x > 2.9,
      });
      agent.observe(state, stepped, state.phase !== "ready");
      state = stepped.state;
    }
    expect(agent.bestTicksOf("classic-01")).not.toBeNull();
  });

  it("meets a clear that another tab saved, from the next Level start on", () => {
    const storage = memoryStorage();
    const here = new GhostRuns(storage);
    play(new GhostRuns(storage));
    expect(here.bestTicksOf("classic-01")).toBeNull();
    const state = start();
    here.observe(
      state,
      stepSimulation(state, { move: null, push: false }),
      true,
    );
    expect(here.bestTicksOf("classic-01")).not.toBeNull();
  });

  it("jumps back with Pip instead of swimming there", () => {
    const point = (x: number): string =>
      (x * 20).toString(36).padStart(2, "0") + "00";
    const ghosts = new GhostRuns(
      memoryStorage(
        JSON.stringify({
          rulesVersion: SIM_RULES_VERSION,
          levels: {
            "classic-01": { ticks: 60, path: point(9) + point(3) + point(4) },
          },
        }),
      ),
    );
    const places: (readonly [number, string, boolean])[] = [];
    let state = start();
    for (let i = 0; i < 10 + 12; i += 1) {
      const stepped = stepSimulation(state, { move: null, push: false });
      ghosts.observe(state, stepped, true);
      state = stepped.state;
      const ghost = ghosts.ghostAt(state, 1, true);
      if (ghost !== null) {
        places.push([ghost.x, ghost.facing, ghost.moving]);
      }
    }
    expect(places[0]).toEqual([9, "up", false]);
    expect(places.filter(([x]) => x > 4 && x < 9)).toEqual([]);
    expect(places).toContainEqual([3.5, "right", true]);
    expect(places.at(-1)).toEqual([4, "right", false]);
  });

  it("reads only ghosts of these rules, and one broken Level spoils no other", () => {
    const best = (stored: unknown): number | null | undefined =>
      new GhostRuns(memoryStorage(JSON.stringify(stored))).timeOf(start(), true)
        ?.bestTicks;
    const good = { ticks: 90, path: "00000100" };
    const stored = (levels: unknown, rulesVersion = SIM_RULES_VERSION) => ({
      rulesVersion,
      levels,
    });
    expect(best(stored({ "classic-01": good, "classic-02": 7 }))).toBe(90);
    expect(best(stored({ "classic-01": good }, "0.0.1"))).toBeNull();
    // After a change to a Level or a speed, empty this list: old ghosts could swim through
    // walls. If the change leaves both alone, add the version before it.
    expect({ now: SIM_RULES_VERSION, alsoFine: EQUALLY_FAST_RULES }).toEqual({
      now: "0.3.0",
      alsoFine: ["0.2.4"],
    });
    // Bank Shots only changed the points, so best times from before still count.
    expect(best(stored({ "classic-01": good }, "0.2.4"))).toBe(90);
    expect(best(stored({ "classic-01": { ...good, path: "<b>" } }))).toBeNull();
    expect(best(stored({ "classic-01": { ...good, ticks: -4 } }))).toBeNull();
    expect(
      new GhostRuns(memoryStorage("{broken")).timeOf(start(), true)?.bestTicks,
    ).toBeNull();
  });

  it("keeps a faster ghost of another tab, and still races when nothing can be saved", () => {
    const storage = memoryStorage();
    const ghosts = new GhostRuns(storage);
    const other = {
      rulesVersion: SIM_RULES_VERSION,
      levels: {
        "classic-01": { ticks: 1, path: "0000" },
        "showcase-01": { ticks: 9, path: "0000" },
      },
    };
    storage.raw = JSON.stringify(other);
    const time = ghosts.timeOf(last(play(ghosts)), true);
    expect(time?.bestTicks).toBe(1);
    expect(JSON.parse(storage.raw)).toEqual(other);

    const blocked = new GhostRuns({
      getItem: () => null,
      setItem: () => {
        throw new Error("blocked");
      },
    });
    play(blocked);
    expect(blocked.timeOf(start(), true)?.bestTicks).toBeGreaterThan(0);
    expect(GHOSTS_STORAGE_KEY).toBe("tide_poppers_ghosts_v1");
  });
});
