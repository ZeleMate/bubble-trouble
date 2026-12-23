import type {
  BonusMultiplier,
  MusicTrackId,
  RunState,
  SimEvent,
} from "../sim/index.js";

export type SoundBankProfile = "retro" | "modern";

/** Camera/player listener pose in arena tile coordinates for stereo panning. */
export interface AudioListenerPose {
  readonly x: number;
  readonly y: number;
  readonly cameraYawRad: number;
  readonly thirdPerson: boolean;
}

/** A moment that the rules don't know, but that is worth a sound. Places are in tiles. */
export interface AudioCallout {
  readonly kind: "close_call" | "friendly_fire";
  readonly x: number;
  readonly y: number;
  /** The Squid was caught by its own Ink Trap. */
  readonly ownGoal?: boolean;
}

/** Per-frame simulation and host state consumed by AudioSink.sync(). */
export interface AudioSyncState {
  readonly phase: RunState["phase"];
  readonly musicTrack: MusicTrackId;
  readonly bossPhase: 0 | 1 | 2 | 3;
  readonly bonusMultiplier: BonusMultiplier;
  readonly freezeActive: boolean;
  readonly lowTime: boolean;
  readonly paused: boolean;
  readonly simSpeedMultiplier: number;
  readonly agentWaiting?: boolean;
  readonly listener?: AudioListenerPose;
  readonly callouts?: readonly AudioCallout[];
  /** While the camera dives to the next Level: seconds until bubbles fill the picture. */
  readonly diveInSec?: number;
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
  /** Enemies held by a Freeze, as tracked by trackFrozenEnemies(). */
  readonly frozenEnemyIds?: ReadonlySet<number>;
  readonly listener?: AudioListenerPose;
  readonly callouts?: readonly AudioCallout[];
  readonly diveInSec?: number;
}

const LOW_TIME_THRESHOLD_SECONDS = 15;

/**
 * Track which Enemies are trapped by an Arena-wide freeze (Freeze Drifter or PEARL).
 * RunState does not record why an Enemy is trapped, and an Ink Trap or a Jewel Fusion
 * also traps Enemies without being a Freeze, so the source comes from the events.
 */
export function trackFrozenEnemies(
  prev: ReadonlySet<number>,
  state: Readonly<RunState>,
  events: readonly SimEvent[],
): ReadonlySet<number> {
  const frozen = new Set(prev);
  for (const event of events) {
    if (event.type !== "enemyTrapped") {
      continue;
    }
    if (event.source === "freeze" || event.source === "pearl") {
      frozen.add(event.entityId);
    } else {
      frozen.delete(event.entityId);
    }
  }
  const trappedIds = new Set(
    state.arena.enemies
      .filter((enemy) => enemy.state === "trapped")
      .map((enemy) => enemy.entityId),
  );
  return new Set([...frozen].filter((id) => trappedIds.has(id)));
}

/** Derive an AudioSyncState snapshot from the current RunState and host status. */
export function deriveAudioSyncState(
  state: Readonly<RunState>,
  options?: DeriveAudioSyncOptions,
): AudioSyncState {
  const lowTimeTicks = LOW_TIME_THRESHOLD_SECONDS * state.rules.tickRateHz;
  const lowTime =
    state.phase === "playing" &&
    state.arena.levelTicksRemaining > 0 &&
    state.arena.levelTicksRemaining < lowTimeTicks;

  return {
    phase: state.phase,
    musicTrack: state.arena.musicTrack,
    bossPhase: state.arena.boss?.phase ?? 0,
    bonusMultiplier: state.bonusMultiplier,
    freezeActive: (options?.frozenEnemyIds?.size ?? 0) > 0,
    lowTime,
    paused: options?.paused ?? false,
    simSpeedMultiplier: options?.simSpeedMultiplier ?? 1,
    ...(options?.agentWaiting !== undefined
      ? { agentWaiting: options.agentWaiting }
      : {}),
    ...(options?.listener !== undefined ? { listener: options.listener } : {}),
    ...(options?.callouts !== undefined ? { callouts: options.callouts } : {}),
    ...(options?.diveInSec !== undefined
      ? { diveInSec: options.diveInSec }
      : {}),
  };
}
