import type { MusicTrackId, RunState, SimEvent } from "../sim/index.js";

export type SoundBankProfile = "retro" | "modern";

/** Per-frame simulation and host state consumed by AudioSink.sync(). */
export interface AudioSyncState {
  readonly phase: RunState["phase"];
  readonly musicTrack: MusicTrackId;
  readonly bossPhase: 0 | 1 | 2 | 3;
  readonly freezeActive: boolean;
  readonly lowTime: boolean;
  readonly paused: boolean;
  readonly simSpeedMultiplier: number;
  readonly agentWaiting?: boolean;
}

/** User-configurable audio output settings shared across AudioSink adapters. */
export interface AudioSettings {
  readonly muted: boolean;
  readonly masterVolume: number;
  readonly musicVolume: number;
  readonly sfxVolume: number;
  readonly profile: SoundBankProfile;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = Object.freeze({
  muted: false,
  masterVolume: 0.85,
  musicVolume: 0.6,
  sfxVolume: 0.85,
  profile: "retro",
});

function clampUnit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/** Normalize partial AudioSettings with clamped volumes and defaults. */
export function resolveAudioSettings(
  settings?: Partial<AudioSettings>,
): AudioSettings {
  return {
    muted: settings?.muted ?? DEFAULT_AUDIO_SETTINGS.muted,
    masterVolume: clampUnit(
      settings?.masterVolume,
      DEFAULT_AUDIO_SETTINGS.masterVolume,
    ),
    musicVolume: clampUnit(
      settings?.musicVolume,
      DEFAULT_AUDIO_SETTINGS.musicVolume,
    ),
    sfxVolume: clampUnit(settings?.sfxVolume, DEFAULT_AUDIO_SETTINGS.sfxVolume),
    profile: settings?.profile ?? DEFAULT_AUDIO_SETTINGS.profile,
  };
}

/** Symmetric seam separating host game loop from Web Audio vs. headless NullAudioSink. */
export interface AudioSink {
  sync(context: AudioSyncState, events: readonly SimEvent[]): void;
  setSettings(settings: AudioSettings): void;
  unlock(): Promise<void> | void;
  dispose(): void;
}

export interface DeriveAudioSyncOptions {
  readonly paused?: boolean;
  readonly simSpeedMultiplier?: number;
  readonly agentWaiting?: boolean;
}

const LOW_TIME_THRESHOLD_SECONDS = 15;

/** Derive an AudioSyncState snapshot from the current RunState and host status. */
export function deriveAudioSyncState(
  state: Readonly<RunState>,
  options?: DeriveAudioSyncOptions,
): AudioSyncState {
  const lowTimeTicks = LOW_TIME_THRESHOLD_SECONDS * state.rules.tickRateHz;
  const freezeActive = state.arena.enemies.some(
    (enemy) => enemy.state === "trapped",
  );
  const lowTime =
    state.phase === "playing" &&
    state.arena.levelTicksRemaining > 0 &&
    state.arena.levelTicksRemaining < lowTimeTicks;

  return {
    phase: state.phase,
    musicTrack: state.arena.musicTrack,
    bossPhase: state.arena.boss?.phase ?? 0,
    freezeActive,
    lowTime,
    paused: options?.paused ?? false,
    simSpeedMultiplier: options?.simSpeedMultiplier ?? 1,
    ...(options?.agentWaiting !== undefined
      ? { agentWaiting: options.agentWaiting }
      : {}),
  };
}
