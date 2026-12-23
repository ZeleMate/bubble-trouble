import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  stepSimulation,
  type CardinalDir,
  type Intent,
  type RunState,
} from "../../src/sim/index.js";

/** The cell of a Bubble, and where to push it. */
export type Shot = readonly [x: number, y: number, dir: CardinalDir];

const DELTA: Readonly<Record<CardinalDir, readonly [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};
const DIRS = ["up", "down", "left", "right"] as const;
const WAIT: Intent = { move: null, push: false };
const TICKS_PER_CELL = 12;

/** Nothing slides, burns or explodes. */
export function isStill({ arena }: RunState): boolean {
  return (
    arena.bubbles.sliding.length === 0 &&
    arena.explosions.length === 0 &&
    arena.bubbles.resting.every((row) =>
      row.every((bubble) => bubble?.fuseTicksRemaining === undefined),
    )
  );
}

/** The shortest way from Pip to every cell that it can swim to, nearest first. */
function waysFrom({ arena }: RunState): ReadonlyMap<string, CardinalDir[]> {
  const taken = new Set(
    arena.enemies.map(({ x, y }) => `${x.toFixed(0)},${y.toFixed(0)}`),
  );
  const start = `${arena.pip.x.toFixed(0)},${arena.pip.y.toFixed(0)}`;
  const ways = new Map<string, CardinalDir[]>([[start, []]]);
  for (const [key, path] of ways) {
    const [x = 0, y = 0] = key.split(",").map(Number);
    for (const dir of DIRS) {
      const [dx, dy] = DELTA[dir];
      const next = `${String(x + dx)},${String(y + dy)}`;
      if (
        arena.walls[y + dy]?.[x + dx] === false &&
        arena.bubbles.resting[y + dy]?.[x + dx] === null &&
        !taken.has(next) &&
        !ways.has(next)
      ) {
        ways.set(next, [...path, dir]);
      }
    }
  }
  return ways;
}

function standFor([x, y, dir]: Shot): string {
  const [dx, dy] = DELTA[dir];
  return `${String(x - dx)},${String(y - dy)}`;
}

/** The way to where Pip has to be for this shot, or null if there is none. */
export function pathTo(
  state: RunState,
  shot: Shot,
): readonly CardinalDir[] | null {
  return waysFrom(state).get(standFor(shot)) ?? null;
}

/** The shortest way out of what a push has started. */
export function hidingPath(state: RunState): readonly CardinalDir[] {
  for (const path of waysFrom(state).values()) {
    let now = state;
    for (
      let i = 0;
      i < 400 && now.phase === "playing" && !isStill(now);
      i += 1
    ) {
      const move = path[Math.floor(i / TICKS_PER_CELL)] ?? null;
      now = stepSimulation(now, { move, push: false }).state;
    }
    if (now.phase !== "player_dying") {
      return path;
    }
  }
  return [];
}

/** The Arena after a push, once all is still. Nothing can hurt Pip, and time is no problem. */
function after(state: RunState, shot: Shot): RunState {
  const [x = 0, y = 0] = standFor(shot).split(",").map(Number);
  let now: RunState = {
    ...state,
    arena: {
      ...state.arena,
      pip: {
        ...state.arena.pip,
        x,
        y,
        facing: shot[2],
        invulnTicks: 1_000_000,
        pushCooldownTicks: 0,
      },
    },
  };
  now = stepSimulation(now, { move: null, push: true }).state;
  for (let i = 0; i < 600 && !isStill(now); i += 1) {
    now = stepSimulation(now, WAIT).state;
  }
  // Whoever is trapped takes no more push.
  return {
    ...now,
    arena: {
      ...now.arena,
      enemies: now.arena.enemies.filter(({ state: is }) => is !== "trapped"),
    },
  };
}

function layoutOf(state: RunState): string {
  const { bubbles, enemies } = state.arena;
  return [
    ...bubbles.resting.flat().map((bubble) => bubble?.kind ?? "."),
    ...enemies.map(({ x, y }) => `${x.toFixed(0)},${y.toFixed(0)}`),
    [...waysFrom(state).keys()].sort()[0],
  ].join(" ");
}

/**
 * The fewest pushes that clear the Level, or null if `limit` are not enough. Each push waits
 * until the one before has come to an end.
 */
export function fewestPushes(start: RunState, limit: number): number | null {
  const seen = new Set<string>();
  let states = [start];
  for (let pushes = 1; pushes <= limit; pushes += 1) {
    const next: RunState[] = [];
    for (const state of states) {
      const ways = waysFrom(state);
      for (let i = 0; i < ARENA_WIDTH * ARENA_HEIGHT * DIRS.length; i += 1) {
        const cell = Math.floor(i / DIRS.length);
        const x = cell % ARENA_WIDTH;
        const y = Math.floor(cell / ARENA_WIDTH);
        const dir = DIRS[i % DIRS.length] ?? "up";
        if (
          state.arena.bubbles.resting[y]?.[x] == null ||
          !ways.has(standFor([x, y, dir]))
        ) {
          continue;
        }
        const then = after(state, [x, y, dir]);
        if (then.arena.enemies.length === 0) {
          return pushes;
        }
        const layout = layoutOf(then);
        if (!seen.has(layout)) {
          seen.add(layout);
          next.push(then);
        }
      }
    }
    states = next;
  }
  return null;
}
