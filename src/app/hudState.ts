import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_MAX_RUN_USD,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_STRATEGY_PROMPT,
  MAX_CONSECUTIVE_AGENT_FAILURES,
  type AgentPacingMode,
  type AgentRunStatus,
  type AgentTelemetrySnapshot,
  type PinnedAgentModel,
  type ReasoningEffort,
} from "../controllers/index.js";
import {
  PEARL_LETTERS,
  type GameMode,
  type PearlLetter,
  type RunState,
} from "../sim/index.js";
import { reefDateOf } from "./dailyLevels.js";
import type { DailyStanding } from "./dailyReef.js";
import { trickPushesOf } from "./trickLevels.js";
import type { TrickView } from "./trickShots.js";
import type { LevelTime } from "./ghostRuns.js";
import { formatLevelTime } from "./levelBoard.js";
import type { MedalView } from "./medals.js";

export const HIGH_SCORE_STORAGE_KEY = "tide_poppers_high_score_v1";
const LOW_TIME_SECONDS = 15;
const USD_EPSILON = 1e-9;

export type ControlMode = "human" | "agent";
export type AgentHealthCheckState = "unknown" | "checking" | "ready" | "error";

export interface AgentHealthStatus {
  readonly configured: boolean;
  readonly allowlistedModels: readonly PinnedAgentModel[];
  readonly sessionSpendUsd: number;
  readonly sessionCapUsd: number;
  readonly keyRemainingUsd?: number;
}

export interface AgentStrategyPreset {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
}

export const AGENT_STRATEGY_PRESETS: readonly AgentStrategyPreset[] =
  Object.freeze([
    {
      id: "balanced",
      label: "Balanced (Default)",
      prompt: DEFAULT_STRATEGY_PROMPT,
    },
    {
      id: "aggressive",
      label: "Aggressive Hunter",
      prompt:
        "Hunt enemies aggressively by lining up open-backed bubbles for multi-kill bounces, while staying clear of active enemy corridors and rebounding bubbles after 6 launch grace ticks.",
    },
    {
      id: "cautious",
      label: "Cautious Survival",
      prompt:
        "Prioritize Pip survival above speed: wait in safe alcoves when enemies approach, avoid narrow lanes with rebounding bubbles, and detonate dynamite only when Pip has clear escape space.",
    },
    {
      id: "pearl_combo",
      label: "PEARL & Jewels",
      prompt:
        "Prioritize safe PEARL drifters when reachable without danger, align jewels toward Jewel Fusion, and set up multi-enemy bubble pushes to build the bonus multiplier.",
    },
  ]);

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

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

export interface AgentHudStepView {
  readonly label: string;
  readonly active: boolean;
}

export interface AgentHudSnapshot {
  readonly controlMode: ControlMode;
  readonly status: AgentRunStatus;
  readonly statusLabel: string;
  readonly pacing: AgentPacingMode;
  readonly model: PinnedAgentModel;
  readonly reasoningEffort: ReasoningEffort;
  readonly strategyPrompt: string;
  readonly spendText: string;
  readonly latencyText: string;
  readonly decisionsText: string;
  readonly thoughtText: string;
  readonly planSteps: readonly AgentHudStepView[];
  readonly haltReason: string | null;
  readonly requiresHumanTakeover: boolean;
  readonly canStart: boolean;
  readonly canPauseResume: boolean;
  readonly pauseResumeLabel: string;
  readonly agentPaused: boolean;
  readonly canStep: boolean;
  readonly canStop: boolean;
  readonly canTakeOver: boolean;
  readonly maxRunUsd: number;
  readonly maxRunUsdText: string;
  readonly healthText: string;
  readonly healthConfigured: boolean | null;
}

export interface DeriveAgentHudOptions {
  readonly controlMode: ControlMode;
  readonly telemetry: AgentTelemetrySnapshot;
  readonly strategyPrompt: string;
  readonly health: AgentHealthStatus | null;
  readonly healthState: AgentHealthCheckState;
  readonly runPhase: RunState["phase"];
}

