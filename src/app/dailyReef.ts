import { z } from "zod";

import { reefDateOf, type ReefDate } from "./dailyLevels.js";
import type { StorageLike } from "./hudState.js";

export const DAILY_REEF_STORAGE_KEY = "tide_poppers_daily_v1";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The player's own calendar day, so that a new reef comes at midnight. */
export function reefDateAt(timeMs: number): ReefDate {
  const time = new Date(timeMs);
  const digits = (value: number, length: number): string =>
    String(value).padStart(length, "0");
  return [
    digits(time.getFullYear(), 4),
    digits(time.getMonth() + 1, 2),
    digits(time.getDate(), 2),
  ].join("-");
}

function dayBefore(date: ReefDate): ReefDate {
  return new Date(Date.parse(date) - DAY_MS).toISOString().slice(0, 10);
}

/**
 * Without the reefs that nobody can play again: all but the one of the Level that was just
 * played, or else all but the newest.
 */
export function withoutOldReefs<T>(
  byLevelId: ReadonlyMap<string, T>,
  playedLevelId: string,
): ReadonlyMap<string, T> {
  const kept =
    reefDateOf(playedLevelId) ??
    [...byLevelId.keys()]
      .map((id) => reefDateOf(id) ?? "")
      .reduce((a, b) => (a > b ? a : b), "");
  return new Map(
    [...byLevelId].filter(([id]) => (reefDateOf(id) ?? kept) === kept),
  );
}

const dateSchema = z.iso.date();
const recordSchema = z.object({
  date: dateSchema,
  bestScore: z.number().int().nonnegative(),
  /** The last day with a cleared reef, and how many there were in a row. */
  clearedOn: dateSchema.nullable(),
  streak: z.number().int().nonnegative(),
});
type DailyRecord = z.infer<typeof recordSchema>;

function readRecord(storage: StorageLike | null): DailyRecord | null {
  try {
    return (
      recordSchema.safeParse(
        JSON.parse(storage?.getItem(DAILY_REEF_STORAGE_KEY) ?? "null"),
      ).data ?? null
    );
  } catch {
    return null;
  }
}

/** What both know together: the newer day, the higher score and the longer streak. */
function mergeRecords(
  a: DailyRecord | null,
  b: DailyRecord | null,
): DailyRecord | null {
  if (a === null || b === null) {
    return a ?? b;
  }
  const newer = a.date >= b.date ? a : b;
  const clearedOn = [a, b].map((record) => record.clearedOn ?? "").sort()[1];
  return {
    date: newer.date,
    bestScore:
      a.date === b.date ? Math.max(a.bestScore, b.bestScore) : newer.bestScore,
    clearedOn: clearedOn === undefined || clearedOn === "" ? null : clearedOn,
    streak: Math.max(
      ...[a, b].map((record) =>
        (record.clearedOn ?? "") === clearedOn ? record.streak : 0,
      ),
    ),
  };
}

export interface DailyStanding {
  /** The best score of the day, or null before the first Run of the day has ended. */
  readonly bestScore: number | null;
  /** Days in a row with a cleared reef. It is still alive if today's is missing. */
  readonly streak: number;
}

/** Keeps the player's best score of the day, and the days in a row. */
export class DailyRecords {
  private record: DailyRecord | null = null;

  constructor(private readonly storage: StorageLike | null) {}

  /** How the player stands on this day, which is today. */
  standingOn(date: ReefDate): DailyStanding {
    const record = this.recordUntil(date);
    const isAlive =
      record?.clearedOn === date || record?.clearedOn === dayBefore(date);
    return {
      bestScore: record?.date === date ? record.bestScore : null,
      streak: isAlive ? record.streak : 0,
    };
  }

  /**
   * Note a finished Run of the reef of `date`. The best score returned is the one before
   * it. A Run that went on past midnight still counts for its own day, unless the new
   * reef has been played by now.
   */
  finish(
    date: ReefDate,
    score: number,
    cleared: boolean,
    today: ReefDate = date,
  ): DailyStanding {
    const record = this.recordUntil(today);
    const before = this.standingOn(date);
    if (record !== null && record.date > date) {
      return before;
    }
    const streak =
      before.streak + (cleared && record?.clearedOn !== date ? 1 : 0);
    this.record = {
      date,
      bestScore: Math.max(score, before.bestScore ?? 0),
      clearedOn: cleared ? date : (record?.clearedOn ?? null),
      streak,
    };
    try {
      this.storage?.setItem(
        DAILY_REEF_STORAGE_KEY,
        JSON.stringify(this.record),
      );
    } catch {
      // It counts until the page is closed.
    }
    return { bestScore: before.bestScore, streak };
  }

  /**
   * Everything known, also from another tab. A record from the future was made while the
   * clock was wrong, and must not stand in the way until that day comes.
   */
  private recordUntil(today: ReefDate): DailyRecord | null {
    const [mine, stored] = [this.record, readRecord(this.storage)].map(
      (record) => (record !== null && record.date <= today ? record : null),
    );
    return mergeRecords(mine ?? null, stored ?? null);
  }
}
