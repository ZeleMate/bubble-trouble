import {
  BOSS_SLAM_STRIKE_TICKS,
  CARDINAL_DIRS,
  computeBossIdleTicks,
  parseCurrentGrid,
} from "../grid.js";
import { pickOne } from "../prng.js";
import type {
  BossConfig,
  BossPhaseConfig,
  BossSlamLaneId,
  BubbleKind,
  EnemySpawn,
  GridCoord,
} from "../types.js";
import { placeResting } from "./bubbles.js";
import {
  draw,
  emit,
  isInCell,
  isOpen,
  openDirectionsFrom,
  takeEntityId,
  type TickContext,
} from "./context.js";
import { eliminateEnemy, findSafeCell, spawnEnemy } from "./enemies.js";
import { canPipDie, killPip } from "./pip.js";
import { addScore } from "./scoring.js";
import type { WorkingBoss } from "./workingArena.js";

const HIT_POINTS = 1_000;
const DEFEAT_POINTS = 5_000;
/** Used when a Level has a Kraken but no config for its phase. */
const FALLBACK_IDLE_TICKS = 120;
const FALLBACK_SHIELD_TICKS = 60;
/** Wait before trying again when every ammo spawner is blocked. */
const BLOCKED_SPAWNER_RETRY_TICKS = 15;

const SLAM_LANES: readonly BossSlamLaneId[] = ["N", "E", "S", "W"];
const PERPENDICULAR_LANE_PAIRS: readonly (readonly BossSlamLaneId[])[] = [
  ["N", "E"],
  ["N", "W"],
  ["S", "E"],
  ["S", "W"],
];

function phaseConfigOf(
  config: BossConfig | undefined,
  phase: WorkingBoss["phase"],
): BossPhaseConfig | undefined {
  return config?.phases[phase - 1];
}

/** Rest until the next slam of the current phase. */
function restBeforeSlam(ctx: TickContext, boss: WorkingBoss): void {
  const config = ctx.bossConfig;
  const phaseConfig = phaseConfigOf(config, boss.phase);
  boss.slamState = {
    status: "idle",
    activeLanes: [],
    ticksRemaining:
      config === undefined || phaseConfig === undefined
        ? FALLBACK_IDLE_TICKS
        : computeBossIdleTicks(config, phaseConfig),
  };
}

function defeat(ctx: TickContext, boss: WorkingBoss): void {
  boss.shieldTicks = 0;
  boss.slamState = { status: "idle", activeLanes: [], ticksRemaining: 0 };
  for (const enemy of ctx.enemies) {
    eliminateEnemy(enemy);
  }
  addScore(ctx, DEFEAT_POINTS);
  emit(ctx, { type: "bossDefeated", score: ctx.score });
}

function spawnMinion(ctx: TickContext, spawn: EnemySpawn): void {
  const delay = spawn.spawnDelayTicks ?? 0;
  const isBlocked = delay === 0 && !isOpen(ctx, spawn.x, spawn.y);
  const at = isBlocked ? findSafeCell(ctx, spawn) : spawn;
  const openDirs = openDirectionsFrom(ctx, at);
  spawnEnemy(ctx, {
    archetype: spawn.archetype,
    at,
    dir: draw(
      ctx,
      pickOne(ctx.rngState, openDirs.length > 0 ? openDirs : CARDINAL_DIRS),
    ),
    incubationTicks: delay > 0 ? delay : null,
  });
}

/** Every phase brings a shield, other Currents and a new wave of Enemies. */
function enterPhase(
  ctx: TickContext,
  boss: WorkingBoss,
  phase: WorkingBoss["phase"],
): void {
  boss.phase = phase;
  boss.shieldTicks = ctx.bossConfig?.shieldTicks ?? FALLBACK_SHIELD_TICKS;
  restBeforeSlam(ctx, boss);
  emit(ctx, { type: "bossPhaseChanged", phase });

  const phaseConfig = phaseConfigOf(ctx.bossConfig, phase);
  if (phaseConfig !== undefined) {
    ctx.currentGrid = parseCurrentGrid(phaseConfig.currentGrid);
    emit(ctx, { type: "currentsShifted", phase });
    for (const spawn of phaseConfig.minionWave) {
      spawnMinion(ctx, spawn);
    }
  }
}

