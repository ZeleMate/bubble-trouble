/**
 * `pnpm run replays:record [names...]` records the golden Replays by playing
 * for their goals (see scripts/replayBot.ts). With no names it records all of
 * them; a name is a Replay number ("03") or the start of its file name.
 * A Replay is written only when every goal is met; otherwise the command names
 * the Replay and the missing goals, leaves the old file alone and exits with 1.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  AgentRunAdapter,
  CLASSIC_CAMPAIGN_LEVELS,
  MAX_REPLAY_TICKS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  deserializeReplay,
  recordReplay,
  serializeReplay,
  stepSimulation,
  type AgentPlan,
  type Intent,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../src/index.js";
import { MockAgentTransport } from "../src/controllers/agentTransport/mock.js";
import { decodeIntentRuns } from "../src/controllers/replay/artifact.js";
import { verifyReplay } from "../src/controllers/replay/verify.js";
import { CLASSIC_01_AGENT_PLANS } from "../test/fixtures/classic01AgentPlans.js";
import { playForGoals, type ReplayGoal, type TickView } from "./replayBot.js";

export const DEFAULT_REPLAY_DIR = "test/fixtures/replays";
export const DEFAULT_SEED_ATTEMPTS = 8;

interface ReplaySpecBase {
  /** File name under the Replay directory, e.g. "01-classic-02-bounce-chain.replay.json". */
  readonly file: string;
  readonly levels: readonly LevelDefinition[];
  readonly mode: RunState["mode"];
  readonly levelId: string;
  readonly seed: number;
}

/** A Replay recorded by searching for inputs that meet its goals. */
export interface SearchReplaySpec extends ReplaySpecBase {
  readonly kind: "search";
  readonly endAt: "level_clear" | "run_won";
  readonly goals: readonly ReplayGoal[];
  readonly maxTicks?: number;
  /** Seeds to try, counting up from `seed` (default DEFAULT_SEED_ATTEMPTS). */
  readonly seedAttempts?: number;
}

/** A Replay recorded by running scripted Agent Plans through the AgentRunAdapter. */
export interface AgentPlansReplaySpec extends ReplaySpecBase {
  readonly kind: "agent_plans";
  readonly plans: readonly AgentPlan[];
  readonly goals: readonly ReplayGoal[];
}

/**
 * A Replay cut from the inputs already in its file: they are played until the
 * start Level is cleared and the rest is dropped. For a Replay the search
 * can't record yet; the goals are still checked.
 */
export interface TrimReplaySpec extends ReplaySpecBase {
  readonly kind: "trim_existing";
  readonly goals: readonly ReplayGoal[];
}

export type ReplaySpec =
  SearchReplaySpec | AgentPlansReplaySpec | TrimReplaySpec;

type EventOf<T extends SimEvent["type"]> = Extract<SimEvent, { type: T }>;

function eventsOf<T extends SimEvent["type"]>(
  tick: TickView,
  type: T,
): EventOf<T>[] {
  return tick.events.filter((e): e is EventOf<T> => e.type === type);
}

/** Every Jewel on the board, resting or sliding. */
function jewelsIn(state: RunState): { x: number; y: number }[] {
  const jewels: { x: number; y: number }[] = [];
  for (const row of state.arena.bubbles.resting) {
    for (const bubble of row) {
      if (bubble?.kind === "jewel") {
        jewels.push({ x: bubble.x, y: bubble.y });
      }
    }
  }
  // A pushed Jewel is sliding, not resting, until it stops.
  for (const bubble of state.arena.bubbles.sliding) {
    if (bubble.kind === "jewel") {
      jewels.push({ x: Math.round(bubble.x), y: Math.round(bubble.y) });
    }
  }
  return jewels;
}

/** Goal: an event matching `match` happens (on `levelId`, when given). */
export function eventGoal(
  name: string,
  match: (event: SimEvent, tick: TickView) => boolean,
  levelId?: string,
): ReplayGoal {
  return {
    name,
    target: 1,
    ...(levelId !== undefined ? { levelId } : {}),
    update: (progress, tick) =>
      progress >= 1 ||
      ((levelId === undefined || tick.levelId === levelId) &&
        tick.events.some((e) => match(e, tick)))
        ? 1
        : progress,
  };
}

