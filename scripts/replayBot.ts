/**
 * A search-based player for recording golden Replays.
 *
 * The simulation is pure and deterministic, so the bot can try a move from any
 * state, look at what happened and keep the best one. A move ("Macro") walks Pip
 * along a path of open cells, optionally waits, optionally pushes, then waits for
 * things to settle. Each decision runs a small beam search over Macros a few moves
 * deep, commits the first Macro of the best line and searches again.
 *
 * Nothing here is random: ties are broken by candidate order, so the same Levels,
 * seed and goals always give the same inputs.
 */
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createInitialRunState,
  stepSimulation,
  type CardinalDir,
  type GridCoord,
  type Intent,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../src/index.js";

const IDLE: Intent = { move: null, push: false };
const DIRS: readonly CardinalDir[] = ["up", "down", "left", "right"];
const DELTA: Readonly<Record<CardinalDir, GridCoord>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/** What the goals see of one simulation tick. */
export interface TickView {
  /** The Level the tick was played on (the state before the step). */
  readonly levelId: string;
  readonly before: RunState;
  readonly after: RunState;
  readonly events: readonly SimEvent[];
}

/**
 * One thing a Replay must show. Progress starts at 0 and is folded over every
 * tick; it is met at `target` or above and failed for good below 0.
 */
export interface ReplayGoal {
  readonly name: string;
  readonly target: number;
  /** When set, the goal must be met before this Level is cleared. */
  readonly levelId?: string;
  readonly update: (progress: number, tick: TickView) => number;
  /** Optional hint that steers the search towards the goal while it is unmet. */
  readonly shape?: (state: RunState) => number;
}

export interface BotSpec {
  readonly levels: readonly LevelDefinition[];
  readonly mode: RunState["mode"];
  readonly levelId: string;
  readonly seed: number;
  readonly endAt: "level_clear" | "run_won";
  readonly goals: readonly ReplayGoal[];
  /** Give up after this many ticks. */
  readonly maxTicks: number;
  /** Optional extra score for any state, added to the built-in one. */
  readonly shape?: (state: RunState) => number;
}

export type BotResult =
  | { readonly ok: true; readonly intents: readonly Intent[] }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly unmetGoals: readonly string[];
    };

interface Macro {
  readonly path: readonly GridCoord[];
  readonly preWait: number;
  readonly push: CardinalDir | null;
  readonly postWait: number;
}

interface SearchNode {
  readonly state: RunState;
  readonly progress: readonly number[];
  readonly failed: string | null;
  readonly deaths: number;
  readonly ticks: number;
  readonly ended: boolean;
}

interface MacroOutcome {
  readonly node: SearchNode;
  readonly intents: readonly Intent[];
}

const BEAM_WIDTH = 4;
const SEARCH_DEPTH = 3;
/** How deep the search may look once the goals have stalled. */
const MAX_SEARCH_DEPTH = 5;
/** Macros without goal progress before the search looks 2 Macros deeper. */
const STALL_MACROS = 8;
const MAX_PATH_STEPS = 12;
const WALK_STALL_TICKS = 30;
const SETTLE_TICKS = 24;
/** Untried Macros the search may go back to at each step. */
const ALTERNATIVES_PER_FRAME = 3;
/** How many times one recording may go back before it gives up. */
const MAX_BACKTRACKS = 400;
/** The furthest one failure sends the search back, in Macros. */
const MAX_JUMP = 16;
/**
 * Decisions one seed may take before the recorder moves on to the next seed;
 * a seed that needs more has usually spent what its goals needed.
 */
const MAX_DECISIONS = 1_500;

function cellKey(x: number, y: number): number {
  return y * ARENA_WIDTH + x;
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < ARENA_WIDTH && y < ARENA_HEIGHT;
}

function isBossCell(state: RunState, x: number, y: number): boolean {
  const boss = state.arena.boss;
  return (
    boss !== undefined &&
    boss.hp > 0 &&
    x >= boss.anchorX &&
    x < boss.anchorX + boss.width &&
    y >= boss.anchorY &&
    y < boss.anchorY + boss.height
  );
}

function isOpen(state: RunState, x: number, y: number): boolean {
  return (
    inBounds(x, y) &&
    state.arena.walls[y]?.[x] !== true &&
    (state.arena.bubbles.resting[y]?.[x] ?? null) === null &&
    !isBossCell(state, x, y)
  );
}

