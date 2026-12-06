import type { SimEvent } from "../sim/index.js";
import type { RendererKind } from "./renderer.js";

export const RETRO_HIT_STOP_FRAMES = 2;
export const MODERN_NORMAL_HIT_STOP_FRAMES = 2;
export const MODERN_PEAK_HIT_STOP_FRAMES = 4;

/** Host context influencing whether and how long hit-stop pauses simulation ticks. */
export interface HitStopContext {
  readonly renderer: RendererKind;
  readonly reducedMotion: boolean;
  readonly speedMultiplier: number;
}

/** Immutable hit-stop scheduler step outcome for the host RAF loop. */
export interface HitStopStepResult {
  readonly freezeSim: boolean;
  readonly nextRemainingFrames: number;
}

function isPeakSpectacleEvent(event: SimEvent): boolean {
  switch (event.type) {
    case "enemyCrushed":
      return event.comboCount >= 3;
    case "dynamiteDetonated":
      return event.kind === "dynamite_super";
    case "jewelFused":
    case "bossDamaged":
    case "bossPhaseChanged":
    case "bossDefeated":
      return true;
    default:
      return false;
  }
}

function isNormalHitStopEvent(event: SimEvent): boolean {
  return (
    event.type === "enemyCrushed" ||
    event.type === "dynamiteDetonated" ||
    isPeakSpectacleEvent(event)
  );
}

/**
 * Compute how many display frames of host-side hit-stop a tick's SimEvents trigger.
 * Returns 0 under reduced motion or replay fast-forward (> 1x).
 */
export function planHitStopFrames(
  events: readonly SimEvent[],
  context: HitStopContext,
): number {
  if (context.reducedMotion || context.speedMultiplier > 1) {
    return 0;
  }

  let frames = 0;
  for (const event of events) {
    if (context.renderer === "modern" && isPeakSpectacleEvent(event)) {
      return MODERN_PEAK_HIT_STOP_FRAMES;
    }
    if (isNormalHitStopEvent(event)) {
      frames =
        context.renderer === "modern"
          ? MODERN_NORMAL_HIT_STOP_FRAMES
          : RETRO_HIT_STOP_FRAMES;
    }
  }
  return frames;
}

/**
 * Advance host-side hit-stop state for one display frame.
 * Clears any pending pause immediately if reduced motion or fast-forward activates.
 */
export function advanceHitStop(
  remainingFrames: number,
  events: readonly SimEvent[],
  context: HitStopContext,
): HitStopStepResult {
  if (context.reducedMotion || context.speedMultiplier > 1) {
    return { freezeSim: false, nextRemainingFrames: 0 };
  }

  const triggered = planHitStopFrames(events, context);
  const activeFrames = Math.max(Math.max(0, remainingFrames), triggered);
  if (activeFrames <= 0) {
    return { freezeSim: false, nextRemainingFrames: 0 };
  }

  return {
    freezeSim: true,
    nextRemainingFrames: activeFrames - 1,
  };
}
