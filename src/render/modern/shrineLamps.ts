import type { BonusMultiplier } from "../../sim/index.js";

export const SANCTUARY_BRAZIER_COORDS: readonly {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}[] = Object.freeze([
  { x: -8.85, y: 0.24, z: -6.35 },
  { x: 8.85, y: 0.24, z: -6.35 },
  { x: -8.85, y: 0.24, z: 6.35 },
  { x: 8.85, y: 0.24, z: 6.35 },
]);

/** One of the four pearls in the corners. They show the bonus multiplier: x2 wakes the first. */
export interface ShrineLamp {
  /** 0 asleep, 1 awake. */
  readonly lit: number;
  /** 1 when the pearl wakes, then back to 0. */
  readonly flare: number;
}

export const SLEEPING_LAMPS: readonly ShrineLamp[] = Object.freeze(
  SANCTUARY_BRAZIER_COORDS.map(() => ({ lit: 0, flare: 0 })),
);

const WAKE_SEC = 0.22;
const SLEEP_SEC = 1.3;
const FLARE_SEC = 1.1;

/** The pearls that are awake at a multiplier, with nothing on the move. */
export function restingLamps(
  multiplier: BonusMultiplier,
): readonly ShrineLamp[] {
  return SLEEPING_LAMPS.map((_, i) => ({
    lit: i < multiplier - 1 ? 1 : 0,
    flare: 0,
  }));
}

/**
 * Wake and calm the pearls. After a big jump they wake one after the other, and when Pip dies
 * they all fade together. `woken` are those that began to wake just now.
 */
export function advanceShrineLamps(
  prev: readonly ShrineLamp[],
  multiplier: BonusMultiplier,
  dtSec: number,
): {
  readonly lamps: readonly ShrineLamp[];
  readonly woken: readonly number[];
} {
  const woken: number[] = [];
  const lamps = prev.map((lamp, i) => {
    const flare = Math.max(0, lamp.flare - dtSec / FLARE_SEC);
    if (i >= multiplier - 1) {
      return { lit: Math.max(0, lamp.lit - dtSec / SLEEP_SEC), flare };
    }
    if (lamp.lit >= 1 || (prev[i - 1]?.lit ?? 1) < 0.7) {
      return { lit: lamp.lit, flare };
    }
    if (lamp.flare === 0) {
      woken.push(i);
    }
    return {
      lit: Math.min(1, lamp.lit + dtSec / WAKE_SEC),
      flare: lamp.flare === 0 ? 1 : flare,
    };
  });
  return { lamps, woken };
}