/** Shortest paths over open floor from Pip's cell, at most MAX_PATH_STEPS long. */
function reachableCells(state: RunState): Map<number, GridCoord[]> {
  const start = {
    x: Math.round(state.arena.pip.x),
    y: Math.round(state.arena.pip.y),
  };
  const paths = new Map<number, GridCoord[]>([[cellKey(start.x, start.y), []]]);
  const queue: GridCoord[] = [start];
  for (const cell of queue) {
    const path = paths.get(cellKey(cell.x, cell.y)) ?? [];
    if (path.length >= MAX_PATH_STEPS) {
      continue;
    }
    for (const dir of DIRS) {
      const nx = cell.x + DELTA[dir].x;
      const ny = cell.y + DELTA[dir].y;
      const key = cellKey(nx, ny);
      if (paths.has(key) || !isOpen(state, nx, ny)) {
        continue;
      }
      paths.set(key, [...path, { x: nx, y: ny }]);
      queue.push({ x: nx, y: ny });
    }
  }
  return paths;
}

function activeEnemies(state: RunState): RunState["arena"]["enemies"] {
  return state.arena.enemies.filter((e) => e.state === "active");
}

function nearestEnemyDistance(state: RunState, x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (const enemy of activeEnemies(state)) {
    best = Math.min(best, Math.abs(enemy.x - x) + Math.abs(enemy.y - y));
  }
  return best;
}

/** Every Macro worth trying from this state, in a fixed order. */
function generateMacros(state: RunState): Macro[] {
  const macros: Macro[] = [];
  const paths = reachableCells(state);
  const seen = new Set<string>();
  const add = (macro: Macro): void => {
    const key = `${macro.path.map((c) => cellKey(c.x, c.y)).join(",")}|${String(macro.preWait)}|${String(macro.push)}|${String(macro.postWait)}`;
    if (!seen.has(key)) {
      seen.add(key);
      macros.push(macro);
    }
  };

  // Push every pushable thing next to a reachable cell: Bubbles and trapped Enemies.
  const targets = new Set<number>();
  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      if ((state.arena.bubbles.resting[y]?.[x] ?? null) !== null) {
        targets.add(cellKey(x, y));
      }
    }
  }
  for (const enemy of state.arena.enemies) {
    if (enemy.state === "trapped" || enemy.state === "incubating") {
      targets.add(cellKey(Math.round(enemy.x), Math.round(enemy.y)));
    }
  }
  const sortedPaths = [...paths.entries()].sort((a, b) => a[0] - b[0]);
  for (const [key, path] of sortedPaths) {
    const x = key % ARENA_WIDTH;
    const y = Math.floor(key / ARENA_WIDTH);
    for (const dir of DIRS) {
      const tx = x + DELTA[dir].x;
      const ty = y + DELTA[dir].y;
      if (!inBounds(tx, ty) || !targets.has(cellKey(tx, ty))) {
        continue;
      }
      for (const preWait of [0, 18, 42]) {
        add({ path, preWait, push: dir, postWait: SETTLE_TICKS });
      }
    }
  }

  // Meet each rising Drifter in its column.
  for (const drifter of state.arena.drifters) {
    const column = Math.round(drifter.x);
    for (let y = Math.floor(drifter.y) - 1; y >= 0; y -= 1) {
      const path = paths.get(cellKey(column, y));
      if (path !== undefined) {
        add({ path, preWait: 0, push: null, postWait: 30 });
      }
    }
  }

  // Get away: the reachable cells furthest from active Enemies.
  const safest = sortedPaths
    .map(([key, path]) => ({
      path,
      dist: nearestEnemyDistance(
        state,
        key % ARENA_WIDTH,
        Math.floor(key / ARENA_WIDTH),
      ),
    }))
    .sort((a, b) => b.dist - a.dist)
    .slice(0, 4);
  for (const { path } of safest) {
    add({ path, preWait: 0, push: null, postWait: 12 });
  }

  // Stay put.
  add({ path: [], preWait: 0, push: null, postWait: 24 });
  add({ path: [], preWait: 0, push: null, postWait: 60 });
  return macros;
}

function enemiesLeft(state: RunState): number {
  let left = 0;
  for (const enemy of state.arena.enemies) {
    if (enemy.state === "active" || enemy.state === "incubating") {
      left += 1;
    } else if (enemy.state === "trapped") {
      left += 0.5;
    }
  }
  return left;
}

