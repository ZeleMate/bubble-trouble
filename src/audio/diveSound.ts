import type { AudioSyncState } from "./audioSink.js";
import type { ModernCuePlan } from "./modernAudioPlanner.js";

/** A whoosh that would peak this much too late starts again. */
const MAX_LATE_MS = 150;
/** Noise that starts without any swell clicks. */
const MIN_SWELL_SEC = 0.04;

/** Bubbles in the whoosh: seconds from its peak, and pitch. */
const BUBBLES = [
  [0, 420],
  [0.09, 610],
  [0.15, 500],
  [0.26, 760],
  [0.38, 640],
] as const;

/** The whoosh of the dive to the next Level that is under way. */
export interface DiveSoundState {
  /** When it is loudest. */
  readonly peakAtMs: number;
  /** Seconds that were left until the bubbles fill the picture, when last seen. */
  readonly leftSec: number;
}

export type DiveSoundAction =
  | { readonly type: "start"; readonly swellSec: number }
  | { readonly type: "stop" };

export interface DiveSoundPlan {
  readonly nextState: DiveSoundState | null;
  readonly action: DiveSoundAction | null;
}

/**
 * Start the whoosh so that it peaks when the bubbles fill the picture, and stop it if that
 * never happens. A skipped shot fills the picture at once, so then it starts at its peak.
 */
export function planDiveSound(
  prev: DiveSoundState | null,
  { diveInSec, paused }: Pick<AudioSyncState, "diveInSec" | "paused">,
  nowMs: number,
  mayPlay: boolean,
): DiveSoundPlan {
  if (paused) {
    // The sound stands still as well.
    return { nextState: prev, action: null };
  }
  if (diveInSec === undefined || !mayPlay) {
    const isCut = prev !== null && prev.leftSec > 0;
    return { nextState: null, action: isCut ? { type: "stop" } : null };
  }
  const peakAtMs = nowMs + diveInSec * 1000;
  if (prev !== null && prev.peakAtMs - peakAtMs <= MAX_LATE_MS) {
    return { nextState: { ...prev, leftSec: diveInSec }, action: null };
  }
  return {
    nextState: { peakAtMs, leftSec: diveInSec },
    action: { type: "start", swellSec: Math.max(MIN_SWELL_SEC, diveInSec) },
  };
}

/** Water that rushes up for `swellSec`, and then streams away with some bubbles. */
export function planDiveRecipe(swellSec: number): ModernCuePlan {
  return {
    pan: 0,
    reverbSend: 0.3,
    tones: BUBBLES.map(([atSec, hz]) => ({
      delaySec: swellSec + atSec,
      durationSec: 0.07,
      wave: "sine",
      startHz: hz,
      endHz: hz * 1.7,
      gain: 0.05,
    })),
    noises: [
      {
        delaySec: 0,
        durationSec: swellSec + 0.35,
        filterType: "bandpass",
        startHz: 260,
        endHz: 1900,
        gain: 0.22,
        attackSec: swellSec,
      },
      {
        delaySec: swellSec * 0.8,
        durationSec: 1.2,
        filterType: "bandpass",
        startHz: 1700,
        endHz: 240,
        gain: 0.3,
        attackSec: swellSec * 0.2,
      },
    ],
  };
}
