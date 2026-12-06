import {
  DIR_DELTA,
  EPS,
  OPPOSITE_DIR,
  enemyBaseSpeed,
  isWalkableCell,
  snapNearZero,
} from "../grid.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import type { CardinalDir } from "../types.js";
import type { MutableEnemyState, TickContext } from "./context.js";

function areSameAxis(a: CardinalDir, b: CardinalDir): boolean {
  return (a === "left" || a === "right") === (b === "left" || b === "right");
}

function movePipWithCornerAssist(ctx: TickContext, moveDir: CardinalDir): void {
  const { pip, walls, resting, rules, boss } = ctx;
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
      isWalkableCell(walls, resting, curX, curY, boss) &&
      (isWalkableCell(walls, resting, nx, ny, boss) ||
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
      if (!isWalkableCell(walls, resting, nx, ny, boss)) {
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
        if (isWalkableCell(walls, resting, nx, ny, boss)) {
          newPrimary = primary + dAxis * step * 0.5;
        }
      }
    }
  } else {
    const lane = Math.round(perp);
    const curCenter = Math.round(primary);
    const nx = isHoriz ? curCenter + delta.x : lane;
    const ny = isHoriz ? lane : curCenter + delta.y;
    if (!isWalkableCell(walls, resting, nx, ny, boss)) {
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

function applyPipCurrentDrift(ctx: TickContext, currentDir: CardinalDir): void {
  const { pip, walls, resting, rules, boss } = ctx;
  const step = rules.currentDriftSpeed / rules.tickRateHz;
  if (step <= 0) {
    return;
  }

  const delta = DIR_DELTA[currentDir];
  const isHoriz = delta.x !== 0;
  const dAxis = isHoriz ? delta.x : delta.y;
  const primary = isHoriz ? pip.x : pip.y;
  const perp = isHoriz ? pip.y : pip.x;
  const cellWalkable = (p: number, q: number): boolean =>
    isWalkableCell(walls, resting, isHoriz ? p : q, isHoriz ? q : p, boss);

  const curTile = Math.round(primary);
  const nextTile =
    dAxis > 0 ? Math.floor(primary + EPS) + 1 : Math.ceil(primary - EPS) - 1;
  const laneA = Math.floor(perp);
  const laneB = Math.ceil(perp);

  let newPrimary = primary;
  let newPerp = perp;

  if (laneA === laneB || Math.abs(perp - Math.round(perp)) <= EPS) {
    const lane = Math.round(perp);
    newPerp = lane;
    const targetPrimary = primary + dAxis * step;
    if (cellWalkable(nextTile, lane)) {
      newPrimary = targetPrimary;
    } else if (
      (dAxis > 0 && primary <= curTile + EPS) ||
      (dAxis < 0 && primary >= curTile - EPS)
    ) {
      newPrimary =
        dAxis > 0
          ? Math.min(targetPrimary, curTile)
          : Math.max(targetPrimary, curTile);
    }
  } else if (
    cellWalkable(curTile, laneA) &&
    cellWalkable(curTile, laneB) &&
    cellWalkable(nextTile, laneA) &&
    cellWalkable(nextTile, laneB)
  ) {
    newPrimary = primary + dAxis * step;
  } else if (
    ctx.pipMoveDir === null ||
    areSameAxis(ctx.pipMoveDir, currentDir)
  ) {
    const orderedLanes =
      Math.abs(laneA - perp) <= Math.abs(laneB - perp)
        ? [laneA, laneB]
        : [laneB, laneA];
    const chosenLane = orderedLanes.find(
      (lane) =>
        Math.abs(lane - perp) <= rules.cornerSnapWindow + EPS &&
        cellWalkable(curTile, lane) &&
        cellWalkable(nextTile, lane),
    );
    if (chosenLane !== undefined) {
      const offset = chosenLane - perp;
      const assist = Math.min(Math.abs(offset), step);
      newPerp = perp + Math.sign(offset) * assist;
      if (Math.abs(chosenLane - newPerp) <= EPS) {
        newPerp = chosenLane;
        newPrimary = primary + dAxis * (step - assist);
      } else if (cellWalkable(nextTile, Math.round(perp))) {
        newPrimary = primary + dAxis * step * 0.5;
      }
    }
  }

  const maxPrimary = isHoriz ? ARENA_WIDTH - 1 : ARENA_HEIGHT - 1;
  const maxPerp = isHoriz ? ARENA_HEIGHT - 1 : ARENA_WIDTH - 1;
  newPrimary = Math.max(0, Math.min(maxPrimary, newPrimary));
  newPerp = Math.max(0, Math.min(maxPerp, newPerp));

  if (isHoriz) {
    pip.x = snapNearZero(newPrimary, Math.round(newPrimary));
    pip.y = snapNearZero(newPerp, Math.round(newPerp));
  } else {
    pip.y = snapNearZero(newPrimary, Math.round(newPrimary));
    pip.x = snapNearZero(newPerp, Math.round(newPerp));
  }
}

function stepEnemyLinearAxis(
  ctx: TickContext,
  enemy: MutableEnemyState,
  moveDir: CardinalDir,
  step: number,
): void {
  const delta = DIR_DELTA[moveDir];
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
      enemy.x = isWalkableCell(
        ctx.walls,
        ctx.resting,
        nextCenter,
        laneY,
        ctx.boss,
      )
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
      enemy.y = isWalkableCell(
        ctx.walls,
        ctx.resting,
        laneX,
        nextCenter,
        ctx.boss,
      )
        ? nextCenter
        : Math.round(enemy.y);
    } else {
      enemy.y = target;
    }
    enemy.y = snapNearZero(enemy.y, Math.round(enemy.y));
  }
}