/** Goal: events matching `match` happen at least `target` times. */
export function countGoal(
  name: string,
  target: number,
  match: (event: SimEvent, tick: TickView) => boolean,
  levelId?: string,
): ReplayGoal {
  return {
    name,
    target,
    ...(levelId !== undefined ? { levelId } : {}),
    update: (progress, tick) =>
      levelId === undefined || tick.levelId === levelId
        ? progress + tick.events.filter((e) => match(e, tick)).length
        : progress,
  };
}

function allLevelsCleared(levels: readonly LevelDefinition[]): ReplayGoal {
  return countGoal(
    `all ${String(levels.length)} Levels cleared`,
    levels.length,
    (e) => e.type === "levelCleared",
  );
}

/**
 * Steers towards a chain: keep Dynamite unspent, bring two within blast range
 * of each other, and best of all light one next to an unlit one.
 */
function dynamiteChainShape(state: RunState): number {
  const dynamite: {
    x: number;
    y: number;
    range: number;
    lit: boolean;
  }[] = [];
  for (const row of state.arena.bubbles.resting) {
    for (const bubble of row) {
      if (
        bubble?.kind === "dynamite_std" ||
        bubble?.kind === "dynamite_super"
      ) {
        dynamite.push({
          x: bubble.x,
          y: bubble.y,
          range: bubble.kind === "dynamite_super" ? 2 : 1,
          lit: bubble.fuseTicksRemaining !== undefined,
        });
      }
    }
  }
  let bestGap = Infinity;
  let litGap = Infinity;
  for (const a of dynamite) {
    for (const b of dynamite) {
      if (a === b) {
        continue;
      }
      const dx = Math.abs(a.x - b.x);
      const dy = Math.abs(a.y - b.y);
      const reach = a.range === 2 ? dx + dy - 2 : Math.max(dx, dy) - 1;
      const gap = Math.max(0, reach);
      bestGap = Math.min(bestGap, gap);
      if (a.lit && !b.lit) {
        litGap = Math.min(litGap, gap);
      }
    }
  }
  // Spending Dynamite without a chain wastes the chance, so every Dynamite
  // still on the board outweighs the reward for a lone detonation. Lighting
  // one costs nothing; a lit one near an unlit one is the chain in the making.
  const unspent = 150_000 * dynamite.length;
  if (bestGap === Infinity) {
    return unspent;
  }
  const lit = litGap === 0 ? 400_000 : litGap === 1 ? 60_000 : 0;
  return unspent - 3_000 * bestGap + lit;
}

const PUSH_DIRS = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
] as const;
const MAX_FUSION_PUSHES = 4;

/**
 * For one Jewel, the fewest pushes (up to MAX_FUSION_PUSHES) that slide it to
 * each cell, with every other Bubble where it is now. Pip's path is ignored.
 */
function jewelPushDistances(
  state: RunState,
  start: { x: number; y: number },
): Map<number, number> {
  const blocked = (x: number, y: number): boolean =>
    x < 0 ||
    y < 0 ||
    x >= ARENA_WIDTH ||
    y >= ARENA_HEIGHT ||
    state.arena.walls[y]?.[x] === true ||
    ((x !== start.x || y !== start.y) &&
      (state.arena.bubbles.resting[y]?.[x] ?? null) !== null);
  const dist = new Map<number, number>([[start.y * ARENA_WIDTH + start.x, 0]]);
  let frontier = [start];
  for (let pushes = 1; pushes <= MAX_FUSION_PUSHES; pushes += 1) {
    const next: { x: number; y: number }[] = [];
    for (const cell of frontier) {
      for (const d of PUSH_DIRS) {
        // Pip stands on the far side to push.
        if (blocked(cell.x - d.x, cell.y - d.y)) {
          continue;
        }
        let x = cell.x;
        let y = cell.y;
        while (!blocked(x + d.x, y + d.y)) {
          x += d.x;
          y += d.y;
        }
        const key = y * ARENA_WIDTH + x;
        if (!dist.has(key)) {
          dist.set(key, pushes);
          next.push({ x, y });
        }
      }
    }
    frontier = next;
  }
  return dist;
}

