import { ARENA_HEIGHT, ARENA_WIDTH, type RulesConfig } from "./rules.js";
import type {
  BonusMultiplier,
  BossConfig,
  BossPhaseConfig,
  BubbleKind,
  CardinalDir,
  CurrentDir,
  EnemyArchetype,
  GridCoord,
} from "./types.js";

export const BOSS_SLAM_STRIKE_TICKS = 12;

export interface BossFootprintRect {
  readonly anchorX: number;
  readonly anchorY: number;
  readonly width: number;
  readonly height: number;
}

export const EPS = 1e-6;

/** Canonical clockwise cardinal order starting North: N, E, S, W. */
export const CARDINAL_DIRS: readonly CardinalDir[] = Object.freeze([
  "up",
  "right",
  "down",
  "left",
]);

export const DIR_DELTA: Readonly<Record<CardinalDir, GridCoord>> =
  Object.freeze({
    up: { x: 0, y: -1 },
    right: { x: 1, y: 0 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
  });

export const OPPOSITE_DIR: Readonly<Record<CardinalDir, CardinalDir>> =
  Object.freeze({
    up: "down",
    right: "left",
    down: "up",
    left: "right",
  });

/** Normalize negative zero (-0) to +0 for deterministic state and hashing. */
export function normalizeZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

/** Snap value to target when within EPS, normalizing -0 to +0. */
export function snapNearZero(value: number, target: number): number {
  if (Math.abs(value - target) <= EPS) {
    return normalizeZero(target);
  }
  return normalizeZero(value);
}

/** Check whether integer coordinates lie inside the playable Arena. */
export function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < ARENA_WIDTH && y >= 0 && y < ARENA_HEIGHT;
}

/** Format an integer coordinate key for set/map lookups. */
export function coordKey(x: number, y: number): string {
  return `${String(x)},${String(y)}`;
}

/** Check whether integer coordinates (x, y) lie inside an active Boss footprint. */
export function isInsideBossFootprint(
  boss: BossFootprintRect | undefined,
  x: number,
  y: number,
): boolean {
  if (boss === undefined) {
    return false;
  }
  return (
    x >= boss.anchorX &&
    x < boss.anchorX + boss.width &&
    y >= boss.anchorY &&
    y < boss.anchorY + boss.height
  );
}

/** Convert an Arena-sized ASCII currentGrid array into typed CurrentDir rows. */
export function parseCurrentGrid(rawGrid: readonly string[]): CurrentDir[][] {
  const grid: CurrentDir[][] = [];
  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    const rowStr = rawGrid[y] ?? "";
    const row: CurrentDir[] = [];
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const ch = rowStr[x] ?? ".";
      if (ch === "^") {
        row.push("up");
      } else if (ch === "v") {
        row.push("down");
      } else if (ch === "<") {
        row.push("left");
      } else if (ch === ">") {
        row.push("right");
      } else {
        row.push(null);
      }
    }
    grid.push(row);
  }
  return grid;
}

/** Compute idle ticks between tentacle slams from phase interval, telegraph, and strike durations. */
export function computeBossIdleTicks(
  bossCfg: BossConfig,
  phaseCfg: BossPhaseConfig,
): number {
  return Math.max(
    1,
    phaseCfg.slamIntervalTicks -
      bossCfg.slamTelegraphTicks -
      BOSS_SLAM_STRIKE_TICKS,
  );
}

/** Check whether a cell is in-bounds, not a reef wall, not a boss footprint, and has no resting Bubble. */
export function isWalkableCell(
  walls: readonly (readonly boolean[])[],
  resting: readonly (readonly (object | null)[])[],
  x: number,
  y: number,
  boss?: BossFootprintRect,
): boolean {
  if (!inBounds(x, y)) {
    return false;
  }
  if (walls[y]?.[x] === true) {
    return false;
  }
  if (isInsideBossFootprint(boss, x, y)) {
    return false;
  }
  return (resting[y]?.[x] ?? null) === null;
}

/** The directions in which an actor could leave this cell. */
export function openDirections(
  walls: readonly (readonly boolean[])[],
  resting: readonly (readonly (object | null)[])[],
  x: number,
  y: number,
  boss?: BossFootprintRect,
): CardinalDir[] {
  return CARDINAL_DIRS.filter((dir) => {
    const delta = DIR_DELTA[dir];
    return isWalkableCell(walls, resting, x + delta.x, y + delta.y, boss);
  });
}

