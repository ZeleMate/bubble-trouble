import {
  DEFAULT_AGENT_MODEL,
  type PinnedAgentModel,
} from "../controllers/index.js";
import {
  PEARL_LETTERS,
  type GameMode,
  type PearlLetter,
  type RunState,
} from "../sim/index.js";
import { courseKindOf } from "./course.js";
import type { DailyStanding } from "./dailyReef.js";
import type { TrickView } from "./trickShots.js";
import type { LevelTime } from "./ghostRuns.js";
import { formatLevelTime } from "./levelBoard.js";
import type { MedalView } from "./medals.js";

const LOW_TIME_SECONDS = 15;
export interface PearlSlotView {
  readonly letter: PearlLetter;
  readonly collected: boolean;
}

export interface HudBannerView {
  readonly kind:
    | "none"
    | "ready"
    | "level_clear"
    | "trick_missed"
    | "paused"
    | "run_won"
    | "game_over"
    | "agent_thinking";
  readonly position: "none" | "top_strip" | "center_modal";
  readonly title: string;
  readonly subtitle: string;
  readonly showAction: boolean;
  readonly actionLabel: string;
  /** The Medals of this Level, or none. */
  readonly medals: readonly MedalView[];
}

export interface HudBossView {
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: 1 | 2 | 3;
  readonly shielded: boolean;
}

export interface HudSnapshot {
  readonly mode: GameMode;
  /** What the Level belongs to: the mode, or one of the courses beside it. */
  readonly course: GameMode | "daily" | "tricks";
  /** The pushes of a Trick Shot, or null in any other Level. */
  readonly pushes: Pick<TrickView, "pushes" | "pushesLeft"> | null;
  readonly score: number;
  readonly scoreText: string;
  readonly highScore: number;
  readonly highScoreText: string;
  readonly lives: number;
  readonly livesText: string;
  readonly pearlSlots: readonly PearlSlotView[];
  readonly bonusMultiplier: number;
  readonly bonusMultiplierText: string;
  readonly actLabel: string;
  readonly levelLabel: string;
  readonly levelName: string;
  readonly timeSeconds: number;
  readonly timeText: string;
  readonly timePercent: number;
  readonly lowTime: boolean;
  /** Without a time bonus there is nothing to be quick for, and no clock. */
  readonly hasClock: boolean;
  readonly paused: boolean;
  readonly muted: boolean;
  readonly boss: HudBossView | null;
  readonly banner: HudBannerView;
}

export interface DeriveHudOptions {
  readonly paused: boolean;
  readonly muted: boolean;
  readonly agentThinking?: boolean;
  readonly agentModel?: PinnedAgentModel;
  readonly medals?: readonly MedalView[];
  /** How fast the player is in this Level, or null if somebody else plays. */
  readonly levelTime?: LevelTime | null;
  /** The Agent's fastest clear of this Level. */
  readonly agentTicks?: number | null;
  /** How the player stood in the Daily Reef when this Run of it ended. */
  readonly daily?: DailyStanding | null;
  /** How the Trick Shot on screen stands. */
  readonly trick?: TrickView | null;
}

function formatScore(value: number): string {
  return Math.max(0, Math.floor(value)).toLocaleString("en-US");
}

/** The time of this clear, next to the best one before it. */
function describeClear(
  state: Readonly<RunState>,
  time: LevelTime | null,
  agentTicks: number | null,
): string {
  const score = `SCORE ${formatScore(state.score)}`;
  if (time?.ticks == null) {
    return score;
  }
  const { ticks, bestTicks } = time;
  const compared =
    bestTicks === null
      ? ""
      : ticks < bestTicks
        ? " · NEW BEST!"
        : ` · BEST ${formatLevelTime(bestTicks)}`;
  const agent =
    agentTicks === null
      ? ""
      : ticks < agentTicks
        ? " · AGENT BEATEN!"
        : ` · AGENT ${formatLevelTime(agentTicks)}`;
  return `${score} · ${formatLevelTime(ticks)}${compared}${agent}`;
}

