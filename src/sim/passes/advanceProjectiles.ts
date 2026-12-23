import {
  DIR_DELTA,
  EPS,
  OPPOSITE_DIR,
  coordKey,
  initialBouncesForKind,
  isDynamiteKind,
  isInsideBossFootprint,
} from "../grid.js";
import type { CardinalDir, GridCoord, RestingBubble } from "../types.js";
import { placeResting, removeResting, restingBubbleAt } from "./bubbles.js";
import {
  cellOf,
  emit,
  isOpen,
  type Sweep,
  type TickContext,
} from "./context.js";
import { LANES, acrossOf, alongOf, isSameAxis, moveTo } from "./lane.js";
import type { WorkingSlidingBubble } from "./workingArena.js";

/** Stops a projectile that keeps turning on the spot. */
const MAX_LEGS_PER_TICK = 16;

/** What a projectile does at a cell center: go on, look again in its new direction, or end. */
type CenterDecision = "advance" | "turned" | "ended";

/**
 * Fly a projectile for one Tick, from cell center to cell center, so that it can neither
 * jump over an obstacle nor turn between two cells. False if it ended on the way.
 */
function fly(
  projectile: { x: number; y: number; readonly dir: CardinalDir },
  distance: number,
  onCenter: (cell: GridCoord) => CenterDecision,
  onSweep: (sweep: Sweep) => void,
): boolean {
  let left = distance;
  for (let leg = 0; left > EPS && leg < MAX_LEGS_PER_TICK; leg += 1) {
    const lane = LANES[projectile.dir];
    const along = alongOf(lane, projectile);
    const center = Math.round(along);
    let target: number;
    if (Math.abs(along - center) <= EPS) {
      const cell = cellOf(projectile);
      projectile.x = cell.x;
      projectile.y = cell.y;
      const decision = onCenter(cell);
      if (decision === "ended") {
        return false;
      }
      if (decision === "turned") {
        continue;
      }
      target = center + lane.sign;
    } else {
      target = lane.sign > 0 ? Math.ceil(along) : Math.floor(along);
    }

    const { x: x0, y: y0 } = projectile;
    const step = Math.min(left, Math.abs(target - along));
    const across = acrossOf(lane, projectile);
    const end = alongOf(lane, projectile) + lane.sign * step;
    onSweep(
      lane.horizontal
        ? { x0, y0, x1: end, y1: across }
        : { x0, y0, x1: across, y1: end },
    );
    moveTo(projectile, lane, end, across);
    left -= step;
  }
  return true;
}

/** How often a Bubble has rebounded since it was pushed. */
function bouncesOf({ kind, remainingBounces }: WorkingSlidingBubble): number {
  return initialBouncesForKind(kind) - remainingBounces;
}

/** Turn a Bubble that crosses a Current. It can only turn a limited number of times. */
function deflect(
  ctx: TickContext,
  bubble: WorkingSlidingBubble,
  { x, y }: GridCoord,
): boolean {
  const toDir = ctx.currentGrid?.[y]?.[x] ?? null;
  const fromDir = bubble.dir;
  if (
    toDir === null ||
    isSameAxis(fromDir, toDir) ||
    bubble.currentDeflections >= ctx.rules.maxCurrentDeflections
  ) {
    return false;
  }
  bubble.dir = toDir;
  bubble.currentDeflections += 1;
  emit(ctx, {
    type: "currentDeflect",
    entityId: bubble.entityId,
    x,
    y,
    fromDir,
    toDir,
    deflections: bubble.currentDeflections,
  });
  return true;
}

/** Two Bubbles in one lane, moving towards each other and close enough to meet in this Tick. */
function willMeet(
  a: WorkingSlidingBubble,
  b: WorkingSlidingBubble,
  distance: number,
): boolean {
  if (a.dir !== OPPOSITE_DIR[b.dir]) {
    return false;
  }
  const lane = LANES[a.dir];
  const gap = (alongOf(lane, b) - alongOf(lane, a)) * lane.sign;
  return (
    Math.abs(acrossOf(lane, a) - acrossOf(lane, b)) <= EPS &&
    gap > EPS &&
    gap <= 1 + 2 * distance + EPS
  );
}

