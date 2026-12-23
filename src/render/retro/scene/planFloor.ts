import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DIR_DELTA,
  computeBlastTiles,
  inBounds,
  isDynamiteKind,
  isWalkableCell,
  type CardinalDir,
  type EnemyState,
  type GridCoord,
  type RestingBubble,
  type RunState,
  type SlidingBubble,
} from "../../../sim/index.js";
import { interiorCellToLogicalPixels } from "../layoutPlanner.js";
import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import { getThemeTileSpriteId, type SpriteId } from "../spriteManifest.js";
import { tentacleSlam } from "./planKraken.js";
import type {
  PlannedFloorHighlight,
  PlannedSpriteDraw,
} from "./plannedDraws.js";
import { loopFrame, plainSprite, type SceneContext } from "./sceneContext.js";

const DYNAMITE_TELEGRAPH_TICKS = 30;
const SQUID_SPIT_LOS_MAX = 8;
const CURRENT_CYCLE_TICKS = 36;
const SPAWNER_CYCLE_TICKS = 60;

const CURRENT_SPRITES: Readonly<Record<CardinalDir, SpriteId>> = {
  up: "current_n",
  right: "current_e",
  down: "current_s",
  left: "current_w",
};

export function planTiles(state: Readonly<RunState>): PlannedSpriteDraw[] {
  const { arena } = state;
  const floorId = getThemeTileSpriteId(arena.theme, "floor");
  const wallId = getThemeTileSpriteId(arena.theme, "wall_inner");
  const tiles: PlannedSpriteDraw[] = [];
  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const at = interiorCellToLogicalPixels(x, y);
      tiles.push(
        arena.walls[y]?.[x] === true
          ? plainSprite(wallId, 0, at)
          : plainSprite(floorId, (x + y) % 2, at),
      );
    }
  }
  return tiles;
}

export function planCurrents(ctx: SceneContext): PlannedSpriteDraw[] {
  const { arena, tick } = ctx.frame.currState;
  const draws: PlannedSpriteDraw[] = [];
  for (const [y, row] of (arena.currentGrid ?? []).entries()) {
    for (const [x, dir] of row.entries()) {
      if (dir !== null) {
        const spriteId = CURRENT_SPRITES[dir];
        draws.push(
          plainSprite(
            spriteId,
            loopFrame(ctx, spriteId, tick, CURRENT_CYCLE_TICKS),
            interiorCellToLogicalPixels(x, y),
            0.6,
          ),
        );
      }
    }
  }
  return draws;
}

/** Spawners stop refilling once the Abyssal Kraken is defeated. */
export function planAmmoSpawners(ctx: SceneContext): PlannedSpriteDraw[] {
  const state = ctx.frame.currState;
  const level = state.levels[state.levelIndex];
  if (
    level?.mode !== "showcase" ||
    level.boss === undefined ||
    (state.arena.boss?.hp ?? 0) <= 0
  ) {
    return [];
  }
  const frameIndex = loopFrame(
    ctx,
    "ammo_spawner",
    state.tick,
    SPAWNER_CYCLE_TICKS,
  );
  return level.boss.ammoSpawners.map(({ x, y }) =>
    plainSprite(
      "ammo_spawner",
      frameIndex,
      interiorCellToLogicalPixels(x, y),
      0.9,
    ),
  );
}

function highlight(
  kind: PlannedFloorHighlight["kind"],
  tile: GridCoord,
  color: string,
  dashed: boolean,
): PlannedFloorHighlight {
  const { x, y } = interiorCellToLogicalPixels(tile.x, tile.y);
  return { kind, x, y, color, dashed };
}

/** A warning blinks, faster when it gets urgent. Reduced motion shows it steadily. */
function warningStyle(
  ctx: SceneContext,
  urgent: boolean,
): { readonly color: string; readonly dashed: boolean } {
  const { tick } = ctx.frame.currState;
  const lit =
    ctx.reducedMotion || Math.floor(tick / (urgent ? 3 : 5)) % 2 === 0;
  return {
    color:
      urgent || lit
        ? RETRO_FOREGROUND_PALETTE.telegraphDanger
        : RETRO_FOREGROUND_PALETTE.telegraphWarn,
    dashed: !lit,
  };
}

