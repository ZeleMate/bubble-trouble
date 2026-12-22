import { hashUnit } from "./meshSketch.js";

/** One billow of a fireball. Billows overlap, so that a blast reads as a single cloud. */
export interface PlannedPuff3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  /** 1 is white-hot, 0 is cold smoke. */
  readonly heat: number;
  /** Part of the billow that has dissolved, from 0 to 1. */
  readonly erosion: number;
  readonly seed: number;
}

/** How long the smoke stays after the blast has stopped being deadly. */
export const BLAST_SMOKE_SEC = 0.45;

export const PUFFS_PER_TILE = 3;

/**
 * The billows over one blast tile. `ageSec` runs on after `lethalSec`: until then the fire
 * covers the whole tile, because it still kills, and then it cools and thins out.
 */
export function planTilePuffs(
  tileX: number,
  tileZ: number,
  distanceFromCore: number,
  ageSec: number,
  lethalSec: number,
): PlannedPuff3d[] {
  const cooling = Math.max(0, ageSec - lethalSec) / BLAST_SMOKE_SEC;
  if (cooling >= 1) {
    return [];
  }
  const burn = Math.min(1, Math.max(0, ageSec) / Math.max(0.01, lethalSec));
  const swell = 1 - (1 - Math.min(1, burn * 1.9)) ** 3;
  return Array.from({ length: PUFFS_PER_TILE }, (_, i) => {
    const key = Math.round(tileX * 7 + tileZ * 131);
    const jitter = (salt: number): number => hashUnit(key, i, salt) - 0.5;
    const isBase = i === 0;
    const size = isBase ? 0.62 : 0.34 + hashUnit(key, i, 5) * 0.2;
    const spread = isBase ? 0.1 : 0.75;
    return {
      x: tileX + jitter(1) * spread,
      y:
        0.32 +
        (isBase ? 0 : 0.22 + hashUnit(key, i, 3) * 0.4) * swell +
        cooling * (0.55 + hashUnit(key, i, 4) * 0.5),
      z: tileZ + jitter(2) * spread,
      scale: size * (0.45 + swell * 0.55) * (1 + cooling * 0.22),
      heat: Math.max(
        0,
        1 - burn * 0.34 - distanceFromCore * 0.1 - cooling * 1.5,
      ),
      erosion: Math.min(1, cooling ** 0.8),
      seed: hashUnit(key, i, 9) * 40,
    };
  });
}
