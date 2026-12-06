import {
  PEARL_LETTERS,
  type PearlLetter,
  type RunState,
} from "../sim/index.js";

export const HIGH_SCORE_STORAGE_KEY = "tide_poppers_high_score_v1";
const LOW_TIME_SECONDS = 15;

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
    "none" | "ready" | "level_clear" | "paused" | "run_won" | "game_over";
  readonly position: "none" | "top_strip" | "center_modal";
  readonly title: string;
  readonly subtitle: string;
  readonly showAction: boolean;
  readonly actionLabel: string;
}

export interface HudSnapshot {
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
  readonly paused: boolean;
  readonly muted: boolean;
  readonly banner: HudBannerView;
}

export interface DeriveHudOptions {
  readonly paused: boolean;
  readonly muted: boolean;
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

function deriveBanner(
  state: Readonly<RunState>,
  levelName: string,
  paused: boolean,
): HudBannerView {
  if (state.phase === "run_won") {
    return {
      kind: "run_won",
      position: "center_modal",
      title: "ACT 1 COMPLETE!",
      subtitle: `FINAL SCORE ${formatScore(state.score)}`,
      showAction: true,
      actionLabel: "PLAY AGAIN",
    };
  }

  if (state.phase === "game_over") {
    return {
      kind: "game_over",
      position: "center_modal",
      title: "GAME OVER",
      subtitle: `SCORE ${formatScore(state.score)}`,
      showAction: true,
      actionLabel: "PLAY AGAIN",
    };
  }

  if (paused) {
    return {
      kind: "paused",
      position: "center_modal",
      title: "PAUSED",
      subtitle: "PRESS P OR RESUME",
      showAction: true,
      actionLabel: "RESUME",
    };
  }

  if (state.phase === "ready") {
    return {
      kind: "ready",
      position: "top_strip",
      title: `LEVEL ${String(state.levelIndex + 1)} · ${levelName.toUpperCase()}`,
      subtitle: "READY!",
      showAction: false,
      actionLabel: "",
    };
  }

  if (state.phase === "level_clear") {
    return {
      kind: "level_clear",
      position: "top_strip",
      title: "LEVEL CLEAR!",
      subtitle: `SCORE ${formatScore(state.score)}`,
      showAction: false,
      actionLabel: "",
    };
  }

  return {
    kind: "none",
    position: "none",
    title: "",
    subtitle: "",
    showAction: false,
    actionLabel: "",
  };
}

/** Derive a pure, immutable HUD view-model snapshot from RunState + host flags. */
export function deriveHudSnapshot(
  state: Readonly<RunState>,
  storedHighScore: number,
  options: DeriveHudOptions,
): HudSnapshot {
  const highScore = Math.max(
    Number.isFinite(storedHighScore)
      ? Math.max(0, Math.floor(storedHighScore))
      : 0,
    Math.max(0, Math.floor(state.score)),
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

  const actNumber = state.mode === "classic" ? state.act : 1;

  return {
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
    actLabel: `ACT ${String(actNumber)}`,
    levelLabel: `LV ${String(state.levelIndex + 1)}/${String(state.levels.length)}`,
    levelName,
    timeSeconds,
    timeText: `${String(timeSeconds)}s`,
    timePercent: Math.round(timeRatio * 100),
    lowTime,
    paused: options.paused,
    muted: options.muted,
    banner: deriveBanner(state, levelName, options.paused),
  };
}
