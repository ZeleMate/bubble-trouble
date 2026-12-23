import type { BossState, GridCoord, RunState } from "../../../sim/index.js";
import { interiorCellToLogicalPixels } from "../layoutPlanner.js";
import type { SpriteId } from "../spriteManifest.js";
import type { PlannedBossDraw, PlannedSpriteDraw } from "./plannedDraws.js";
import {
  loopFrame,
  plainSprite,
  playOnceFrame,
  type SceneContext,
} from "./sceneContext.js";

/** The Abyssal Kraken writhes faster as it gets angrier. */
const KRAKEN_CYCLE_TICKS = { 1: 112, 2: 88, 3: 64 } as const;
const KRAKEN_SPRITES = {
  1: "kraken_phase1",
  2: "kraken_phase2",
  3: "kraken_phase3",
} as const satisfies Record<number, SpriteId>;
const KRAKEN_SHIELD_CYCLE_TICKS = 40;
/** Low enough to see the Kraken through its crystal barrier. */
const SHIELD_ALPHA = 0.55;
const TENTACLE_TELEGRAPH_CYCLE_TICKS = 32;
/** How long the slam animation lasts. */
const TENTACLE_SLAM_TICKS = 12;

/** Sprite of the Abyssal Kraken in one of its three phases. */
export function krakenSpriteId(phase: 1 | 2 | 3): SpriteId {
  return KRAKEN_SPRITES[phase];
}

/** The slam a living Kraken is preparing or doing, and the tiles it hits. */
export function tentacleSlam(state: Readonly<RunState>): {
  readonly slam: BossState["slamState"] | null;
  readonly tiles: readonly GridCoord[];
} {
  const { boss } = state.arena;
  const level = state.levels[state.levelIndex];
  const lanes = level?.mode === "showcase" ? level.boss?.slamLanes : undefined;
  if (boss === undefined || boss.hp <= 0 || lanes === undefined) {
    return { slam: null, tiles: [] };
  }
  const slam = boss.slamState;
  return { slam, tiles: slam.activeLanes.flatMap((lane) => lanes[lane]) };
}

function planShield(
  ctx: SceneContext,
  boss: BossState,
  at: GridCoord,
): PlannedSpriteDraw | null {
  if (boss.shieldTicks <= 0) {
    return null;
  }
  const { tick } = ctx.frame.currState;
  const blinkedOff =
    !ctx.reducedMotion &&
    boss.shieldTicks <= 15 &&
    Math.floor(tick / 3) % 2 === 0;
  return plainSprite(
    "kraken_shield",
    loopFrame(ctx, "kraken_shield", tick, KRAKEN_SHIELD_CYCLE_TICKS),
    at,
    blinkedOff ? SHIELD_ALPHA * 0.4 : SHIELD_ALPHA,
  );
}

export function planBoss(ctx: SceneContext): PlannedBossDraw | null {
  const { arena, tick } = ctx.frame.currState;
  const { boss } = arena;
  if (boss === undefined || boss.hp <= 0) {
    return null;
  }
  const { bossHurtFlashFrames } = ctx.vfx;
  const hurtFlash =
    bossHurtFlashFrames > 0 &&
    (ctx.reducedMotion || bossHurtFlashFrames % 4 < 2);
  const at = interiorCellToLogicalPixels(boss.anchorX, boss.anchorY);
  const spriteId = krakenSpriteId(boss.phase);
  return {
    ...plainSprite(
      spriteId,
      loopFrame(ctx, spriteId, tick, KRAKEN_CYCLE_TICKS[boss.phase]),
      at,
      hurtFlash && !ctx.reducedMotion ? 0.65 : 1,
    ),
    shield: planShield(ctx, boss, at),
    hurtFlash,
    hp: boss.hp,
    maxHp: boss.maxHp,
    vulnerable: boss.shieldTicks === 0,
  };
}

export function planTentacles(ctx: SceneContext): PlannedSpriteDraw[] {
  const { slam, tiles } = tentacleSlam(ctx.frame.currState);
  if (slam === null || slam.status === "idle") {
    return [];
  }
  const striking = slam.status === "striking";
  const spriteId: SpriteId = striking
    ? "kraken_tentacle_slam"
    : "kraken_tentacle_telegraph";
  const frameIndex = !striking
    ? loopFrame(
        ctx,
        spriteId,
        ctx.frame.currState.tick,
        TENTACLE_TELEGRAPH_CYCLE_TICKS,
      )
    : ctx.reducedMotion
      ? 0
      : playOnceFrame(
          ctx.frameCount(spriteId),
          TENTACLE_SLAM_TICKS - slam.ticksRemaining,
          TENTACLE_SLAM_TICKS,
        );
  return tiles.map(({ x, y }) =>
    plainSprite(spriteId, frameIndex, interiorCellToLogicalPixels(x, y)),
  );
}
