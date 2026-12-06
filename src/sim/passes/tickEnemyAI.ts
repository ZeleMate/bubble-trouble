import {
  CARDINAL_DIRS,
  DIR_DELTA,
  EPS,
  OPPOSITE_DIR,
  findSafeRespawnBfs,
  inBounds,
  isDynamiteKind,
  isWalkableCell,
} from "../grid.js";
import { nextFloat, pickOne } from "../prng.js";
import type { CardinalDir } from "../types.js";
import {
  getOccupiedEnemyCoords,
  getRestingBubble,
  tryPushBubble,
  type MutableEnemyState,
  type TickContext,
} from "./context.js";

const SQUID_LOS_MAX_TILES = 8;
const CRAB_PUSH_TELEGRAPH_TICKS = 18;
const SQUID_PUSH_TELEGRAPH_TICKS = 18;
const SQUID_SPIT_TELEGRAPH_TICKS = 24;
const SQUID_SPIT_COOLDOWN_TICKS = 240;
const CRAB_SQUID_PUSH_COOLDOWN_TICKS = 60;
const JELLY_PUSH_TELEGRAPH_TICKS = 10;
const JELLY_PUSH_COOLDOWN_TICKS = 45;

function findSquidSpitDir(
  ctx: TickContext,
  ex: number,
  ey: number,
): CardinalDir | null {
  if (!ctx.pip.alive || ctx.pip.invisTicks > 0) {
    return null;
  }

  const px = Math.round(ctx.pip.x);
  const py = Math.round(ctx.pip.y);
  if (ex !== px && ey !== py) {
    return null;
  }

  const dist = Math.abs(px - ex) + Math.abs(py - ey);
  if (dist === 0 || dist > SQUID_LOS_MAX_TILES) {
    return null;
  }

  const dx = Math.sign(px - ex);
  const dy = Math.sign(py - ey);
  let dir: CardinalDir = "up";
  if (dx > 0) {
    dir = "right";
  } else if (dx < 0) {
    dir = "left";
  } else if (dy > 0) {
    dir = "down";
  }

  let cx = ex + dx;
  let cy = ey + dy;
  while (cx !== px || cy !== py) {
    if (!isWalkableCell(ctx.walls, ctx.resting, cx, cy, ctx.boss)) {
      return null;
    }
    cx += dx;
    cy += dy;
  }

  return dir;
}

function findPushCandidateDir(
  ctx: TickContext,
  enemy: MutableEnemyState,
  ex: number,
  ey: number,
): CardinalDir | null {
  const dirsToCheck: CardinalDir[] = [
    enemy.dir,
    ...CARDINAL_DIRS.filter((d) => d !== enemy.dir),
  ];

  for (const dir of dirsToCheck) {
    const delta = DIR_DELTA[dir];
    const bx = ex + delta.x;
    const by = ey + delta.y;
    const bubble = getRestingBubble(ctx, bx, by);
    if (bubble === null) {
      continue;
    }
    const behindX = bx + delta.x;
    const behindY = by + delta.y;
    if (isWalkableCell(ctx.walls, ctx.resting, behindX, behindY, ctx.boss)) {
      return dir;
    }
    // Crab strictly avoids blocked Dynamite; only open-backed pushes are eligible.
    if (enemy.archetype === "crab" && isDynamiteKind(bubble.kind)) {
      continue;
    }
  }

  return null;
}

