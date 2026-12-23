import type { MusicTrackId } from "../sim/index.js";
import type { SoundBankProfile } from "./audioSink.js";
import type { PlannedSfxCue, StingerId } from "./cues.js";
import type { PlannedMusicState } from "./musicPlanner.js";

/** Everything that can be heard, in one style. Times are those of the AudioContext. */
export interface SoundBank {
  readonly profile: SoundBankProfile;
  getStepCount(track?: MusicTrackId): number;
  playCue(cue: PlannedSfxCue, startTime: number): void;
  playStinger(stinger: StingerId, startTime: number): void;
  stopStinger(): void;
  /** The dive to the next Level: loudest after `swellSec`. Replaces the one before. */
  playDive(swellSec: number, startTime: number): void;
  stopDive(): void;
  scheduleMusicStep(
    stepIndex: number,
    startTime: number,
    stepDurationSec: number,
    state: PlannedMusicState,
    musicBusOverride?: AudioNode,
  ): void;
  dispose(): void;
}
