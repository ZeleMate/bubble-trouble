import type { ReplayArtifact } from "../../controllers/index.js";
import {
  createInitialRunState,
  type GameMode,
  type LevelDefinition,
  type RunState,
} from "../../sim/index.js";
import { courseOf, type Course } from "../course.js";
import { createDailyReef, type ReefDate } from "../dailyLevels.js";
import { TRICK_COURSE } from "../trickLevels.js";

export interface RunSelectionConfig {
  readonly levels: Readonly<Record<GameMode, readonly LevelDefinition[]>>;
  readonly mode: GameMode;
  /** The seed of the first Run. Each later one gets the next. */
  readonly baseSeed: number;
  readonly today: () => ReefDate;
}

/** What a live Run was started with, so that it can be recorded. */
export interface LiveRun {
  readonly levels: readonly LevelDefinition[];
  readonly startLevelIndex: number;
  readonly mode: GameMode;
  readonly seed: number;
}

/**
 * What the next Run goes through, where it starts and with which seed. A choice stays until
 * the next one, so that `begin` can start the same thing again.
 */
export class RunSelection {
  private chosenMode: GameMode;
  /** Set while the Run goes through other Levels than the mode's own. */
  private course: Course | null = null;
  private startLevelIndex = 0;
  private runsBegun = 0;
  private lastSeed: number;

  constructor(private readonly config: RunSelectionConfig) {
    this.chosenMode = config.mode;
    this.lastSeed = config.baseSeed;
  }

  get mode(): GameMode {
    return this.chosenMode;
  }

  /** The seed of the last live Run. */
  get seed(): number {
    return this.lastSeed;
  }

  get isTrickShot(): boolean {
    return this.course?.kind === "tricks";
  }

  get liveRun(): LiveRun {
    return {
      levels: this.levels,
      startLevelIndex: this.startLevelIndex,
      mode: this.chosenMode,
      seed: this.lastSeed,
    };
  }

  /** Whether the Run goes through the Levels of this mode, and not through a course. */
  isMode(mode: GameMode): boolean {
    return this.course === null && this.chosenMode === mode;
  }

  /** The Levels of a mode, from this one on. False if there is no such Level. */
  selectMode(mode: GameMode, levelIndex = 0): boolean {
    if (this.config.levels[mode][levelIndex] === undefined) {
      return false;
    }
    this.select(mode, null, levelIndex);
    return true;
  }

  /** The Daily Reef. Which one that is, is decided when the Run begins. */
  selectDaily(): void {
    this.select("classic", createDailyReef(this.config.today()), 0);
  }

  /** The Trick Shots, from this one on. False if there is no such one. */
  selectTricks(index: number): boolean {
    if (TRICK_COURSE.levels[index] === undefined) {
      return false;
    }
    this.select("classic", TRICK_COURSE, index);
    return true;
  }

  /** The Levels that a Replay was recorded in. */
  levelsOf({
    levelId,
    mode,
  }: Pick<ReplayArtifact, "levelId" | "mode">): readonly LevelDefinition[] {
    return courseOf(levelId)?.levels ?? this.config.levels[mode];
  }

  /** Stay with what this Replay showed, for the Run after it. */
  selectReplay(
    { levelId, mode }: Pick<ReplayArtifact, "levelId" | "mode">,
    { levelIndex }: Readonly<RunState>,
  ): void {
    const course = courseOf(levelId);
    if (course?.kind === "tricks") {
      this.select(mode, course, levelIndex);
    } else if (course !== null || !this.isMode(mode)) {
      this.select(mode, course, 0);
    }
  }

  /** The first state of a new Run. */
  begin(seed?: number): RunState {
    if (this.course?.kind === "daily") {
      // It may be past midnight by now.
      this.course = createDailyReef(this.config.today());
    }
    // Everyone meets the same Enemies in the reef of the day.
    this.lastSeed =
      seed ??
      this.course?.seed ??
      (this.config.baseSeed + this.runsBegun) >>> 0;
    this.runsBegun += 1;
    return createInitialRunState(this.levels, {
      mode: this.chosenMode,
      seed: this.lastSeed,
      startLevelIndex: this.startLevelIndex,
    });
  }

  private get levels(): readonly LevelDefinition[] {
    return this.course?.levels ?? this.config.levels[this.chosenMode];
  }

  private select(
    mode: GameMode,
    course: Course | null,
    levelIndex: number,
  ): void {
    this.chosenMode = mode;
    this.course = course;
    this.startLevelIndex = levelIndex;
  }
}
