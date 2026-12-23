import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  isInsideBossFootprint,
  type RunState,
} from "../../../sim/index.js";
import { arenaTileToWorld, yawForCardinalDir } from "../cameraPlanner.js";
import type {
  ModernScenePlan,
  PlannedCurrent3d,
  PlannedSpawner3d,
  PlannedTile3d,
} from "./plannedScene.js";
import { bossCentre, bossConfigOf, type SceneContext } from "./sceneContext.js";

type PlannedStone = Pick<
  ModernScenePlan,
  "floorTiles" | "outerWalls" | "innerWalls" | "calderaCenter"
>;

/** The stone never changes during a Level, so it is planned once for each set of walls. */
const stoneCache = new WeakMap<
  RunState["arena"]["walls"],
  Map<string, PlannedStone>
>();

function layStone(state: Readonly<RunState>): PlannedStone {
  const { walls, boss } = state.arena;
  const floorTiles: PlannedTile3d[] = [];
  const outerWalls: PlannedTile3d[] = [];
  const innerWalls: PlannedTile3d[] = [];
  for (let y = -1; y <= ARENA_HEIGHT; y += 1) {
    for (let x = -1; x <= ARENA_WIDTH; x += 1) {
      const at = arenaTileToWorld(x, y, 0);
      if (x < 0 || x >= ARENA_WIDTH || y < 0 || y >= ARENA_HEIGHT) {
        outerWalls.push({ ...at, checker: 0 });
      } else if (walls[y]?.[x] === true) {
        innerWalls.push({ ...at, checker: 0 });
      } else if (boss === undefined || !isInsideBossFootprint(boss, x, y)) {
        floorTiles.push({ ...at, checker: (x + y) % 2 === 0 ? 0 : 1 });
      }
    }
  }
  const centre = bossCentre(state, 0);
  return {
    floorTiles,
    outerWalls,
    innerWalls,
    calderaCenter: centre === null ? null : { x: centre.x, z: centre.z },
  };
}

export function planStone(state: Readonly<RunState>): PlannedStone {
  const { walls, boss } = state.arena;
  const bossKey =
    boss === undefined
      ? "none"
      : [boss.anchorX, boss.anchorY, boss.width, boss.height].join(",");
  let byBoss = stoneCache.get(walls);
  if (byBoss === undefined) {
    byBoss = new Map();
    stoneCache.set(walls, byBoss);
  }
  let stone = byBoss.get(bossKey);
  if (stone === undefined) {
    stone = layStone(state);
    byBoss.set(bossKey, stone);
  }
  return stone;
}

export function planCurrents(state: Readonly<RunState>): PlannedCurrent3d[] {
  return (state.arena.currentGrid ?? []).flatMap((row, y) =>
    row.flatMap((dir, x) =>
      dir === null
        ? []
        : [{ ...arenaTileToWorld(x, y, 0.03), yaw: yawForCardinalDir(dir) }],
    ),
  );
}

/** Where ammo grows back. That stops once the Kraken is beaten. */
export function planSpawners({
  state,
  vfx,
  still,
}: SceneContext): PlannedSpawner3d[] {
  const config = bossConfigOf(state);
  if (config === undefined || (state.arena.boss?.hp ?? 0) <= 0) return [];
  const pulse = still ? 0.5 : 0.5 + 0.5 * Math.sin(vfx.elapsedSec * 3.5);
  return config.ammoSpawners.map(({ x, y }) => ({
    ...arenaTileToWorld(x, y, 0.02),
    pulse,
  }));
}
