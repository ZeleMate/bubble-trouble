import type { RunState } from "../../sim/index.js";
import { hashUnit } from "./meshSketch.js";

/** One billow of a fireball. Billows overlap, so that a blast reads as a single cloud. */
export interface PlannedPuff3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  /** 1 is golden fire, 0 is cold vapour. The flash at the start is above 1. */
  readonly heat: number;
  /** Part of the billow that has dissolved, from 0 to 1. */
  readonly erosion: number;
  readonly seed: number;
}

/** One bubble of air that a blast leaves behind. */
export interface PlannedBlastAir3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
}

/** How long the vapour stays after the blast has stopped being deadly. */
export const BLAST_VAPOUR_SEC = 0.38;

/** How long after the blast has stopped being deadly the last air has risen away. */
export const BLAST_AIR_SEC = 1.7;

/** How long a blast kills for. */
export function blastLethalSec({ rules }: Readonly<RunState>): number {
  return Math.max(1, rules.blastLethalTicks) / 60;
}

/** How long the first flash lasts. */
const FLASH_SEC = 0.06;

export const PUFFS_PER_TILE = 3;

/**
 * The billows over one blast tile. `ageSec` runs on after `lethalSec`: until then the fire
 * covers the whole tile, because it still kills. Then the hot gas collapses into silver
 * vapour, so that nobody takes what is left for fire.
 */
export function planTilePuffs(
  tileX: number,
  tileZ: number,
  distanceFromCore: number,
  ageSec: number,
  lethalSec: number,
  /** The bright flash at the start. Leave it out for players who want less motion. */
  withFlash = true,
): PlannedPuff3d[] {
  const cooling = Math.max(0, ageSec - lethalSec) / BLAST_VAPOUR_SEC;
  if (cooling >= 1) {
    return [];
  }
  const burn = Math.min(1, Math.max(0, ageSec) / Math.max(0.01, lethalSec));
  const swell = 1 - (1 - Math.min(1, burn * 1.9)) ** 3;
  // The flash runs outwards from the core.
  const flash = withFlash
    ? Math.max(
        0,
        1 - Math.abs(ageSec - distanceFromCore * 0.014 - 0.012) / FLASH_SEC,
      )
    : 0;
  return Array.from({ length: PUFFS_PER_TILE }, (_, i) => {
    const key = Math.round(tileX * 7 + tileZ * 131);
    const jitter = (salt: number): number => hashUnit(key, i, salt) - 0.5;
    const isBase = i === 0;
    const size = isBase ? 0.78 : 0.38 + hashUnit(key, i, 5) * 0.2;
    const spread = isBase ? 0.1 : 0.6;
    return {
      x: tileX + jitter(1) * spread,
      y:
        0.32 +
        (isBase ? 0 : 0.22 + hashUnit(key, i, 3) * 0.4) * swell +
        cooling * (0.4 + hashUnit(key, i, 4) * 0.5),
      z: tileZ + jitter(2) * spread,
      scale: size * (0.45 + swell * 0.55) * (1 + cooling * 0.2),
      heat: Math.max(
        0,
        1 - burn * 0.3 - distanceFromCore * 0.07 + flash * 0.8 - cooling * 2.6,
      ),
      erosion: Math.min(1, cooling),
      seed: hashUnit(key, i, 9) * 40,
    };
  });
}

export const AIR_PER_TILE = 5;

/**
 * The air over one blast tile: it breaks out of the collapsing gas and wobbles up to the
 * surface, big bubbles first. It starts when the tile stops being deadly, so that it never
 * covers fire.
 */
export function planTileAir(
  tileX: number,
  tileZ: number,
  ageSec: number,
  lethalSec: number,
  /** Plan only every n-th bubble, for lighter presets. */
  stride = 1,
): PlannedBlastAir3d[] {
  const key = Math.round(tileX * 7 + tileZ * 131);
  const air: PlannedBlastAir3d[] = [];
  for (let i = 0; i < AIR_PER_TILE; i += stride) {
    const chance = (salt: number): number => hashUnit(key, i, salt);
    const size = chance(11) ** 2;
    const age = ageSec - lethalSec - (1 - size) * 0.3;
    const life = 0.75 + chance(12) * (BLAST_AIR_SEC - 1.05);
    if (age < 0 || age >= life) {
      continue;
    }
    const sway = age * (7 + chance(13) * 4) + chance(14) * 6.3;
    // It is flung up by the collapse and then rises steadily.
    const rise = 0.55 * (1 - Math.exp(-age * 7)) + age * (0.9 + size * 0.7);
    air.push({
      x: tileX + (chance(15) - 0.5) * 0.9 + Math.sin(sway) * 0.07,
      y: 0.3 + rise,
      z: tileZ + (chance(16) - 0.5) * 0.9 + Math.cos(sway * 0.8) * 0.07,
      scale:
        (0.09 + size * 0.24) *
        Math.min(1, 0.3 + age * 9) *
        Math.min(1, ((life - age) / life) * 4),
    });
  }
  return air;
}