function chooseGreedyDir(
  ctx: TickContext,
  candidates: readonly CardinalDir[],
  ex: number,
  ey: number,
): CardinalDir | null {
  if (!ctx.pip.alive || ctx.pip.invisTicks > 0 || candidates.length === 0) {
    return null;
  }

  const px = Math.round(ctx.pip.x);
  const py = Math.round(ctx.pip.y);
  const currentDist = Math.abs(px - ex) + Math.abs(py - ey);

  let bestDist = currentDist;
  const bestDirs: CardinalDir[] = [];
  for (const dir of candidates) {
    const delta = DIR_DELTA[dir];
    const nx = ex + delta.x;
    const ny = ey + delta.y;
    const dist = Math.abs(px - nx) + Math.abs(py - ny);
    if (dist < bestDist) {
      bestDist = dist;
      bestDirs.length = 0;
      bestDirs.push(dir);
    } else if (dist === bestDist && dist < currentDist) {
      bestDirs.push(dir);
    }
  }

  if (bestDirs.length <= 1) {
    return bestDirs[0] ?? null;
  }
  const picked = pickOne(ctx.rngState, bestDirs);
  ctx.rngState = picked.nextState;
  return picked.value;
}

function chooseEnemyDirection(
  ctx: TickContext,
  enemy: MutableEnemyState,
  ex: number,
  ey: number,
): CardinalDir {
  const openDirs: CardinalDir[] = [];
  for (const dir of CARDINAL_DIRS) {
    const delta = DIR_DELTA[dir];
    if (
      isWalkableCell(
        ctx.walls,
        ctx.resting,
        ex + delta.x,
        ey + delta.y,
        ctx.boss,
      )
    ) {
      openDirs.push(dir);
    }
  }

  if (openDirs.length === 0) {
    return enemy.dir;
  }

  const reverseDir = OPPOSITE_DIR[enemy.dir];
  const nonReverse = openDirs.filter((d) => d !== reverseDir);
  const candidates = nonReverse.length > 0 ? nonReverse : openDirs;

  const roll = nextFloat(ctx.rngState);
  ctx.rngState = roll.nextState;

  if (enemy.archetype === "urchin") {
    if (candidates.includes(enemy.dir) && roll.value < 0.6) {
      return enemy.dir;
    }
    const turnChoices = candidates.filter((d) => d !== enemy.dir);
    const pool = turnChoices.length > 0 ? turnChoices : candidates;
    const picked = pickOne(ctx.rngState, pool);
    ctx.rngState = picked.nextState;
    return picked.value;
  }

  const greedyThreshold =
    enemy.archetype === "crab" ? 0.5 : enemy.archetype === "squid" ? 0.4 : 0.65;

  if (roll.value < greedyThreshold) {
    const greedy = chooseGreedyDir(ctx, candidates, ex, ey);
    if (greedy !== null) {
      return greedy;
    }
  }

  const pool = enemy.archetype === "jelly" ? openDirs : candidates;
  const picked = pickOne(ctx.rngState, pool);
  ctx.rngState = picked.nextState;
  return picked.value;
}

