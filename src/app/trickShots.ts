import { z } from "zod";

import type { RunState, SimEvent, StepResult } from "../sim/index.js";
import type { StorageLike } from "./hudState.js";
import { LevelNotes } from "./levelNotes.js";
import { TRICK_LEVELS, trickPushesOf } from "./trickLevels.js";

export const TRICK_SHOTS_STORAGE_KEY = "tide_poppers_trick_shots_v1";

/** After a miss there is a moment to see what went wrong. Pip is hit for longer than this. */
const MISS_TICKS = 60;

const storedTricksSchema = z.array(z.string());

function readSolved(storage: StorageLike | null): readonly string[] {
  try {
    return (
      storedTricksSchema.safeParse(
        JSON.parse(storage?.getItem(TRICK_SHOTS_STORAGE_KEY) ?? "[]"),
      ).data ?? []
    );
  } catch {
    return [];
  }
}

/** Whether Pip hit something with this push. Dynamite that sets off more doesn't count. */
function isPush(event: SimEvent, { rules }: Readonly<RunState>): boolean {
  return (
    event.type === "bubblePushed" ||
    (event.type === "bubblePopped" && event.reason === "blocked_push") ||
    (event.type === "dynamiteFuseLit" &&
      event.fuseTicks === rules.dynamiteFuseTicks)
  );
}

/** Nothing moves or burns any more that could still hit an Enemy. */
function isAtRest({ arena }: Readonly<RunState>): boolean {
  return (
    arena.bubbles.sliding.length === 0 &&
    arena.explosions.length === 0 &&
    // Pip can still pop them.
    arena.enemies.every(({ state }) => state !== "trapped") &&
    arena.bubbles.resting.every((row) =>
      row.every((bubble) => bubble?.fuseTicksRemaining === undefined),
    )
  );
}

export interface TrickView {
  readonly pushes: number;
  readonly pushesLeft: number;
  readonly missed: boolean;
  /** How many of all Trick Shots the player has solved. */
  readonly solved: number;
  readonly total: number;
}

interface TrickTally {
  pushes: number;
  ticksSinceMiss: number | null;
}

/**
 * Counts the pushes in a Trick Shot, says when it is missed, and remembers which ones the
 * player has solved. It only watches the Run: the rules know nothing of it.
 */
export class TrickShots {
  private readonly solved: Set<string>;
  private readonly levels = new LevelNotes<TrickTally>(() => ({
    pushes: 0,
    ticksSinceMiss: null,
  }));

  constructor(private readonly storage: StorageLike | null) {
    this.solved = new Set(readSolved(storage));
  }

  /**
   * Watch one Tick. `byPlayer` is false while an Agent or a Replay drives it. A Replay shows
   * its pushes too, but whoever takes over from an Agent has to start again.
   */
  observe(
    before: Readonly<RunState>,
    { state, events }: StepResult,
    byPlayer: boolean,
  ): void {
    const limit = trickPushesOf(before.levelId);
    if (limit === null) {
      return;
    }
    const { counts, notes: tally } = this.levels.step(before, byPlayer);
    if (tally.ticksSinceMiss !== null) {
      tally.ticksSinceMiss += 1;
      return;
    }
    tally.pushes += events.filter((event) => isPush(event, before)).length;
    const cleared = events.some((event) => event.type === "levelCleared");
    if (
      tally.pushes > limit ||
      state.phase === "player_dying" ||
      (!cleared &&
        before.phase === "playing" &&
        tally.pushes === limit &&
        isAtRest(state))
    ) {
      tally.ticksSinceMiss = 0;
    } else if (cleared && counts) {
      this.keep(before.levelId);
    }
  }

  /** How the Trick Shot on screen stands, or null in any other Level. */
  view(state: Readonly<RunState>): TrickView | null {
    const pushes = trickPushesOf(state.levelId);
    if (pushes === null) {
      return null;
    }
    const tally = this.levels.at(state)?.notes;
    return {
      pushes,
      pushesLeft: Math.max(0, pushes - (tally?.pushes ?? 0)),
      missed: (tally?.ticksSinceMiss ?? null) !== null,
      solved: TRICK_LEVELS.filter(({ id }) => this.solved.has(id)).length,
      total: TRICK_LEVELS.length,
    };
  }

  /** The miss has been on screen for long enough: time for another try. */
  isRetryDue(state: Readonly<RunState>): boolean {
    return (this.levels.at(state)?.notes.ticksSinceMiss ?? -1) >= MISS_TICKS;
  }

  hasSolved(levelId: string): boolean {
    return this.solved.has(levelId);
  }

  /** The first one that is still to be solved, or else the first of all. */
  nextIndex(): number {
    return Math.max(
      0,
      TRICK_LEVELS.findIndex(({ id }) => !this.solved.has(id)),
    );
  }

  private keep(levelId: string): void {
    // Another tab may have solved some since.
    for (const id of [...readSolved(this.storage), levelId]) {
      this.solved.add(id);
    }
    try {
      this.storage?.setItem(
        TRICK_SHOTS_STORAGE_KEY,
        JSON.stringify([...this.solved]),
      );
    } catch {
      // It counts until the page is closed.
    }
  }
}