function moveEnemyWithCurrents(
  ctx: TickContext,
  enemy: MutableEnemyState,
  baseStep: number,
): void {
  const { walls, resting, rules, boss, currentGrid } = ctx;
  const currentDir =
    currentGrid?.[Math.round(enemy.y)]?.[Math.round(enemy.x)] ?? null;
  const driftStep = rules.currentDriftSpeed / rules.tickRateHz;

  const delta = DIR_DELTA[enemy.dir];
  const isHoriz = delta.x !== 0;
  let primary = isHoriz ? enemy.x : enemy.y;
  let perp = isHoriz ? enemy.y : enemy.x;

  const cellWalkable = (p: number, q: number): boolean =>
    isWalkableCell(walls, resting, isHoriz ? p : q, isHoriz ? q : p, boss);

  const perpOffCenter = Math.abs(perp - Math.round(perp)) > EPS;
  const hasPerpCurrent =
    currentDir !== null && !areSameAxis(currentDir, enemy.dir) && driftStep > 0;

  if (perpOffCenter && !hasPerpCurrent) {
    const laneCandidates = [
      Math.round(perp),
      Math.floor(perp),
      Math.ceil(perp),
    ];
    const pCenter = Math.round(primary);
    const targetLane = laneCandidates.find((l) => cellWalkable(pCenter, l));
    if (targetLane !== undefined) {
      const diff = targetLane - perp;
      const glide = Math.min(Math.abs(diff), baseStep);
      perp =
        Math.abs(diff) <= glide + EPS
          ? targetLane
          : perp + Math.sign(diff) * glide;
    }
    const clampedPrimary =
      Math.abs(primary - pCenter) <= EPS ? pCenter : primary;
    if (isHoriz) {
      enemy.x = snapNearZero(clampedPrimary, Math.round(clampedPrimary));
      enemy.y = snapNearZero(perp, Math.round(perp));
    } else {
      enemy.y = snapNearZero(clampedPrimary, Math.round(clampedPrimary));
      enemy.x = snapNearZero(perp, Math.round(perp));
    }
    return;
  }

  let effectiveStep = baseStep;
  if (currentDir === enemy.dir) {
    effectiveStep = baseStep + driftStep;
  } else if (currentDir === OPPOSITE_DIR[enemy.dir]) {
    effectiveStep = baseStep - driftStep;
  }

  const moveDir = effectiveStep >= 0 ? enemy.dir : OPPOSITE_DIR[enemy.dir];
  const moveDist = Math.abs(effectiveStep);
  const moveSign = isHoriz ? DIR_DELTA[moveDir].x : DIR_DELTA[moveDir].y;

  if (moveDist > 0) {
    const prevCenter =
      moveSign > 0 ? Math.floor(primary + EPS) : Math.ceil(primary - EPS);
    const nextCenter = prevCenter + moveSign;
    const laneA = Math.floor(perp);
    const laneB = Math.ceil(perp);
    const canAdvance =
      laneA === laneB
        ? cellWalkable(nextCenter, laneA)
        : cellWalkable(nextCenter, laneA) && cellWalkable(nextCenter, laneB);

    if (!canAdvance) {
      if (moveSign > 0) {
        primary =
          primary <= prevCenter + EPS
            ? prevCenter
            : Math.max(prevCenter, primary - moveDist);
      } else {
        primary =
          primary >= prevCenter - EPS
            ? prevCenter
            : Math.min(prevCenter, primary + moveDist);
      }
    } else {
      const target = primary + moveSign * moveDist;
      if (
        (moveSign > 0 && target >= nextCenter) ||
        (moveSign < 0 && target <= nextCenter)
      ) {
        primary = nextCenter;
      } else {
        primary = target;
      }
    }
  }

  if (hasPerpCurrent) {
    const pDelta = DIR_DELTA[currentDir];
    const pAxis = isHoriz ? pDelta.y : pDelta.x;
    const nextPerpLane =
      pAxis > 0 ? Math.floor(perp + EPS) + 1 : Math.ceil(perp - EPS) - 1;
    const pMin = Math.floor(primary + EPS);
    const pMax = Math.ceil(primary - EPS);
    let perpOpen = true;
    for (let pTile = pMin; pTile <= pMax; pTile += 1) {
      if (!cellWalkable(pTile, nextPerpLane)) {
        perpOpen = false;
        break;
      }
    }
    if (perpOpen) {
      const targetPerp = perp + pAxis * driftStep;
      if (
        (pAxis > 0 && targetPerp >= nextPerpLane) ||
        (pAxis < 0 && targetPerp <= nextPerpLane)
      ) {
        perp = nextPerpLane;
      } else {
        perp = targetPerp;
      }
    }
  }

  if (isHoriz) {
    enemy.x = snapNearZero(primary, Math.round(primary));
    enemy.y = snapNearZero(perp, Math.round(perp));
  } else {
    enemy.y = snapNearZero(primary, Math.round(primary));
    enemy.x = snapNearZero(perp, Math.round(perp));
  }
}