/** Fewest pushes that bring three Jewels into a fusing line or L (Infinity-safe). */
export function pushesToFuseJewels(state: RunState): number {
  const jewels = jewelsIn(state);
  const [a, b, c] = jewels;
  if (
    jewels.length !== 3 ||
    a === undefined ||
    b === undefined ||
    c === undefined
  ) {
    return 0;
  }
  const dists = [a, b, c].map((j) => jewelPushDistances(state, j));
  const at = (i: number, x: number, y: number): number =>
    x < 0 || y < 0 || x >= ARENA_WIDTH || y >= ARENA_HEIGHT
      ? Infinity
      : (dists[i]?.get(y * ARENA_WIDTH + x) ?? Infinity);
  const orders = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ] as const;
  // Each shape is a middle cell and its two neighbours.
  const shapes = [
    [
      { x: -1, y: 0 },
      { x: 1, y: 0 },
    ],
    [
      { x: 0, y: -1 },
      { x: 0, y: 1 },
    ],
    [
      { x: -1, y: 0 },
      { x: 0, y: -1 },
    ],
    [
      { x: 1, y: 0 },
      { x: 0, y: -1 },
    ],
    [
      { x: -1, y: 0 },
      { x: 0, y: 1 },
    ],
    [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ],
  ] as const;
  let best = MAX_FUSION_PUSHES * 3 + 1;
  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      for (const [p, q] of shapes) {
        for (const [m, i, j] of orders) {
          const cost =
            at(m, x, y) + at(i, x + p.x, y + p.y) + at(j, x + q.x, y + q.y);
          best = Math.min(best, cost);
        }
      }
    }
  }
  return best;
}

const C = CLASSIC_CAMPAIGN_LEVELS;

