import {
  BOSS_SLAM_STRIKE_TICKS,
  computeBlastTiles,
  computeBossIdleTicks,
  coordKey,
  isDynamiteKind,
} from "../grid.js";
import { pickOne } from "../prng.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import type { BossSlamLaneId } from "../types.js";
import {
  awardEnemyKill,
  clearRestingBubble,
  damageBoss,
  getActiveSlamTiles,
  killPip,
  type MutableBossState,
  type MutableExplosionTile,
  type PendingDetonation,
  type TickContext,
} from "./context.js";

const CARDINAL_SLAMS: readonly BossSlamLaneId[] = ["N", "E", "S", "W"];
const PERPENDICULAR_SLAM_PAIRS: readonly (readonly [
  BossSlamLaneId,
  BossSlamLaneId,
])[] = [
  ["N", "E"],
  ["N", "W"],
  ["S", "E"],
  ["S", "W"],
];

function selectBossSlamLanes(
  ctx: TickContext,
  boss: MutableBossState,
): BossSlamLaneId[] {
  const phaseCfg = ctx.bossConfig?.phases[boss.phase - 1];
  const pattern = phaseCfg?.slamPattern ?? "single_cardinal";

  if (pattern === "single_cardinal") {
    const picked = pickOne(ctx.rngState, CARDINAL_SLAMS);
    ctx.rngState = picked.nextState;
    return [picked.value];
  }

  if (pattern === "double_perpendicular") {
    const picked = pickOne(ctx.rngState, PERPENDICULAR_SLAM_PAIRS);
    ctx.rngState = picked.nextState;
    return [...picked.value];
  }

  const centerX = boss.anchorX + (boss.width - 1) / 2;
  const centerY = boss.anchorY + (boss.height - 1) / 2;
  const dx = ctx.pip.x - centerX;
  const dy = ctx.pip.y - centerY;
  const oppositeLane: BossSlamLaneId =
    Math.abs(dy) >= Math.abs(dx) ? (dy >= 0 ? "N" : "S") : dx >= 0 ? "W" : "E";

  return CARDINAL_SLAMS.filter((lane) => lane !== oppositeLane);
}

function tickBossSlams(ctx: TickContext): void {
  const { boss, bossConfig } = ctx;
  if (boss === undefined || boss.hp <= 0 || bossConfig === undefined) {
    return;
  }

  const slam = boss.slamState;
  if (slam.status === "idle") {
    if (boss.shieldTicks > 0) {
      return;
    }
    slam.ticksRemaining -= 1;
    if (slam.ticksRemaining <= 0) {
      const lanes = selectBossSlamLanes(ctx, boss);
      slam.status = "telegraphing";
      slam.activeLanes = lanes;
      slam.ticksRemaining = bossConfig.slamTelegraphTicks;
      ctx.events.push({
        type: "bossTelegraph",
        tick: ctx.tick,
        lanes: [...lanes],
        ticksRemaining: slam.ticksRemaining,
      });
    }
    return;
  }

  if (slam.status === "telegraphing") {
    slam.ticksRemaining -= 1;
    if (slam.ticksRemaining <= 0) {
      slam.status = "striking";
      slam.ticksRemaining = BOSS_SLAM_STRIKE_TICKS;
      const tiles = getActiveSlamTiles(ctx);
      ctx.events.push({
        type: "bossSlam",
        tick: ctx.tick,
        lanes: [...slam.activeLanes],
        tiles,
      });
      if (ctx.pip.alive && ctx.pip.invulnTicks === 0) {
        const px = Math.round(ctx.pip.x);
        const py = Math.round(ctx.pip.y);
        if (tiles.some((t) => t.x === px && t.y === py)) {
          killPip(ctx, "tentacle_slam");
        }
      }
    }
    return;
  }

  slam.ticksRemaining -= 1;
  if (slam.ticksRemaining <= 0) {
    const phaseCfg = bossConfig.phases[boss.phase - 1];
    slam.status = "idle";
    slam.activeLanes = [];
    slam.ticksRemaining =
      phaseCfg !== undefined ? computeBossIdleTicks(bossConfig, phaseCfg) : 120;
  }
}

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

    if (
      ctx.boss !== undefined &&
      ctx.boss.hp > 0 &&
      ctx.boss.shieldTicks === 0
    ) {
      let damaged = false;
      for (
        let y = ctx.boss.anchorY;
        y < ctx.boss.anchorY + ctx.boss.height && !damaged;
        y += 1
      ) {
        for (
          let x = ctx.boss.anchorX;
          x < ctx.boss.anchorX + ctx.boss.width;
          x += 1
        ) {
          if (explosionMap.has(coordKey(x, y))) {
            damageBoss(ctx, "dynamite_blast", x, y);
            damaged = true;
            break;
          }
        }
      }
    }
  }

  tickBossSlams(ctx);
}
