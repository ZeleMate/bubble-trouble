import { hashUnit } from "./meshSketch.js";

/** What a particle is: a small air bubble, a glowing ember, a toy star or a piece of shell. */
export type ParticleShape = "bead" | "ember" | "star" | "shard";

export interface BurstSeed {
  readonly shape: ParticleShape;
  /** Where it starts, from the middle of the burst. Left out: in the middle. */
  readonly from?: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly scale: number;
  readonly color: string;
  /** Turns per second for stars and shards. */
  readonly spin: number;
  /** Part of the burst that this particle lives for, so they do not all vanish at once. */
  readonly life: number;
}

export interface BurstSpec {
  readonly shape: ParticleShape;
  readonly count: number;
  readonly speed: number;
  readonly colors: readonly [string, ...string[]];
  readonly scale: number;
  /** Changes the scatter, so that no two bursts look the same. */
  readonly seed: number;
}

/** Where a particle of a burst is after some time. */
export interface BurstParticlePlacement {
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly scale: number;
  readonly turn: number;
}

/** How fast the water slows a particle down. */
const WATER_DRAG = 3.4;

/** Air rises, toys and shell sink. */
const LIFT: Readonly<Record<ParticleShape, number>> = {
  bead: 0.95,
  ember: 0.35,
  star: -1.5,
  shard: -1.1,
};

/** Scatter particles all around, evenly but never in a neat ring. */
export function scatterBurst(spec: BurstSpec): BurstSeed[] {
  const { shape, count, speed, colors, scale, seed } = spec;
  return Array.from({ length: count }, (_, i) => {
    const angle =
      ((i + hashUnit(i, 1, seed) * 0.8) / Math.max(1, count)) * Math.PI * 2;
    const reach = speed * (0.55 + hashUnit(i, 2, seed) * 0.75);
    const lift = 1.1 + hashUnit(i, 3, seed) * 2.4;
    return {
      shape,
      vx: Math.cos(angle) * reach,
      vy: shape === "bead" ? lift * 0.7 : lift * 1.35,
      vz: Math.sin(angle) * reach,
      scale: scale * (0.6 + hashUnit(i, 4, seed) * 0.8),
      color: colors[i % colors.length] ?? colors[0],
      spin: (hashUnit(i, 5, seed) - 0.5) * 4.5,
      life: 0.6 + hashUnit(i, 6, seed) * 0.4,
    };
  });
}

/** Follow one particle: thrown hard, held back by the water, then it floats up or sinks. */
export function burstParticleAt(
  seed: BurstSeed,
  ageSec: number,
  durationSec: number,
): BurstParticlePlacement | null {
  const lifeSec = Math.max(0.01, durationSec * seed.life);
  if (ageSec >= lifeSec) {
    return null;
  }
  const age = ageSec / lifeSec;
  const travel = (1 - Math.exp(-WATER_DRAG * ageSec)) / WATER_DRAG;
  const sway =
    seed.shape === "bead" ? Math.sin(ageSec * 9 + seed.spin * 3) * 0.05 : 0;
  // Pop out in an instant, hold, and shrink away over the last third.
  const swell = Math.min(1, 0.45 + age * 7);
  const fade = Math.min(1, (1 - age) * 2.8);
  return {
    dx: (seed.from?.x ?? 0) + seed.vx * travel + sway,
    dy:
      (seed.from?.y ?? 0) +
      seed.vy * travel +
      LIFT[seed.shape] * ageSec * Math.min(1, age * 1.6),
    dz: (seed.from?.z ?? 0) + seed.vz * travel,
    scale: seed.scale * swell * fade,
    turn: seed.spin * ageSec * Math.PI * 2,
  };
}