/** Pass 2: Advance Enemy lifecycle timers, telegraphs, Ink Squid shots, and tile-center AI choices. */
export function tickEnemyAI(ctx: TickContext): void {
  const ordered = [...ctx.enemies].sort((a, b) => a.entityId - b.entityId);

  for (const enemy of ordered) {
    if (enemy.state === "eliminated") {
      continue;
    }

    if (enemy.state === "incubating") {
      enemy.stateTicks -= 1;
      if (enemy.stateTicks <= 0) {
        enemy.state = "active";
        enemy.stateTicks = 0;
        const ex = Math.round(enemy.x);
        const ey = Math.round(enemy.y);
        if (!isWalkableCell(ctx.walls, ctx.resting, ex, ey, ctx.boss)) {
          const safe = findSafeRespawnBfs(
            ctx.walls,
            ctx.resting,
            { x: ex, y: ey },
            getOccupiedEnemyCoords(ctx),
            ctx.boss,
          );
          enemy.x = safe.x;
          enemy.y = safe.y;
        }
      }
      continue;
    }

    if (enemy.state === "trapped") {
      enemy.stateTicks -= 1;
      if (enemy.stateTicks <= 0) {
        enemy.state = "active";
        enemy.stateTicks = 0;
        enemy.telegraphKind = undefined;
        enemy.telegraphTicksRemaining = undefined;
        enemy.pushTarget = undefined;
        ctx.events.push({
          type: "enemyFreed",
          tick: ctx.tick,
          entityId: enemy.entityId,
          archetype: enemy.archetype,
          x: enemy.x,
          y: enemy.y,
        });
      }
      continue;
    }

    if (enemy.cooldownTicks > 0) {
      enemy.cooldownTicks -= 1;
    }

    if (
      enemy.telegraphKind !== undefined &&
      enemy.telegraphTicksRemaining !== undefined
    ) {
      enemy.telegraphTicksRemaining -= 1;
      if (enemy.telegraphTicksRemaining > 0) {
        continue;
      }

      const kind = enemy.telegraphKind;
      const pushTarget = enemy.pushTarget;
      enemy.telegraphKind = undefined;
      enemy.telegraphTicksRemaining = undefined;
      enemy.pushTarget = undefined;

      if (kind === "push" && pushTarget !== undefined) {
        const bubble = getRestingBubble(ctx, pushTarget.x, pushTarget.y);
        const delta = DIR_DELTA[enemy.dir];
        const behindX = pushTarget.x + delta.x;
        const behindY = pushTarget.y + delta.y;
        if (
          bubble !== null &&
          isWalkableCell(ctx.walls, ctx.resting, behindX, behindY, ctx.boss)
        ) {
          tryPushBubble(ctx, bubble, enemy.dir, false);
        }
        enemy.cooldownTicks =
          enemy.archetype === "jelly"
            ? JELLY_PUSH_COOLDOWN_TICKS
            : CRAB_SQUID_PUSH_COOLDOWN_TICKS;
      } else if (kind === "spit") {
        const cx = Math.round(enemy.x);
        const cy = Math.round(enemy.y);
        if (inBounds(cx, cy)) {
          const trapId = ctx.nextEntityId;
          ctx.nextEntityId += 1;
          ctx.inkTraps.push({
            entityId: trapId,
            x: cx,
            y: cy,
            dir: enemy.dir,
            hasBounced: false,
            ownerId: enemy.entityId,
          });
          enemy.cooldownTicks = SQUID_SPIT_COOLDOWN_TICKS;
          ctx.events.push({
            type: "inkTrapFired",
            tick: ctx.tick,
            entityId: trapId,
            ownerId: enemy.entityId,
            x: cx,
            y: cy,
            dir: enemy.dir,
          });
        }
      }
      continue;
    }

    const rx = Math.round(enemy.x);
    const ry = Math.round(enemy.y);
    const atCenter =
      Math.abs(enemy.x - rx) <= EPS && Math.abs(enemy.y - ry) <= EPS;
    if (!atCenter) {
      continue;
    }

    enemy.x = rx;
    enemy.y = ry;

    if (enemy.cooldownTicks === 0 && enemy.archetype !== "urchin") {
      if (enemy.archetype === "squid") {
        const spitDir = findSquidSpitDir(ctx, rx, ry);
        if (spitDir !== null) {
          enemy.dir = spitDir;
          enemy.telegraphKind = "spit";
          enemy.telegraphTicksRemaining = SQUID_SPIT_TELEGRAPH_TICKS;
          continue;
        }
      }

      const pushDir = findPushCandidateDir(ctx, enemy, rx, ry);
      if (pushDir !== null) {
        const delta = DIR_DELTA[pushDir];
        enemy.dir = pushDir;
        enemy.telegraphKind = "push";
        enemy.telegraphTicksRemaining =
          enemy.archetype === "jelly"
            ? JELLY_PUSH_TELEGRAPH_TICKS
            : enemy.archetype === "squid"
              ? SQUID_PUSH_TELEGRAPH_TICKS
              : CRAB_PUSH_TELEGRAPH_TICKS;
        enemy.pushTarget = { x: rx + delta.x, y: ry + delta.y };
        continue;
      }
    }

    enemy.dir = chooseEnemyDirection(ctx, enemy, rx, ry);
  }
}