/**
 * Advances a node by one tick, folding the tick into goal progress, and
 * reports whether the recording reached its end.
 */
function advance(
  spec: BotSpec,
  node: SearchNode,
  intent: Intent,
): { readonly node: SearchNode; readonly events: readonly SimEvent[] } {
  const before = node.state;
  const result = stepSimulation(before, intent);
  const view: TickView = {
    levelId: before.levelId,
    before,
    after: result.state,
    events: result.events,
  };
  let failed = node.failed;
  const progress = spec.goals.map((goal, i) => {
    const prev = node.progress[i] ?? 0;
    const next = prev < 0 ? prev : goal.update(prev, view);
    if (next < 0 && failed === null) {
      failed = goal.name;
    }
    return next;
  });
  let deaths = node.deaths;
  let ended = node.ended;
  for (const event of result.events) {
    if (event.type === "pipDied") {
      deaths += 1;
    } else if (event.type === "levelCleared") {
      spec.goals.forEach((goal, i) => {
        if (
          goal.levelId === event.levelId &&
          (progress[i] ?? 0) < goal.target &&
          failed === null
        ) {
          failed = `${goal.name} (Level was cleared first)`;
        }
      });
      if (spec.endAt === "level_clear" && event.levelId === spec.levelId) {
        ended = true;
      }
    } else if (event.type === "runWon" && spec.endAt === "run_won") {
      ended = true;
    } else if (event.type === "gameOver" && failed === null) {
      failed = "Pip lost every life";
    }
  }
  return {
    node: {
      state: result.state,
      progress,
      failed,
      deaths,
      ticks: node.ticks + 1,
      ended,
    },
    events: result.events,
  };
}

/** Drives Pip towards the centre of `target`, one tick at a time. */
function stepTowards(state: RunState, target: GridCoord): Intent | null {
  const dx = target.x - state.arena.pip.x;
  const dy = target.y - state.arena.pip.y;
  const near = 0.04;
  if (Math.abs(dx) <= near && Math.abs(dy) <= near) {
    return null;
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { move: dx > 0 ? "right" : "left", push: false };
  }
  return { move: dy > 0 ? "down" : "up", push: false };
}

function isPlaying(node: SearchNode): boolean {
  return (
    node.state.phase === "playing" &&
    node.state.arena.pip.alive &&
    !node.ended &&
    node.failed === null
  );
}

/** Plays one Macro closed-loop against the simulation. */
function runMacro(
  spec: BotSpec,
  start: SearchNode,
  macro: Macro,
): MacroOutcome {
  let node = start;
  const intents: Intent[] = [];
  const play = (intent: Intent): void => {
    node = advance(spec, node, intent).node;
    intents.push(intent);
  };

  for (const cell of macro.path) {
    let stalled = 0;
    let lastPos = `${String(node.state.arena.pip.x)},${String(node.state.arena.pip.y)}`;
    for (;;) {
      if (!isPlaying(node)) {
        return { node, intents };
      }
      const intent = stepTowards(node.state, cell);
      if (intent === null) {
        break;
      }
      play(intent);
      const pos = `${String(node.state.arena.pip.x)},${String(node.state.arena.pip.y)}`;
      stalled = pos === lastPos ? stalled + 1 : 0;
      lastPos = pos;
      if (stalled >= WALK_STALL_TICKS) {
        return { node, intents };
      }
    }
  }
  for (let i = 0; i < macro.preWait && isPlaying(node); i += 1) {
    play(IDLE);
  }
  if (macro.push !== null && isPlaying(node)) {
    play({ move: macro.push, push: true });
  }
  for (let i = 0; i < macro.postWait && isPlaying(node); i += 1) {
    play(IDLE);
  }
  return { node, intents };
}

function goalScore(spec: BotSpec, node: SearchNode): number {
  let score = 0;
  spec.goals.forEach((goal, i) => {
    const progress = node.progress[i] ?? 0;
    if (progress >= goal.target) {
      score += 200_000;
    } else {
      score += (60_000 * Math.max(0, progress)) / goal.target;
      score += goal.shape?.(node.state) ?? 0;
    }
  });
  return score;
}