/** Return initial wall/obstacle rebound count for a BubbleKind. */
export function initialBouncesForKind(kind: BubbleKind): number {
  switch (kind) {
    case "bounce1":
      return 1;
    case "bounce2":
      return 2;
    case "bounce3":
      return 3;
    case "clear":
    case "dynamite_std":
    case "dynamite_super":
    case "jewel":
      return 0;
  }
}

/** Narrow a BubbleKind to Standard or Super Dynamite. */
export function isDynamiteKind(
  kind: BubbleKind,
): kind is "dynamite_std" | "dynamite_super" {
  return kind === "dynamite_std" || kind === "dynamite_super";
}

/** Return base movement speed (tiles/s) for an Enemy archetype. */
export function enemyBaseSpeed(
  archetype: EnemyArchetype,
  rules: RulesConfig,
): number {
  switch (archetype) {
    case "urchin":
      return rules.urchinSpeed;
    case "crab":
      return rules.crabSpeed;
    case "squid":
      return rules.squidSpeed;
    case "jelly":
      return rules.jellySpeed;
  }
}

/** Return base score points awarded for eliminating an Enemy archetype. */
export function enemyBasePoints(archetype: EnemyArchetype): number {
  switch (archetype) {
    case "urchin":
      return 100;
    case "crab":
      return 200;
    case "squid":
      return 350;
    case "jelly":
      return 500;
  }
}

/** Clamp an integer multiplier into the valid BonusMultiplier range [1, 5]. */
export function clampBonusMultiplier(n: number): BonusMultiplier {
  if (n <= 1) {
    return 1;
  }
  if (n === 2) {
    return 2;
  }
  if (n === 3) {
    return 3;
  }
  if (n === 4) {
    return 4;
  }
  return 5;
}

/**
 * Check whether an axis-aligned 1D swept segment (x0, y0) -> (x1, y1)
 * passes within `radius` Euclidean distance of point (ax, ay).
 */
export function segmentOverlapsCircle(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  ax: number,
  ay: number,
  radius: number,
): boolean {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);

  const clampedX = Math.max(minX, Math.min(maxX, ax));
  const clampedY = Math.max(minY, Math.min(maxY, ay));
  const dx = ax - clampedX;
  const dy = ay - clampedY;
  return dx * dx + dy * dy <= radius * radius + EPS;
}

/** Compute in-bounds, non-wall blast tiles for Standard (3x3) or Super (13-tile star) Dynamite. */
export function computeBlastTiles(
  walls: readonly (readonly boolean[])[],
  cx: number,
  cy: number,
  kind: "dynamite_std" | "dynamite_super",
): readonly GridCoord[] {
  const tiles: GridCoord[] = [];
  const range = kind === "dynamite_super" ? 2 : 1;

  for (let dy = -range; dy <= range; dy += 1) {
    for (let dx = -range; dx <= range; dx += 1) {
      if (kind === "dynamite_super" && Math.abs(dx) + Math.abs(dy) > 2) {
        continue;
      }
      const tx = cx + dx;
      const ty = cy + dy;
      if (inBounds(tx, ty) && walls[ty]?.[tx] !== true) {
        tiles.push({ x: tx, y: ty });
      }
    }
  }

  return tiles;
}

/**
 * Deterministic N, E, S, W BFS to find the nearest safe open cell for Pip respawn
 * (or enemy de-overlap), preferring cells with no enemies and falling back to
 * the first open non-wall, non-bubble cell.
 */
export function findSafeRespawnBfs(
  walls: readonly (readonly boolean[])[],
  resting: readonly (readonly (object | null)[])[],
  start: GridCoord,
  occupiedEnemyCoords: ReadonlySet<string>,
  boss?: BossFootprintRect,
): GridCoord {
  const visited = new Set<string>([coordKey(start.x, start.y)]);
  const queue: GridCoord[] = [start];
  let fallbackOpen: GridCoord | null = null;

  for (const current of queue) {
    const key = coordKey(current.x, current.y);
    const isOpen = isWalkableCell(walls, resting, current.x, current.y, boss);
    if (isOpen) {
      if (!occupiedEnemyCoords.has(key)) {
        return current;
      }
      fallbackOpen ??= current;
    }

    for (const dir of CARDINAL_DIRS) {
      const delta = DIR_DELTA[dir];
      const nx = current.x + delta.x;
      const ny = current.y + delta.y;
      if (
        !inBounds(nx, ny) ||
        walls[ny]?.[nx] === true ||
        isInsideBossFootprint(boss, nx, ny)
      ) {
        continue;
      }
      const nextKey = coordKey(nx, ny);
      if (!visited.has(nextKey)) {
        visited.add(nextKey);
        queue.push({ x: nx, y: ny });
      }
    }
  }

  return fallbackOpen ?? start;
}
