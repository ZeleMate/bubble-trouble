import { CARDINAL_DIRS, DIR_DELTA, EPS, OPPOSITE_DIR } from "../grid.js";
import { nextFloat, pickOne } from "../prng.js";
import type { CardinalDir, EnemyArchetype, GridCoord } from "../types.js";
import { pushBubble, restingBubbleAt } from "./bubbles.js";
import {
  cellOf,
  draw,
  emit,
  isOpen,
  openDirectionsFrom,
  takeEntityId,
  type TickContext,
} from "./context.js";
import { clearTelegraph, enemiesInOrder, findSafeCell } from "./enemies.js";
import type { WorkingEnemy } from "./workingArena.js";

const SPIT_RANGE_TILES = 8;
const SPIT_TELEGRAPH_TICKS = 24;
const SPIT_COOLDOWN_TICKS = 240;

interface Temper {
  /** How likely it is to go for Pip at a crossing. An Urchin never does. */
  readonly chase: number;
  /** How it pushes Bubbles, or null if it cannot. */
  readonly push: {
    readonly telegraphTicks: number;
    readonly cooldownTicks: number;
  } | null;
}

const TEMPERS: Readonly<Record<EnemyArchetype, Temper>> = {
  urchin: { chase: 0, push: null },
  crab: { chase: 0.5, push: { telegraphTicks: 18, cooldownTicks: 60 } },
  squid: { chase: 0.4, push: { telegraphTicks: 18, cooldownTicks: 60 } },
  jelly: { chase: 0.65, push: { telegraphTicks: 10, cooldownTicks: 45 } },
};
/** How likely an Urchin is to swim straight on. */
const URCHIN_STRAIGHT_CHANCE = 0.6;

function step({ x, y }: GridCoord, dir: CardinalDir): GridCoord {
  return { x: x + DIR_DELTA[dir].x, y: y + DIR_DELTA[dir].y };
}

