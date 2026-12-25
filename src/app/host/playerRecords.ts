import type { GhostPip } from "../../render/index.js";
import type {
  GameMode,
  LevelDefinition,
  RunState,
  StepResult,
} from "../../sim/index.js";
import { courseKindOf } from "../course.js";
import { reefDateOf, type ReefDate } from "../dailyLevels.js";
import { DailyRecords, type DailyStanding } from "../dailyReef.js";
import { AGENT_GHOSTS_STORAGE_KEY, GhostRuns } from "../ghostRuns.js";
import { HighScore } from "../highScore.js";
import type { DeriveHudOptions } from "../hudState.js";
import { deriveLevelBoard, type LevelBoardSnapshot } from "../levelBoard.js";
import { MedalCase } from "../medals.js";
import type { ShellUiSettings } from "../shell.js";
import { StoredIds, type StorageLike } from "../storage.js";
import { TrickShots } from "../trickShots.js";

export const REACHED_LEVELS_STORAGE_KEY = "tide_poppers_levels_v1";

/** Who gives the Intents of a Tick. */
export type Driver = "player" | "agent" | "replay";

/** What the HUD shows about the Level on screen from the records. */
type LevelView = Required<
  Pick<
    DeriveHudOptions,
    "medals" | "levelTime" | "agentTicks" | "daily" | "trick"
  >
>;

function isRunOver({ phase }: Readonly<RunState>): boolean {
  return phase === "run_won" || phase === "game_over";
}

/**
 * Everything that outlasts a Run: the high score, Medals, best times with their Ghosts,
 * reached Levels, the Daily Reef and solved Trick Shots. It knows what counts for whom. It
 * only watches the Run and changes nothing in it.
 */
export class PlayerRecords {
  private readonly bestScore: HighScore;
  private readonly medals: MedalCase;
  private readonly playerRuns: GhostRuns;
  private readonly agentRuns: GhostRuns;
  private readonly reached: StoredIds;
  private readonly daily: DailyRecords;
  private readonly tricks: TrickShots;

  /** No Agent and no Replay has had a hand in this Run so far. */
  private onlyPlayer = true;
  /** How the player stood when this Run of the Daily Reef ended. */
  private dailyResult: DailyStanding | null = null;

  constructor(
    storage: StorageLike | null,
    private readonly today: () => ReefDate,
  ) {
    this.bestScore = new HighScore(storage);
    this.medals = new MedalCase(storage);
    this.playerRuns = new GhostRuns(storage);
    this.agentRuns = new GhostRuns(storage, AGENT_GHOSTS_STORAGE_KEY);
    this.reached = new StoredIds(storage, REACHED_LEVELS_STORAGE_KEY);
    this.daily = new DailyRecords(storage);
    this.tricks = new TrickShots(storage);
  }

  get highScore(): number {
    return this.bestScore.value;
  }

  /** Another Run starts, live or as a Replay. */
  beginRun(): void {
    this.onlyPlayer = true;
    this.dailyResult = null;
  }

  /** Watch one Tick. Call it for every Tick of the Run. */
  observe(
    before: Readonly<RunState>,
    stepped: StepResult,
    driver: Driver,
  ): void {
    const byPlayer = driver === "player";
    this.onlyPlayer &&= byPlayer;
    const course = courseKindOf(before.levelId);
    if (course === "tricks") {
      // Trick Shots are about pushes only: no Medals, times, Ghosts or high score.
      this.tricks.observe(before, stepped, byPlayer);
      return;
    }
    this.medals.observe(before, stepped, byPlayer);
    this.playerRuns.observe(before, stepped, byPlayer);
    this.agentRuns.observe(before, stepped, driver === "agent");
    if (driver !== "replay") {
      this.bestScore.offer(stepped.state.score);
    }
    if (!this.onlyPlayer) {
      return;
    }
    if (course === null) {
      const { levelId } = stepped.state;
      // This runs on every Tick, so only a new Level is written.
      if (!this.reached.has(levelId)) {
        this.reached.add(levelId);
      }
    } else {
      this.finishDaily(before, stepped.state);
    }
  }

  /** What to show about the Level on screen. */
  levelView(state: Readonly<RunState>, driver: Driver): LevelView {
    const byPlayer = driver === "player";
    const isTrick = courseKindOf(state.levelId) === "tricks";
    return {
      medals: isTrick ? [] : this.medals.view(state, byPlayer),
      levelTime: isTrick ? null : this.playerRuns.timeOf(state, byPlayer),
      agentTicks: this.agentRuns.bestTicksOf(state.levelId),
      daily: this.dailyResult,
      trick: driver === "agent" ? null : this.tricks.view(state),
    };
  }

  /**
   * The Ghost to race, for a picture `alpha` of the way from the last Tick to this one. If
   * the chosen opponent has never cleared the Level, the other one swims.
   */
  ghostAt(
    state: Readonly<RunState>,
    alpha: number,
    driver: Driver,
    choice: NonNullable<ShellUiSettings["ghost"]>,
  ): GhostPip | null {
    if (choice === "off") {
      return null;
    }
    const [chosen, other] =
      choice === "agent"
        ? [this.agentRuns, this.playerRuns]
        : [this.playerRuns, this.agentRuns];
    const opponent =
      chosen.bestTicksOf(state.levelId) === null ? other : chosen;
    const ghost = this.playerRuns.ghostAt(
      state,
      alpha,
      driver === "player",
      opponent,
    );
    return ghost && { ...ghost, byAgent: opponent === this.agentRuns };
  }

  /** The Level Board as of today. */
  board(
    levels: Readonly<Record<GameMode, readonly LevelDefinition[]>>,
    currentLevelId: string | null,
  ): LevelBoardSnapshot {
    return deriveLevelBoard(
      levels,
      {
        hasReached: (id) => this.reached.has(id),
        medalsOf: (id) => this.medals.heldIn(id),
        bestTicksOf: (id) => this.playerRuns.bestTicksOf(id),
        hasSolved: (id) => this.tricks.hasSolved(id),
      },
      currentLevelId,
      this.daily.standingOn(this.today()),
    );
  }

  /** The first Trick Shot that is still to be solved, or else the first of all. */
  nextTrickIndex(): number {
    return this.tricks.nextIndex();
  }

  /** A missed Trick Shot has been on screen for long enough. */
  isTrickRetryDue(state: Readonly<RunState>): boolean {
    return this.tricks.isRetryDue(state);
  }

  private finishDaily(
    before: Readonly<RunState>,
    state: Readonly<RunState>,
  ): void {
    const date = reefDateOf(before.levelId);
    if (date !== null && !isRunOver(before) && isRunOver(state)) {
      this.dailyResult = this.daily.finish(
        date,
        state.score,
        state.phase === "run_won",
        this.today(),
      );
    }
  }
}
