import { segmentOverlapsCircle } from "../grid.js";
import { findJewelFusion } from "../jewelFusion.js";
import { ARENA_HEIGHT, ARENA_WIDTH, PEARL_LETTERS } from "../rules.js";
import type { DrifterState, GridCoord } from "../types.js";
import { removeResting, reportPop, restingBubbleAt } from "./bubbles.js";
import {
  cellOf,
  emit,
  isOpen,
  type Sweep,
  type TickContext,
} from "./context.js";
import {
  crushEnemy,
  enemiesInOrder,
  isEnemyFreeCell,
  spawnEnemy,
  trapActiveEnemies,
  trapEnemy,
} from "./enemies.js";
import { damageKraken, strikePip } from "./kraken.js";
import { canPipBeCaught, canPipDie, killPip } from "./pip.js";
import { addScore, gainLife } from "./scoring.js";
import type { WorkingEnemy } from "./workingArena.js";

const PEARL_COMPLETE_POINTS = 5_000;

function sweepHits(
  { x0, y0, x1, y1 }: Sweep,
  actor: GridCoord,
  reach: number,
): boolean {
  return segmentOverlapsCircle(x0, y0, x1, y1, actor.x, actor.y, reach);
}

function isTouching(a: GridCoord, b: GridCoord, reach: number): boolean {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= reach ** 2;
}

function hitWithBubbles(
  ctx: TickContext,
  enemies: readonly WorkingEnemy[],
  reach: number,
): void {
  for (const sweep of ctx.bubbleSweeps) {
    const { bubble, launchGraceActive, bounces } = sweep;
    for (const enemy of enemies) {
      if (
        (enemy.state === "active" || enemy.state === "trapped") &&
        sweepHits(sweep, enemy, reach)
      ) {
        bubble.slideKills += 1;
        crushEnemy(ctx, enemy, {
          comboCount: bubble.slideKills,
          multiplierAtLaunch: bubble.startMultiplier,
          bounces,
        });
      }
    }
    if (
      canPipDie(ctx) &&
      !launchGraceActive &&
      sweepHits(sweep, ctx.pip, reach)
    ) {
      killPip(ctx, "bubble");
    }
  }
  for (const bubble of ctx.sliding) {
    bubble.launchGraceTicks = Math.max(0, bubble.launchGraceTicks - 1);
  }
}

/** An Ink Trap kills Pip. Once it has bounced off something, it traps Enemies too. */
function hitWithInkTraps(
  ctx: TickContext,
  enemies: readonly WorkingEnemy[],
  reach: number,
): void {
  const usedUpIds = new Set<number>();
  for (const sweep of ctx.inkTrapSweeps) {
    const { entityId } = sweep.trap;
    if (usedUpIds.has(entityId)) {
      continue;
    }
    if (canPipBeCaught(ctx) && sweepHits(sweep, ctx.pip, reach)) {
      usedUpIds.add(entityId);
      killPip(ctx, "ink_trap");
      continue;
    }
    const caught = sweep.hasBounced
      ? enemies.find(
          (enemy) => enemy.state === "active" && sweepHits(sweep, enemy, reach),
        )
      : undefined;
    if (caught !== undefined) {
      usedUpIds.add(entityId);
      trapEnemy(ctx, caught, "ink_trap");
    }
  }
  if (usedUpIds.size > 0) {
    ctx.inkTraps = ctx.inkTraps.filter((trap) => !usedUpIds.has(trap.entityId));
  }
}

/** Add a letter to P-E-A-R-L. A letter that Pip already has counts as the next missing one. */
function collectPearl(
  ctx: TickContext,
  drifter: Extract<DrifterState, { kind: "pearl" }>,
): void {
  const { entityId, kind, x, y } = drifter;
  const missing = PEARL_LETTERS.filter(
    (letter) => !ctx.pearlProgress.includes(letter),
  );
  const letter = missing.includes(drifter.letter)
    ? drifter.letter
    : (missing[0] ?? drifter.letter);
  const pearlCompleted = missing.length <= 1;
  if (pearlCompleted) {
    addScore(ctx, PEARL_COMPLETE_POINTS);
    gainLife(ctx, "pearl_completed");
    ctx.pearlProgress = [];
    trapActiveEnemies(ctx, "pearl");
  } else {
    ctx.pearlProgress = [...ctx.pearlProgress, letter];
  }
  emit(ctx, {
    type: "drifterCollected",
    entityId,
    kind,
    x,
    y,
    points: pearlCompleted ? PEARL_COMPLETE_POINTS : 0,
    letter,
    pearlCompleted,
  });
}