/** Pass 3: Advance Pip (with smooth corner-assist), active Enemies, and Showcase Current swimmer drift. */
export function moveActors(ctx: TickContext): void {
  if (ctx.pip.alive && ctx.pipMoveDir !== null) {
    movePipWithCornerAssist(ctx, ctx.pipMoveDir);
  }

  if (ctx.pip.alive && ctx.currentGrid !== undefined) {
    const currentDir =
      ctx.currentGrid[Math.round(ctx.pip.y)]?.[Math.round(ctx.pip.x)] ?? null;
    if (currentDir !== null) {
      applyPipCurrentDrift(ctx, currentDir);
    }
  }

  const ordered = [...ctx.enemies].sort((a, b) => a.entityId - b.entityId);
  for (const enemy of ordered) {
    if (enemy.state !== "active" || enemy.telegraphKind !== undefined) {
      continue;
    }

    const speed =
      enemyBaseSpeed(enemy.archetype, ctx.rules) * ctx.rules.enemySpeedScale;
    const step = speed / ctx.rules.tickRateHz;

    if (ctx.currentGrid !== undefined) {
      moveEnemyWithCurrents(ctx, enemy, step);
      continue;
    }

    stepEnemyLinearAxis(ctx, enemy, enemy.dir, step);
  }
}