/** Safely read persisted non-negative integer high score from storage. */
export function readHighScore(storage?: StorageLike | null): number {
  if (storage === undefined || storage === null) {
    return 0;
  }
  try {
    const raw = storage.getItem(HIGH_SCORE_STORAGE_KEY);
    if (raw === null) {
      return 0;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return 0;
    }
    return parsed;
  } catch {
    return 0;
  }
}

/** Safely write a high score integer to storage without throwing. */
export function writeHighScore(
  score: number,
  storage?: StorageLike | null,
): number {
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  if (storage === undefined || storage === null) {
    return safeScore;
  }
  try {
    storage.setItem(HIGH_SCORE_STORAGE_KEY, String(safeScore));
  } catch {
    // Ignore storage quota or sandbox errors cleanly.
  }
  return safeScore;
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
  const isDaily = reefDateOf(state.levelId) !== null;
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
    const title = isDaily
      ? "DAILY REEF CLEAR!"
      : trickPushesOf(state.levelId) !== null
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
  const isTrick = trickPushesOf(state.levelId) !== null;
  const highScore = Math.max(
    Number.isFinite(storedHighScore)
      ? Math.max(0, Math.floor(storedHighScore))
      : 0,
    // Trick Shots win no high score.
    isTrick ? 0 : Math.max(0, Math.floor(state.score)),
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
  const isDaily = reefDateOf(state.levelId) !== null;
  const actLabel = isDaily
    ? "DAILY REEF"
    : isTrick
      ? "TRICK SHOTS"
      : state.mode === "classic"
        ? `ACT ${String(state.act)}`
        : "SHOWCASE";
  const boss = state.arena.boss;

  return {
    mode: state.mode,
    course: isDaily ? "daily" : isTrick ? "tricks" : state.mode,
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

function formatAgentStatusLabel(
  controlMode: ControlMode,
  status: AgentRunStatus,
): string {
  if (controlMode === "human") {
    return "Human Control";
  }
  switch (status) {
    case "idle":
      return "Ready";
    case "thinking":
      return "Thinking…";
    case "executing":
      return "Executing";
    case "paused":
      return "Paused";
    case "halted":
      return "Halted — Take Over";
    case "stopped":
      return "Stopped";
  }
}

function isRecoverableAgentHalt(telemetry: AgentTelemetrySnapshot): boolean {
  if (telemetry.status !== "halted") {
    return true;
  }
  const isCircuitBreakerHalt =
    telemetry.consecutiveFailures >= MAX_CONSECUTIVE_AGENT_FAILURES &&
    (telemetry.haltReason?.startsWith("Paused after ") ?? false);
  if (
    isCircuitBreakerHalt &&
    telemetry.spentUsd < telemetry.maxRunUsd - USD_EPSILON
  ) {
    return true;
  }
  const budgetReached = telemetry.spentUsd >= telemetry.maxRunUsd - USD_EPSILON;
  return (
    !budgetReached &&
    (telemetry.haltReason?.startsWith("Run USD budget cap reached") ?? false)
  );
}

function formatAgentHealthText(
  health: AgentHealthStatus | null,
  healthState: AgentHealthCheckState,
): string {
  if (healthState === "checking") {
    return "BFF: Checking…";
  }
  if (healthState === "error") {
    return "BFF: Offline";
  }
  if (health === null) {
    return "BFF: Local Proxy";
  }
  if (!health.configured) {
    return "Key: Missing (OPENROUTER_API_KEY)";
  }
  const base = `Key: Ready · Session $${health.sessionSpendUsd.toFixed(2)}/$${health.sessionCapUsd.toFixed(2)}`;
  if (health.keyRemainingUsd !== undefined) {
    return `${base} · Key $${health.keyRemainingUsd.toFixed(2)} left`;
  }
  return base;
}

/** Create an initial idle AgentHudSnapshot before an Agent Run has started. */
export function createDefaultAgentHudSnapshot(): AgentHudSnapshot {
  return {
    controlMode: "human",
    status: "idle",
    statusLabel: "Human Control",
    pacing: "tactical",
    model: DEFAULT_AGENT_MODEL,
    reasoningEffort: DEFAULT_REASONING_EFFORT,
    strategyPrompt: DEFAULT_STRATEGY_PROMPT,
    spendText: `$0.0000 / $${DEFAULT_MAX_RUN_USD.toFixed(2)}`,
    latencyText: "--",
    decisionsText: "0",
    thoughtText: "No active plan yet.",
    planSteps: [],
    haltReason: null,
    requiresHumanTakeover: false,
    canStart: true,
    canPauseResume: false,
    pauseResumeLabel: "Pause",
    agentPaused: false,
    canStep: false,
    canStop: false,
    canTakeOver: false,
    maxRunUsd: DEFAULT_MAX_RUN_USD,
    maxRunUsdText: `$${DEFAULT_MAX_RUN_USD.toFixed(2)}`,
    healthText: "BFF: Local Proxy",
    healthConfigured: null,
  };
}

/** Derive a pure, immutable Agent Run HUD view-model from adapter telemetry and host state. */
export function deriveAgentHudSnapshot(
  options: DeriveAgentHudOptions,
): AgentHudSnapshot {
  const {
    controlMode,
    telemetry,
    strategyPrompt,
    health,
    healthState,
    runPhase,
  } = options;
  const isTerminalPhase = runPhase === "run_won" || runPhase === "game_over";
  const agentActive = controlMode === "agent";
  const recoverable = isRecoverableAgentHalt(telemetry);
  const agentPaused =
    agentActive &&
    (telemetry.status === "paused" || telemetry.status === "halted");

  const thoughtText =
    telemetry.thought.length > 0
      ? telemetry.thought
      : agentActive && telemetry.status === "thinking"
        ? "Waiting for model decision…"
        : "No active plan yet.";

  const planSteps: AgentHudStepView[] = telemetry.plannedActions.map(
    (step, idx) => ({
      label: `${String(idx + 1)}. ${step.action.toUpperCase()} ${step.dir} ×${String(step.amount)}`,
      active:
        agentActive &&
        telemetry.status === "executing" &&
        idx === telemetry.activeActionIndex,
    }),
  );

  return {
    controlMode,
    status: telemetry.status,
    statusLabel: formatAgentStatusLabel(controlMode, telemetry.status),
    pacing: telemetry.pacing,
    model: telemetry.model,
    reasoningEffort: telemetry.reasoningEffort,
    strategyPrompt,
    spendText: `$${telemetry.spentUsd.toFixed(4)} / $${telemetry.maxRunUsd.toFixed(2)}`,
    latencyText:
      telemetry.lastLatencyMs !== null
        ? `${String(Math.round(telemetry.lastLatencyMs))} ms`
        : "--",
    decisionsText: String(telemetry.decisionCount),
    thoughtText,
    planSteps,
    haltReason: telemetry.haltReason,
    requiresHumanTakeover: agentActive && telemetry.requiresHumanTakeover,
    canStart:
      !agentActive ||
      isTerminalPhase ||
      telemetry.status === "stopped" ||
      telemetry.status === "halted",
    canPauseResume:
      agentActive &&
      !isTerminalPhase &&
      telemetry.status !== "stopped" &&
      recoverable,
    pauseResumeLabel: agentPaused ? "Resume" : "Pause",
    agentPaused,
    canStep:
      agentActive &&
      !isTerminalPhase &&
      telemetry.status !== "stopped" &&
      recoverable,
    canStop: agentActive && telemetry.status !== "stopped",
    canTakeOver: agentActive,
    maxRunUsd: telemetry.maxRunUsd,
    maxRunUsdText: `$${telemetry.maxRunUsd.toFixed(2)}`,
    healthText: formatAgentHealthText(health, healthState),
    healthConfigured: health?.configured ?? null,
  };
}