function scoreNode(spec: BotSpec, node: SearchNode): number {
  if (node.failed !== null) {
    return -1e12;
  }
  const { state } = node;
  let score = goalScore(spec, node);
  if (node.ended) {
    score += 1e9;
  }
  score += 50_000 * state.levelIndex;
  if (state.phase === "level_clear" || state.phase === "run_won") {
    score += 50_000;
  }
  // While this Level still owes goals, clearing it would fail them, so the
  // search does not reward trapping Enemies and leaves room to set goals up.
  const levelOwesGoals = spec.goals.some(
    (goal, i) =>
      goal.levelId === state.levelId && (node.progress[i] ?? 0) < goal.target,
  );
  if (!levelOwesGoals) {
    score -= 4_000 * enemiesLeft(state);
  }
  score -= 12_000 * (state.arena.boss?.hp ?? 0);
  score -= 150_000 * node.deaths;
  if (state.arena.pip.alive && state.arena.pip.invulnTicks <= 0) {
    const pip = state.arena.pip;
    const dist = nearestEnemyDistance(state, pip.x, pip.y);
    if (dist < 3) {
      score -= 3_000 * (3 - dist);
    }
  }
  score -= node.ticks;
  score += spec.shape?.(state) ?? 0;
  return score;
}

/** True while a goal with a steering hint is unmet on the Level being played. */
function owesSteeredGoal(spec: BotSpec, node: SearchNode): boolean {
  return spec.goals.some(
    (goal, i) =>
      goal.shape !== undefined &&
      goal.levelId === node.state.levelId &&
      (node.progress[i] ?? 0) < goal.target,
  );
}

/** Runs non-playing phases (Ready, dying, Level clear) until Pip can act again. */
function settle(
  spec: BotSpec,
  node: SearchNode,
  intents: Intent[],
): SearchNode {
  let current = node;
  while (
    !current.ended &&
    current.failed === null &&
    (current.state.phase !== "playing" || !current.state.arena.pip.alive) &&
    current.state.phase !== "game_over" &&
    current.state.phase !== "run_won"
  ) {
    current = advance(spec, current, IDLE).node;
    intents.push(IDLE);
  }
  return current;
}