/**
 * Which cells sliding Bubbles take from each other. They move one after the other, but
 * whether two of them collide must not depend on which one goes first, so this looks at
 * where all of them were at the start.
 */
class BubbleTraffic {
  private readonly bubbles: readonly WorkingSlidingBubble[];
  private readonly startCells: ReadonlyMap<number, string>;
  private readonly oncoming: ReadonlyMap<number, ReadonlySet<number>>;
  private readonly claimedCells = new Set<string>();
  private readonly endedIds = new Set<number>();

  constructor(bubbles: readonly WorkingSlidingBubble[], distance: number) {
    this.bubbles = bubbles;
    this.startCells = new Map(
      bubbles.map((bubble) => {
        const { x, y } = cellOf(bubble);
        return [bubble.entityId, coordKey(x, y)];
      }),
    );
    this.oncoming = new Map(
      bubbles.map((bubble) => [
        bubble.entityId,
        new Set(
          bubbles
            .filter((other) => willMeet(bubble, other, distance))
            .map((other) => other.entityId),
        ),
      ]),
    );
  }

  claim(cell: GridCoord): void {
    this.claimedCells.add(coordKey(cell.x, cell.y));
  }

  end(bubble: WorkingSlidingBubble): void {
    this.endedIds.add(bubble.entityId);
  }

  /** Whether another Bubble is in the way. `hasTurned`: a Current deflected this one. */
  blocks(
    bubble: WorkingSlidingBubble,
    { x, y }: GridCoord,
    hasTurned: boolean,
  ): boolean {
    const key = coordKey(x, y);
    const oncoming = this.oncoming.get(bubble.entityId);
    return (
      this.claimedCells.has(key) ||
      this.bubbles.some(
        (other) =>
          this.startCells.get(other.entityId) === key &&
          (oncoming?.has(other.entityId) === true ||
            // It was not on course for the others before it turned.
            (hasTurned &&
              !this.endedIds.has(other.entityId) &&
              other.dir === OPPOSITE_DIR[bubble.dir])),
      )
    );
  }
}

/** A Bubble reached something solid: it blows up, bounces back or comes to rest. */
function meetObstacle(
  ctx: TickContext,
  bubble: WorkingSlidingBubble,
  { x, y }: GridCoord,
  obstacle: RestingBubble | null,
): CenterDecision {
  const { entityId, kind } = bubble;
  if (obstacle !== null && isDynamiteKind(obstacle.kind)) {
    removeResting(ctx, obstacle.x, obstacle.y);
    ctx.immediateDetonations.push({
      entityId: obstacle.entityId,
      kind: obstacle.kind,
      x: obstacle.x,
      y: obstacle.y,
    });
  }
  if (isDynamiteKind(kind)) {
    ctx.immediateDetonations.push({ entityId, kind, x, y });
    return "ended";
  }
  if (bubble.remainingBounces > 0) {
    bubble.remainingBounces -= 1;
    bubble.dir = OPPOSITE_DIR[bubble.dir];
    bubble.launchGraceTicks = 0;
    const { dir, remainingBounces } = bubble;
    emit(ctx, {
      type: "bubbleBounced",
      entityId,
      kind,
      x,
      y,
      dir,
      remainingBounces,
    });
    return "turned";
  }
  placeResting(ctx, { entityId, kind, x, y });
  emit(ctx, { type: "bubbleStopped", entityId, kind, x, y });
  if (kind === "jewel") {
    ctx.stoppedJewels.push({ x, y });
  }
  return "ended";
}

