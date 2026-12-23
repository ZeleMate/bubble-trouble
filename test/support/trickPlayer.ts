import { expect } from "vitest";

import { TRICK_LEVELS } from "../../src/app/trickLevels.js";
import type { TrickShots } from "../../src/app/trickShots.js";
import {
  createInitialRunState,
  stepSimulation,
  type CardinalDir,
  type Intent,
  type RunState,
} from "../../src/sim/index.js";
import { hidingPath, isStill, pathTo, type Shot } from "./trickSolver.js";

/** One way to solve each: the cell of the Bubble, and where to push it. */
export const SOLUTIONS: readonly (readonly Shot[])[] = [
  [[3, 4, "right"]],
  [[5, 6, "right"]],
  [
    [6, 5, "right"],
    [15, 5, "down"],
  ],
  [[7, 3, "right"]],
  [[5, 9, "down"]],
  [
    [10, 3, "left"],
    [11, 4, "up"],
  ],
  [
    [12, 2, "up"],
    [12, 0, "left"],
    [2, 7, "up"],
  ],
  [
    [8, 2, "right"],
    [9, 4, "left"],
    [11, 9, "left"],
  ],
  [
    [8, 6, "right"],
    [2, 7, "up"],
    [2, 0, "right"],
  ],
  [
    [13, 6, "up"],
    [13, 0, "left"],
    [7, 4, "up"],
    [1, 1, "right"],
  ],
];

const WAIT: Intent = { move: null, push: false };

/** Plays a Trick Shot like a player: with keys only, one Tick after the other. */
export class TrickPlayer {
  /** Everything that the player did, Tick by Tick. */
  readonly intents: Intent[] = [];
  state: RunState;

  constructor(
    readonly tricks: TrickShots,
    levelIndex: number,
    private readonly byPlayer = true,
  ) {
    this.state = createInitialRunState(TRICK_LEVELS, {
      mode: "classic",
      seed: 1,
      startLevelIndex: levelIndex,
    });
    while (this.state.phase === "ready") {
      this.step(WAIT);
    }
  }

  step(intent: Intent): void {
    this.intents.push(intent);
    const stepped = stepSimulation(this.state, intent);
    this.tricks.observe(this.state, stepped, this.byPlayer);
    this.state = stepped.state;
  }

  walk(path: readonly CardinalDir[]): void {
    for (const move of path) {
      const { x, y } = this.state.arena.pip;
      const isThere = (): boolean => {
        const { pip } = this.state.arena;
        return Math.abs(pip.x - x) + Math.abs(pip.y - y) >= 0.999;
      };
      for (let i = 0; i < 30 && !isThere(); i += 1) {
        this.step({ move, push: false });
      }
    }
  }

  shoot([x, y, dir]: Shot): void {
    const path = pathTo(this.state, [x, y, dir]);
    expect(path, `a way to ${String(x)}, ${String(y)}`).not.toBeNull();
    this.walk(path ?? []);
    this.step({ move: dir, push: true });
    this.walk(hidingPath(this.state));
    const isOver = (): boolean =>
      this.state.phase !== "playing" || isStill(this.state);
    for (let i = 0; i < 400 && !isOver(); i += 1) {
      this.step(WAIT);
    }
  }

  /** Swim to everyone who is trapped, and pop them. */
  popTrapped(): void {
    for (let i = 0; i < 20; i += 1) {
      const ways = this.state.arena.enemies
        .filter(({ state }) => state === "trapped")
        .flatMap(({ x, y }) =>
          (["up", "down", "left", "right"] as const).flatMap((dir) => {
            const cell = [Math.round(x), Math.round(y), dir] as const;
            const path = pathTo(this.state, cell);
            return path === null ? [] : [{ path, dir }];
          }),
        )
        .sort((a, b) => a.path.length - b.path.length);
      const [nearest] = ways;
      if (nearest === undefined) {
        return;
      }
      this.walk(nearest.path);
      this.step({ move: nearest.dir, push: true });
      for (let wait = 0; wait < 8; wait += 1) {
        this.step(WAIT);
      }
    }
  }
}