/** Hit the Abyssal Kraken once. Its shield absorbs the hit. */
export function damageKraken(
  ctx: TickContext,
  source: "ricochet_bubble" | "dynamite_blast",
  { x, y }: GridCoord,
): void {
  const { boss } = ctx;
  if (boss === undefined || boss.hp <= 0 || boss.shieldTicks > 0) {
    return;
  }
  boss.hp -= 1;
  addScore(ctx, HIT_POINTS);
  emit(ctx, { type: "bossDamaged", hpRemaining: boss.hp, source, x, y });
  ctx.explosions = [];
  ctx.inkTraps = [];

  if (boss.hp <= 0) {
    defeat(ctx, boss);
  } else {
    enterPhase(ctx, boss, boss.hp === 1 ? 3 : 2);
  }
}

/** The tiles of the lanes that the Kraken is slamming or about to slam. */
function slamTiles({ boss, bossConfig }: TickContext): GridCoord[] {
  return boss === undefined || bossConfig === undefined
    ? []
    : boss.slamState.activeLanes.flatMap((lane) => bossConfig.slamLanes[lane]);
}

/** Kill Pip if it is in a lane that a tentacle is striking right now. */
export function strikePip(ctx: TickContext): void {
  const { boss, pip } = ctx;
  if (
    boss !== undefined &&
    boss.hp > 0 &&
    boss.slamState.status === "striking" &&
    canPipDie(ctx) &&
    slamTiles(ctx).some(({ x, y }) => isInCell(pip, x, y))
  ) {
    killPip(ctx, "tentacle_slam");
  }
}

function selectSlamLanes(
  ctx: TickContext,
  boss: WorkingBoss,
): readonly BossSlamLaneId[] {
  const pattern = phaseConfigOf(ctx.bossConfig, boss.phase)?.slamPattern;
  if (pattern === undefined || pattern === "single_cardinal") {
    return [draw(ctx, pickOne(ctx.rngState, SLAM_LANES))];
  }
  if (pattern === "double_perpendicular") {
    return draw(ctx, pickOne(ctx.rngState, PERPENDICULAR_LANE_PAIRS));
  }

  // Three lanes at once. Only the one on the far side from Pip stays safe.
  const dx = ctx.pip.x - (boss.anchorX + (boss.width - 1) / 2);
  const dy = ctx.pip.y - (boss.anchorY + (boss.height - 1) / 2);
  const isVertical = Math.abs(dy) >= Math.abs(dx);
  const safeLane = isVertical ? (dy >= 0 ? "N" : "S") : dx >= 0 ? "W" : "E";
  return SLAM_LANES.filter((lane) => lane !== safeLane);
}

/** Tentacle Slam: rest, warn, strike, and rest again. A shield holds the rest up. */
export function tickSlams(ctx: TickContext): void {
  const { boss, bossConfig } = ctx;
  if (boss === undefined || boss.hp <= 0 || bossConfig === undefined) {
    return;
  }
  const slam = boss.slamState;
  if (slam.status === "idle" && boss.shieldTicks > 0) {
    return;
  }
  slam.ticksRemaining -= 1;
  if (slam.ticksRemaining > 0) {
    return;
  }

  switch (slam.status) {
    case "idle": {
      const lanes = selectSlamLanes(ctx, boss);
      const ticksRemaining = bossConfig.slamTelegraphTicks;
      boss.slamState = {
        status: "telegraphing",
        activeLanes: [...lanes],
        ticksRemaining,
      };
      emit(ctx, {
        type: "bossTelegraph",
        lanes: [...lanes],
        ticksRemaining,
      });
      break;
    }
    case "telegraphing":
      slam.status = "striking";
      slam.ticksRemaining = BOSS_SLAM_STRIKE_TICKS;
      emit(ctx, {
        type: "bossSlam",
        lanes: [...slam.activeLanes],
        tiles: slamTiles(ctx),
      });
      strikePip(ctx);
      break;
    case "striking":
      restBeforeSlam(ctx, boss);
      break;
  }
}