function advanceBubble(
  ctx: TickContext,
  bubble: WorkingSlidingBubble,
  distance: number,
  traffic: BubbleTraffic,
  /** The cell that it was pushed from or deflected in. The Current there has no say. */
  startCell: GridCoord | undefined,
  isDeflected: boolean,
): boolean {
  let isFirstCenter = true;
  let hasTurned = false;

  const onCenter = (cell: GridCoord): CenterDecision => {
    const ignoresCurrent =
      startCell?.x === cell.x &&
      startCell.y === cell.y &&
      (!isDeflected || isFirstCenter);
    isFirstCenter = false;
    if (!ignoresCurrent && deflect(ctx, bubble, cell)) {
      hasTurned = true;
      return "turned";
    }

    const delta = DIR_DELTA[bubble.dir];
    const next = { x: cell.x + delta.x, y: cell.y + delta.y };
    if (
      isInsideBossFootprint(ctx.boss, next.x, next.y) &&
      !isDynamiteKind(bubble.kind) &&
      bubble.kind !== "jewel"
    ) {
      const isRicocheted =
        bouncesOf(bubble) > 0 || bubble.currentDeflections > 0;
      ctx.bossBubbleHits.push({ bubble, tile: next, isRicocheted });
      return "ended";
    }
    if (
      !isOpen(ctx, next.x, next.y) ||
      traffic.blocks(bubble, next, hasTurned)
    ) {
      const obstacle = restingBubbleAt(ctx, next.x, next.y);
      const decision = meetObstacle(ctx, bubble, cell, obstacle);
      if (decision === "ended" && !isDynamiteKind(bubble.kind)) {
        traffic.claim(cell);
      }
      return decision;
    }
    traffic.claim(next);
    return "advance";
  };

  return fly(bubble, distance, onCenter, (sweep) => {
    const launchGraceActive = bubble.launchGraceTicks > 0;
    const bounces = bouncesOf(bubble);
    ctx.bubbleSweeps.push({ ...sweep, bubble, launchGraceActive, bounces });
  });
}

function advanceSlidingBubbles(ctx: TickContext): void {
  ctx.sliding.sort((a, b) => a.entityId - b.entityId);
  const distance = ctx.rules.bubbleSpeed / ctx.rules.tickRateHz;

  // Currents act on Bubbles that start on a center before anything else, so that oncoming
  // Bubbles see each other's new directions.
  const startCells = new Map<number, GridCoord>();
  const deflectedIds = new Set<number>();
  for (const bubble of ctx.sliding) {
    const along = alongOf(LANES[bubble.dir], bubble);
    if (Math.abs(along - Math.round(along)) > EPS) {
      continue;
    }
    const cell = cellOf(bubble);
    bubble.x = cell.x;
    bubble.y = cell.y;
    if (ctx.justLaunchedBubbleIds.delete(bubble.entityId)) {
      startCells.set(bubble.entityId, cell);
    } else if (deflect(ctx, bubble, cell)) {
      startCells.set(bubble.entityId, cell);
      deflectedIds.add(bubble.entityId);
    }
  }

  const traffic = new BubbleTraffic(ctx.sliding, distance);
  ctx.sliding = ctx.sliding.filter((bubble) => {
    const flies = advanceBubble(
      ctx,
      bubble,
      distance,
      traffic,
      startCells.get(bubble.entityId),
      deflectedIds.has(bubble.entityId),
    );
    if (!flies) {
      traffic.end(bubble);
    }
    return flies;
  });
}

/** An Ink Trap turns back at its first obstacle and dissolves at the second. */
function advanceInkTraps(ctx: TickContext): void {
  ctx.inkTraps.sort((a, b) => a.entityId - b.entityId);
  const distance = ctx.rules.inkTrapSpeed / ctx.rules.tickRateHz;
  ctx.inkTraps = ctx.inkTraps.filter((trap) =>
    fly(
      trap,
      distance,
      ({ x, y }) => {
        const delta = DIR_DELTA[trap.dir];
        if (isOpen(ctx, x + delta.x, y + delta.y)) {
          return "advance";
        }
        if (trap.hasBounced) {
          return "ended";
        }
        trap.hasBounced = true;
        trap.dir = OPPOSITE_DIR[trap.dir];
        return "turned";
      },
      (sweep) => {
        ctx.inkTrapSweeps.push({ ...sweep, trap, hasBounced: trap.hasBounced });
      },
    ),
  );
}

/** Pass 4: Advance sliding Bubbles and Ink Traps using swept 1D axis checks and ascending entityId tie-breaking. */
export function advanceProjectiles(ctx: TickContext): void {
  advanceSlidingBubbles(ctx);
  advanceInkTraps(ctx);
}
