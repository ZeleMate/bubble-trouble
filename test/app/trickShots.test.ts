import { describe, expect, it } from "vitest";

import type { StorageLike } from "../../src/app/hudState.js";
import { TRICK_LEVELS, trickPushesOf } from "../../src/app/trickLevels.js";
import { TrickShots } from "../../src/app/trickShots.js";
import {
  createInitialRunState,
  parseLevelDefinition,
  stepSimulation,
  type Intent,
} from "../../src/sim/index.js";
import { CLASSIC_01 } from "../../src/sim/levels/act1.js";
import { SOLUTIONS, TrickPlayer } from "../support/trickPlayer.js";
import { fewestPushes, pathTo, type Shot } from "../support/trickSolver.js";

const WAIT: Intent = { move: null, push: false };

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

describe("Trick Shots", () => {
  it("has ten valid Levels", () => {
    expect(TRICK_LEVELS).toHaveLength(10);
    for (const level of TRICK_LEVELS) {
      expect(parseLevelDefinition(level).ok, level.name).toBe(true);
    }
    expect(new Set(TRICK_LEVELS.map(({ id }) => id)).size).toBe(10);
    expect(trickPushesOf("classic-01")).toBeNull();
  });

  it.each(TRICK_LEVELS.map(({ name }, index) => [name, index] as const))(
    "%s is solved with all of its pushes",
    (_name, index) => {
      const shots = SOLUTIONS[index] ?? [];
      const tricks = new TrickShots(null);
      const player = new TrickPlayer(tricks, index);
      const { levelId } = player.state;
      expect(shots).toHaveLength(trickPushesOf(levelId) ?? 0);
      for (const [i, shot] of shots.entries()) {
        player.shoot(shot);
        expect(tricks.view(player.state)).toMatchObject({
          pushesLeft: shots.length - i - 1,
          missed: false,
        });
      }
      player.popTrapped();
      expect(player.state.phase).toBe("level_clear");
      expect(player.state.lives).toBeGreaterThanOrEqual(3);
      expect(tricks.hasSolved(levelId)).toBe(true);
    },
  );

  it.each(
    TRICK_LEVELS.map(
      ({ name, id }, index) => [name, index, trickPushesOf(id) ?? 0] as const,
    ).filter(([, , pushes]) => pushes > 1),
  )("%s can't be solved with fewer", (_name, index, pushes) => {
    const { state } = new TrickPlayer(new TrickShots(null), index);
    expect(fewestPushes(state, pushes - 1)).toBeNull();
  });

  it("has Enemies that hold still and don't even turn", () => {
    const player = new TrickPlayer(new TrickShots(null), 5);
    // They choose where to look on the first Tick.
    player.step(WAIT);
    const { enemies } = player.state.arena;
    for (let i = 0; i < 60 * 60; i += 1) {
      player.step(WAIT);
    }
    for (const [i, enemy] of player.state.arena.enemies.entries()) {
      expect(enemy.dir).toBe(enemies[i]?.dir);
      expect(enemy.x).toBeCloseTo(enemies[i]?.x ?? NaN, 1);
      expect(enemy.y).toBeCloseTo(enemies[i]?.y ?? NaN, 1);
    }
  });

  it("is missed when all pushes are spent and nothing moves any more", () => {
    const tricks = new TrickShots(null);
    const player = new TrickPlayer(tricks, 0);
    player.shoot([9, 8, "right"]);
    expect(tricks.view(player.state)).toMatchObject({
      pushesLeft: 0,
      missed: true,
    });
    expect(tricks.isRetryDue(player.state)).toBe(false);
    for (let i = 0; i < 60; i += 1) {
      player.step(WAIT);
    }
    expect(tricks.isRetryDue(player.state)).toBe(true);
    expect(tricks.hasSolved("trick-01")).toBe(false);
  });

  it("counts a popped Bubble, but not a Bubble that can't move", () => {
    const tricks = new TrickShots(null);
    const player = new TrickPlayer(tricks, 2);
    const shoot = (shot: Shot): number | undefined => {
      player.shoot(shot);
      return tricks.view(player.state)?.pushesLeft;
    };
    // The purple Bubble is at the edge already, and only a Clear one pops there.
    expect(shoot([9, 0, "up"])).toBe(2);
    expect(shoot([14, 10, "right"])).toBe(1);
    expect(shoot([15, 10, "right"])).toBe(0);
  });

  it("is missed with one push too many, even if that clears the Level", () => {
    const tricks = new TrickShots(null);
    const player = new TrickPlayer(tricks, 0);
    player.walk(pathTo(player.state, [9, 8, "right"]) ?? []);
    player.step({ move: "right", push: true });
    // The second push comes while the first Bubble still slides.
    const { state } = player;
    const stepped = stepSimulation(state, WAIT);
    tricks.observe(
      state,
      {
        state: stepped.state,
        events: [
          {
            type: "bubblePushed",
            tick: state.tick,
            entityId: 1,
            kind: "clear",
            x: 4,
            y: 4,
            dir: "right",
          },
          {
            type: "levelCleared",
            tick: state.tick,
            levelId: "trick-01",
            timeBonus: 0,
            score: 0,
          },
        ],
      },
      true,
    );
    expect(tricks.view(stepped.state)?.missed).toBe(true);
    expect(tricks.hasSolved("trick-01")).toBe(false);
  });

  it("is missed when Pip is hit", () => {
    const tricks = new TrickShots(null);
    const player = new TrickPlayer(tricks, 1);
    // The blue Bubble comes back, and Pip doesn't get out of the way.
    player.walk(pathTo(player.state, [5, 6, "right"]) ?? []);
    player.step({ move: "right", push: true });
    for (let i = 0; i < 120 && player.state.phase === "playing"; i += 1) {
      player.step(WAIT);
    }
    expect(player.state.phase).toBe("player_dying");
    expect(tricks.view(player.state)?.missed).toBe(true);
    // The next try comes before Pip is back.
    for (let i = 0; i < 60; i += 1) {
      player.step(WAIT);
    }
    expect(player.state.phase).toBe("player_dying");
    expect(tricks.isRetryDue(player.state)).toBe(true);
  });

  it("remembers what the player solved, and nobody else", () => {
    const storage = memoryStorage();
    const tricks = new TrickShots(storage);
    expect(tricks.nextIndex()).toBe(0);
    new TrickPlayer(tricks, 0, false).shoot([3, 4, "right"]);
    expect(storage.raw).toBeNull();

    new TrickPlayer(tricks, 0).shoot([3, 4, "right"]);
    expect(tricks.nextIndex()).toBe(1);
    // Another tab solves the next one.
    const other = new TrickShots(storage);
    new TrickPlayer(other, 1).shoot([5, 6, "right"]);
    new TrickPlayer(tricks, 3).shoot([7, 3, "right"]);
    expect(JSON.parse(storage.raw ?? "")).toEqual([
      "trick-01",
      "trick-02",
      "trick-04",
    ]);
    expect(new TrickShots(storage).nextIndex()).toBe(2);

    const all = memoryStorage(JSON.stringify(TRICK_LEVELS.map(({ id }) => id)));
    expect(new TrickShots(all).nextIndex()).toBe(0);
  });

  it("plays on with a broken or blocked storage", () => {
    const blocked: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    for (const storage of [blocked, memoryStorage("{"), memoryStorage("3")]) {
      const tricks = new TrickShots(storage);
      new TrickPlayer(tricks, 0).shoot([3, 4, "right"]);
      expect(tricks.hasSolved("trick-01")).toBe(true);
    }
  });

  it("says nothing about other Levels", () => {
    const tricks = new TrickShots(null);
    const state = createInitialRunState([CLASSIC_01], {
      mode: "classic",
      seed: 1,
    });
    tricks.observe(state, stepSimulation(state, WAIT), true);
    expect(tricks.view(state)).toBeNull();
    expect(tricks.isRetryDue(state)).toBe(false);
  });
});