/** Whether Pip can hurt the Kraken with this Bubble. */
function isUsableAmmo({ kind }: { readonly kind: BubbleKind }): boolean {
  return kind !== "clear" && kind !== "jewel";
}

function countUsableAmmo(ctx: TickContext): number {
  let count = ctx.sliding.filter(isUsableAmmo).length;
  for (const row of ctx.resting) {
    for (const bubble of row) {
      if (bubble !== null && isUsableAmmo(bubble)) {
        count += 1;
      }
    }
  }
  return count;
}

function isSpawnerFree(ctx: TickContext, { x, y }: GridCoord): boolean {
  return (
    isOpen(ctx, x, y) &&
    !(ctx.pip.alive && isInCell(ctx.pip, x, y)) &&
    !ctx.enemies.some(
      (enemy) => enemy.state !== "eliminated" && isInCell(enemy, x, y),
    ) &&
    !ctx.sliding.some((bubble) => isInCell(bubble, x, y))
  );
}

/** Refill from the next free spawner, going around in a fixed order. */
function spawnAmmo(
  ctx: TickContext,
  boss: WorkingBoss,
  { ammoSpawners, refillIntervalTicks }: BossConfig,
  { ammoPool }: BossPhaseConfig,
): void {
  const poolIndex = boss.nextAmmoPoolIndex % ammoPool.length;
  const kind = ammoPool[poolIndex];
  for (let offset = 0; offset < ammoSpawners.length; offset += 1) {
    const index = (boss.nextAmmoSpawnerIndex + offset) % ammoSpawners.length;
    const spawner = ammoSpawners[index];
    if (
      kind !== undefined &&
      spawner !== undefined &&
      isSpawnerFree(ctx, spawner)
    ) {
      const { x, y } = spawner;
      const entityId = takeEntityId(ctx);
      placeResting(ctx, { entityId, kind, x, y });
      boss.nextAmmoSpawnerIndex = (index + 1) % ammoSpawners.length;
      boss.nextAmmoPoolIndex = (poolIndex + 1) % ammoPool.length;
      boss.ammoSpawnTimerTicks = refillIntervalTicks;
      emit(ctx, { type: "ammoRespawned", entityId, kind, x, y });
      return;
    }
  }
  boss.ammoSpawnTimerTicks = BLOCKED_SPAWNER_RETRY_TICKS;
}

/** Let the shield run down, and refill Bubbles that can hurt the Kraken when they run low. */
export function tickShieldAndAmmo(ctx: TickContext): void {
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

  const ammo = countUsableAmmo(ctx);
  if (ammo >= bossConfig.minActiveAmmo) {
    boss.ammoSpawnTimerTicks = bossConfig.refillIntervalTicks;
    return;
  }
  if (ammo === 0) {
    boss.ammoSpawnTimerTicks = Math.min(
      boss.ammoSpawnTimerTicks,
      bossConfig.emergencyRefillTicks,
    );
  }
  boss.ammoSpawnTimerTicks -= 1;
  const phaseConfig = phaseConfigOf(bossConfig, boss.phase);
  if (
    boss.ammoSpawnTimerTicks <= 0 &&
    bossConfig.ammoSpawners.length > 0 &&
    phaseConfig !== undefined
  ) {
    spawnAmmo(ctx, boss, bossConfig, phaseConfig);
  }
}