/** The golden Replays and what each one must show (spec chapter 05). */
export const GOLDEN_REPLAYS: readonly ReplaySpec[] = [
  {
    kind: "search",
    file: "01-classic-02-bounce-chain.replay.json",
    levels: C,
    mode: "classic",
    levelId: "classic-02",
    seed: 1,
    endAt: "level_clear",
    goals: [
      countGoal(
        "at least 10 bounces on classic-02",
        10,
        (e) => e.type === "bubbleBounced",
        "classic-02",
      ),
    ],
  },
  {
    kind: "search",
    file: "02-classic-01-blocked-push.replay.json",
    levels: C,
    mode: "classic",
    levelId: "classic-01",
    seed: 2,
    endAt: "run_won",
    maxTicks: 120_000,
    goals: [
      eventGoal(
        "a Clear Bubble popped by a blocked push on classic-01",
        (e) =>
          e.type === "bubblePopped" &&
          e.reason === "blocked_push" &&
          e.kind === "clear",
        "classic-01",
      ),
      eventGoal(
        "a blocked push of a Bubble that stays",
        (e) => e.type === "bubblePushBlocked",
      ),
      eventGoal(
        "a rebound with at least 1 bounce left",
        (e) => e.type === "bubbleBounced" && e.remainingBounces >= 1,
      ),
      allLevelsCleared(C),
    ],
  },
  {
    kind: "search",
    file: "03-classic-09-dynamite-cascade.replay.json",
    levels: C,
    mode: "classic",
    levelId: "classic-09",
    seed: 1,
    endAt: "level_clear",
    goals: [
      {
        ...eventGoal(
          "a 10-Tick chained fuse",
          (e) => e.type === "dynamiteFuseLit" && e.fuseTicks === 10,
          "classic-09",
        ),
        shape: dynamiteChainShape,
      },
      countGoal(
        "at least 2 detonations",
        2,
        (e) => e.type === "dynamiteDetonated",
        "classic-09",
      ),
      eventGoal(
        "a Jewel surviving inside a blast",
        (e, tick) =>
          e.type === "dynamiteDetonated" &&
          e.blastTiles.some(
            (t) =>
              tick.after.arena.bubbles.resting[t.y]?.[t.x]?.kind === "jewel",
          ),
        "classic-09",
      ),
      {
        name: "3 Jewels left at clear",
        target: 1,
        levelId: "classic-09",
        update: (progress, tick) => {
          if (progress !== 0 || tick.levelId !== "classic-09") {
            return progress;
          }
          const jewels = jewelsIn(tick.after).length;
          if (jewels < 3) {
            return -1;
          }
          return eventsOf(tick, "levelCleared").length > 0 ? 1 : progress;
        },
      },
    ],
  },
  {
    kind: "search",
    file: "04-classic-07-jewel-fusion-jelly.replay.json",
    levels: C,
    mode: "classic",
    levelId: "classic-07",
    seed: 5,
    endAt: "level_clear",
    goals: [
      eventGoal(
        "Jewel Fusion that traps an Enemy",
        (e) => e.type === "enemyTrapped" && e.source === "jewel_fusion",
        "classic-07",
      ),
      {
        name: "a Volt Jelly spawned by Jewel Fusion (at most 1 Enemy left)",
        target: 1,
        levelId: "classic-07",
        update: (progress, tick) => {
          if (progress !== 0 || eventsOf(tick, "jewelFused").length === 0) {
            return progress;
          }
          return tick.after.arena.enemies.some((e) => e.archetype === "jelly")
            ? 1
            : -1;
        },
        // Draw the three Jewels together, counted in pushes, and get down to one
        // Enemy: the search gives no credit for Enemies while a goal is owed.
        shape: (state) =>
          -40_000 * pushesToFuseJewels(state) -
          10_000 *
            Math.max(
              0,
              state.arena.enemies.filter((e) => e.state !== "eliminated")
                .length - 1,
            ),
      },
    ],
  },
  {
    kind: "search",
    file: "05-classic-03-pearl-freeze.replay.json",
    levels: C,
    mode: "classic",
    levelId: "classic-03",
    seed: 1,
    endAt: "level_clear",
    maxTicks: 60_000,
    goals: [
      {
        name: "PEARL completed for an extra life",
        target: 5,
        levelId: "classic-03",
        update: (progress, tick) => {
          if (
            eventsOf(tick, "extraLife").some(
              (e) => e.reason === "pearl_completed",
            )
          ) {
            return 5;
          }
          return progress >= 5
            ? progress
            : Math.max(progress, Math.min(4, tick.after.pearlProgress.length));
        },
      },
      eventGoal(
        "a PEARL trap",
        (e) => e.type === "enemyTrapped" && e.source === "pearl",
        "classic-03",
      ),
      eventGoal(
        "a Freeze collected",
        (e) => e.type === "drifterCollected" && e.kind === "freeze",
        "classic-03",
      ),
      eventGoal(
        "a Freeze that traps",
        (e) => e.type === "enemyTrapped" && e.source === "freeze",
        "classic-03",
      ),
    ],
  },
  {
    kind: "search",
    file: "06-classic-08-ink-squid-trap.replay.json",
    levels: C,
    mode: "classic",
    levelId: "classic-08",
    seed: 1,
    endAt: "level_clear",
    goals: [
      {
        name: "the first trapped Enemy caught by an Ink Trap",
        target: 1,
        levelId: "classic-08",
        update: (progress, tick) => {
          if (progress !== 0 || tick.levelId !== "classic-08") {
            return progress;
          }
          const trapped = eventsOf(tick, "enemyTrapped");
          if (trapped.length === 0) {
            return progress;
          }
          return trapped.every((e) => e.source === "ink_trap") ? 1 : -1;
        },
        // Bait the Squids: stand in line with one, keep Ink Traps flying and
        // let them bounce back towards the Enemies.
        shape: (state) => {
          const traps = state.arena.inkTraps;
          let score = 5_000 * Math.min(1, traps.length);
          score +=
            20_000 * Math.min(1, traps.filter((t) => t.hasBounced).length);
          const pip = state.arena.pip;
          const lined = state.arena.enemies.some(
            (e) =>
              e.archetype === "squid" &&
              e.state === "active" &&
              (Math.round(e.x) === Math.round(pip.x) ||
                Math.round(e.y) === Math.round(pip.y)) &&
              Math.abs(e.x - pip.x) + Math.abs(e.y - pip.y) >= 3,
          );
          return score + (lined ? 1_500 : 0);
        },
      },
    ],
  },
  {
    kind: "search",
    file: "07-showcase-01-currents-kraken.replay.json",
    levels: SHOWCASE_LEVELS,
    mode: "showcase",
    levelId: "showcase-01",
    seed: 1,
    endAt: "run_won",
    goals: [
      eventGoal(
        "a Current deflection on showcase-01",
        (e) => e.type === "currentDeflect",
        "showcase-01",
      ),
      countGoal("at least 3 Kraken hits", 3, (e) => e.type === "bossDamaged"),
      countGoal(
        "Kraken phases 2 and 3",
        2,
        (e) => e.type === "bossPhaseChanged",
      ),
      allLevelsCleared(SHOWCASE_LEVELS),
    ],
  },
  {
    kind: "agent_plans",
    file: "08-classic-01-tactical-agent-run.replay.json",
    levels: C,
    mode: "classic",
    levelId: "classic-01",
    seed: 1,
    plans: CLASSIC_01_AGENT_PLANS,
    goals: [
      eventGoal(
        "classic-01 cleared by the scripted Agent Plans",
        (e) => e.type === "levelCleared",
        "classic-01",
      ),
      {
        name: "all 3 lives kept",
        target: 1,
        update: (progress, tick) =>
          eventsOf(tick, "pipDied").length > 0
            ? -1
            : eventsOf(tick, "levelCleared").length > 0 && progress === 0
              ? 1
              : progress,
      },
    ],
  },
];

