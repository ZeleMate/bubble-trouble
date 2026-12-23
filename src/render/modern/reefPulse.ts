import type { SimEvent } from "../../sim/index.js";
import { PARTY_BEAT_SEC } from "../reactions.js";
import { arenaTileToWorld } from "./cameraPlanner.js";
import { MODERN_ENTITY_COLORS } from "./palette3d.js";

export { PARTY_BEAT_SEC };

/** A wave that a big moment sends through the water, over the Arena and into the reef. */
export interface ActiveReefPulse {
  readonly x: number;
  readonly z: number;
  /** How far the wave travels. */
  readonly reach: number;
  /** 1 is a solid hit. More than that is a feast. */
  readonly strength: number;
  /** How much the wave bends the light on its way through the water, or 0 for not at all. */
  readonly bend: number;
  readonly color: string;
  readonly ageSec: number;
  readonly durationSec: number;
}

/** Where a wave is right now. */
export interface PlannedReefPulse {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly strength: number;
  readonly bend: number;
  readonly color: string;
}

/** The shaders draw this many waves at a time. */
export const MAX_REEF_PULSES = 3;

/** Half the width of a wave front. */
export const REEF_PULSE_WIDTH = 1.15;

type PulseSpec = Pick<
  ActiveReefPulse,
  "reach" | "strength" | "bend" | "color" | "durationSec"
>;

/** How far and how strongly an event is felt, or null if it is a small thing. */
function pulseSpec(event: SimEvent): PulseSpec | null {
  switch (event.type) {
    case "enemyCrushed": {
      // Every further Enemy in one push makes the whole reef join in more.
      const combo = Math.min(6, Math.max(1, event.comboCount));
      return {
        reach: 5 + combo * 4,
        strength: 0.45 + combo * 0.2,
        // One Enemy is everyday work. Two or more hit hard enough to shake the water.
        bend: combo >= 2 ? combo * 0.2 : 0,
        color:
          combo >= 3
            ? MODERN_ENTITY_COLORS.pearlGold
            : MODERN_ENTITY_COLORS.telegraphWarn,
        durationSec: 0.65 + combo * 0.12,
      };
    }
    case "dynamiteDetonated": {
      const isSuper = event.kind === "dynamite_super";
      return {
        reach: isSuper ? 24 : 15,
        strength: isSuper ? 1.5 : 1.05,
        bend: isSuper ? 1.35 : 1,
        color: MODERN_ENTITY_COLORS.krakenGlow,
        durationSec: isSuper ? 1.15 : 0.85,
      };
    }
    case "jewelFused":
      return {
        reach: 34,
        strength: 1.7,
        bend: 1.2,
        color: MODERN_ENTITY_COLORS.jewel,
        durationSec: 1.6,
      };
    case "drifterCollected":
      if (event.pearlCompleted === true) {
        return {
          reach: 34,
          strength: 1.6,
          bend: 0.8,
          color: MODERN_ENTITY_COLORS.pearlGold,
          durationSec: 1.6,
        };
      }
      return event.kind === "freeze"
        ? {
            reach: 24,
            strength: 1.1,
            bend: 0.6,
            color: MODERN_ENTITY_COLORS.freezeCyan,
            durationSec: 1.1,
          }
        : null;
    case "bossDamaged":
      return {
        reach: 20,
        strength: 1.3,
        bend: 1,
        color: MODERN_ENTITY_COLORS.krakenGlow,
        durationSec: 0.95,
      };
    case "bossSlam":
      return {
        reach: 14,
        strength: 0.9,
        bend: 0.8,
        color: MODERN_ENTITY_COLORS.krakenGlow,
        durationSec: 0.8,
      };
    default:
      return null;
  }
}

/** Where an event happened, in world units. */
function pulseOrigin(
  event: SimEvent,
): { readonly x: number; readonly z: number } | null {
  if (event.type === "jewelFused" || event.type === "bossSlam") {
    if (event.tiles.length === 0) {
      return null;
    }
    const points = event.tiles.map((tile) => arenaTileToWorld(tile.x, tile.y));
    return {
      x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
      z: points.reduce((sum, p) => sum + p.z, 0) / points.length,
    };
  }
  return "x" in event && "y" in event
    ? arenaTileToWorld(event.x, event.y)
    : null;
}

/** Colours that the reef dances in after a win. */
const PARTY_COLORS = [
  MODERN_ENTITY_COLORS.pearlGold,
  MODERN_ENTITY_COLORS.jewel,
  "#FF7AC8",
] as const;

/** One beat of the party: a wave from Pip to the far reef that every Bubble rides. */
export function partyPulse(
  x: number,
  z: number,
  beat: number,
): ActiveReefPulse {
  return {
    x,
    z,
    reach: 32,
    strength: 1.5,
    // It beats again and again, so it leaves the picture alone.
    bend: 0,
    color: PARTY_COLORS[beat % PARTY_COLORS.length] ?? PARTY_COLORS[0],
    ageSec: 0,
    durationSec: 1.35,
  };
}

/** Age the waves by one frame and start new ones. The strongest stay if there are many. */
export function advanceReefPulses(
  active: readonly ActiveReefPulse[],
  events: readonly SimEvent[],
  dtSec: number,
): readonly ActiveReefPulse[] {
  const pulses = active
    .map((pulse) => ({ ...pulse, ageSec: pulse.ageSec + dtSec }))
    .filter((pulse) => pulse.ageSec < pulse.durationSec);
  for (const event of events) {
    const spec = pulseSpec(event);
    const origin = spec === null ? null : pulseOrigin(event);
    if (spec !== null && origin !== null) {
      pulses.push({ ...spec, x: origin.x, z: origin.z, ageSec: 0 });
    }
  }
  return pulses
    .toSorted((a, b) => b.strength - a.strength)
    .slice(0, MAX_REEF_PULSES);
}

/** Place every wave: quick at first, then slower and weaker. */
export function planReefPulses(
  active: readonly ActiveReefPulse[],
): readonly PlannedReefPulse[] {
  return active.map((pulse) => {
    const left = Math.max(0, 1 - pulse.ageSec / pulse.durationSec);
    return {
      x: pulse.x,
      z: pulse.z,
      radius: pulse.reach * (1 - left ** 1.8),
      strength: pulse.strength * left ** 1.2,
      bend: pulse.bend * left ** 1.5,
      color: pulse.color,
    };
  });
}

const HOP_HEIGHT = 0.17;
const HIGHEST_HOP = 0.3;

/** How high the passing waves throw something that stands at a point on the floor. */
export function pulseHop(
  pulses: readonly PlannedReefPulse[],
  x: number,
  z: number,
): number {
  let height = 0;
  for (const pulse of pulses) {
    const offset =
      (Math.hypot(x - pulse.x, z - pulse.z) - pulse.radius) / REEF_PULSE_WIDTH;
    height += pulse.strength * HOP_HEIGHT * Math.exp(-offset * offset * 1.6);
  }
  return Math.min(HIGHEST_HOP, height);
}
