import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type GridCoord,
  type SimEvent,
} from "../../sim/index.js";
import { arenaTileToWorld } from "./cameraPlanner.js";
import type { ModernScenePlan } from "./vfxPlanner3d.js";

const CELLS_PER_TILE = 8;
export const RIPPLE_COLS = ARENA_WIDTH * CELLS_PER_TILE;
export const RIPPLE_ROWS = ARENA_HEIGHT * CELLS_PER_TILE;

const STEP_SEC = 1 / 60;
/** After a long frame the water skips ahead instead of making the next frame long too. */
const MAX_STEPS = 3;
/** Squared cells that a wave travels per step. It has to stay below 0.5, or it blows up. */
const TENSION = 0.22;
/** Part of the movement that is left after one step. */
const DAMPING = 0.98;
/** How quickly the finest ripples smooth out. They would show the cells of the grid. */
const SMOOTHING = 0.045;
/** Water this still counts as flat. */
const STILL = 0.0008;
/** Something that moves further than this in one frame was put there, and makes no wake. */
const LONGEST_MOVE = 1.6;

/** Slope and curvature that the ends of the byte range stand for. */
const SLOPE_RANGE = 0.6;
const FOCUS_RANGE = 0.9;

/** Something that pushes the water aside. */
export interface RippleMover {
  readonly id: number | string;
  readonly x: number;
  readonly z: number;
  /** How deep it presses into the water. */
  readonly depth: number;
}

/** Water that is thrown up at one place. */
export interface RippleSplash {
  readonly x: number;
  readonly z: number;
  /** In tiles. */
  readonly radius: number;
  readonly height: number;
}

function splash(at: GridCoord, radius: number, height: number): RippleSplash {
  const { x, z } = arenaTileToWorld(at.x, at.y);
  return { x, z, radius, height };
}

/** Everything in the Arena that swims, slides or drifts. */
export function planRippleMovers(
  plan: Pick<ModernScenePlan, "pip" | "bubbles" | "enemies" | "drifters">,
): readonly RippleMover[] {
  return [
    { id: "pip", x: plan.pip.x, z: plan.pip.z, depth: 0.5 },
    ...plan.bubbles
      .filter((bubble) => bubble.isSliding)
      .map(({ entityId: id, x, z }) => ({ id, x, z, depth: 0.7 })),
    ...plan.enemies
      .filter((enemy) => enemy.lifecycle === "active")
      .map(({ entityId: id, x, z }) => ({ id, x, z, depth: 0.35 })),
    ...plan.drifters.map(({ entityId: id, x, z }) => ({
      id,
      x,
      z,
      depth: 0.2,
    })),
  ];
}

/** Where the events of a frame hit the water. */
export function planRippleSplashes(
  events: readonly SimEvent[],
): readonly RippleSplash[] {
  return events.flatMap((event): readonly RippleSplash[] => {
    switch (event.type) {
      case "dynamiteDetonated":
        return [
          splash(event, event.kind === "dynamite_super" ? 1.5 : 1.1, 1.5),
        ];
      case "enemyCrushed":
        return [splash(event, 0.6, 0.8)];
      case "bubblePopped":
      case "bubbleStopped":
      case "bubbleBounced":
        return [splash(event, 0.45, 0.4)];
      case "jewelFused":
        return event.tiles.map((tile) => splash(tile, 0.7, 0.8));
      case "bossSlam":
        return event.tiles.map((tile) => splash(tile, 0.5, 0.45));
      default:
        return [];
    }
  });
}

/**
 * The water over the Arena, as a grid of heights. Whatever moves leaves a wake, waves run
 * into each other and come back from the walls. The result is a picture for the shaders:
 * red and green are the slope along x and z, blue is how much the surface gathers light.
 * 128 is flat water.
 */
export class RippleField {
  /** RGBA, one texel per cell, rows along z. */
  readonly texels = new Uint8Array(RIPPLE_COLS * RIPPLE_ROWS * 4);
  private readonly height = new Float32Array(RIPPLE_COLS * RIPPLE_ROWS);
  private readonly speed = new Float32Array(RIPPLE_COLS * RIPPLE_ROWS);
  private readonly smoothed = new Float32Array(RIPPLE_COLS * RIPPLE_ROWS);
  private places = new Map<RippleMover["id"], RippleMover>();
  private waitingSec = 0;
  private isFlat = true;

  constructor() {
    this.flatten();
  }

  /** Make the water flat and forget who was where. */
  reset(): boolean {
    this.places.clear();
    this.waitingSec = 0;
    if (this.isFlat) {
      return false;
    }
    this.flatten();
    return true;
  }

  /** Let time pass. Returns whether the picture has changed. */
  advance(
    movers: readonly RippleMover[],
    splashes: readonly RippleSplash[],
    dtSec: number,
  ): boolean {
    this.moveAll(movers);
    for (const { x, z, radius, height } of splashes) {
      this.press(x, z, radius, height);
    }
    if (this.isFlat) {
      return false;
    }
    this.waitingSec = Math.min(this.waitingSec + dtSec, MAX_STEPS * STEP_SEC);
    let isStill = false;
    // A little early is better than a frame without movement, and then one with two steps.
    while (this.waitingSec >= STEP_SEC * 0.99) {
      this.waitingSec = Math.max(0, this.waitingSec - STEP_SEC);
      isStill = this.step();
    }
    if (isStill) {
      this.flatten();
    } else {
      this.paint();
    }
    return true;
  }

