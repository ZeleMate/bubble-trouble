import { coordKey, isWalkableCell, segmentOverlapsCircle } from "../grid.js";
import { findJewelFusion } from "../jewelFusion.js";
import { ARENA_HEIGHT, ARENA_WIDTH, PEARL_LETTERS } from "../rules.js";
import type { GridCoord, PearlLetter } from "../types.js";
import {
  addScore,
  awardEnemyKill,
  clearRestingBubble,
  damageBoss,
  getActiveSlamTiles,
  getOccupiedEnemyCoords,
  getRestingBubble,
  killPip,
  trapActiveEnemies,
  type MutableDrifterState,
  type TickContext,
} from "./context.js";

const PEARL_COMPLETE_POINTS = 5_000;

function resolveJewelFusionAt(ctx: TickContext, start: GridCoord): void {
  const startBubble = getRestingBubble(ctx, start.x, start.y);
  if (startBubble?.kind !== "jewel") {
    return;
  }

  const best = findJewelFusion(
    (x, y) => getRestingBubble(ctx, x, y)?.kind === "jewel",
    start,
  );
  if (best === null) {
    return;
  }

  for (const tile of best.tiles) {
    clearRestingBubble(ctx, tile.x, tile.y);
  }

  addScore(ctx, best.points);
  ctx.events.push({
    type: "jewelFused",
    tick: ctx.tick,
    tiles: best.tiles,
    points: best.points,
    pattern: best.pattern,
  });

  trapActiveEnemies(ctx, "jewel_fusion");

  const remainingEnemies = ctx.enemies.filter(
    (e) => e.state !== "eliminated",
  ).length;
  if (remainingEnemies <= 1) {
    const occupied = getOccupiedEnemyCoords(ctx);
    let spawnCoord: GridCoord | null = null;
    let bestDist = -1;

    for (let y = 0; y < ARENA_HEIGHT; y += 1) {
      for (let x = 0; x < ARENA_WIDTH; x += 1) {
        if (!isWalkableCell(ctx.walls, ctx.resting, x, y, ctx.boss)) {
          continue;
        }
        if (occupied.has(coordKey(x, y))) {
          continue;
        }
        const dist =
          Math.abs(x - Math.round(ctx.pip.x)) +
          Math.abs(y - Math.round(ctx.pip.y));
        if (dist > bestDist) {
          bestDist = dist;
          spawnCoord = { x, y };
        }
      }
    }

    if (spawnCoord !== null) {
      const entityId = ctx.nextEntityId;
      ctx.nextEntityId += 1;
      ctx.enemies.push({
        entityId,
        archetype: "jelly",
        state: "incubating",
        x: spawnCoord.x,
        y: spawnCoord.y,
        dir: "up",
        stateTicks: ctx.rules.incubationTicks,
        cooldownTicks: 0,
        telegraphKind: undefined,
        telegraphTicksRemaining: undefined,
        pushTarget: undefined,
      });
    }
  }
}

function collectDrifter(ctx: TickContext, drifter: MutableDrifterState): void {
  switch (drifter.kind) {
    case "invis": {
      ctx.pip.invisTicks = ctx.rules.invisTicks;
      ctx.events.push({
        type: "drifterCollected",
        tick: ctx.tick,
        entityId: drifter.entityId,
        kind: "invis",
        x: drifter.x,
        y: drifter.y,
        points: 0,
      });
      return;
    }
    case "freeze": {
      trapActiveEnemies(ctx, "freeze");
      ctx.events.push({
        type: "drifterCollected",
        tick: ctx.tick,
        entityId: drifter.entityId,
        kind: "freeze",
        x: drifter.x,
        y: drifter.y,
        points: 0,
      });
      return;
    }
    case "pearl": {
      const nextLetter: PearlLetter = ctx.pearlProgress.includes(drifter.letter)
        ? (PEARL_LETTERS.find((l) => !ctx.pearlProgress.includes(l)) ??
          drifter.letter)
        : drifter.letter;

      if (!ctx.pearlProgress.includes(nextLetter)) {
        ctx.pearlProgress.push(nextLetter);
      }

      const completed = ctx.pearlProgress.length >= PEARL_LETTERS.length;
      if (completed) {
        addScore(ctx, PEARL_COMPLETE_POINTS);
        ctx.lives += 1;
        ctx.events.push({
          type: "extraLife",
          tick: ctx.tick,
          lives: ctx.lives,
          reason: "pearl_completed",
        });
        ctx.pearlProgress = [];
        trapActiveEnemies(ctx, "pearl");
        ctx.events.push({
          type: "drifterCollected",
          tick: ctx.tick,
          entityId: drifter.entityId,
          kind: "pearl",
          x: drifter.x,
          y: drifter.y,
          points: PEARL_COMPLETE_POINTS,
          letter: nextLetter,
          pearlCompleted: true,
        });
        return;
      }

      ctx.events.push({
        type: "drifterCollected",
        tick: ctx.tick,
        entityId: drifter.entityId,
        kind: "pearl",
        x: drifter.x,
        y: drifter.y,
        points: 0,
        letter: nextLetter,
        pearlCompleted: false,
      });
    }
  }
}

