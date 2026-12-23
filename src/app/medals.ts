import { z } from "zod";

import type { RunState, StepResult } from "../sim/index.js";
import type { StorageLike } from "./hudState.js";

export const MEDALS_STORAGE_KEY = "tide_poppers_medals_v1";

/** The Medals of a Level, in the order in which they are shown. */
export const MEDAL_KINDS = ["swift", "safe", "double"] as const;
export type MedalKind = (typeof MEDAL_KINDS)[number];

/** Swift: this share of the time is still left when the Level is cleared. */
const SWIFT_TIME_LEFT = 0.5;
/** Double: this many Enemies in one push, or in one blast with its chain reaction. */
const DOUBLE_ENEMIES = 2;

export interface MedalView {
  readonly kind: MedalKind;
  /** What the player has to do for it. */
  readonly label: string;
  /** `new` right after it was won, `won` from then on. */
  readonly status: "missing" | "won" | "new";
}

/** What is stored for a Level. A later version may know Medals that this one doesn't. */
type MedalsByLevel = ReadonlyMap<string, readonly string[]>;

/** A Level that can't be read counts as one without Medals and spoils no other. */
const storedMedalsSchema = z.record(z.string(), z.array(z.string()).catch([]));

function readMedals(storage: StorageLike | null): MedalsByLevel {
  try {
    const parsed = storedMedalsSchema.safeParse(
      JSON.parse(storage?.getItem(MEDALS_STORAGE_KEY) ?? "{}"),
    );
    return new Map(Object.entries(parsed.data ?? {}));
  } catch {
    // Blocked storage or broken JSON: start with an empty case.
    return new Map();
  }
}

function writeMedals(medals: MedalsByLevel, storage: StorageLike | null): void {
  try {
    storage?.setItem(
      MEDALS_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(medals)),
    );
  } catch {
    // The Medals still count until the page is closed.
  }
}

function mergeMedals(a: MedalsByLevel, b: MedalsByLevel): MedalsByLevel {
  const merged = new Map(a);
  for (const [levelId, kinds] of b) {
    merged.set(levelId, [
      ...new Set([...(merged.get(levelId) ?? []), ...kinds]),
    ]);
  }
  return merged;
}

function medalLabel(kind: MedalKind, state: Readonly<RunState>): string {
  switch (kind) {
    case "swift": {
      const ticks = state.arena.parTicks * (1 - SWIFT_TIME_LEFT);
      return `IN ${String(Math.floor(ticks / state.rules.tickRateHz))} S`;
    }
    case "safe":
      return "NO LIFE LOST";
    case "double":
      return "TWO AT ONCE";
  }
}

/** What happened in the Level so far. */
interface LevelRecord {
  readonly levelId: string;
  /** The Tick that has to come next. Any other one belongs to another Run. */
  nextTick: number;
  playerOnly: boolean;
  lifeLost: boolean;
  double: boolean;
  /** Enemies in the blast that is still burning. */
  blastKills: number;
  won: readonly MedalKind[];
}

/**
 * Awards the Medals of each Level and keeps them. It only watches: a Medal is worth no
 * points and changes nothing in the Run. A Level counts only if the player drove all of it.
 */
export class MedalCase {
  private medals: MedalsByLevel;
  private level: LevelRecord | null = null;

  constructor(private readonly storage: StorageLike | null) {
    this.medals = readMedals(storage);
  }

  /** Watch one Tick. `byPlayer` is false while an Agent or a Replay drives it. */
  observe(
    before: Readonly<RunState>,
    { state, events }: StepResult,
    byPlayer: boolean,
  ): void {
    const level = this.recordOf(before);
    level.nextTick = before.tick + 1;
    level.playerOnly &&= byPlayer;
    const { explosions } = state.arena;
    if (explosions.length === 0) {
      level.blastKills = 0;
    }
    for (const event of events) {
      if (event.type === "pipDied") {
        level.lifeLost = true;
      } else if (event.type === "enemyCrushed") {
        // The rules count combos for a push only, so a blast is counted here.
        const x = Math.round(event.x);
        const y = Math.round(event.y);
        if (explosions.some((tile) => tile.x === x && tile.y === y)) {
          level.blastKills += 1;
        }
        level.double ||=
          Math.max(event.comboCount, level.blastKills) >= DOUBLE_ENEMIES;
      } else if (event.type === "levelCleared" && level.playerOnly) {
        this.award(level, before);
      }
    }
  }

  /** The Medals of the current Level, or none if this Level can't win any. */
  view(state: Readonly<RunState>, byPlayer: boolean): readonly MedalView[] {
    const level = this.level;
    const current =
      level?.levelId === state.levelId && level.nextTick === state.tick
        ? level
        : null;
    if (!byPlayer || current?.playerOnly === false) {
      return [];
    }
    const held = this.medals.get(state.levelId);
    return MEDAL_KINDS.map((kind) => ({
      kind,
      label: medalLabel(kind, state),
      status:
        current?.won.includes(kind) === true
          ? "new"
          : held?.includes(kind) === true
            ? "won"
            : "missing",
    }));
  }

  private recordOf({ levelId, tick }: Readonly<RunState>): LevelRecord {
    if (this.level?.levelId !== levelId || this.level.nextTick !== tick) {
      this.level = {
        levelId,
        nextTick: tick,
        playerOnly: true,
        lifeLost: false,
        double: false,
        blastKills: 0,
        won: [],
      };
    }
    return this.level;
  }

  private award(level: LevelRecord, { arena }: Readonly<RunState>): void {
    const earned: Readonly<Record<MedalKind, boolean>> = {
      swift: arena.levelTicksRemaining >= arena.parTicks * SWIFT_TIME_LEFT,
      safe: !level.lifeLost,
      double: level.double,
    };
    const held = this.medals.get(level.levelId) ?? [];
    level.won = MEDAL_KINDS.filter(
      (kind) => earned[kind] && !held.includes(kind),
    );
    if (level.won.length > 0) {
      // Another tab may have saved some since.
      this.medals = mergeMedals(
        mergeMedals(readMedals(this.storage), this.medals),
        new Map([[level.levelId, level.won]]),
      );
      writeMedals(this.medals, this.storage);
    }
  }
}