/** The times to beat. */
function describeReady(
  time: LevelTime | null,
  agentTicks: number | null,
): string {
  return [
    "READY!",
    ...(time?.bestTicks == null
      ? []
      : [`BEST ${formatLevelTime(time.bestTicks)}`]),
    ...(time === null || agentTicks === null
      ? []
      : [`AGENT ${formatLevelTime(agentTicks)}`]),
  ].join(" · ");
}

/** The score of a finished Daily Reef, next to the best earlier one of that day. */
function describeDaily(
  { score, phase }: Readonly<RunState>,
  { bestScore, streak }: DailyStanding,
): string {
  return [
    `SCORE ${formatScore(score)}`,
    ...(bestScore === null
      ? []
      : [
          score > bestScore
            ? "NEW BEST!"
            : `TODAY'S BEST ${formatScore(bestScore)}`,
        ]),
    ...(phase === "run_won" && streak > 1
      ? [`${String(streak)} DAYS IN A ROW`]
      : []),
  ].join(" · ");
}

const LAST_TRICK_TITLE = "LAST TRICK SHOT DONE!";

function countPushes(count: number): string {
  return count === 1 ? "1 PUSH" : `${String(count)} PUSHES`;
}

/** What the banner says in a Trick Shot, as far as that differs from other Levels. */
function describeTrick(
  { phase, levelIndex }: Readonly<RunState>,
  levelName: string,
  { pushes, missed, solved, total }: TrickView,
): Pick<HudBannerView, "kind" | "title" | "subtitle"> | null {
  const progress = `${String(solved)} OF ${String(total)} SOLVED`;
  if (missed) {
    return {
      kind: "trick_missed",
      title: phase === "player_dying" ? "OUCH!" : "OUT OF PUSHES!",
      subtitle: "ONCE MORE…",
    };
  }
  switch (phase) {
    case "ready":
      return {
        kind: "ready",
        title: `TRICK SHOT ${String(levelIndex + 1)} · ${levelName.toUpperCase()}`,
        subtitle: `CLEAR IT WITH ${countPushes(pushes)} · R: TRY AGAIN`,
      };
    case "level_clear":
      return { kind: "level_clear", title: "WHAT A SHOT!", subtitle: progress };
    case "run_won":
      return {
        kind: "run_won",
        title: solved === total ? "ALL TRICK SHOTS SOLVED!" : LAST_TRICK_TITLE,
        subtitle: progress,
      };
    default:
      return null;
  }
}

function deriveBanner(
  state: Readonly<RunState>,
  levelName: string,
  options: DeriveHudOptions,
): HudBannerView {
  const medals = options.medals ?? [];
  const levelTime = options.levelTime ?? null;
  const agentTicks = options.agentTicks ?? null;
  const daily = options.daily ?? null;
  const course = courseKindOf(state.levelId);
  const trick = options.trick ?? null;
  const trickText =
    trick === null || options.paused
      ? null
      : describeTrick(state, levelName, trick);
  if (trickText !== null) {
    const isOver = trickText.kind === "run_won";
    return {
      ...trickText,
      position: isOver ? "center_modal" : "top_strip",
      showAction: isOver,
      actionLabel: isOver ? "PLAY ON" : "",
      medals: [],
    };
  }
  if (state.phase === "run_won") {
    const title =
      course === "daily"
        ? "DAILY REEF CLEAR!"
        : course === "tricks"
          ? LAST_TRICK_TITLE
          : state.mode === "showcase"
            ? "SHOWCASE COMPLETE!"
            : state.levels.length <= 3 && state.act === 1
              ? "ACT 1 COMPLETE!"
              : "CAMPAIGN COMPLETE!";
    return {
      kind: "run_won",
      position: "center_modal",
      title,
      subtitle:
        daily === null
          ? `FINAL SCORE ${formatScore(state.score)}`
          : describeDaily(state, daily),
      showAction: true,
      actionLabel: "PLAY AGAIN",
      medals: [],
    };
  }

  if (state.phase === "game_over") {
    return {
      kind: "game_over",
      position: "center_modal",
      title: "GAME OVER",
      subtitle:
        daily === null
          ? `SCORE ${formatScore(state.score)}`
          : describeDaily(state, daily),
      showAction: true,
      actionLabel: "PLAY AGAIN",
      medals: [],
    };
  }

  if (options.paused) {
    return {
      kind: "paused",
      position: "center_modal",
      title: "PAUSED",
      subtitle: "PRESS P OR RESUME",
      showAction: true,
      actionLabel: "RESUME",
      medals,
    };
  }

  if (state.phase === "ready") {
    return {
      kind: "ready",
      position: "top_strip",
      title: `LEVEL ${String(state.levelIndex + 1)} · ${levelName.toUpperCase()}`,
      subtitle: describeReady(levelTime, agentTicks),
      showAction: false,
      actionLabel: "",
      medals,
    };
  }

  if (state.phase === "level_clear") {
    return {
      kind: "level_clear",
      position: "top_strip",
      title: "LEVEL CLEAR!",
      subtitle: describeClear(state, levelTime, agentTicks),
      showAction: false,
      actionLabel: "",
      medals,
    };
  }

  if (options.agentThinking === true && state.phase === "playing") {
    return {
      kind: "agent_thinking",
      position: "top_strip",
      title: "AGENT THINKING…",
      subtitle: options.agentModel ?? DEFAULT_AGENT_MODEL,
      showAction: false,
      actionLabel: "",
      medals: [],
    };
  }

  return {
    kind: "none",
    position: "none",
    title: "",
    subtitle: "",
    showAction: false,
    actionLabel: "",
    medals: [],
  };
}