  /**
   * A thing that moves fills the hollow it leaves and presses a new one. So the water keeps
   * its volume, and what stands still makes no waves.
   */
  private moveAll(movers: readonly RippleMover[]): void {
    const places = new Map<RippleMover["id"], RippleMover>();
    for (const mover of movers) {
      places.set(mover.id, mover);
      const before = this.places.get(mover.id);
      if (before === undefined) {
        continue;
      }
      const moved = Math.hypot(mover.x - before.x, mover.z - before.z);
      if (moved > 0.002 && moved < LONGEST_MOVE) {
        this.press(before.x, before.z, 0.42, before.depth);
        this.press(mover.x, mover.z, 0.42, -mover.depth);
      }
    }
    this.places = places;
  }

  /** Raise the water around a point, or lower it if `height` is negative. */
  private press(x: number, z: number, radius: number, height: number): void {
    const col = (x + ARENA_WIDTH / 2) * CELLS_PER_TILE - 0.5;
    const row = (z + ARENA_HEIGHT / 2) * CELLS_PER_TILE - 0.5;
    const reach = radius * CELLS_PER_TILE;
    const lastCol = Math.min(RIPPLE_COLS - 1, Math.floor(col + reach));
    const lastRow = Math.min(RIPPLE_ROWS - 1, Math.floor(row + reach));
    for (let r = Math.max(0, Math.ceil(row - reach)); r <= lastRow; r += 1) {
      for (let c = Math.max(0, Math.ceil(col - reach)); c <= lastCol; c += 1) {
        const away = ((c - col) ** 2 + (r - row) ** 2) / (reach * reach);
        if (away < 1) {
          const i = r * RIPPLE_COLS + c;
          this.height[i] = (this.height[i] ?? 0) + height * (1 - away) ** 2;
          this.isFlat = false;
        }
      }
    }
  }

  /** One step of the wave equation. Returns whether the water has come to rest. */
  private step(): boolean {
    const { height, speed, smoothed } = this;
    let i = 0;
    for (let row = 0; row < RIPPLE_ROWS; row += 1) {
      // At the walls the water meets itself, which sends waves back.
      const up = row > 0 ? -RIPPLE_COLS : 0;
      const down = row < RIPPLE_ROWS - 1 ? RIPPLE_COLS : 0;
      for (let col = 0; col < RIPPLE_COLS; col += 1, i += 1) {
        const here = height[i] ?? 0;
        const pull =
          (height[col > 0 ? i - 1 : i] ?? 0) +
          (height[col < RIPPLE_COLS - 1 ? i + 1 : i] ?? 0) +
          (height[i + up] ?? 0) +
          (height[i + down] ?? 0) -
          4 * here;
        speed[i] = ((speed[i] ?? 0) + pull * TENSION) * DAMPING;
        smoothed[i] = here + pull * SMOOTHING;
      }
    }
    let most = 0;
    for (i = 0; i < height.length; i += 1) {
      const moved = speed[i] ?? 0;
      // It also settles slowly, so that no hollow stays behind.
      const next = ((smoothed[i] ?? 0) + moved) * 0.995;
      height[i] = next;
      most = Math.max(most, Math.abs(next), Math.abs(moved));
    }
    return most < STILL;
  }

  private paint(): void {
    const { height, texels } = this;
    let i = 0;
    for (let row = 0; row < RIPPLE_ROWS; row += 1) {
      // Two cells to each side: neighbours alone would show the steps of the grid.
      const up = -Math.min(row, 2) * RIPPLE_COLS;
      const down = Math.min(RIPPLE_ROWS - 1 - row, 2) * RIPPLE_COLS;
      for (let col = 0; col < RIPPLE_COLS; col += 1, i += 1) {
        const west = height[i - Math.min(col, 2)] ?? 0;
        const east = height[i + Math.min(RIPPLE_COLS - 1 - col, 2)] ?? 0;
        const north = height[i + up] ?? 0;
        const south = height[i + down] ?? 0;
        // A crest works like a lens and gathers light, a hollow spreads it.
        const crest = (height[i] ?? 0) * 4 - west - east - north - south;
        texels[i * 4] = toByte((east - west) / SLOPE_RANGE);
        texels[i * 4 + 1] = toByte((south - north) / SLOPE_RANGE);
        texels[i * 4 + 2] = toByte(crest / FOCUS_RANGE);
      }
    }
  }

  private flatten(): void {
    this.isFlat = true;
    this.height.fill(0);
    this.speed.fill(0);
    this.texels.fill(128);
  }
}

/** -1 to 1 as a byte, where 128 is 0. */
function toByte(value: number): number {
  return Math.round(128 + Math.max(-1, Math.min(1, value)) * 127);
}