/**
 * Plays scripted Agent Plans through the tactical AgentRunAdapter, as the game
 * does, until the start Level is cleared, and returns the intents it produced.
 */
export async function playAgentPlans(spec: AgentPlansReplaySpec): Promise<{
  readonly intents: readonly Intent[];
  readonly requests: number;
}> {
  const startLevelIndex = spec.levels.findIndex((l) => l.id === spec.levelId);
  const transport = new MockAgentTransport({
    responses: spec.plans,
    repeatLast: false,
  });
  const adapter = new AgentRunAdapter({ transport, pacing: "tactical" });
  let state = createInitialRunState(spec.levels, {
    mode: spec.mode,
    seed: spec.seed,
    startLevelIndex: Math.max(0, startLevelIndex),
  });
  adapter.start(state);
  const intents: Intent[] = [];
  try {
    for (let i = 0; i < 5_000 && state.phase !== "level_clear"; i += 1) {
      let polled = adapter.pollIntent(state, state.tick);
      if (polled.kind === "waiting") {
        await adapter.waitForPendingDecision();
        polled = adapter.pollIntent(state, state.tick);
      }
      if (polled.kind !== "intent") {
        break;
      }
      intents.push(polled.intent);
      const stepped = stepSimulation(state, polled.intent);
      state = stepped.state;
      adapter.recordSimEvents(stepped.events);
    }
  } finally {
    adapter.dispose();
  }
  return { intents, requests: transport.requests.length };
}

/** Folds the goals over a finished input list and returns the names of unmet ones. */
function unmetGoals(
  spec: ReplaySpec,
  seed: number,
  intents: readonly Intent[],
): string[] {
  const startLevelIndex = spec.levels.findIndex((l) => l.id === spec.levelId);
  let state = createInitialRunState(spec.levels, {
    mode: spec.mode,
    seed,
    startLevelIndex,
  });
  const progress = spec.goals.map(() => 0);
  for (const intent of intents) {
    const result = stepSimulation(state, intent);
    const tick: TickView = {
      levelId: state.levelId,
      before: state,
      after: result.state,
      events: result.events,
    };
    spec.goals.forEach((goal, i) => {
      const prev = progress[i] ?? 0;
      progress[i] = prev < 0 ? prev : goal.update(prev, tick);
    });
    state = result.state;
  }
  return spec.goals
    .filter((goal, i) => (progress[i] ?? 0) < goal.target)
    .map((goal) => goal.name);
}

