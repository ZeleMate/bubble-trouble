import { computeBlastTiles, coordKey, isDynamiteKind } from "../grid.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import {
  awardEnemyKill,
  clearRestingBubble,
  killPip,
  type MutableExplosionTile,
  type PendingDetonation,
  type TickContext,
} from "./context.js";

/** Pass 6: Tick lit Dynamite fuses, resolve staggered cascades (sparing Jewels), and apply blast damage. */
export function tickFusesAndExplosions(ctx: TickContext): void {
  const activeExplosions: MutableExplosionTile[] = [];
  for (const tile of ctx.explosions) {
    const nextTicks = tile.ticksRemaining - 1;
    if (nextTicks > 0) {
      activeExplosions.push({
        x: tile.x,
        y: tile.y,
        ticksRemaining: nextTicks,
        isCore: tile.isCore,
      });
    }
  }

  const queue: PendingDetonation[] = [...ctx.immediateDetonations];

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const bubble = ctx.resting[y]?.[x] ?? null;
      if (
        bubble !== null &&
        isDynamiteKind(bubble.kind) &&
        bubble.fuseTicksRemaining !== undefined
      ) {
        bubble.fuseTicksRemaining -= 1;
        if (bubble.fuseTicksRemaining <= 0) {
          clearRestingBubble(ctx, x, y);
          queue.push({
            entityId: bubble.entityId,
            kind: bubble.kind,
            x,
            y,
          });
        }
      }
    }
  }

  const survivingSliding = [];
  for (const bubble of ctx.sliding) {
    if (
      isDynamiteKind(bubble.kind) &&
      bubble.fuseTicksRemaining !== undefined
    ) {
      bubble.fuseTicksRemaining -= 1;
      if (bubble.fuseTicksRemaining <= 0) {
        queue.push({
          entityId: bubble.entityId,
          kind: bubble.kind,
          x: Math.round(bubble.x),
          y: Math.round(bubble.y),
        });
        continue;
      }
    }
    survivingSliding.push(bubble);
  }
  ctx.sliding = survivingSliding;

  const explosionMap = new Map<string, MutableExplosionTile>();
  for (const tile of activeExplosions) {
    explosionMap.set(coordKey(tile.x, tile.y), tile);
  }

  const detonatedIds = new Set<number>();
  while (queue.length > 0) {
    queue.sort((a, b) => a.entityId - b.entityId);
    const batch = queue.splice(0, queue.length);

    for (const det of batch) {
      if (detonatedIds.has(det.entityId)) {
        continue;
      }
      detonatedIds.add(det.entityId);

      const blastTiles = computeBlastTiles(ctx.walls, det.x, det.y, det.kind);
      ctx.events.push({
        type: "dynamiteDetonated",
        tick: ctx.tick,
        entityId: det.entityId,
        kind: det.kind,
        x: det.x,
        y: det.y,
        blastTiles,
      });

      const blastSet = new Set<string>();
      for (const tile of blastTiles) {
        const key = coordKey(tile.x, tile.y);
        blastSet.add(key);

        const existingExplosion = explosionMap.get(key);
        const isCore = tile.x === det.x && tile.y === det.y;
        if (existingExplosion !== undefined) {
          existingExplosion.ticksRemaining = ctx.rules.blastLethalTicks;
          existingExplosion.isCore = existingExplosion.isCore || isCore;
        } else {
          explosionMap.set(key, {
            x: tile.x,
            y: tile.y,
            ticksRemaining: ctx.rules.blastLethalTicks,
            isCore,
          });
        }

        const resting = ctx.resting[tile.y]?.[tile.x] ?? null;
        if (resting !== null) {
          if (resting.kind === "jewel") {
            // Jewels are indestructible and always spared by Dynamite blasts.
          } else if (isDynamiteKind(resting.kind)) {
            if (ctx.rules.dynamiteChainDelayTicks === 0) {
              clearRestingBubble(ctx, tile.x, tile.y);
              queue.push({
                entityId: resting.entityId,
                kind: resting.kind,
                x: tile.x,
                y: tile.y,
              });
            } else if (resting.fuseTicksRemaining === undefined) {
              resting.fuseTicksRemaining = ctx.rules.dynamiteChainDelayTicks;
              ctx.events.push({
                type: "dynamiteFuseLit",
                tick: ctx.tick,
                entityId: resting.entityId,
                kind: resting.kind,
                x: resting.x,
                y: resting.y,
                fuseTicks: ctx.rules.dynamiteChainDelayTicks,
              });
            } else {
              resting.fuseTicksRemaining = Math.min(
                resting.fuseTicksRemaining,
                ctx.rules.dynamiteChainDelayTicks,
              );
            }
          } else {
            clearRestingBubble(ctx, tile.x, tile.y);
            ctx.events.push({
              type: "bubblePopped",
              tick: ctx.tick,
              entityId: resting.entityId,
              kind: resting.kind,
              x: resting.x,
              y: resting.y,
              points: 0,
              reason: "blast",
            });
          }
        }
      }

      const nextSliding = [];
      for (const s of ctx.sliding) {
        const sKey = coordKey(Math.round(s.x), Math.round(s.y));
        if (!blastSet.has(sKey) || s.kind === "jewel") {
          nextSliding.push(s);
          continue;
        }
        if (isDynamiteKind(s.kind)) {
          if (ctx.rules.dynamiteChainDelayTicks === 0) {
            queue.push({
              entityId: s.entityId,
              kind: s.kind,
              x: Math.round(s.x),
              y: Math.round(s.y),
            });
          } else {
            s.fuseTicksRemaining = Math.min(
              s.fuseTicksRemaining ?? ctx.rules.dynamiteChainDelayTicks,
              ctx.rules.dynamiteChainDelayTicks,
            );
            nextSliding.push(s);
          }
          continue;
        }
        ctx.events.push({
          type: "bubblePopped",
          tick: ctx.tick,
          entityId: s.entityId,
          kind: s.kind,
          x: Math.round(s.x),
          y: Math.round(s.y),
          points: 0,
          reason: "blast",
        });
      }
      ctx.sliding = nextSliding;
    }
  }

  ctx.explosions = [...explosionMap.values()];

  if (explosionMap.size > 0) {
    const orderedEnemies = [...ctx.enemies].sort(
      (a, b) => a.entityId - b.entityId,
    );
    for (const enemy of orderedEnemies) {
      if (enemy.state !== "active" && enemy.state !== "trapped") {
        continue;
      }
      const key = coordKey(Math.round(enemy.x), Math.round(enemy.y));
      if (explosionMap.has(key)) {
        awardEnemyKill(ctx, enemy, 1);
      }
    }

    if (ctx.pip.alive && ctx.pip.invulnTicks === 0) {
      const pipKey = coordKey(Math.round(ctx.pip.x), Math.round(ctx.pip.y));
      if (explosionMap.has(pipKey)) {
        killPip(ctx, "blast");
      }
    }
  }
}