function distanceBetween(a: GridCoord, b: GridCoord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** The cell that Enemies see Pip in, or null if they do not. */
function visiblePipCell({ pip }: TickContext): GridCoord | null {
  return pip.alive && pip.invisTicks <= 0 ? cellOf(pip) : null;
}

/** The direction in which an Ink Squid has a clear shot at Pip. */
function findSpitDir(ctx: TickContext, from: GridCoord): CardinalDir | null {
  const pip = visiblePipCell(ctx);
  if (pip === null || (from.x !== pip.x && from.y !== pip.y)) {
    return null;
  }
  const distance = distanceBetween(from, pip);
  if (distance === 0 || distance > SPIT_RANGE_TILES) {
    return null;
  }
  const dir =
    CARDINAL_DIRS.find(
      (candidate) => distanceBetween(step(from, candidate), pip) < distance,
    ) ?? "up";
  let cell = step(from, dir);
  while (cell.x !== pip.x || cell.y !== pip.y) {
    if (!isOpen(ctx, cell.x, cell.y)) {
      return null;
    }
    cell = step(cell, dir);
  }
  return dir;
}

/** A direction in which a Bubble next to the Enemy would slide. */
function findPushDir(
  ctx: TickContext,
  enemy: WorkingEnemy,
  from: GridCoord,
): CardinalDir | null {
  const dirs = [enemy.dir, ...CARDINAL_DIRS.filter((dir) => dir !== enemy.dir)];
  return (
    dirs.find((dir) => {
      const target = step(from, dir);
      const behind = step(target, dir);
      return (
        restingBubbleAt(ctx, target.x, target.y) !== null &&
        isOpen(ctx, behind.x, behind.y)
      );
    }) ?? null
  );
}

/** The direction that brings an Enemy closer to Pip. A tie is decided by lot. */
function findChaseDir(
  ctx: TickContext,
  candidates: readonly CardinalDir[],
  from: GridCoord,
): CardinalDir | null {
  const pip = visiblePipCell(ctx);
  if (pip === null) {
    return null;
  }
  const distance = distanceBetween(from, pip);
  const closer = candidates.filter(
    (dir) => distanceBetween(step(from, dir), pip) < distance,
  );
  return closer.length <= 1
    ? (closer[0] ?? null)
    : draw(ctx, pickOne(ctx.rngState, closer));
}

/** Where to go from a cell center. Turning back is the last choice, except for a Jelly. */
function chooseDirection(
  ctx: TickContext,
  enemy: WorkingEnemy,
  from: GridCoord,
): CardinalDir {
  const open = openDirectionsFrom(ctx, from);
  if (open.length === 0) {
    return enemy.dir;
  }
  const onward = open.filter((dir) => dir !== OPPOSITE_DIR[enemy.dir]);
  const candidates = onward.length > 0 ? onward : open;
  const roll = draw(ctx, nextFloat(ctx.rngState));

  if (enemy.archetype === "urchin") {
    if (candidates.includes(enemy.dir) && roll < URCHIN_STRAIGHT_CHANCE) {
      return enemy.dir;
    }
    const turns = candidates.filter((dir) => dir !== enemy.dir);
    return draw(
      ctx,
      pickOne(ctx.rngState, turns.length > 0 ? turns : candidates),
    );
  }
  if (roll < TEMPERS[enemy.archetype].chase) {
    const chaseDir = findChaseDir(ctx, candidates, from);
    if (chaseDir !== null) {
      return chaseDir;
    }
  }
  return draw(
    ctx,
    pickOne(ctx.rngState, enemy.archetype === "jelly" ? open : candidates),
  );
}

function hatch(ctx: TickContext, enemy: WorkingEnemy): void {
  enemy.state = "active";
  const cell = cellOf(enemy);
  if (!isOpen(ctx, cell.x, cell.y)) {
    const { x, y } = findSafeCell(ctx, cell);
    enemy.x = x;
    enemy.y = y;
  }
}

function breakFree(ctx: TickContext, enemy: WorkingEnemy): void {
  const { entityId, archetype, x, y } = enemy;
  enemy.state = "active";
  clearTelegraph(enemy);
  emit(ctx, { type: "enemyFreed", entityId, archetype, x, y });
}

function spit(ctx: TickContext, enemy: WorkingEnemy): void {
  const { x, y } = cellOf(enemy);
  const { dir, entityId: ownerId } = enemy;
  const entityId = takeEntityId(ctx);
  ctx.inkTraps.push({ entityId, x, y, dir, hasBounced: false, ownerId });
  enemy.cooldownTicks = SPIT_COOLDOWN_TICKS;
  emit(ctx, { type: "inkTrapFired", entityId, ownerId, x, y, dir });
}

/** Carry out the attack that was telegraphed, if it is still possible. */
function attack(ctx: TickContext, enemy: WorkingEnemy): void {
  const { telegraphKind, pushTarget, dir } = enemy;
  clearTelegraph(enemy);
  if (telegraphKind === "spit") {
    spit(ctx, enemy);
  } else if (pushTarget !== undefined) {
    const bubble = restingBubbleAt(ctx, pushTarget.x, pushTarget.y);
    const behind = step(pushTarget, dir);
    if (bubble !== null && isOpen(ctx, behind.x, behind.y)) {
      pushBubble(ctx, bubble, dir, 0);
    }
    enemy.cooldownTicks = TEMPERS[enemy.archetype].push?.cooldownTicks ?? 0;
  }
}

/** Start to spit or to push if there is a chance. False if there is none. */
function prepareAttack(
  ctx: TickContext,
  enemy: WorkingEnemy,
  cell: GridCoord,
): boolean {
  const { push } = TEMPERS[enemy.archetype];
  if (enemy.cooldownTicks > 0 || push === null) {
    return false;
  }
  const spitDir = enemy.archetype === "squid" ? findSpitDir(ctx, cell) : null;
  if (spitDir !== null) {
    enemy.dir = spitDir;
    enemy.telegraphKind = "spit";
    enemy.telegraphTicksRemaining = SPIT_TELEGRAPH_TICKS;
    return true;
  }
  const pushDir = findPushDir(ctx, enemy, cell);
  if (pushDir !== null) {
    enemy.dir = pushDir;
    enemy.telegraphKind = "push";
    enemy.telegraphTicksRemaining = push.telegraphTicks;
    enemy.pushTarget = step(cell, pushDir);
    return true;
  }
  return false;
}

function tickActive(ctx: TickContext, enemy: WorkingEnemy): void {
  if (enemy.cooldownTicks > 0) {
    enemy.cooldownTicks -= 1;
  }
  if (enemy.telegraphTicksRemaining !== undefined) {
    enemy.telegraphTicksRemaining -= 1;
    if (enemy.telegraphTicksRemaining <= 0) {
      attack(ctx, enemy);
    }
    return;
  }

  const cell = cellOf(enemy);
  if (Math.abs(enemy.x - cell.x) <= EPS && Math.abs(enemy.y - cell.y) <= EPS) {
    enemy.x = cell.x;
    enemy.y = cell.y;
    if (!prepareAttack(ctx, enemy, cell)) {
      enemy.dir = chooseDirection(ctx, enemy, cell);
    }
  }
}

/** Pass 2: Advance Enemy lifecycle timers, telegraphs, Ink Squid shots, and tile-center AI choices. */
export function tickEnemyAI(ctx: TickContext): void {
  for (const enemy of enemiesInOrder(ctx)) {
    if (enemy.state === "active") {
      tickActive(ctx, enemy);
    } else if (enemy.state !== "eliminated") {
      enemy.stateTicks -= 1;
      if (enemy.stateTicks <= 0) {
        enemy.stateTicks = 0;
        if (enemy.state === "incubating") {
          hatch(ctx, enemy);
        } else {
          breakFree(ctx, enemy);
        }
      }
    }
  }
}