/** Derive a pure, immutable HUD view-model snapshot from RunState + host flags. */
export function deriveHudSnapshot(
  state: Readonly<RunState>,
  storedHighScore: number,
  options: DeriveHudOptions,
): HudSnapshot {
  const course = courseKindOf(state.levelId);
  const highScore = Math.max(
    Number.isFinite(storedHighScore)
      ? Math.max(0, Math.floor(storedHighScore))
      : 0,
    // Trick Shots win no high score.
    course === "tricks" ? 0 : Math.max(0, Math.floor(state.score)),
  );
  const currentLevel = state.levels[state.levelIndex];
  const levelName = currentLevel?.name ?? state.levelId;
  const tickRate = Math.max(1, state.rules.tickRateHz);
  const timeSeconds = Math.max(
    0,
    Math.ceil(state.arena.levelTicksRemaining / tickRate),
  );
  const timeRatio =
    state.arena.parTicks > 0
      ? Math.max(
          0,
          Math.min(1, state.arena.levelTicksRemaining / state.arena.parTicks),
        )
      : 0;
  const lowTime =
    state.phase === "playing" &&
    state.arena.levelTicksRemaining > 0 &&
    state.arena.levelTicksRemaining < LOW_TIME_SECONDS * tickRate;

  // Showcase Levels belong to no Act.
  const actLabel =
    course === "daily"
      ? "DAILY REEF"
      : course === "tricks"
        ? "TRICK SHOTS"
        : state.mode === "classic"
          ? `ACT ${String(state.act)}`
          : "SHOWCASE";
  const boss = state.arena.boss;

  return {
    mode: state.mode,
    course: course ?? state.mode,
    pushes: options.trick ?? null,
    score: state.score,
    scoreText: formatScore(state.score),
    highScore,
    highScoreText: formatScore(highScore),
    lives: state.lives,
    livesText: `x${String(Math.max(0, state.lives))}`,
    pearlSlots: PEARL_LETTERS.map((letter) => ({
      letter,
      collected: state.pearlProgress.includes(letter),
    })),
    bonusMultiplier: state.bonusMultiplier,
    bonusMultiplierText: `x${String(state.bonusMultiplier)}`,
    actLabel,
    levelLabel: `LV ${String(state.levelIndex + 1)}/${String(state.levels.length)}`,
    levelName,
    timeSeconds,
    timeText: `${String(timeSeconds)}s`,
    timePercent: Math.round(timeRatio * 100),
    lowTime,
    hasClock: state.arena.parTimeBonus > 0,
    paused: options.paused,
    muted: options.muted,
    boss:
      boss !== undefined
        ? {
            hp: boss.hp,
            maxHp: boss.maxHp,
            phase: boss.phase,
            shielded: boss.shieldTicks > 0,
          }
        : null,
    banner: deriveBanner(state, levelName, options),
  };
}
