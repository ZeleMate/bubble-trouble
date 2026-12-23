import { DIR_DELTA, EPS, snapNearZero } from "../grid.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import type { CardinalDir } from "../types.js";
import { isOpen, type TickContext } from "./context.js";

interface Position {
  x: number;
  y: number;
}

/**
 * A direction of travel. Positions are seen from it: `along` its axis, and `across` the
 * lanes, whose centers are whole numbers. So nothing that moves needs a copy of its rules
 * for left and right and another for up and down.
 */
export interface Lane {
  readonly horizontal: boolean;
  /** 1 towards larger coordinates, -1 towards smaller ones. */
  readonly sign: number;
  /** The last cell along and across. */
  readonly maxAlong: number;
  readonly maxAcross: number;
}

function createLane(dir: CardinalDir): Lane {
  const { x, y } = DIR_DELTA[dir];
  const horizontal = x !== 0;
  return {
    horizontal,
    sign: horizontal ? x : y,
    maxAlong: (horizontal ? ARENA_WIDTH : ARENA_HEIGHT) - 1,
    maxAcross: (horizontal ? ARENA_HEIGHT : ARENA_WIDTH) - 1,
  };
}

export const LANES: Readonly<Record<CardinalDir, Lane>> = {
  up: createLane("up"),
  right: createLane("right"),
  down: createLane("down"),
  left: createLane("left"),
};

export function isSameAxis(a: CardinalDir, b: CardinalDir): boolean {
  return LANES[a].horizontal === LANES[b].horizontal;
}

export function alongOf({ horizontal }: Lane, { x, y }: Position): number {
  return horizontal ? x : y;
}

export function acrossOf({ horizontal }: Lane, { x, y }: Position): number {
  return horizontal ? y : x;
}

export function isOpenAt(
  ctx: TickContext,
  { horizontal }: Lane,
  along: number,
  across: number,
): boolean {
  return horizontal ? isOpen(ctx, along, across) : isOpen(ctx, across, along);
}

/** Move something there, right onto a lane or cell center that it is as good as on. */
export function moveTo(
  thing: Position,
  { horizontal }: Lane,
  along: number,
  across: number,
): void {
  const a = snapNearZero(along, Math.round(along));
  const b = snapNearZero(across, Math.round(across));
  thing.x = horizontal ? a : b;
  thing.y = horizontal ? b : a;
}

/** The next cell center in the direction of `sign`, past the one that it may be on. */
export function nextCenter(position: number, sign: number): number {
  return sign > 0
    ? Math.floor(position + EPS) + 1
    : Math.ceil(position - EPS) - 1;
}

/** Go towards a target, and stop there. */
export function approach(
  position: number,
  target: number,
  distance: number,
): number {
  const gap = target - position;
  return Math.abs(gap) <= distance
    ? target
    : position + Math.sign(gap) * distance;
}
