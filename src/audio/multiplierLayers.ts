import type { BonusMultiplier } from "../sim/index.js";
import type { MotifStep } from "./retroSoundBank.js";

/** The notes that greet a new multiplier: the higher it is, the further they climb. */
const RISE_HZ = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98] as const;

/** Notes of the rise to `multiplier`, or of the way down when it is lost. */
export function planMultiplierNotes(
  multiplier: number,
  lost: boolean,
): readonly number[] {
  const rise = RISE_HZ.slice(0, Math.max(2, Math.min(5, multiplier)) + 1);
  return lost ? rise.reverse().map((hz) => hz / 2) : rise;
}

/** What the bonus multiplier adds to one 16th-note step of the music. */
export interface MultiplierLayers {
  /** From x2: a shaker between the beats, 1 on the accent. Null when it rests. */
  readonly shaker: number | null;
  /** From x3: the bass answers itself an octave up. */
  readonly bassHz: number | null;
  /** From x4: the melody runs on between its own notes. */
  readonly echoHz: number | null;
  /** At x5: the melody shines an octave up. */
  readonly sparkleHz: number | null;
}

/**
 * Plan the layers that the multiplier adds. Every note comes from the motif itself, so the
 * layers fit each of the tracks. A Freeze lifts the melody by an octave and filters the low
 * notes away, so the layers make room above it.
 */
export function planMultiplierLayers(
  motif: readonly MotifStep[],
  stepIndex: number,
  multiplier: BonusMultiplier,
  frozen: boolean,
): MultiplierLayers {
  const step = motif[stepIndex];
  const before = motif[(stepIndex + motif.length - 1) % motif.length];
  const lift = frozen ? 4 : 2;
  const between = stepIndex % 2 === 1;
  return {
    shaker: multiplier >= 2 && between ? (stepIndex % 4 === 3 ? 1 : 0.6) : null,
    bassHz:
      multiplier >= 3 && between && before?.bassHz
        ? before.bassHz * lift
        : null,
    echoHz: multiplier >= 4 && between ? (before?.leadHz ?? null) : null,
    sparkleHz: multiplier >= 5 && step?.leadHz ? step.leadHz * lift : null,
  };
}
