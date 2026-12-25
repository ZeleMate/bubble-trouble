import {
  SIM_TICK_RATE_HZ,
  type GameMode,
  type LevelDefinition,
  type LevelTheme,
} from "../sim/index.js";
import type { DailyStanding } from "./dailyReef.js";
import { MEDAL_KINDS, type MedalKind } from "./medals.js";
import { TRICK_LEVELS } from "./trickLevels.js";

export interface LevelBoardEntry {
  readonly mode: GameMode;
  readonly levelIndex: number;
  readonly name: string;
  /** The Act, or the Showcase. */
  readonly group: string;
  readonly theme: LevelTheme;
  /** The player has got here before, so a Run may start here. */
  readonly open: boolean;
  /** The Level that is on screen right now. */
  readonly current: boolean;
  readonly medals: readonly {
    readonly kind: MedalKind;
    readonly won: boolean;
  }[];
  readonly bestText: string | null;
  /** The Arena at the start, for a small map. */
  readonly level: LevelDefinition;
}

export interface TrickBoardEntry {
  readonly name: string;
  readonly solved: boolean;
  /** The one that is on screen right now. */
  readonly current: boolean;
}

export interface LevelBoardSnapshot {
  readonly entries: readonly LevelBoardEntry[];
  readonly medalsWon: number;
  readonly medalsTotal: number;
  /** How the player stands in today's reef. */
  readonly daily: DailyStanding;
  readonly tricks: readonly TrickBoardEntry[];
}

export function formatMedalCount({
  medalsWon,
  medalsTotal,
}: Pick<LevelBoardSnapshot, "medalsWon" | "medalsTotal">): string {
  return `★ ${String(medalsWon)}/${String(medalsTotal)}`;
}

/** The best score of the day, or that today's reef is still to be played. */
export function formatDailyNote({ bestScore }: DailyStanding): string {
  return bestScore === null ? "NEW!" : `★ ${bestScore.toLocaleString("en-US")}`;
}

/** What the player has done so far, from wherever it is kept. */
export interface LevelRecords {
  hasReached(levelId: string): boolean;
  medalsOf(levelId: string): readonly MedalKind[];
  bestTicksOf(levelId: string): number | null;
  /** Whether a Trick Shot has been solved. */
  hasSolved(levelId: string): boolean;
}

export function formatLevelTime(ticks: number): string {
  return `${(ticks / SIM_TICK_RATE_HZ).toFixed(1)} S`;
}

/** All Levels of the game with what the player has done in each. */
export function deriveLevelBoard(
  levels: Readonly<Record<GameMode, readonly LevelDefinition[]>>,
  records: LevelRecords,
  currentLevelId: string | null,
  daily: DailyStanding,
): LevelBoardSnapshot {
  const hasCleared = (levelId: string): boolean =>
    records.medalsOf(levelId).length > 0 ||
    records.bestTicksOf(levelId) !== null;
  const entries = [...levels.classic, ...levels.showcase].map(
    (level): LevelBoardEntry => {
      const levelIndex = levels[level.mode].indexOf(level);
      const held = records.medalsOf(level.id);
      const bestTicks = records.bestTicksOf(level.id);
      const before = levels[level.mode][levelIndex - 1];
      return {
        mode: level.mode,
        levelIndex,
        name: level.name,
        group:
          level.mode === "classic" ? `ACT ${String(level.act)}` : "SHOWCASE",
        theme: level.theme,
        open:
          levelIndex === 0 ||
          records.hasReached(level.id) ||
          hasCleared(level.id) ||
          // Clearing a Level leads to the next one.
          (before !== undefined && hasCleared(before.id)),
        current: level.id === currentLevelId,
        medals: MEDAL_KINDS.map((kind) => ({ kind, won: held.includes(kind) })),
        bestText: bestTicks === null ? null : formatLevelTime(bestTicks),
        level,
      };
    },
  );
  const medals = entries.flatMap((entry) => entry.medals);
  return {
    entries,
    medalsWon: medals.filter(({ won }) => won).length,
    medalsTotal: medals.length,
    daily,
    // All of them are open, so that nobody is stuck at a hard one.
    tricks: TRICK_LEVELS.map(({ id, name }) => ({
      name,
      solved: records.hasSolved(id),
      current: id === currentLevelId,
    })),
  };
}
