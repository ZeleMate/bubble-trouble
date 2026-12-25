import { reefDateOf, type DailyReef } from "./dailyLevels.js";
import { trickPushesOf, type TrickCourse } from "./trickLevels.js";

/** The Levels of a Run that goes through others than those of its mode. */
export type Course = DailyReef | TrickCourse;

/** What kind of course a Level belongs to, or null for a Level of a mode. */
export function courseKindOf(levelId: string): Course["kind"] | null {
  if (reefDateOf(levelId) !== null) {
    return "daily";
  }
  return trickPushesOf(levelId) === null ? null : "tricks";
}
