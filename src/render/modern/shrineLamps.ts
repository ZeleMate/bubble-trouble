import type { BonusMultiplier } from "../../sim/index.js";
import { SANCTUARY_BRAZIER_COORDS } from "./environmentPlanner.js";
import { MODERN_ENTITY_COLORS } from "./palette3d.js";
import type { PlannedParticle3d } from "./vfxPlanner3d.js";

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

const SPARKS = 5;
const SPARK_COLORS = [
  MODERN_ENTITY_COLORS.pearlGold,
  "#FFB347",
  "#FFF1B8",
] as const;

/** Sparks that rise from the pearls that are awake, higher when all four are. */
export function planLampSparks(
  lamps: readonly ShrineLamp[],
  elapsedSec: number,
  /** 2 leaves out every other spark. */
  stride = 1,
): readonly PlannedParticle3d[] {
  const height = 2.2 + 1.4 * Math.min(...lamps.map((lamp) => lamp.lit));
  return lamps.flatMap((lamp, i) => {
    const at = SANCTUARY_BRAZIER_COORDS[i];
    if (at === undefined || lamp.lit <= 0) {
      return [];
    }
    return Array.from(
      { length: Math.ceil(SPARKS / stride) },
      (_, k): PlannedParticle3d => {
        const n = k * stride;
        const life = (elapsedSec * 0.42 + n / SPARKS + i * 0.13) % 1;
        const turn = n * 2.4 + i + life * 2.2;
        const wide = 0.16 + life * 0.34;
        return {
          shape: "ember",
          x: at.x + Math.cos(turn) * wide,
          y: at.y + 0.8 + life * height,
          z: at.z + Math.sin(turn) * wide,
          scale: lamp.lit * 0.13 * Math.sin(Math.PI * Math.min(1, life + 0.12)),
          color: SPARK_COLORS[n % SPARK_COLORS.length] ?? SPARK_COLORS[0],
        };
      },
    );
  });
}
