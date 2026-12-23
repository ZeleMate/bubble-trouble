import { DIR_DELTA, initialBouncesForKind, isDynamiteKind } from "../grid.js";
import type {
  BubbleKind,
  CardinalDir,
  RestingBubble,
  SimEvent,
} from "../types.js";
import {
  emit,
  isInCell,
  isOpen,
  type DynamiteKind,
  type TickContext,
} from "./context.js";
import { eliminateEnemy } from "./enemies.js";
import { addScore } from "./scoring.js";

/** Points for popping the Bubble of an Enemy that has not hatched. */
export const INCUBATING_POP_POINTS = 50;

type PopReason = Extract<SimEvent, { type: "bubblePopped" }>["reason"];

export function restingBubbleAt(
  ctx: TickContext,
  x: number,
  y: number,
): RestingBubble | null {
  return ctx.resting[y]?.[x] ?? null;
}

/** Put a Bubble into its cell, instead of whatever is there. */
export function placeResting(ctx: TickContext, bubble: RestingBubble): void {
  const row = ctx.resting[bubble.y];
  if (row !== undefined) {
    row[bubble.x] = bubble;
  }
}

export function removeResting(ctx: TickContext, x: number, y: number): void {
  const row = ctx.resting[y];
  if (row !== undefined) {
    row[x] = null;
  }
}

/** Report that a Bubble popped. The caller takes it out of the Arena. */
export function reportPop(
  ctx: TickContext,
  bubble: {
    readonly entityId: number;
    readonly kind: BubbleKind;
    readonly x: number;
    readonly y: number;
  },
  points: number,
  reason: PopReason,
): void {
  const { entityId, kind, x, y } = bubble;
  emit(ctx, { type: "bubblePopped", entityId, kind, x, y, points, reason });
}

export function lightFuse(
  ctx: TickContext,
  bubble: RestingBubble,
  kind: DynamiteKind,
  fuseTicks: number,
): void {
  const { entityId, x, y } = bubble;
  placeResting(ctx, { ...bubble, fuseTicksRemaining: fuseTicks });
  emit(ctx, { type: "dynamiteFuseLit", entityId, kind, x, y, fuseTicks });
}

/**
 * Push a resting Bubble. It slides off if the cell behind it is open. If not, a Clear Bubble
 * pops and unlit Dynamite starts to burn.
 */
export function pushBubble(
  ctx: TickContext,
  bubble: RestingBubble,
  dir: CardinalDir,
  launchGraceTicks: number,
): void {
  const { entityId, kind, x, y, fuseTicksRemaining } = bubble;
  const delta = DIR_DELTA[dir];

  if (isOpen(ctx, x + delta.x, y + delta.y)) {
    removeResting(ctx, x, y);
    ctx.justLaunchedBubbleIds.add(entityId);
    ctx.sliding.push({
      entityId,
      kind,
      x,
      y,
      dir,
      remainingBounces: initialBouncesForKind(kind),
      launchGraceTicks,
      startMultiplier: ctx.bonusMultiplier,
      slideKills: 0,
      currentDeflections: 0,
      fuseTicksRemaining,
    });
    emit(ctx, { type: "bubblePushed", entityId, kind, x, y, dir });
  } else if (kind === "clear") {
    removeResting(ctx, x, y);
    const incubating = ctx.enemies.find(
      (enemy) => enemy.state === "incubating" && isInCell(enemy, x, y),
    );
    if (incubating !== undefined) {
      eliminateEnemy(incubating);
    }
    const points = incubating === undefined ? 1 : INCUBATING_POP_POINTS;
    addScore(ctx, points);
    reportPop(ctx, bubble, points, "blocked_push");
  } else if (isDynamiteKind(kind) && fuseTicksRemaining === undefined) {
    lightFuse(ctx, bubble, kind, ctx.rules.dynamiteFuseTicks);
  } else {
    emit(ctx, { type: "bubblePushBlocked", entityId, kind, x, y, dir });
  }
}