/** Pass 5: Resolve sliding Bubble sweeps, Ink Trap sweeps, actor overlaps, Drifters, and Jewel Fusion. */
export function resolveCollisions(ctx: TickContext): void {
  const hitSum = ctx.rules.actorHitRadius + ctx.rules.bubbleHitRadius;
  const orderedEnemies = [...ctx.enemies].sort(
    (a, b) => a.entityId - b.entityId,
  );

  for (const sweep of ctx.bubbleSweeps) {
    for (const enemy of orderedEnemies) {
      if (enemy.state !== "active" && enemy.state !== "trapped") {
        continue;
      }
      if (
        segmentOverlapsCircle(
          sweep.x0,
          sweep.y0,
          sweep.x1,
          sweep.y1,
          enemy.x,
          enemy.y,
          hitSum,
        )
      ) {
        sweep.bubble.slideKills += 1;
        awardEnemyKill(
          ctx,
          enemy,
          sweep.bubble.slideKills,
          sweep.bubble.startMultiplier,
        );
      }
    }

    if (
      ctx.pip.alive &&
      ctx.pip.invulnTicks === 0 &&
      !sweep.launchGraceActive &&
      segmentOverlapsCircle(
        sweep.x0,
        sweep.y0,
        sweep.x1,
        sweep.y1,
        ctx.pip.x,
        ctx.pip.y,
        hitSum,
      )
    ) {
      killPip(ctx, "bubble");
    }
  }

  for (const bubble of ctx.sliding) {
    if (bubble.launchGraceTicks > 0) {
      bubble.launchGraceTicks -= 1;
    }
  }

  const trapHitSum = ctx.rules.actorHitRadius * 2;
  const consumedTrapIds = new Set<number>();
  for (const sweep of ctx.inkTrapSweeps) {
    if (consumedTrapIds.has(sweep.trap.entityId)) {
      continue;
    }

    if (
      ctx.pip.alive &&
      ctx.pip.invulnTicks === 0 &&
      ctx.pip.invisTicks === 0 &&
      segmentOverlapsCircle(
        sweep.x0,
        sweep.y0,
        sweep.x1,
        sweep.y1,
        ctx.pip.x,
        ctx.pip.y,
        trapHitSum,
      )
    ) {
      consumedTrapIds.add(sweep.trap.entityId);
      killPip(ctx, "ink_trap");
      continue;
    }

    if (sweep.hasBounced) {
      for (const enemy of orderedEnemies) {
        if (enemy.state !== "active") {
          continue;
        }
        if (
          segmentOverlapsCircle(
            sweep.x0,
            sweep.y0,
            sweep.x1,
            sweep.y1,
            enemy.x,
            enemy.y,
            trapHitSum,
          )
        ) {
          consumedTrapIds.add(sweep.trap.entityId);
          enemy.state = "trapped";
          enemy.stateTicks = ctx.rules.trappedTicks;
          enemy.telegraphKind = undefined;
          enemy.telegraphTicksRemaining = undefined;
          enemy.pushTarget = undefined;
          ctx.events.push({
            type: "enemyTrapped",
            tick: ctx.tick,
            entityId: enemy.entityId,
            archetype: enemy.archetype,
            x: enemy.x,
            y: enemy.y,
            source: "ink_trap",
          });
          break;
        }
      }
    }
  }

  if (consumedTrapIds.size > 0) {
    ctx.inkTraps = ctx.inkTraps.filter((t) => !consumedTrapIds.has(t.entityId));
  }

  if (ctx.pip.alive && ctx.pip.invulnTicks === 0 && ctx.pip.invisTicks === 0) {
    const touchDistSq = (ctx.rules.actorHitRadius * 2) ** 2;
    for (const enemy of orderedEnemies) {
      if (enemy.state !== "active") {
        continue;
      }
      const dx = enemy.x - ctx.pip.x;
      const dy = enemy.y - ctx.pip.y;
      if (dx * dx + dy * dy <= touchDistSq) {
        killPip(ctx, "enemy");
        break;
      }
    }
  }

  if (ctx.pip.alive && ctx.drifters.length > 0) {
    const pickupDistSq = hitSum * hitSum;
    const remainingDrifters: MutableDrifterState[] = [];
    for (const drifter of ctx.drifters) {
      const dx = drifter.x - ctx.pip.x;
      const dy = drifter.y - ctx.pip.y;
      if (dx * dx + dy * dy <= pickupDistSq) {
        collectDrifter(ctx, drifter);
      } else {
        remainingDrifters.push(drifter);
      }
    }
    ctx.drifters = remainingDrifters;
  }

  for (const coord of ctx.stoppedJewels) {
    resolveJewelFusionAt(ctx, coord);
  }

  if (
    ctx.boss !== undefined &&
    ctx.boss.hp > 0 &&
    ctx.boss.slamState.status === "striking" &&
    ctx.boss.slamState.ticksRemaining > 0 &&
    ctx.pip.alive &&
    ctx.pip.invulnTicks === 0
  ) {
    const px = Math.round(ctx.pip.x);
    const py = Math.round(ctx.pip.y);
    const slamTiles = getActiveSlamTiles(ctx);
    if (slamTiles.some((t) => t.x === px && t.y === py)) {
      killPip(ctx, "tentacle_slam");
    }
  }

  if (ctx.pendingBossBubbleHits.length > 0 && ctx.boss !== undefined) {
    const orderedHits = [...ctx.pendingBossBubbleHits].sort(
      (a, b) => a.bubble.entityId - b.bubble.entityId,
    );
    for (const hit of orderedHits) {
      if (ctx.boss.hp <= 0) {
        break;
      }
      if (hit.isRicocheted && ctx.boss.shieldTicks === 0) {
        damageBoss(ctx, "ricochet_bubble", hit.hitX, hit.hitY);
      } else {
        ctx.events.push({
          type: "bubblePopped",
          tick: ctx.tick,
          entityId: hit.bubble.entityId,
          kind: hit.bubble.kind,
          x: hit.bubble.x,
          y: hit.bubble.y,
          points: 0,
          reason: "boss_armor",
        });
      }
    }
  }
}