export type RecordOutcome =
  | { readonly ok: true; readonly json: string }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly unmetGoals: readonly string[];
    };

/**
 * Takes the inputs from an existing Replay file and keeps them up to and
 * including the tick that clears the spec's start Level.
 */
export function trimExistingReplay(
  spec: TrimReplaySpec,
  existingJson: string | undefined,
):
  | { readonly ok: true; readonly intents: readonly Intent[] }
  | Extract<RecordOutcome, { ok: false }> {
  const fail = (reason: string): Extract<RecordOutcome, { ok: false }> => ({
    ok: false,
    reason,
    unmetGoals: spec.goals.map((goal) => goal.name),
  });
  if (existingJson === undefined) {
    return fail("there is no Replay file to cut");
  }
  const parsed = deserializeReplay(existingJson);
  if (!parsed.ok) {
    return fail("the Replay file to cut is not a valid Replay");
  }
  const { replay } = parsed;
  if (
    replay.levelId !== spec.levelId ||
    replay.mode !== spec.mode ||
    replay.seed !== spec.seed
  ) {
    return fail(
      `the Replay file starts on ${replay.levelId} with seed ${String(replay.seed)}, not ${spec.levelId} with seed ${String(spec.seed)}`,
    );
  }
  const all = decodeIntentRuns(replay.inputs);
  let state = createInitialRunState(spec.levels, {
    mode: spec.mode,
    seed: spec.seed,
    startLevelIndex: spec.levels.findIndex((l) => l.id === spec.levelId),
  });
  for (let i = 0; i < all.length; i += 1) {
    const intent = all[i];
    if (intent === undefined) {
      break;
    }
    const result = stepSimulation(state, intent);
    if (
      result.events.some(
        (e) => e.type === "levelCleared" && e.levelId === spec.levelId,
      )
    ) {
      return { ok: true, intents: all.slice(0, i + 1) };
    }
    state = result.state;
  }
  return fail(`the Replay file never clears ${spec.levelId}`);
}

/**
 * Records one Replay and returns its JSON, or why it could not be recorded.
 * `existingJson` is the Replay's current file, used by trim_existing specs.
 */
export async function recordGoldenReplay(
  spec: ReplaySpec,
  existingJson?: string,
): Promise<RecordOutcome> {
  let intents: readonly Intent[];
  let seed = spec.seed;
  if (spec.kind === "agent_plans") {
    intents = (await playAgentPlans(spec)).intents;
  } else if (spec.kind === "trim_existing") {
    const trimmed = trimExistingReplay(spec, existingJson);
    if (!trimmed.ok) {
      return trimmed;
    }
    intents = trimmed.intents;
  } else {
    // The table fixes the goals, not the seed: try seeds in order from the
    // spec's and keep the first that meets every goal.
    const attempts = spec.seedAttempts ?? DEFAULT_SEED_ATTEMPTS;
    let found: {
      readonly intents: readonly Intent[];
      readonly seed: number;
    } | null = null;
    let lastFailure: RecordOutcome | null = null;
    for (let i = 0; i < attempts && found === null; i += 1) {
      const result = playForGoals({
        levels: spec.levels,
        mode: spec.mode,
        levelId: spec.levelId,
        seed: spec.seed + i,
        endAt: spec.endAt,
        goals: spec.goals,
        maxTicks: Math.min(spec.maxTicks ?? 30_000, MAX_REPLAY_TICKS),
      });
      if (result.ok) {
        found = { intents: result.intents, seed: spec.seed + i };
      } else {
        lastFailure = {
          ok: false,
          reason: `${result.reason} (seeds ${String(spec.seed)}–${String(spec.seed + attempts - 1)} tried)`,
          unmetGoals: result.unmetGoals,
        };
      }
    }
    if (found === null) {
      return (
        lastFailure ?? {
          ok: false,
          reason: "no seed was tried",
          unmetGoals: [],
        }
      );
    }
    intents = found.intents;
    seed = found.seed;
  }

  const missing = unmetGoals(spec, seed, intents);
  if (missing.length > 0) {
    return {
      ok: false,
      reason: "the recorded inputs do not meet every goal",
      unmetGoals: missing,
    };
  }
  const { replay } = recordReplay(spec.levels, {
    levelId: spec.levelId,
    mode: spec.mode,
    seed,
    intents,
  });
  const verified = verifyReplay(replay, spec.levels);
  if (!verified.ok) {
    return {
      ok: false,
      reason: `the recorded Replay does not verify (${verified.reason})`,
      unmetGoals: [],
    };
  }
  return { ok: true, json: serializeReplay(replay) };
}

