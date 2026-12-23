import {
  DIR_DELTA,
  findJewelFusion,
  inBounds,
  initialBouncesForKind,
  isDynamiteKind,
  isInsideBossFootprint,
  isWalkableCell,
  OPPOSITE_DIR,
  type CardinalDir,
  type GridCoord,
  type RunState,
} from "../../sim/index.js";

/** Where a Bubble goes if Pip pushes it now and nothing gets in its way. */
export interface PushPath {
  /** A Bounce Bubble comes back from walls, though not from Dynamite or the Kraken. */
  readonly bounces: boolean;
  /** Every tile up to the first obstacle, from the Bubble's own on. Currents bend it. */
  readonly out: readonly GridCoord[];
  /** Every tile after the first rebound, from the turning point to the next obstacle. */
  readonly back: readonly GridCoord[];
  /** The Jewels that fuse when this one stops, itself included. Empty without a fusion. */
  readonly fusion: readonly GridCoord[];
}

function isPerpendicular(a: CardinalDir, b: CardinalDir): boolean {
  return (a === "left" || a === "right") !== (b === "left" || b === "right");
}

/**
 * Follow the Bubble in front of Pip by the rules of the simulation. Bubbles that slide and
 * Enemies that push others are left out: nobody can tell where they will be.
 */
export function planPushPath(state: Readonly<RunState>): PushPath | null {
  const { arena, rules } = state;
  const { pip } = arena;
  if (state.phase !== "playing" || !pip.alive) {
    return null;
  }
  const delta = DIR_DELTA[pip.facing];
  const start = {
    x: Math.round(pip.x) + delta.x,
    y: Math.round(pip.y) + delta.y,
  };
  const bubble = arena.bubbles.resting[start.y]?.[start.x] ?? null;
  if (bubble === null) {
    return null;
  }
  const { kind } = bubble;
  const boss =
    arena.boss !== undefined && arena.boss.hp > 0 ? arena.boss : undefined;
  const isStart = (x: number, y: number): boolean =>
    x === start.x && y === start.y;
  // Its own tile is free once it has left.
  const isFree = (x: number, y: number): boolean =>
    isStart(x, y) ||
    isWalkableCell(arena.walls, arena.bubbles.resting, x, y, boss);
  if (!isFree(start.x + delta.x, start.y + delta.y)) {
    return null;
  }

  // A lit fuse burns on while the Dynamite slides.
  const reach =
    bubble.fuseTicksRemaining === undefined
      ? Infinity
      : Math.round(
          (bubble.fuseTicksRemaining * rules.bubbleSpeed) / rules.tickRateHz,
        );

  const out: GridCoord[] = [start];
  const back: GridCoord[] = [];
  let leg = out;
  let at = start;
  let dir = pip.facing;
  let bends = 0;
  let hasMoved = false;

  // Currents bend a Bubble only so many times, so even a ring of them lets it go again.
  for (;;) {
    const current = arena.currentGrid?.[at.y]?.[at.x] ?? null;
    if (
      hasMoved &&
      current !== null &&
      bends < rules.maxCurrentDeflections &&
      isPerpendicular(dir, current)
    ) {
      dir = current;
      bends += 1;
    }
    if (out.length > reach) {
      break;
    }
    const step = DIR_DELTA[dir];
    const next = { x: at.x + step.x, y: at.y + step.y };
    if (isFree(next.x, next.y)) {
      leg.push(next);
      at = next;
      hasMoved = true;
      continue;
    }
    // Dynamite goes off when it hits something or is hit, and the Kraken bursts a Bubble.
    const hit = arena.bubbles.resting[next.y]?.[next.x]?.kind;
    const isLast =
      isDynamiteKind(kind) ||
      (hit !== undefined && isDynamiteKind(hit)) ||
      isInsideBossFootprint(boss, next.x, next.y);
    if (leg === back || isLast || initialBouncesForKind(kind) === 0) {
      break;
    }
    dir = OPPOSITE_DIR[dir];
    leg = back;
    leg.push(at);
  }

  const fusion =
    kind === "jewel"
      ? findJewelFusion(
          (x, y) =>
            inBounds(x, y) &&
            !isStart(x, y) &&
            arena.bubbles.resting[y]?.[x]?.kind === "jewel",
          at,
        )
      : null;
  return {
    bounces: initialBouncesForKind(kind) > 0,
    out,
    back: back.length > 1 ? back : [],
    fusion: fusion?.tiles ?? [],
  };
}
