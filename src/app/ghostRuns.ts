import { z } from "zod";

import type { GhostPip } from "../render/index.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SIM_RULES_VERSION,
  type CardinalDir,
  type GridCoord,
  type RunState,
  type StepResult,
} from "../sim/index.js";
import { withoutOldReefs } from "./dailyReef.js";
import type { StorageLike } from "./hudState.js";
import { LevelNotes } from "./levelNotes.js";

export const GHOSTS_STORAGE_KEY = "tide_poppers_ghosts_v1";
export const AGENT_GHOSTS_STORAGE_KEY = "tide_poppers_agent_ghosts_v1";

/** One point of the way is kept every so many Ticks. */
const SAMPLE_TICKS = 4;
/** A slower clear than this (five minutes) is not kept, so that the storage stays small. */
const MAX_GHOST_TICKS = 5 * 60 * 60;
/** Stored positions are whole numbers of these. */
const STEPS_PER_TILE = 20;
/** Two base-36 digits for each of x and y. */
const POINT_CHARS = 4;
/** Farther than Pip can swim between two points: Pip came back at the start. */
const JUMP_TILES = 1.5;
const MOVING_TILES = 0.02;
/** The ghost is gone this close to Pip, and fully there one tile farther away. */
const HIDDEN_WITHIN_TILES = 0.35;
/** The ghost fades this long after it has cleared the Level. */
const LEAVE_TICKS = 40;

/** The fastest clear of a Level: how long it took and the way Pip took. */
interface BestRun {
  /** From the end of `ready` to the last hit. */
  readonly ticks: number;
  readonly path: string;
}
type BestRuns = ReadonlyMap<string, BestRun>;

interface LevelRun {
  ticks: number;
  readonly points: GridCoord[];
  /** Set when the Level is cleared. */
  result: LevelTime | null;
}

export interface LevelTime {
  /** This clear, or null before it. */
  readonly ticks: number | null;
  /** The best clear before this one, if there was one. */
  readonly bestTicks: number | null;
}

const bestRunSchema = z
  .object({
    ticks: z.number().int().positive().max(MAX_GHOST_TICKS),
    path: z
      .string()
      .max((MAX_GHOST_TICKS / SAMPLE_TICKS + 2) * POINT_CHARS)
      .regex(/^(?:[0-9a-z]{4})+$/),
  })
  .nullable()
  // One broken Level spoils no other.
  .catch(null);
/**
 * Rules with the same Levels and the same movement as now, so their best times still count.
 * 0.3.0 only changed the points. Empty the list when a Level or a speed changes.
 */
export const EQUALLY_FAST_RULES = ["0.2.4"];
const storedGhostsSchema = z.object({
  rulesVersion: z.enum([SIM_RULES_VERSION, ...EQUALLY_FAST_RULES]),
  levels: z.record(z.string(), bestRunSchema),
});

/** An old ghost could swim through walls that are new, so not every rules version will do. */
function readBestRuns(storage: StorageLike | null, key: string): BestRuns {
  const best = new Map<string, BestRun>();
  try {
    const parsed = storedGhostsSchema.safeParse(
      JSON.parse(storage?.getItem(key) ?? "null"),
    );
    for (const [levelId, run] of Object.entries(parsed.data?.levels ?? {})) {
      if (run !== null) {
        best.set(levelId, run);
      }
    }
  } catch {
    // Blocked storage or broken JSON: start without ghosts.
  }
  return best;
}

function writeBestRuns(
  best: BestRuns,
  playedLevelId: string,
  storage: StorageLike | null,
  key: string,
): void {
  try {
    storage?.setItem(
      key,
      JSON.stringify({
        rulesVersion: SIM_RULES_VERSION,
        levels: Object.fromEntries(withoutOldReefs(best, playedLevelId)),
      }),
    );
  } catch {
    // The ghosts still swim until the page is closed.
  }
}

/** For each Level the faster of the two. */
function fasterOf(a: BestRuns, b: BestRuns): BestRuns {
  const best = new Map(a);
  for (const [levelId, run] of b) {
    if (run.ticks < (best.get(levelId)?.ticks ?? Infinity)) {
      best.set(levelId, run);
    }
  }
  return best;
}

function encodePath(points: readonly GridCoord[]): string {
  const digits = (value: number): string =>
    Math.max(0, Math.round(value * STEPS_PER_TILE))
      .toString(36)
      .padStart(2, "0");
  return points.map(({ x, y }) => digits(x) + digits(y)).join("");
}

function decodePath(path: string): GridCoord[] {
  const tiles = (at: number, size: number): number =>
    Math.min(
      size - 1,
      Number.parseInt(path.slice(at, at + 2), 36) / STEPS_PER_TILE,
    );
  return Array.from({ length: path.length / POINT_CHARS }, (_, i) => ({
    x: tiles(i * POINT_CHARS, ARENA_WIDTH),
    y: tiles(i * POINT_CHARS + 2, ARENA_HEIGHT),
  }));
}

function headingOf(from: GridCoord, to: GridCoord): CardinalDir | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < MOVING_TILES || distance > JUMP_TILES) {
    return null;
  }
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx > 0 ? "right" : "left";
  }
  return dy > 0 ? "down" : "up";
}

