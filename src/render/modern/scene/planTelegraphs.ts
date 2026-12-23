import {
  DIR_DELTA,
  computeBlastTiles,
  inBounds,
  isDynamiteKind,
  isWalkableCell,
  type EnemyState,
  type GridCoord,
  type RestingBubble,
  type RunState,
  type SlidingBubble,
} from "../../../sim/index.js";
import { arenaTileToWorld } from "../cameraPlanner.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import type { PlannedFloorTelegraph3d } from "./plannedScene.js";
import { bossConfigOf, type SceneContext } from "./sceneContext.js";

/** A fuse is urgent for its last half second. */
export const FUSE_URGENT_TICKS = 30;
const SQUID_SPIT_TILES = 8;

const { telegraphDanger, telegraphWarn, inkTrap } = MODERN_ENTITY_COLORS;

function mark(
  kind: PlannedFloorTelegraph3d["kind"],
  tiles: readonly GridCoord[],
  height: number,
  color: string,
  opacity: number,
): PlannedFloorTelegraph3d[] {
  return tiles.map((tile) => ({
    kind,
    ...arenaTileToWorld(tile.x, tile.y, height),
    color,
    opacity,
  }));
}

/** The tiles that a burning fuse is about to blast. */
function markBlast(
  bubble: RestingBubble | SlidingBubble,
  { state, reducedMotion }: SceneContext,
): PlannedFloorTelegraph3d[] {
  const { kind, fuseTicksRemaining } = bubble;
  if (
    !isDynamiteKind(kind) ||
    fuseTicksRemaining === undefined ||
    fuseTicksRemaining > FUSE_URGENT_TICKS
  ) {
    return [];
  }
  const tiles = computeBlastTiles(
    state.arena.walls,
    Math.round(bubble.x),
    Math.round(bubble.y),
    kind,
  );
  if (fuseTicksRemaining <= 10) {
    return mark("blast", tiles, 0.045, telegraphDanger, 0.65);
  }
  const lit = reducedMotion || Math.floor(state.tick / 5) % 2 === 0;
  return lit
    ? mark("blast", tiles, 0.045, telegraphDanger, 0.5)
    : mark("blast", tiles, 0.045, telegraphWarn, 0.25);
}

function spitLane(enemy: EnemyState, { arena }: RunState): GridCoord[] {
  const delta = DIR_DELTA[enemy.dir];
  const boss =
    arena.boss !== undefined && arena.boss.hp > 0 ? arena.boss : undefined;
  const lane: GridCoord[] = [];
  for (let step = 1; step <= SQUID_SPIT_TILES; step += 1) {
    const x = Math.round(enemy.x) + delta.x * step;
    const y = Math.round(enemy.y) + delta.y * step;
    if (
      !inBounds(x, y) ||
      !isWalkableCell(arena.walls, arena.bubbles.resting, x, y, boss)
    ) {
      break;
    }
    lane.push({ x, y });
  }
  return lane;
}

/** What an Enemy is about to push, or where it is about to spit. */
function markIntent(
  enemy: EnemyState,
  state: RunState,
): PlannedFloorTelegraph3d[] {
  if (enemy.state !== "active") return [];
  if (enemy.telegraphKind === "push" && enemy.pushTarget !== undefined) {
    return mark("push_target", [enemy.pushTarget], 0.04, telegraphWarn, 0.55);
  }
  return enemy.telegraphKind === "spit"
    ? mark("spit_lane", spitLane(enemy, state), 0.04, inkTrap, 0.4)
    : [];
}

function markSlam(state: RunState): PlannedFloorTelegraph3d[] {
  const { boss } = state.arena;
  const config = bossConfigOf(state);
  if (boss === undefined || boss.hp <= 0 || config === undefined) return [];
  const { status, ticksRemaining, activeLanes } = boss.slamState;
  if (status === "idle") return [];
  const tiles = activeLanes.flatMap((lane) => config.slamLanes[lane]);
  if (status === "striking") {
    return mark("tentacle_slam", tiles, 0.045, telegraphDanger, 0.72);
  }
  return ticksRemaining <= 15
    ? mark("tentacle_telegraph", tiles, 0.045, telegraphDanger, 0.58)
    : mark("tentacle_telegraph", tiles, 0.045, telegraphWarn, 0.4);
}

/** Everything on the floor that warns of what comes next. */
export function planFloorTelegraphs(
  ctx: SceneContext,
): PlannedFloorTelegraph3d[] {
  const { state } = ctx;
  const { bubbles, enemies } = state.arena;
  return [
    ...ctx.resting.flatMap((bubble) => markBlast(bubble, ctx)),
    ...bubbles.sliding.flatMap((bubble) => markBlast(bubble, ctx)),
    ...enemies.flatMap((enemy) => markIntent(enemy, state)),
    ...markSlam(state),
  ];
}
