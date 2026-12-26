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

/** What the host knows about a Frame and the RunState does not. */
export interface AudioStatus {
  readonly paused: boolean;
  readonly simSpeedMultiplier: number;
  readonly agentWaiting?: boolean;
  readonly listener?: AudioListenerPose;
  readonly callouts?: readonly AudioCallout[];
  /** While the camera dives to the next Level: seconds until bubbles fill the picture. */
  readonly diveInSec?: number;
  /**
   * The Sim Events are those of a Shot of the Level. They are heard again, but the Run has
   * already had them, so they say nothing new about its state.
   */
  readonly inShot?: boolean;
}

/** Everything that decides what one Frame sounds like, apart from its Sim Events. */
export interface AudioSyncState extends Omit<AudioStatus, "inShot"> {
  readonly phase: RunState["phase"];
  readonly musicTrack: MusicTrackId;
  readonly bossPhase: 0 | 1 | 2 | 3;
  readonly bonusMultiplier: BonusMultiplier;
  readonly freezeActive: boolean;
  readonly lowTime: boolean;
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
  /**
   * Sound one Frame. The state is always that of the Run, also during a Shot of the Level.
   * Every Sim Event of the Run has to come here once, even while nothing can be heard.
   */
  sync(
    state: Readonly<RunState>,
    status: AudioStatus,
    events: readonly SimEvent[],
  ): void;
  setSettings(settings: AudioSettings): void;
  unlock(): Promise<void> | void;
  dispose(): void;
}