/** The stored way of one Level, ready to be swum again. */
class GhostSwim {
  private readonly points: readonly GridCoord[];
  /** Where the ghost heads after each point, or null while it waits. */
  private readonly headings: readonly (CardinalDir | null)[];

  constructor(readonly run: BestRun) {
    this.points = decodePath(run.path);
    this.headings = this.points.map((point, i) =>
      headingOf(point, this.points[i + 1] ?? point),
    );
  }

  at(ticks: number): Omit<GhostPip, "opacity" | "byAgent"> | null {
    const position = Math.max(0, ticks) / SAMPLE_TICKS;
    const i = Math.min(Math.floor(position), this.points.length - 1);
    const from = this.points[i];
    if (from === undefined) {
      return null;
    }
    const heading = this.headings[i] ?? null;
    const to = heading === null ? from : (this.points[i + 1] ?? from);
    const part = Math.min(1, position - i);
    return {
      x: from.x + (to.x - from.x) * part,
      y: from.y + (to.y - from.y) * part,
      facing: heading ?? this.lastHeading(i),
      moving: heading !== null,
    };
  }

  private lastHeading(i: number): CardinalDir {
    for (let k = i - 1; k >= 0; k -= 1) {
      const heading = this.headings[k];
      if (heading != null) {
        return heading;
      }
    }
    return "up";
  }
}

/**
 * Keeps the fastest clears of one driver, the player or the Agent, and lets one of them swim
 * along as a ghost. It only watches the Run. A Level counts only if that driver drove all
 * of it.
 */
export class GhostRuns {
  private best: BestRuns;
  private swim: GhostSwim | null = null;
  private readonly levels = new LevelNotes<LevelRun>(() => ({
    ticks: 0,
    points: [],
    result: null,
  }));

  constructor(
    private readonly storage: StorageLike | null,
    private readonly key = GHOSTS_STORAGE_KEY,
  ) {
    this.best = readBestRuns(storage, key);
  }

  /** Watch one Tick. `byDriver` is false while somebody else drives it. */
  observe(
    before: Readonly<RunState>,
    { state, events }: StepResult,
    byDriver: boolean,
  ): void {
    if (this.levels.at(before) === null) {
      this.reload();
    }
    // The clock and the way start after `ready`, so nobody has driven anything until then.
    const { counts, notes: run } = this.levels.step(
      before,
      byDriver || before.phase === "ready",
    );
    if (before.phase !== "playing" && before.phase !== "player_dying") {
      return;
    }
    const cleared = events.some((event) => event.type === "levelCleared");
    if (run.ticks <= MAX_GHOST_TICKS) {
      if (run.ticks % SAMPLE_TICKS === 0) {
        run.points.push(before.arena.pip);
      }
      if (cleared && state.levelId === before.levelId) {
        run.points.push(state.arena.pip);
      }
    }
    run.ticks += 1;
    if (cleared && counts) {
      this.finish(before.levelId, run);
    }
  }

  /** The ghost of an opponent at this moment, or null when there is nobody to race. */
  ghostAt(
    state: Readonly<RunState>,
    alpha: number,
    byDriver: boolean,
    opponent: GhostRuns = this,
  ): Omit<GhostPip, "byAgent"> | null {
    const level = this.levels.at(state);
    if (
      !byDriver ||
      level?.counts !== true ||
      (state.phase !== "playing" && state.phase !== "player_dying")
    ) {
      return null;
    }
    const best = opponent.best.get(state.levelId);
    if (best === undefined) {
      return null;
    }
    if (this.swim?.run !== best) {
      this.swim = new GhostSwim(best);
    }
    const ticks = level.notes.ticks - 1 + alpha;
    const place = this.swim.at(ticks);
    if (place === null) {
      return null;
    }
    const { pip } = state.arena;
    const distance = Math.hypot(place.x - pip.x, place.y - pip.y);
    const opacity =
      Math.max(0, Math.min(1, distance - HIDDEN_WITHIN_TILES)) *
      Math.max(0, Math.min(1, 1 - (ticks - best.ticks) / LEAVE_TICKS));
    return opacity > 0 ? { ...place, opacity } : null;
  }

  /** The times of the current Level, or null if somebody else drives it. */
  timeOf(state: Readonly<RunState>, byDriver: boolean): LevelTime | null {
    const level = this.levels.at(state);
    if (!byDriver || level?.counts === false) {
      return null;
    }
    return (
      level?.notes.result ?? {
        ticks: null,
        bestTicks: this.best.get(state.levelId)?.ticks ?? null,
      }
    );
  }

  /** The fastest clear of a Level. */
  bestTicksOf(levelId: string): number | null {
    return this.best.get(levelId)?.ticks ?? null;
  }

  /** Another tab may have saved some since. */
  private reload(): void {
    this.best = fasterOf(this.best, readBestRuns(this.storage, this.key));
  }

  private finish(levelId: string, run: LevelRun): void {
    this.reload();
    const bestTicks = this.best.get(levelId)?.ticks ?? null;
    run.result = { ticks: run.ticks, bestTicks };
    if (run.ticks > MAX_GHOST_TICKS || run.ticks >= (bestTicks ?? Infinity)) {
      return;
    }
    this.best = new Map(this.best).set(levelId, {
      ticks: run.ticks,
      path: encodePath(run.points),
    });
    writeBestRuns(this.best, levelId, this.storage, this.key);
  }
}
