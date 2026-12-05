import { DIR_DELTA, EPS } from "../grid.js";
import {
  addScore,
  awardEnemyKill,
  getRestingBubble,
  tryPushBubble,
  type TickContext,
} from "./context.js";

/** Pass 1: Buffer player movement/push intent and execute eligible Bubble or trapped-Enemy pushes. */
export function applyPlayerIntent(ctx: TickContext): void {
  const { pip, intent, rules } = ctx;

  if (pip.pushCooldownTicks > 0) {
    pip.pushCooldownTicks -= 1;
  }

  if (pip.pushBufferTicks > 0) {
    pip.pushBufferTicks -= 1;
    if (pip.pushBufferTicks === 0) {
      pip.pushBufferedDir = null;
    }
  }

  if (!pip.alive) {
    ctx.pipMoveDir = null;
    return;
  }

  if (intent.move !== null) {
    pip.facing = intent.move;
  }
  ctx.pipMoveDir = intent.move;

  if (intent.push) {
    pip.pushBufferTicks = rules.pushBufferTicks;
    pip.pushBufferedDir = intent.move ?? pip.facing;
  }

  if (pip.pushBufferTicks <= 0 || pip.pushCooldownTicks > 0) {
    return;
  }

  const pushDir = pip.pushBufferedDir ?? pip.facing;
  const delta = DIR_DELTA[pushDir];
  const isHoriz = delta.x !== 0;
  const perp = isHoriz ? pip.y : pip.x;
  const perpTile = Math.round(perp);

  if (Math.abs(perp - perpTile) > rules.pushAlignTolerance + EPS) {
    return;
  }

  const primaryTile = Math.round(isHoriz ? pip.x : pip.y);
  const tx = isHoriz ? primaryTile + delta.x : perpTile;
  const ty = isHoriz ? perpTile : primaryTile + delta.y;

  const bubble = getRestingBubble(ctx, tx, ty);
  if (bubble !== null) {
    pip.pushBufferTicks = 0;
    pip.pushBufferedDir = null;
    pip.pushCooldownTicks = rules.pushCooldownTicks;
    tryPushBubble(ctx, bubble, pushDir, true);
    return;
  }

  const trapped = ctx.enemies.find(
    (e) =>
      e.state === "trapped" && Math.round(e.x) === tx && Math.round(e.y) === ty,
  );
  if (trapped !== undefined) {
    pip.pushBufferTicks = 0;
    pip.pushBufferedDir = null;
    pip.pushCooldownTicks = rules.pushCooldownTicks;
    awardEnemyKill(ctx, trapped, 1);
    return;
  }

  const incubating = ctx.enemies.find(
    (e) =>
      e.state === "incubating" &&
      Math.round(e.x) === tx &&
      Math.round(e.y) === ty,
  );
  if (incubating !== undefined) {
    pip.pushBufferTicks = 0;
    pip.pushBufferedDir = null;
    pip.pushCooldownTicks = rules.pushCooldownTicks;
    incubating.state = "eliminated";
    addScore(ctx, 50);
    ctx.events.push({
      type: "bubblePopped",
      tick: ctx.tick,
      entityId: incubating.entityId,
      kind: "clear",
      x: tx,
      y: ty,
      points: 50,
      reason: "blocked_push",
    });
  }
}
