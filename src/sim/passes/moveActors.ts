import {
  DIR_DELTA,
  EPS,
  enemyBaseSpeed,
  isWalkableCell,
  snapNearZero,
} from "../grid.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import type { CardinalDir } from "../types.js";
import type { TickContext } from "./context.js";

function movePipWithCornerAssist(ctx: TickContext, moveDir: CardinalDir): void {
  const { pip, walls, resting, rules } = ctx;
  const step = rules.pipSpeed / rules.tickRateHz;
  const delta = DIR_DELTA[moveDir];
  const isHoriz = delta.x !== 0;
  const dAxis = isHoriz ? delta.x : delta.y;

  const primary = isHoriz ? pip.x : pip.y;
  const perp = isHoriz ? pip.y : pip.x;

  const laneA = Math.floor(perp);
  const laneB = Math.ceil(perp);
  const lanes =
    laneA === laneB
      ? [laneA]
      : Math.abs(laneA - perp) <= Math.abs(laneB - perp)
        ? [laneA, laneB]
        : [laneB, laneA];

  let chosenLane: number | null = null;
  for (const lane of lanes) {
    if (Math.abs(lane - perp) > rules.cornerSnapWindow + EPS) {
      continue;
    }
    const curTile = Math.round(primary);
    const curX = isHoriz ? curTile : lane;
    const curY = isHoriz ? lane : curTile;
    const nextTile =
      dAxis > 0 ? Math.floor(primary + EPS) + 1 : Math.ceil(primary - EPS) - 1;
    const nx = isHoriz ? nextTile : lane;
    const ny = isHoriz ? lane : nextTile;
    const movingTowardCenter =
      (dAxis > 0 && primary < curTile - EPS) ||
      (dAxis < 0 && primary > curTile + EPS);

    if (
      isWalkableCell(walls, resting, curX, curY) &&
      (isWalkableCell(walls, resting, nx, ny) ||
        (Math.abs(lane - perp) <= EPS && movingTowardCenter))
    ) {
      chosenLane = lane;
      break;
    }
  }

  let newPrimary = primary;
  let newPerp = perp;

  if (chosenLane !== null) {
    const offset = chosenLane - perp;
    if (Math.abs(offset) <= EPS) {
      newPerp = chosenLane;
      const targetPrimary = primary + dAxis * step;
      const curCenter = Math.round(primary);
      const nextTile =
        dAxis > 0
          ? Math.floor(primary + EPS) + 1
          : Math.ceil(primary - EPS) - 1;
      const nx = isHoriz ? nextTile : chosenLane;
      const ny = isHoriz ? chosenLane : nextTile;
      if (!isWalkableCell(walls, resting, nx, ny)) {
        newPrimary =
          dAxis > 0
            ? Math.min(targetPrimary, curCenter)
            : Math.max(targetPrimary, curCenter);
      } else {
        newPrimary = targetPrimary;
      }
    } else {
      const assist = Math.min(Math.abs(offset), step);
      newPerp = perp + Math.sign(offset) * assist;
      const remaining = step - assist;
      if (Math.abs(chosenLane - newPerp) <= EPS) {
        newPerp = chosenLane;
        newPrimary = primary + dAxis * remaining;
      } else {
        const roundedLane = Math.round(perp);
        const nextTile =
          dAxis > 0
            ? Math.floor(primary + EPS) + 1
            : Math.ceil(primary - EPS) - 1;
        const nx = isHoriz ? nextTile : roundedLane;
        const ny = isHoriz ? roundedLane : nextTile;
        if (isWalkableCell(walls, resting, nx, ny)) {
          newPrimary = primary + dAxis * step * 0.5;
        }
      }
    }
  } else {
    const lane = Math.round(perp);
    const curCenter = Math.round(primary);
    const nx = isHoriz ? curCenter + delta.x : lane;
    const ny = isHoriz ? lane : curCenter + delta.y;
    if (!isWalkableCell(walls, resting, nx, ny)) {
      const target = primary + dAxis * step;
      newPrimary =
        dAxis > 0 ? Math.min(target, curCenter) : Math.max(target, curCenter);
    }
  }

  const maxPrimary = isHoriz ? ARENA_WIDTH - 1 : ARENA_HEIGHT - 1;
  const maxPerp = isHoriz ? ARENA_HEIGHT - 1 : ARENA_WIDTH - 1;
  newPrimary = Math.max(0, Math.min(maxPrimary, newPrimary));
  newPerp = Math.max(0, Math.min(maxPerp, newPerp));

  const prevX = pip.x;
  const prevY = pip.y;

  if (isHoriz) {
    pip.x = snapNearZero(newPrimary, Math.round(newPrimary));
    pip.y = snapNearZero(newPerp, Math.round(newPerp));
  } else {
    pip.y = snapNearZero(newPrimary, Math.round(newPrimary));
    pip.x = snapNearZero(newPerp, Math.round(newPerp));
  }

  if (pip.x !== prevX || pip.y !== prevY) {
    ctx.events.push({
      type: "pipMoved",
      tick: ctx.tick,
      x: pip.x,
      y: pip.y,
      dir: moveDir,
    });
  }
}

/** Pass 3: Advance Pip (with smooth corner-assist) and active non-telegraphing Enemies. */
export function moveActors(ctx: TickContext): void {
  if (ctx.pip.alive && ctx.pipMoveDir !== null) {
    movePipWithCornerAssist(ctx, ctx.pipMoveDir);
  }

  const ordered = [...ctx.enemies].sort((a, b) => a.entityId - b.entityId);
  for (const enemy of ordered) {
    if (enemy.state !== "active" || enemy.telegraphKind !== undefined) {
      continue;
    }

    const speed =
      enemyBaseSpeed(enemy.archetype, ctx.rules) * ctx.rules.enemySpeedScale;
    const step = speed / ctx.rules.tickRateHz;
    const delta = DIR_DELTA[enemy.dir];

    if (delta.x !== 0) {
      const target = enemy.x + delta.x * step;
      const nextCenter =
        delta.x > 0
          ? Math.floor(enemy.x + EPS) + 1
          : Math.ceil(enemy.x - EPS) - 1;
      const laneY = Math.round(enemy.y);
      if (
        (delta.x > 0 && target >= nextCenter) ||
        (delta.x < 0 && target <= nextCenter)
      ) {
        enemy.x = isWalkableCell(ctx.walls, ctx.resting, nextCenter, laneY)
          ? nextCenter
          : Math.round(enemy.x);
      } else {
        enemy.x = target;
      }
      enemy.x = snapNearZero(enemy.x, Math.round(enemy.x));
    } else {
      const target = enemy.y + delta.y * step;
      const nextCenter =
        delta.y > 0
          ? Math.floor(enemy.y + EPS) + 1
          : Math.ceil(enemy.y - EPS) - 1;
      const laneX = Math.round(enemy.x);
      if (
        (delta.y > 0 && target >= nextCenter) ||
        (delta.y < 0 && target <= nextCenter)
      ) {
        enemy.y = isWalkableCell(ctx.walls, ctx.resting, laneX, nextCenter)
          ? nextCenter
          : Math.round(enemy.y);
      } else {
        enemy.y = target;
      }
      enemy.y = snapNearZero(enemy.y, Math.round(enemy.y));
    }
  }
}