/** Picks the specs named on the command line ("03", or the start of a file name). */
export function selectReplaySpecs(
  specs: readonly ReplaySpec[],
  names: readonly string[],
): {
  readonly selected: readonly ReplaySpec[];
  readonly unknown: readonly string[];
} {
  if (names.length === 0) {
    return { selected: specs, unknown: [] };
  }
  const selected: ReplaySpec[] = [];
  const unknown: string[] = [];
  for (const name of names) {
    // A number names a whole Replay number ("3" or "03", never "0"); anything
    // else is the start of a file name past the number ("03-classic").
    const matches = /^\d+$/.test(name)
      ? specs.filter((spec) =>
          spec.file.startsWith(`${name.padStart(2, "0")}-`),
        )
      : /^\d+-./.test(name)
        ? specs.filter((spec) => spec.file.startsWith(name))
        : [];
    if (matches.length === 0) {
      unknown.push(name);
    }
    for (const match of matches) {
      if (!selected.includes(match)) {
        selected.push(match);
      }
    }
  }
  return { selected, unknown };
}

export interface RunRecordCliOptions {
  readonly cwd?: string;
  readonly outDir?: string;
  readonly specs?: readonly ReplaySpec[];
  readonly log?: (message: string) => void;
}

/** Execute the replays:record CLI and return an exit status code. */
export async function runRecordCli(
  argv: readonly string[],
  options?: RunRecordCliOptions,
): Promise<number> {
  const log =
    options?.log ??
    ((msg: string) => {
      console.log(msg);
    });
  const cwd = options?.cwd ?? process.cwd();
  const outDir = resolve(cwd, options?.outDir ?? DEFAULT_REPLAY_DIR);
  // pnpm forwards a bare "--" separator to the script.
  const args = argv.filter((arg) => arg !== "--");
  const flags = args.filter((arg) => arg.startsWith("-"));
  if (flags.length > 0) {
    log(
      `Unknown option(s): ${flags.join(", ")}. Pass Replay names only; no files were changed.`,
    );
    return 2;
  }
  const { selected, unknown } = selectReplaySpecs(
    options?.specs ?? GOLDEN_REPLAYS,
    args,
  );
  if (unknown.length > 0) {
    log(
      `Unknown Replay name(s): ${unknown.join(", ")}. No files were changed.`,
    );
    return 2;
  }

  let failures = 0;
  for (const spec of selected) {
    const started = Date.now();
    const filePath = join(outDir, spec.file);
    const existing = existsSync(filePath)
      ? readFileSync(filePath, "utf8")
      : undefined;
    const outcome = await recordGoldenReplay(spec, existing);
    if (!outcome.ok) {
      failures += 1;
      const goals =
        outcome.unmetGoals.length > 0
          ? ` Missing: ${outcome.unmetGoals.map((g) => `"${g}"`).join(", ")}.`
          : "";
      log(
        `[failed] ${spec.file}: ${outcome.reason}.${goals} The old file was left alone.`,
      );
      continue;
    }
    const unchanged = existing === outcome.json;
    if (!unchanged) {
      writeFileSync(filePath, outcome.json, "utf8");
    }
    log(
      `[${unchanged ? "unchanged" : "recorded"}] ${spec.file} (${String(Date.now() - started)} ms)`,
    );
  }
  return failures > 0 ? 1 : 0;
}

const isMainModule =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  process.exitCode = await runRecordCli(process.argv.slice(2));
}