/** Ranks the Macros by their best line, `depthLimit` Macros deep, best first. */
function rankMacros(
  spec: BotSpec,
  root: SearchNode,
  depthLimit: number,
): Macro[] {
  const firstMacros = generateMacros(root.state);
  if (firstMacros.length === 0) {
    return [];
  }
  interface Line {
    readonly first: number;
    readonly node: SearchNode;
    readonly score: number;
  }
  let layer: Line[] = firstMacros.map((macro, first) => {
    const { node } = runMacro(spec, root, macro);
    return { first, node, score: scoreNode(spec, node) };
  });
  const bestByFirst = layer.map((line) => line.score);

  for (let depth = 1; depth < depthLimit; depth += 1) {
    const beam = [...layer]
      .filter(
        (line) => isPlaying(line.node) || line.node.state.phase !== "game_over",
      )
      .sort((a, b) => b.score - a.score || a.first - b.first)
      .slice(0, BEAM_WIDTH);
    const next: Line[] = [];
    for (const line of beam) {
      const settledIntents: Intent[] = [];
      const base = settle(spec, line.node, settledIntents);
      if (!isPlaying(base)) {
        continue;
      }
      for (const macro of generateMacros(base.state)) {
        const { node } = runMacro(spec, base, macro);
        const score = scoreNode(spec, node);
        next.push({ first: line.first, node, score });
        bestByFirst[line.first] = Math.max(
          bestByFirst[line.first] ?? score,
          score,
        );
      }
    }
    if (next.length === 0) {
      break;
    }
    layer = next;
  }

  return firstMacros
    .map((macro, i) => ({ macro, score: bestByFirst[i] ?? -Infinity, i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((entry) => entry.macro);
}

/** Plays the spec's Level(s) and returns the inputs, or why it couldn't. */
export function playForGoals(spec: BotSpec): BotResult {
  const startLevelIndex = spec.levels.findIndex(
    (level) => level.id === spec.levelId && level.mode === spec.mode,
  );
  if (startLevelIndex < 0) {
    return {
      ok: false,
      reason: `Level "${spec.levelId}" is not in the ${spec.mode} Levels`,
      unmetGoals: spec.goals.map((g) => g.name),
    };
  }
  const state = createInitialRunState(spec.levels, {
    mode: spec.mode,
    seed: spec.seed,
    startLevelIndex,
  });
  let node: SearchNode = {
    state,
    progress: spec.goals.map(() => 0),
    failed: null,
    deaths: 0,
    ticks: 0,
    ended: false,
  };
  const intents: Intent[] = [];
  const unmet = (): string[] =>
    spec.goals
      .filter((goal, i) => (node.progress[i] ?? 0) < goal.target)
      .map((goal) => goal.name);

  // Every chosen Macro leaves a frame. When a line fails (a goal fails, Pip
  // dies, or the end comes with goals unmet) the search goes back to the
  // latest frame with an untried alternative and plays that instead.
  interface Frame {
    readonly node: SearchNode;
    readonly intentCount: number;
    readonly ranked: readonly Macro[];
    next: number;
  }
  const frames: Frame[] = [];
  let backtracks = 0;
  const playMacro = (macro: Macro): void => {
    const outcome = runMacro(spec, node, macro);
    node = outcome.node;
    intents.push(...outcome.intents);
    if (outcome.intents.length === 0) {
      node = advance(spec, node, IDLE).node;
      intents.push(IDLE);
    }
  };
  // Repeated failures go back further each time, up to MAX_JUMP Macros, so a
  // mistake made several Macros earlier can still be undone.
  let jump = 1;
  let decisions = 0;
  let bestGoalScore = -Infinity;
  let stalledMacros = 0;
  let metGoals = 0;
  const backtrack = (): boolean => {
    if (backtracks >= MAX_BACKTRACKS) {
      return false;
    }
    for (let i = 1; i < jump && frames.length > 1; i += 1) {
      frames.pop();
    }
    jump = Math.min(MAX_JUMP, jump * 2);
    for (
      let frame = frames.at(-1);
      frame !== undefined;
      frame = frames.at(-1)
    ) {
      if (frame.next < Math.min(ALTERNATIVES_PER_FRAME, frame.ranked.length)) {
        const macro = frame.ranked[frame.next];
        frame.next += 1;
        if (macro !== undefined) {
          backtracks += 1;
          node = frame.node;
          intents.length = frame.intentCount;
          playMacro(macro);
          return true;
        }
      }
      frames.pop();
    }
    return false;
  };

  for (;;) {
    const lineFailed =
      node.failed !== null ||
      node.deaths > 0 ||
      (node.ended && unmet().length > 0);
    if (lineFailed) {
      const reason =
        node.failed !== null
          ? `failed: ${node.failed}`
          : node.ended
            ? "reached the end without meeting every goal"
            : "Pip died";
      const missing = unmet();
      if (!backtrack()) {
        if (node.failed === null && !node.ended && node.deaths > 0) {
          // Out of alternatives: accept the death and play on.
          frames.length = 0;
          node = { ...node, deaths: 0 };
          continue;
        }
        return { ok: false, reason, unmetGoals: missing };
      }
      continue;
    }
    if (node.ended) {
      return { ok: true, intents };
    }
    const met = spec.goals.length - unmet().length;
    if (met > metGoals) {
      metGoals = met;
      jump = 1;
    }
    if (intents.length >= spec.maxTicks) {
      return {
        ok: false,
        reason: `ran out of time after ${String(spec.maxTicks)} ticks`,
        unmetGoals: unmet(),
      };
    }
    if (!isPlaying(node)) {
      node = settle(spec, node, intents);
      continue;
    }
    // When a steered goal of this Level stops moving, look further ahead to
    // get past the snag. Goals without a steering hint (such as counting
    // bounces) come from ordinary play, so they never pay for the deep search.
    const goalNow = goalScore(spec, node);
    if (goalNow > bestGoalScore) {
      bestGoalScore = goalNow;
      stalledMacros = 0;
    } else {
      stalledMacros += 1;
    }
    const depthLimit = owesSteeredGoal(spec, node)
      ? Math.min(
          MAX_SEARCH_DEPTH,
          SEARCH_DEPTH + 2 * Math.floor(stalledMacros / STALL_MACROS),
        )
      : SEARCH_DEPTH;
    decisions += 1;
    if (decisions > MAX_DECISIONS) {
      return {
        ok: false,
        reason: `gave up after ${String(MAX_DECISIONS)} decisions`,
        unmetGoals: unmet(),
      };
    }
    const ranked = rankMacros(spec, node, depthLimit);
    const first = ranked[0];
    if (first === undefined) {
      node = advance(spec, node, IDLE).node;
      intents.push(IDLE);
      continue;
    }
    frames.push({ node, intentCount: intents.length, ranked, next: 1 });
    playMacro(first);
  }
}
