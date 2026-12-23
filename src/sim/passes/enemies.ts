import {
  clampBonusMultiplier,
  coordKey,
  enemyBasePoints,
  findSafeRespawnBfs,
} from "../grid.js";
import type {
  BonusMultiplier,
  CardinalDir,
  EnemyArchetype,
  GridCoord,
  SimEvent,
} from "../types.js";
import { emit, takeEntityId, type TickContext } from "./context.js";
import { addScore } from "./scoring.js";
import type { WorkingEnemy } from "./workingArena.js";

type TrapSource = Extract<SimEvent, { type: "enemyTrapped" }>["source"];

/** Enemies in the order that decides every tie. */
export function enemiesInOrder(ctx: TickContext): WorkingEnemy[] {
  return [...ctx.enemies].sort((a, b) => a.entityId - b.entityId);
}

export function spawnEnemy(
  ctx: TickContext,
  spawn: {
    readonly archetype: EnemyArchetype;
    readonly at: GridCoord;
    readonly dir: CardinalDir;
    /** Hatch from a Bubble after this many Ticks, or null to start active. */
    readonly incubationTicks: number | null;
  },
): void {
  ctx.enemies.push({
    entityId: takeEntityId(ctx),
    archetype: spawn.archetype,
    state: spawn.incubationTicks === null ? "active" : "incubating",
    x: spawn.at.x,
    y: spawn.at.y,
    dir: spawn.dir,
    stateTicks: spawn.incubationTicks ?? 0,
    cooldownTicks: 0,
    telegraphKind: undefined,
    telegraphTicksRemaining: undefined,
    pushTarget: undefined,
  });
}

/** Call off the attack that an Enemy was preparing. */
export function clearTelegraph(enemy: WorkingEnemy): void {
  enemy.telegraphKind = undefined;
  enemy.telegraphTicksRemaining = undefined;
  enemy.pushTarget = undefined;
}

export function eliminateEnemy(enemy: WorkingEnemy): void {
  enemy.state = "eliminated";
  clearTelegraph(enemy);
}

export function trapEnemy(
  ctx: TickContext,
  enemy: WorkingEnemy,
  source: TrapSource,
): void {
  const { entityId, archetype, x, y } = enemy;
  enemy.state = "trapped";
  enemy.stateTicks = ctx.rules.trappedTicks;
  clearTelegraph(enemy);
  emit(ctx, { type: "enemyTrapped", entityId, archetype, x, y, source });
}

export function trapActiveEnemies(ctx: TickContext, source: TrapSource): void {
  for (const enemy of enemiesInOrder(ctx)) {
    if (enemy.state === "active") {
      trapEnemy(ctx, enemy, source);
    }
  }
}

/** From the third Enemy in one slide on, every kill raises the bonus multiplier. */
function multiplierAfterKill(
  current: BonusMultiplier,
  atLaunch: BonusMultiplier,
  comboCount: number,
): BonusMultiplier {
  if (comboCount <= 2) {
    return current;
  }
  if (comboCount >= 5) {
    return 5;
  }
  const steps = comboCount - 2;
  return clampBonusMultiplier(Math.max(current, atLaunch + steps, steps + 1));
}

/** How a Bubble got to the Enemy that it crushes. */
interface BubbleHit {
  /** The Enemies that it has crushed in this slide, with this one. */
  readonly comboCount: number;
  readonly multiplierAtLaunch: BonusMultiplier;
  /** Its rebounds before the hit. */
  readonly bounces: number;
}

/**
 * Crush an Enemy for points. Every rebound of a Bank Shot adds the base points once more.
 * The multiplier leaves that part alone, so that one lucky shot is never worth a life.
 */
export function crushEnemy(
  ctx: TickContext,
  enemy: WorkingEnemy,
  { comboCount, multiplierAtLaunch, bounces }: BubbleHit = {
    comboCount: 1,
    multiplierAtLaunch: ctx.bonusMultiplier,
    bounces: 0,
  },
): void {
  eliminateEnemy(enemy);
  const multiplier = multiplierAfterKill(
    ctx.bonusMultiplier,
    multiplierAtLaunch,
    comboCount,
  );
  ctx.bonusMultiplier = multiplier;
  const { entityId, archetype, x, y } = enemy;
  const points =
    enemyBasePoints(archetype) *
    ((comboCount === 2 ? 2 : 1) * multiplier + bounces);
  addScore(ctx, points);
  emit(ctx, {
    type: "enemyCrushed",
    entityId,
    archetype,
    x,
    y,
    points,
    comboCount,
    bounces,
    multiplier,
  });
}

function occupiedCells(ctx: TickContext): Set<string> {
  return new Set(
    ctx.enemies
      .filter((enemy) => enemy.state !== "eliminated")
      .map((enemy) => coordKey(Math.round(enemy.x), Math.round(enemy.y))),
  );
}

export function isEnemyFreeCell(
  ctx: TickContext,
): (cell: GridCoord) => boolean {
  const occupied = occupiedCells(ctx);
  return ({ x, y }) => !occupied.has(coordKey(x, y));
}

/** The open cell closest to `start`, without an Enemy in it if there is one. */
export function findSafeCell(ctx: TickContext, start: GridCoord): GridCoord {
  return findSafeRespawnBfs(
    ctx.walls,
    ctx.resting,
    start,
    occupiedCells(ctx),
    ctx.boss,
  );
}
