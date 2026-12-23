import { z } from "zod";

import type { RunState, SimEvent } from "../sim/index.js";
import type { StorageLike } from "./hudState.js";

export const MEDALS_STORAGE_KEY = "tide_poppers_medals_v1";

/** The Medals of a Level, in the order in which they are shown. */
export const MEDAL_KINDS = ["swift", "safe", "double"] as const;
export type MedalKind = (typeof MEDAL_KINDS)[number];

/** Swift: this share of the time is still left when the Level is cleared. */
const SWIFT_TIME_LEFT = 0.5;
/** Double: this many Enemies in one push or blast. */
const DOUBLE_ENEMIES = 2;

export interface MedalView {
  readonly kind: MedalKind;
  /** What the player has to do for it. */
  readonly label: string;
  /** `new` right after it was won, `won` from then on. */
  readonly status: "missing" | "won" | "new";
}

type MedalsByLevel = ReadonlyMap<string, ReadonlySet<MedalKind>>;

/** Unknown Medals are dropped, so that a later version can add some. */
const storedMedalsSchema = z.record(
  z.string(),
  z
    .array(z.string())
    .transform((kinds) => MEDAL_KINDS.filter((kind) => kinds.includes(kind))),
);

function readMedals(storage: StorageLike | null): MedalsByLevel {
  try {
    const parsed = storedMedalsSchema.safeParse(
      JSON.parse(storage?.getItem(MEDALS_STORAGE_KEY) ?? "{}"),
    );
    return new Map(
      Object.entries(parsed.data ?? {}).map(([id, kinds]) => [
        id,
        new Set(kinds),
      ]),
    );
  } catch {
    // Blocked storage or broken JSON: start with an empty case.
    return new Map();
  }
}

function writeMedals(medals: MedalsByLevel, storage: StorageLike | null): void {
  try {
    storage?.setItem(
      MEDALS_STORAGE_KEY,
      JSON.stringify(
        Object.fromEntries([...medals].map(([id, kinds]) => [id, [...kinds]])),
      ),
    );
  } catch {
    // The Medals still count until the page is closed.
  }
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
  won: ReadonlySet<MedalKind>;
}

/**
 * Awards the Medals of each Level and keeps them. It only watches: a Medal is worth no
 * points and changes nothing in the Run. A Level counts only if the player drove all of it.
 */
export class MedalCase {
  private readonly medals: Map<string, ReadonlySet<MedalKind>>;
  private level: LevelRecord | null = null;

  constructor(private readonly storage: StorageLike | null) {
    this.medals = new Map(readMedals(storage));
  }

  /** Watch one Tick. `byPlayer` is false while an Agent or a Replay drives it. */
  observe(
    before: Readonly<RunState>,
    events: readonly SimEvent[],
    byPlayer: boolean,
  ): void {
    const level = this.recordOf(before);
    level.nextTick = before.tick + 1;
    level.playerOnly &&= byPlayer;
    for (const event of events) {
      if (event.type === "pipDied") {
        level.lifeLost = true;
      } else if (event.type === "enemyCrushed") {
        level.double ||= event.comboCount >= DOUBLE_ENEMIES;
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
        current?.won.has(kind) === true
          ? "new"
          : held?.has(kind) === true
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
        won: new Set(),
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
    const held = this.medals.get(level.levelId) ?? new Set<MedalKind>();
    level.won = new Set(
      MEDAL_KINDS.filter((kind) => earned[kind] && !held.has(kind)),
    );
    if (level.won.size > 0) {
      this.medals.set(level.levelId, new Set([...held, ...level.won]));
      writeMedals(this.medals, this.storage);
    }
  }
}