/** The tiles that burning Dynamite is about to reach. */
function planBlastWarning(
  ctx: SceneContext,
  bubble: RestingBubble | SlidingBubble,
): PlannedFloorHighlight[] {
  const { kind, fuseTicksRemaining: fuse } = bubble;
  if (
    !isDynamiteKind(kind) ||
    fuse === undefined ||
    fuse > DYNAMITE_TELEGRAPH_TICKS
  ) {
    return [];
  }
  const { color, dashed } = warningStyle(ctx, fuse <= 10);
  return computeBlastTiles(
    ctx.frame.currState.arena.walls,
    Math.round(bubble.x),
    Math.round(bubble.y),
    kind,
  ).map((tile) => highlight("blast_outline", tile, color, dashed));
}

/** The free tiles in front of an Ink Squid that is about to spit. */
function spitLane(state: Readonly<RunState>, enemy: EnemyState): GridCoord[] {
  const { walls, bubbles, boss } = state.arena;
  const livingBoss = boss !== undefined && boss.hp > 0 ? boss : undefined;
  const delta = DIR_DELTA[enemy.dir];
  const lane: GridCoord[] = [];
  for (let step = 1; step <= SQUID_SPIT_LOS_MAX; step += 1) {
    const x = Math.round(enemy.x) + delta.x * step;
    const y = Math.round(enemy.y) + delta.y * step;
    if (
      !inBounds(x, y) ||
      !isWalkableCell(walls, bubbles.resting, x, y, livingBoss)
    ) {
      break;
    }
    lane.push({ x, y });
  }
  return lane;
}

function planAttackWarning(
  state: Readonly<RunState>,
  enemy: EnemyState,
): PlannedFloorHighlight[] {
  if (enemy.state !== "active") {
    return [];
  }
  if (enemy.telegraphKind === "push" && enemy.pushTarget !== undefined) {
    const { telegraphWarn } = RETRO_FOREGROUND_PALETTE;
    return [highlight("push_target", enemy.pushTarget, telegraphWarn, false)];
  }
  if (enemy.telegraphKind === "spit") {
    const { inkTrapPrimary } = RETRO_FOREGROUND_PALETTE;
    return spitLane(state, enemy).map((tile) =>
      highlight("spit_lane", tile, inkTrapPrimary, true),
    );
  }
  return [];
}

function planSlamWarning(ctx: SceneContext): PlannedFloorHighlight[] {
  const { slam, tiles } = tentacleSlam(ctx.frame.currState);
  switch (slam?.status) {
    case "telegraphing": {
      const { color, dashed } = warningStyle(ctx, slam.ticksRemaining <= 15);
      return tiles.map((tile) =>
        highlight("tentacle_telegraph", tile, color, dashed),
      );
    }
    case "striking": {
      const { telegraphDanger } = RETRO_FOREGROUND_PALETTE;
      return tiles.map((tile) =>
        highlight("tentacle_slam", tile, telegraphDanger, false),
      );
    }
    default:
      return [];
  }
}

/** Every threat that is about to hit a tile, drawn on the floor under the action. */
export function planFloorHighlights(
  ctx: SceneContext,
): PlannedFloorHighlight[] {
  const state = ctx.frame.currState;
  const { bubbles, enemies } = state.arena;
  const allBubbles = [
    ...bubbles.resting.flat().filter((bubble) => bubble !== null),
    ...bubbles.sliding,
  ];
  return [
    ...allBubbles.flatMap((bubble) => planBlastWarning(ctx, bubble)),
    ...enemies.flatMap((enemy) => planAttackWarning(state, enemy)),
    ...planSlamWarning(ctx),
  ];
}
