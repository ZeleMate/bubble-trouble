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

/** Only the newest reef is worth keeping: nobody can play an older one again. */
export function withoutOldReefs<T>(
  byLevelId: ReadonlyMap<string, T>,
): ReadonlyMap<string, T> {
  const newest = [...byLevelId.keys()]
    .map((id) => reefDateOf(id) ?? "")
    .reduce((a, b) => (a > b ? a : b), "");
  return new Map(
    [...byLevelId].filter(([id]) => (reefDateOf(id) ?? newest) === newest),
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

export interface DailyStanding {
  /** The best score of the day, or null before the first Run of the day has ended. */
  readonly bestScore: number | null;
  /** Days in a row with a cleared reef. It is still alive if today's is missing. */
  readonly streak: number;
}

/** Keeps the player's best score of the day, and the days in a row. */
export class DailyRecords {
  private record: DailyRecord | null;

  constructor(private readonly storage: StorageLike | null) {
    this.record = readRecord(storage);
  }

  standingOn(date: ReefDate): DailyStanding {
    const { record } = this;
    const isAlive =
      record?.clearedOn === date || record?.clearedOn === dayBefore(date);
    return {
      bestScore: record?.date === date ? record.bestScore : null,
      streak: isAlive ? record.streak : 0,
    };
  }

  /** Note a finished Run. The best score returned is the one before it. */
  finish(date: ReefDate, score: number, cleared: boolean): DailyStanding {
    // Another tab may have saved a Run since.
    this.record = readRecord(this.storage) ?? this.record;
    const before = this.standingOn(date);
    if (this.record !== null && this.record.date > date) {
      // The Run went on past midnight, and a newer reef has been played by now.
      return before;
    }
    const isFirstClear = cleared && this.record?.clearedOn !== date;
    const streak = before.streak + (isFirstClear ? 1 : 0);
    this.record = {
      date,
      bestScore: Math.max(score, before.bestScore ?? 0),
      clearedOn: cleared ? date : (this.record?.clearedOn ?? null),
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
}
