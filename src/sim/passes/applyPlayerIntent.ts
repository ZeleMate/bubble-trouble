import { DIR_DELTA, EPS } from "../grid.js";
import type { GridCoord } from "../types.js";
import {
  INCUBATING_POP_POINTS,
  pushBubble,
  reportPop,
  restingBubbleAt,
} from "./bubbles.js";
import { isInCell, type TickContext } from "./context.js";
import { crushEnemy, eliminateEnemy } from "./enemies.js";
import { LANES, acrossOf } from "./lane.js";
import { addScore } from "./scoring.js";
import type { WorkingPip } from "./workingArena.js";

function forgetPush(pip: WorkingPip): void {
  pip.pushBufferTicks = 0;
  pip.pushBufferedDir = null;
}

function tickPushTimers(pip: WorkingPip): void {
  if (pip.pushCooldownTicks > 0) {
    pip.pushCooldownTicks -= 1;
  }
  if (pip.pushBufferTicks > 0) {
    pip.pushBufferTicks -= 1;
    if (pip.pushBufferTicks === 0) {
      forgetPush(pip);
    }
  }
}

/** Push whatever is in this cell. False if there is nothing to push. */
function pushCell(ctx: TickContext, { x, y }: GridCoord): boolean {
  const { pip, rules } = ctx;
  const bubble = restingBubbleAt(ctx, x, y);
  if (bubble !== null) {
    const dir = pip.pushBufferedDir ?? pip.facing;
    pushBubble(ctx, bubble, dir, rules.launchGraceTicks);
    return true;
  }

  const enemyInState = (
    state: "trapped" | "incubating",
  ): TickContext["enemies"][number] | undefined =>
    ctx.enemies.find((enemy) => enemy.state === state && isInCell(enemy, x, y));
  const trapped = enemyInState("trapped");
  if (trapped !== undefined) {
    crushEnemy(ctx, trapped);
    return true;
  }
  const incubating = enemyInState("incubating");
  if (incubating !== undefined) {
    eliminateEnemy(incubating);
    addScore(ctx, INCUBATING_POP_POINTS);
    reportPop(
      ctx,
      { entityId: incubating.entityId, kind: "clear", x, y },
      INCUBATING_POP_POINTS,
      "blocked_push",
    );
    return true;
  }
  return false;
}

/** Pass 1: Buffer player movement/push intent and execute eligible Bubble or trapped-Enemy pushes. */
export function applyPlayerIntent(ctx: TickContext): void {
  const { pip, intent, rules } = ctx;
  tickPushTimers(pip);
  if (!pip.alive) {
    return;
  }

  ctx.pipMoveDir = intent.move;
  pip.facing = intent.move ?? pip.facing;
  if (intent.push) {
    pip.pushBufferTicks = rules.pushBufferTicks;
    pip.pushBufferedDir = pip.facing;
  }
  if (pip.pushBufferTicks <= 0 || pip.pushCooldownTicks > 0) {
    return;
  }

  // A push that comes a little early waits in the buffer until Pip lines up with a cell.
  const dir = pip.pushBufferedDir ?? pip.facing;
  const across = acrossOf(LANES[dir], pip);
  if (Math.abs(across - Math.round(across)) > rules.pushAlignTolerance + EPS) {
    return;
  }
  const cell = {
    x: Math.round(pip.x) + DIR_DELTA[dir].x,
    y: Math.round(pip.y) + DIR_DELTA[dir].y,
  };
  if (pushCell(ctx, cell)) {
    forgetPush(pip);
    pip.pushCooldownTicks = rules.pushCooldownTicks;
  }
}
