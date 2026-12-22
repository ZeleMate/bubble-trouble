import type { EnemyArchetype, SimEvent } from "../../sim/index.js";
import { KNOCKOUT_DURATION_SEC, KNOCKOUT_SPLAT_SEC } from "../reactions.js";
import { arenaTileToWorld } from "./cameraPlanner.js";
import { hashUnit } from "./meshSketch.js";

/** A crushed Enemy on its way out. The simulation has already forgotten it. */
export interface ActiveKnockout {
  readonly entityId: number;
  readonly archetype: EnemyArchetype;
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly spin: number;
  readonly ageSec: number;
}

/** Where a crushed Enemy is right now. */
export interface KnockoutPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  /** 1 is flat as a pancake. */
  readonly squash: number;
  readonly tumble: number;
}

/** First the Bubble flattens it, */
const SPLAT_SEC = KNOCKOUT_SPLAT_SEC;
/** then it flies off and is gone. */
export const KNOCKOUT_SEC = KNOCKOUT_DURATION_SEC;

const LAUNCH_SPEED = 5.4;
const FALL = 4.7;

/** Start a flight for every Enemy that was crushed, and age the others. */
export function advanceKnockouts(
  active: readonly ActiveKnockout[],
  events: readonly SimEvent[],
  dtSec: number,
): readonly ActiveKnockout[] {
  const next = active
    .map((k) => ({ ...k, ageSec: k.ageSec + dtSec }))
    .filter((k) => k.ageSec < KNOCKOUT_SEC);
  for (const event of events) {
    if (event.type !== "enemyCrushed") {
      continue;
    }
    const at = arenaTileToWorld(event.x, event.y);
    // Away from the middle, so that it does not cover the maze.
    const outward = Math.atan2(at.z, at.x);
    const angle =
      outward + (hashUnit(event.entityId, event.tick, 3) - 0.5) * 1.6;
    const speed = 2.6 + hashUnit(event.entityId, event.tick, 4) * 1.6;
    next.push({
      entityId: event.entityId,
      archetype: event.archetype,
      x: at.x,
      z: at.z,
      vx: Math.cos(angle) * speed,
      vz: Math.sin(angle) * speed,
      spin: hashUnit(event.entityId, event.tick, 5) < 0.5 ? -1 : 1,
      ageSec: 0,
    });
  }
  return next;
}

/** Splat, boing, and away with a tumble. */
export function planKnockout(
  knockout: ActiveKnockout,
  ageSec = knockout.ageSec,
): KnockoutPose {
  if (ageSec < SPLAT_SEC) {
    return {
      x: knockout.x,
      y: 0,
      z: knockout.z,
      scale: 1,
      squash: Math.min(1, ageSec / (SPLAT_SEC * 0.35)),
      tumble: 0,
    };
  }
  const t = ageSec - SPLAT_SEC;
  const left = 1 - t / (KNOCKOUT_SEC - SPLAT_SEC);
  return {
    x: knockout.x + knockout.vx * t,
    y: Math.max(0, LAUNCH_SPEED * t - FALL * t * t),
    z: knockout.z + knockout.vz * t,
    scale:
      (1 + 0.35 * Math.sin(Math.min(1, t * 2.2) * Math.PI)) *
      Math.min(1, Math.max(0, left) * 3.4),
    // It springs back past its own height once.
    squash: -0.32 * Math.sin(Math.min(1, t / 0.24) * Math.PI),
    tumble: knockout.spin * t * 12.5,
  };
}
