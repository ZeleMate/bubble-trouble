/**
 * The big moments of the Abyssal Kraken: veins that beat faster as it gets angry, a crystal
 * shield that grows and strains, armour that flies off, and the fall into the magma. Only for
 * the eye: the simulation knows nothing about any of it.
 */
import type { BurstSeed } from "./burstPlanner.js";
import { hashUnit } from "./meshSketch.js";

/** From the last hit until the Kraken is gone. Shorter than the pause after a won Level. */
export const BOSS_FALL_SEC = 1.7;
/** It fights the pain for this long, and then it sinks. */
export const BOSS_REEL_SEC = 0.6;
/** How long a broken armour plate stays in the water. */
export const LOOSE_PLATE_SEC = 1.1;

const TICKS_PER_SEC = 60;
const SHIELD_GROW_SEC = 0.22;
const SHIELD_STRAIN_TICKS = 16;
const SHIELD_DOME_RADIUS = 1.4;
const SHIELD_DOME_HEIGHT = 0.15;
const CRYSTAL_COLORS = ["#8AE6FF", "#4CC4F4", "#D8FBFF"] as const;

type BossPhase = 1 | 2 | 3;

/** How bright the veins are, and how many times a second they beat. */
const TEMPER: Readonly<
  Record<BossPhase, { readonly heat: number; readonly beats: number }>
> = {
  1: { heat: 0.9, beats: 0.7 },
  2: { heat: 1.35, beats: 1.2 },
  3: { heat: 2.1, beats: 2 },
};

/** An armour plate that a hit has broken off. */
export interface ActiveLoosePlate {
  /** 0 is `armor_plate_1`. */
  readonly index: number;
  readonly ageSec: number;
}

export interface LoosePlatePose {
  /** Away from the head, in its own units. */
  readonly out: number;
  readonly up: number;
  readonly turn: number;
  readonly scale: number;
}

export interface KrakenFallPose {
  readonly x: number;
  readonly y: number;
  readonly tilt: number;
  /** 1 is all there, 0 is gone. */
  readonly presence: number;
}

const fraction = (value: number): number => value - Math.floor(value);
const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** Lub-dub: a strong beat and a weak one after it, from 0 to 1. */
function heartbeat(beats: number): number {
  const lub = Math.exp(-7 * fraction(beats));
  const dub = Math.exp(-7 * fraction(beats - 0.24));
  return Math.min(1, lub + 0.6 * dub);
}

/** Brightness of the lava in the veins. `clockSec` 0 keeps it still. */
export function planKrakenHeat(
  phase: BossPhase,
  clockSec: number,
  hurt: boolean,
): number {
  if (hurt) {
    return 3.2;
  }
  const { heat, beats } = TEMPER[phase];
  return clockSec === 0
    ? heat
    : heat * (0.85 + 0.5 * heartbeat(clockSec * beats));
}

/** Size of the shield: it shoots up past its size, breathes, and trembles before it breaks. */
export function planShieldScale(
  ticksLeft: number,
  totalTicks: number,
  clockSec: number,
): number {
  const grown = clamp01(
    (totalTicks - ticksLeft + 1) / TICKS_PER_SEC / SHIELD_GROW_SEC,
  );
  const left = 1 - grown;
  const rise = 1 - left * left * (1 - 2.6 * grown);
  const strain = clamp01(1 - ticksLeft / SHIELD_STRAIN_TICKS);
  const breath = 0.02 * Math.sin(clockSec * 8);
  return (
    Math.max(0.3, rise) + breath + strain * 0.03 * Math.sin(ticksLeft * 2.3)
  );
}

/** The crystal bursts where it stood, so the splinters start on the dome. */
export function shieldSplinters(count: number, seed: number): BurstSeed[] {
  return Array.from({ length: count }, (_, i) => {
    // Even steps in height and golden turns cover the dome without gaps.
    const height = 0.05 + 0.92 * ((i + 0.5) / count);
    const around = i * 2.39996 + hashUnit(i, 1, seed) * 0.5;
    const flat = Math.sqrt(1 - height * height);
    const x = Math.cos(around) * flat;
    const z = Math.sin(around) * flat;
    const speed = 2.6 + hashUnit(i, 2, seed) * 3.4;
    return {
      shape: "shard" as const,
      from: {
        x: x * SHIELD_DOME_RADIUS,
        y: SHIELD_DOME_HEIGHT + height * SHIELD_DOME_RADIUS * 0.9,
        z: z * SHIELD_DOME_RADIUS,
      },
      vx: x * speed,
      vy: 0.6 + height * speed * 0.8,
      vz: z * speed,
      scale: 0.42 + hashUnit(i, 3, seed) * 0.42,
      color: CRYSTAL_COLORS[i % CRYSTAL_COLORS.length] ?? CRYSTAL_COLORS[0],
      spin: (hashUnit(i, 4, seed) - 0.5) * 3.5,
      life: 0.65 + hashUnit(i, 5, seed) * 0.35,
    };
  });
}

/** Thrown up and out, held back by the water, and small at the end. */
export function planLoosePlate(ageSec: number): LoosePlatePose | null {
  if (ageSec >= LOOSE_PLATE_SEC) {
    return null;
  }
  const travel = (1 - Math.exp(-2.6 * ageSec)) / 2.6;
  return {
    out: travel * 5.2,
    up: travel * 5 - 2.4 * ageSec * ageSec,
    turn: ageSec * 9,
    scale: Math.min(1, (1 - ageSec / LOOSE_PLATE_SEC) * 2.6),
  };
}

/** It shakes with pain, leans over and goes down into the magma. */
export function planKrakenFall(fallSec: number): KrakenFallPose {
  const sink = clamp01(
    (fallSec - BOSS_REEL_SEC) / (BOSS_FALL_SEC - BOSS_REEL_SEC),
  );
  return {
    x: Math.sin(fallSec * 52) * 0.07 * (1 - sink),
    y: -2.7 * sink ** 1.7,
    tilt: 0.42 * sink,
    presence: 1 - sink,
  };
}
