import { isWalkableCell } from "../grid.js";
import { nextWeightedIndex, pickOne } from "../prng.js";
import { ARENA_HEIGHT, ARENA_WIDTH, PEARL_LETTERS } from "../rules.js";
import type { BubbleKind, DrifterKind, PearlLetter } from "../types.js";
import type { MutableDrifterState, TickContext } from "./context.js";

const DRIFTER_WEIGHTS: readonly number[] = [45, 30, 25];
const DRIFTER_KINDS: readonly DrifterKind[] = ["pearl", "freeze", "invis"];

function isUsableBossAmmo(kind: BubbleKind): boolean {
  return kind !== "clear" && kind !== "jewel";
}

function countUsableBossAmmo(ctx: TickContext): number {
  let count = 0;
  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const bubble = ctx.resting[y]?.[x] ?? null;
      if (bubble !== null && isUsableBossAmmo(bubble.kind)) {
        count += 1;
      }
    }
  }
  for (const bubble of ctx.sliding) {
    if (isUsableBossAmmo(bubble.kind)) {
      count += 1;
    }
  }
  return count;
}

function isSpawnerCellFree(ctx: TickContext, sx: number, sy: number): boolean {
  if (!isWalkableCell(ctx.walls, ctx.resting, sx, sy, ctx.boss)) {
    return false;
  }
  if (
    ctx.pip.alive &&
    Math.round(ctx.pip.x) === sx &&
    Math.round(ctx.pip.y) === sy
  ) {
    return false;
  }
  for (const enemy of ctx.enemies) {
    if (
      enemy.state !== "eliminated" &&
      Math.round(enemy.x) === sx &&
      Math.round(enemy.y) === sy
    ) {
      return false;
    }
  }
  for (const bubble of ctx.sliding) {
    if (Math.round(bubble.x) === sx && Math.round(bubble.y) === sy) {
      return false;
    }
  }
  return true;
}

function tickBossShieldAndAmmoSpawners(ctx: TickContext): void {
  const { boss, bossConfig } = ctx;
  if (boss === undefined) {
    return;
  }

  if (boss.shieldTicks > 0) {
    boss.shieldTicks -= 1;
  }

  if (boss.hp <= 0 || bossConfig === undefined) {
    return;
  }

  const usableAmmo = countUsableBossAmmo(ctx);
  if (usableAmmo >= bossConfig.minActiveAmmo) {
    boss.ammoSpawnTimerTicks = bossConfig.refillIntervalTicks;
    return;
  }

  if (usableAmmo === 0) {
    boss.ammoSpawnTimerTicks = Math.min(
      boss.ammoSpawnTimerTicks,
      bossConfig.emergencyRefillTicks,
    );
  }

  boss.ammoSpawnTimerTicks -= 1;
  if (boss.ammoSpawnTimerTicks > 0) {
    return;
  }

  const spawners = bossConfig.ammoSpawners;
  const phaseCfg = bossConfig.phases[boss.phase - 1];
  if (spawners.length === 0 || phaseCfg === undefined) {
    return;
  }

  let spawned = false;
  for (let offset = 0; offset < spawners.length; offset += 1) {
    const idx = (boss.nextAmmoSpawnerIndex + offset) % spawners.length;
    const coord = spawners[idx];
    if (coord === undefined || !isSpawnerCellFree(ctx, coord.x, coord.y)) {
      continue;
    }

    const poolIdx = boss.nextAmmoPoolIndex % phaseCfg.ammoPool.length;
    const ammoKind = phaseCfg.ammoPool[poolIdx];
    if (ammoKind === undefined) {
      break;
    }

    const entityId = ctx.nextEntityId;
    ctx.nextEntityId += 1;
    const row = ctx.resting[coord.y];
    if (row !== undefined) {
      row[coord.x] = {
        entityId,
        kind: ammoKind,
        x: coord.x,
        y: coord.y,
        fuseTicksRemaining: undefined,
      };
    }

    boss.nextAmmoSpawnerIndex = (idx + 1) % spawners.length;
    boss.nextAmmoPoolIndex = (poolIdx + 1) % phaseCfg.ammoPool.length;
    boss.ammoSpawnTimerTicks = bossConfig.refillIntervalTicks;
    ctx.events.push({
      type: "ammoRespawned",
      tick: ctx.tick,
      entityId,
      kind: ammoKind,
      x: coord.x,
      y: coord.y,
    });
    spawned = true;
    break;
  }

  if (!spawned) {
    boss.ammoSpawnTimerTicks = 15;
  }
}

/** Pass 7: Advance active Drifters, spawn new Drifters on cadence, and tick Pip timers. */
export function tickDriftersAndTimers(ctx: TickContext): void {
  if (ctx.pip.invulnTicks > 0) {
    ctx.pip.invulnTicks -= 1;
  }
  if (ctx.pip.invisTicks > 0) {
    ctx.pip.invisTicks -= 1;
  }

  const riseStep = ctx.rules.drifterSpeed / ctx.rules.tickRateHz;
  const remainingDrifters: MutableDrifterState[] = [];
  for (const drifter of ctx.drifters) {
    drifter.y -= riseStep;
    if (drifter.y >= -0.5) {
      remainingDrifters.push(drifter);
    }
  }
  ctx.drifters = remainingDrifters;

  ctx.drifterSpawnTimerTicks -= 1;
  if (ctx.drifterSpawnTimerTicks <= 0) {
    ctx.drifterSpawnTimerTicks = ctx.rules.drifterSpawnTicks;

    if (ctx.drifters.length < ctx.rules.maxActiveDrifters) {
      const kindPick = nextWeightedIndex(ctx.rngState, DRIFTER_WEIGHTS);
      ctx.rngState = kindPick.nextState;
      const kind = DRIFTER_KINDS[kindPick.value] ?? "pearl";

      const bottomRow = ARENA_HEIGHT - 1;
      const openCols: number[] = [];
      for (let x = 0; x < ARENA_WIDTH; x += 1) {
        if (ctx.walls[bottomRow]?.[x] !== true) {
          openCols.push(x);
        }
      }

      if (openCols.length > 0) {
        const colPick = pickOne(ctx.rngState, openCols);
        ctx.rngState = colPick.nextState;
        const spawnX = colPick.value;
        const spawnY = bottomRow;
        const entityId = ctx.nextEntityId;
        ctx.nextEntityId += 1;

        if (kind === "pearl") {
          const letter: PearlLetter =
            PEARL_LETTERS.find((l) => !ctx.pearlProgress.includes(l)) ?? "P";
          ctx.drifters.push({
            entityId,
            kind: "pearl",
            letter,
            x: spawnX,
            y: spawnY,
            spawnTick: ctx.tick,
          });
          ctx.events.push({
            type: "drifterSpawned",
            tick: ctx.tick,
            entityId,
            kind,
            x: spawnX,
            y: spawnY,
            letter,
          });
        } else {
          ctx.drifters.push({
            entityId,
            kind,
            x: spawnX,
            y: spawnY,
            spawnTick: ctx.tick,
          });
          ctx.events.push({
            type: "drifterSpawned",
            tick: ctx.tick,
            entityId,
            kind,
            x: spawnX,
            y: spawnY,
          });
        }
      }
    }
  }

  tickBossShieldAndAmmoSpawners(ctx);
}