function collectDrifter(ctx: TickContext, drifter: DrifterState): void {
  if (drifter.kind === "pearl") {
    collectPearl(ctx, drifter);
    return;
  }
  const { entityId, kind, x, y } = drifter;
  if (kind === "invis") {
    ctx.pip.invisTicks = ctx.rules.invisTicks;
  } else {
    trapActiveEnemies(ctx, "freeze");
  }
  emit(ctx, { type: "drifterCollected", entityId, kind, x, y, points: 0 });
}

function collectDrifters(ctx: TickContext, reach: number): void {
  if (!ctx.pip.alive) {
    return;
  }
  ctx.drifters = ctx.drifters.filter((drifter) => {
    const isCollected = isTouching(drifter, ctx.pip, reach);
    if (isCollected) {
      collectDrifter(ctx, drifter);
    }
    return !isCollected;
  });
}

/** The open cell without an Enemy that is furthest from Pip. */
function findFarthestCell(ctx: TickContext): GridCoord | null {
  const pip = cellOf(ctx.pip);
  const isFree = isEnemyFreeCell(ctx);
  let farthest: GridCoord | null = null;
  let farthestDistance = -1;
  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const distance = Math.abs(x - pip.x) + Math.abs(y - pip.y);
      if (
        distance > farthestDistance &&
        isOpen(ctx, x, y) &&
        isFree({ x, y })
      ) {
        farthest = { x, y };
        farthestDistance = distance;
      }
    }
  }
  return farthest;
}

/** Fuse the Jewels around one that just stopped, if they line up. */
function fuseJewels(ctx: TickContext, start: GridCoord): void {
  const isJewel = (x: number, y: number): boolean =>
    restingBubbleAt(ctx, x, y)?.kind === "jewel";
  const fusion = isJewel(start.x, start.y)
    ? findJewelFusion(isJewel, start)
    : null;
  if (fusion === null) {
    return;
  }
  const { tiles, points, pattern } = fusion;
  for (const { x, y } of tiles) {
    removeResting(ctx, x, y);
  }
  addScore(ctx, points);
  emit(ctx, { type: "jewelFused", tiles, points, pattern });
  trapActiveEnemies(ctx, "jewel_fusion");

  // A fusion must not make the rest of the Level too easy.
  const enemiesLeft = ctx.enemies.filter((e) => e.state !== "eliminated");
  const at = enemiesLeft.length <= 1 ? findFarthestCell(ctx) : null;
  if (at !== null) {
    spawnEnemy(ctx, {
      archetype: "jelly",
      at,
      dir: "up",
      incubationTicks: ctx.rules.incubationTicks,
    });
  }
}

/** The Kraken's armor stops every Bubble that did not bounce or turn on its way. */
function hitKrakenWithBubbles(ctx: TickContext): void {
  for (const { bubble, tile, isRicocheted } of ctx.bossBubbleHits) {
    const { boss } = ctx;
    if (boss === undefined || boss.hp <= 0) {
      return;
    }
    if (isRicocheted && boss.shieldTicks === 0) {
      damageKraken(ctx, "ricochet_bubble", tile);
    } else {
      reportPop(ctx, bubble, 0, "boss_armor");
    }
  }
}

/** Pass 5: Resolve sliding Bubble sweeps, Ink Trap sweeps, actor overlaps, Drifters, and Jewel Fusion. */
export function resolveCollisions(ctx: TickContext): void {
  const { actorHitRadius, bubbleHitRadius } = ctx.rules;
  const bubbleReach = actorHitRadius + bubbleHitRadius;
  const actorReach = actorHitRadius * 2;
  const enemies = enemiesInOrder(ctx);

  hitWithBubbles(ctx, enemies, bubbleReach);
  hitWithInkTraps(ctx, enemies, actorReach);
  if (
    canPipBeCaught(ctx) &&
    enemies.some(
      (enemy) =>
        enemy.state === "active" && isTouching(enemy, ctx.pip, actorReach),
    )
  ) {
    killPip(ctx, "enemy");
  }
  collectDrifters(ctx, bubbleReach);
  for (const jewel of ctx.stoppedJewels) {
    fuseJewels(ctx, jewel);
  }
  strikePip(ctx);
  hitKrakenWithBubbles(ctx);
}
