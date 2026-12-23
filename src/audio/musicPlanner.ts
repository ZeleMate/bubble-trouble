import type { BonusMultiplier, MusicTrackId } from "../sim/index.js";
import type { SoundBankProfile } from "./audioSink.js";

export const MUSIC_CROSSFADE_DURATION_SEC = 0.3;

const BASE_TEMPO_BPM: Readonly<Record<MusicTrackId, number>> = Object.freeze({
  act1: 116,
  act2: 122,
  act3: 112,
  act4: 128,
  kraken: 126,
});

export interface PlannedMusicState {
  readonly active: boolean;
  readonly track: MusicTrackId;
  readonly tempoBpm: number;
  readonly freezeTimbre: boolean;
  readonly lowTimePulse: boolean;
  readonly ducked: boolean;
  readonly bossPhase?: 0 | 1 | 2 | 3;
  /** Every step adds a layer to the music. */
  readonly bonusMultiplier: BonusMultiplier;
}

export type MusicLaneId = "A" | "B";

const OTHER_LANE: Readonly<Record<MusicLaneId, MusicLaneId>> = {
  A: "B",
  B: "A",
};

export interface MusicCrossfadeState {
  readonly initialized: boolean;
  readonly activeLane: MusicLaneId;
  readonly track: MusicTrackId;
  readonly profile: SoundBankProfile;
}

export const INITIAL_CROSSFADE_STATE: MusicCrossfadeState = Object.freeze({
  initialized: false,
  activeLane: "A",
  track: "act1",
  profile: "retro",
});

export interface PlannedMusicCrossfade {
  readonly nextState: MusicCrossfadeState;
  readonly switched: boolean;
  readonly resetStepIndex: boolean;
  readonly fadeDurationSec: number;
  readonly incomingLane: MusicLaneId;
  readonly outgoingLane: MusicLaneId;
  readonly laneATargetGain: number;
  readonly laneBTargetGain: number;
}

export interface DuckingProfile {
  readonly gainLinear: number;
  readonly lowPassHz: number;
  readonly sweepSeconds: number;
}

/** Compute effective music tempo (BPM) with boss phase escalation and low-time +10% urgency. */
export function computeMusicTempoBpm(
  track: MusicTrackId,
  bossPhase: 0 | 1 | 2 | 3,
  lowTime: boolean,
): number {
  let base = BASE_TEMPO_BPM[track];
  if (track === "kraken") {
    base = bossPhase === 3 ? 142 : bossPhase === 2 ? 134 : 126;
  }
  return lowTime ? Math.round(base * 1.1 * 100) / 100 : base;
}

/**
 * Plan dual-lane ~300 ms music crossfade transitions across motif track changes
 * and Retro <-> Modern SoundBank profile swaps.
 */
export function planMusicCrossfade(
  prev: MusicCrossfadeState,
  track: MusicTrackId,
  profile: SoundBankProfile,
  musicActive: boolean,
): PlannedMusicCrossfade {
  const isNewTrack = track !== prev.track;
  const switched = prev.initialized && (isNewTrack || profile !== prev.profile);
  const activeLane = switched ? OTHER_LANE[prev.activeLane] : prev.activeLane;
  return {
    nextState: { initialized: true, activeLane, track, profile },
    switched,
    resetStepIndex: !prev.initialized || isNewTrack,
    fadeDurationSec: switched && musicActive ? MUSIC_CROSSFADE_DURATION_SEC : 0,
    incomingLane: activeLane,
    outgoingLane: OTHER_LANE[activeLane],
    laneATargetGain: activeLane === "A" ? 1 : 0,
    laneBTargetGain: activeLane === "B" ? 1 : 0,
  };
}

/** Compute Agent Run waiting ducking target (-6 dB gain + 1,200 Hz low-pass sweep over 300 ms). */
export function computeDuckingProfile(waiting: boolean): DuckingProfile {
  if (waiting) {
    return {
      gainLinear: Math.pow(10, -6 / 20),
      lowPassHz: 1200,
      sweepSeconds: 0.3,
    };
  }
  return {
    gainLinear: 1,
    lowPassHz: 20_000,
    sweepSeconds: 0.3,
  };
}
