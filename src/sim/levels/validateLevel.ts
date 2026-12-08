import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import type {
  BossConfig,
  BossPhaseConfig,
  GridCoord,
  LevelDefinition,
} from "../types.js";
import { parseLevelDefinition } from "./schema.js";

export type LevelValidationErrorCode =
  | "INVALID_SCHEMA"
  | "INVALID_GRID_DIMENSIONS"
  | "INVALID_GRID_CHAR"
  | "MISSING_PIP_START"
  | "DUPLICATE_PIP_START"
  | "PIP_INSUFFICIENT_OPEN_NEIGHBORS"
  | "NO_WIN_CONDITION"
  | "ENEMY_OUT_OF_BOUNDS"
  | "ENEMY_INVALID_TILE"
  | "ENEMY_IN_BOSS_FOOTPRINT"
  | "ENEMY_UNREACHABLE"
  | "ENEMY_TOO_CLOSE_TO_PIP"
  | "SQUID_INITIAL_LOS"
  | "INSUFFICIENT_AMMO_FLOOR"
  | "MISSING_SPECIAL_AMMO"
  | "INVALID_JEWEL_COUNT"
  | "CONTIGUOUS_INITIAL_JEWELS"
  | "UNPUSHABLE_JEWEL"
  | "INVALID_CURRENT_GRID_DIMENSIONS"
  | "INVALID_CURRENT_GRID_CHAR"
  | "CURRENT_ON_OBSTACLE"
  | "BOSS_FOOTPRINT_OUT_OF_BOUNDS"
  | "BOSS_FOOTPRINT_BLOCKED"
  | "BOSS_SPAWNER_INVALID"
  | "BOSS_SLAM_LANE_INVALID"
  | "BOSS_PHASE_INVALID"
  | "BOSS_MINION_INVALID";

export interface LevelValidationIssue {
  readonly code: LevelValidationErrorCode;
  readonly path: string;
  readonly message: string;
}

export type LevelValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly issues: readonly LevelValidationIssue[] };

const VALID_GRID_CHARS = new Set([
  ".",
  "#",
  "c",
  "1",
  "2",
  "3",
  "d",
  "D",
  "J",
  "P",
]);
const PUSHABLE_BUBBLE_CHARS = new Set(["c", "1", "2", "3", "d", "D", "J"]);
const SPECIAL_AMMO_CHARS = new Set(["1", "2", "3", "d", "D"]);
const VALID_CURRENT_CHARS = new Set([".", "^", "v", "<", ">"]);
const CARDINAL_DELTAS: readonly GridCoord[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

function coordKey(x: number, y: number): string {
  return `${String(x)},${String(y)}`;
}

function isInBounds(x: number, y: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    x < ARENA_WIDTH &&
    y >= 0 &&
    y < ARENA_HEIGHT
  );
}

function getTile(grid: readonly string[], x: number, y: number): string {
  return grid[y]?.[x] ?? "";
}

function computeReachableCells(
  grid: readonly string[],
  start: GridCoord,
  bossFootprint: ReadonlySet<string>,
): Set<string> {
  const visited = new Set<string>([coordKey(start.x, start.y)]);
  const queue: GridCoord[] = [start];

  for (const current of queue) {
    for (const delta of CARDINAL_DELTAS) {
      const nx = current.x + delta.x;
      const ny = current.y + delta.y;
      if (!isInBounds(nx, ny)) {
        continue;
      }
      const key = coordKey(nx, ny);
      if (visited.has(key) || bossFootprint.has(key)) {
        continue;
      }
      if (getTile(grid, nx, ny) === "#") {
        continue;
      }
      visited.add(key);
      queue.push({ x: nx, y: ny });
    }
  }

  return visited;
}

function hasUnobstructedCardinalLos(
  grid: readonly string[],
  from: GridCoord,
  to: GridCoord,
  bossFootprint: ReadonlySet<string>,
): boolean {
  if (from.x !== to.x && from.y !== to.y) {
    return false;
  }

  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  let cx = from.x + dx;
  let cy = from.y + dy;

  while (cx !== to.x || cy !== to.y) {
    if (bossFootprint.has(coordKey(cx, cy)) || getTile(grid, cx, cy) !== ".") {
      return false;
    }
    cx += dx;
    cy += dy;
  }

  return true;
}

function hasContiguousJewelCluster(jewels: readonly GridCoord[]): boolean {
  const jewelMap = new Map<string, GridCoord>();
  for (const jewel of jewels) {
    jewelMap.set(coordKey(jewel.x, jewel.y), jewel);
  }

  const visited = new Set<string>();
  for (const jewel of jewels) {
    const startKey = coordKey(jewel.x, jewel.y);
    if (visited.has(startKey)) {
      continue;
    }

    const queue: GridCoord[] = [jewel];
    visited.add(startKey);
    let componentSize = 0;

    for (const current of queue) {
      componentSize += 1;

      for (const delta of CARDINAL_DELTAS) {
        const nx = current.x + delta.x;
        const ny = current.y + delta.y;
        const neighborKey = coordKey(nx, ny);
        const neighbor = jewelMap.get(neighborKey);
        if (neighbor !== undefined && !visited.has(neighborKey)) {
          visited.add(neighborKey);
          queue.push(neighbor);
        }
      }
    }

    if (componentSize >= 3) {
      return true;
    }
  }

  return false;
}

function isJewelPushableOnAxis(
  grid: readonly string[],
  jewel: GridCoord,
  dx: number,
  dy: number,
  bossFootprint: ReadonlySet<string>,
  reachable: ReadonlySet<string> | null,
): boolean {
  const ax = jewel.x - dx;
  const ay = jewel.y - dy;
  const bx = jewel.x + dx;
  const by = jewel.y + dy;

  if (!isInBounds(ax, ay) || !isInBounds(bx, by)) {
    return false;
  }

  const aKey = coordKey(ax, ay);
  const bKey = coordKey(bx, by);
  if (bossFootprint.has(aKey) || bossFootprint.has(bKey)) {
    return false;
  }
  if (getTile(grid, ax, ay) === "#" || getTile(grid, bx, by) === "#") {
    return false;
  }
  if (reachable !== null && (!reachable.has(aKey) || !reachable.has(bKey))) {
    return false;
  }

  return true;
}

function validateCurrentGrid(
  currentGrid: readonly string[],
  arenaGrid: readonly string[],
  bossFootprint: ReadonlySet<string>,
  pathPrefix: string,
  issues: LevelValidationIssue[],
): void {
  if (
    currentGrid.length !== ARENA_HEIGHT ||
    currentGrid.some((row) => row.length !== ARENA_WIDTH)
  ) {
    issues.push({
      code: "INVALID_CURRENT_GRID_DIMENSIONS",
      path: pathPrefix,
      message: `currentGrid must be exactly ${String(ARENA_WIDTH)}x${String(ARENA_HEIGHT)}.`,
    });
    return;
  }

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    const row = currentGrid[y] ?? "";
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const ch = row[x] ?? "";
      if (!VALID_CURRENT_CHARS.has(ch)) {
        issues.push({
          code: "INVALID_CURRENT_GRID_CHAR",
          path: `${pathPrefix}[${String(y)}][${String(x)}]`,
          message: `Invalid currentGrid character "${ch}".`,
        });
        continue;
      }

      if (ch !== ".") {
        if (
          getTile(arenaGrid, x, y) === "#" ||
          bossFootprint.has(coordKey(x, y))
        ) {
          issues.push({
            code: "CURRENT_ON_OBSTACLE",
            path: `${pathPrefix}[${String(y)}][${String(x)}]`,
            message: `Current arrow "${ch}" at (${String(x)}, ${String(y)}) overlaps a wall or boss footprint.`,
          });
        }
      }
    }
  }
}

function isReachableFloorCell(
  grid: readonly string[],
  coord: GridCoord,
  bossFootprint: ReadonlySet<string>,
  reachable: ReadonlySet<string> | null,
): boolean {
  if (!isInBounds(coord.x, coord.y)) {
    return false;
  }
  const key = coordKey(coord.x, coord.y);
  if (bossFootprint.has(key) || getTile(grid, coord.x, coord.y) !== ".") {
    return false;
  }
  if (reachable !== null && !reachable.has(key)) {
    return false;
  }
  return true;
}

function validateBossConfig(
  boss: BossConfig,
  arenaGrid: readonly string[],
  bossFootprint: ReadonlySet<string>,
  reachable: ReadonlySet<string> | null,
  issues: LevelValidationIssue[],
): void {
  if (boss.ammoSpawners.length === 0) {
    issues.push({
      code: "BOSS_SPAWNER_INVALID",
      path: "boss.ammoSpawners",
      message: "Boss ammoSpawners must contain at least one coordinate.",
    });
  }

  const seenSpawners = new Set<string>();
  for (let i = 0; i < boss.ammoSpawners.length; i += 1) {
    const spawner = boss.ammoSpawners[i];
    if (spawner === undefined) {
      continue;
    }
    const key = coordKey(spawner.x, spawner.y);
    if (
      seenSpawners.has(key) ||
      !isReachableFloorCell(arenaGrid, spawner, bossFootprint, reachable)
    ) {
      issues.push({
        code: "BOSS_SPAWNER_INVALID",
        path: `boss.ammoSpawners[${String(i)}]`,
        message: `Boss ammoSpawner at (${String(spawner.x)}, ${String(spawner.y)}) must be a unique reachable floor tile.`,
      });
    }
    seenSpawners.add(key);
  }

  const laneEntries = [
    ["N", boss.slamLanes.N],
    ["S", boss.slamLanes.S],
    ["W", boss.slamLanes.W],
    ["E", boss.slamLanes.E],
  ] as const;

  for (const [laneId, lane] of laneEntries) {
    if (lane.length === 0) {
      issues.push({
        code: "BOSS_SLAM_LANE_INVALID",
        path: `boss.slamLanes.${laneId}`,
        message: `Boss slamLane ${laneId} must not be empty.`,
      });
      continue;
    }
    for (let i = 0; i < lane.length; i += 1) {
      const tile = lane[i];
      if (
        tile !== undefined &&
        !isReachableFloorCell(arenaGrid, tile, bossFootprint, reachable)
      ) {
        issues.push({
          code: "BOSS_SLAM_LANE_INVALID",
          path: `boss.slamLanes.${laneId}[${String(i)}]`,
          message: `Boss slamLane ${laneId} tile (${String(tile.x)}, ${String(tile.y)}) must be a reachable floor tile.`,
        });
      }
    }
  }

  const phases: readonly BossPhaseConfig[] = boss.phases;
  if (phases.length !== 3) {
    issues.push({
      code: "BOSS_PHASE_INVALID",
      path: "boss.phases",
      message: "Boss must define exactly 3 phases.",
    });
    return;
  }

  for (let i = 0; i < phases.length; i += 1) {
    const phaseCfg = phases[i];
    if (phaseCfg === undefined) {
      continue;
    }
    const expectedPhase = i + 1;
    if (
      phaseCfg.phase !== expectedPhase ||
      phaseCfg.slamIntervalTicks <= boss.slamTelegraphTicks ||
      phaseCfg.ammoPool.length === 0
    ) {
      issues.push({
        code: "BOSS_PHASE_INVALID",
        path: `boss.phases[${String(i)}]`,
        message: `Boss phase ${String(expectedPhase)} must have ordered phase index, slamIntervalTicks > slamTelegraphTicks, and non-empty ammoPool.`,
      });
    }

    validateCurrentGrid(
      phaseCfg.currentGrid,
      arenaGrid,
      bossFootprint,
      `boss.phases[${String(i)}].currentGrid`,
      issues,
    );

    for (let m = 0; m < phaseCfg.minionWave.length; m += 1) {
      const minion = phaseCfg.minionWave[m];
      if (
        minion !== undefined &&
        !isReachableFloorCell(arenaGrid, minion, bossFootprint, reachable)
      ) {
        issues.push({
          code: "BOSS_MINION_INVALID",
          path: `boss.phases[${String(i)}].minionWave[${String(m)}]`,
          message: `Boss minion at (${String(minion.x)}, ${String(minion.y)}) must be on a reachable floor tile.`,
        });
      }
    }
  }
}

/** Validate structural, fairness, and geometry invariants for a LevelDefinition. */
export function validateLevel(level: LevelDefinition): LevelValidationResult {
  const issues: LevelValidationIssue[] = [];

  if (
    (level.width as number) !== ARENA_WIDTH ||
    (level.height as number) !== ARENA_HEIGHT ||
    level.grid.length !== ARENA_HEIGHT ||
    level.grid.some((row) => row.length !== ARENA_WIDTH)
  ) {
    issues.push({
      code: "INVALID_GRID_DIMENSIONS",
      path: "grid",
      message: `Level grid must be exactly ${String(ARENA_WIDTH)}x${String(ARENA_HEIGHT)}.`,
    });
    return { ok: false, issues };
  }

  const pipStarts: GridCoord[] = [];
  const jewels: GridCoord[] = [];
  let pushableBubbles = 0;
  let specialAmmo = 0;

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    const row = level.grid[y] ?? "";
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const ch = row[x] ?? "";
      if (!VALID_GRID_CHARS.has(ch)) {
        issues.push({
          code: "INVALID_GRID_CHAR",
          path: `grid[${String(y)}][${String(x)}]`,
          message: `Invalid grid character "${ch}".`,
        });
        continue;
      }

      if (ch === "P") {
        pipStarts.push({ x, y });
      }
      if (ch === "J") {
        jewels.push({ x, y });
      }
      if (PUSHABLE_BUBBLE_CHARS.has(ch)) {
        pushableBubbles += 1;
      }
      if (SPECIAL_AMMO_CHARS.has(ch)) {
        specialAmmo += 1;
      }
    }
  }

  if (pipStarts.length === 0) {
    issues.push({
      code: "MISSING_PIP_START",
      path: "grid",
      message: 'Level grid must contain exactly one Pip start "P".',
    });
  } else if (pipStarts.length > 1) {
    issues.push({
      code: "DUPLICATE_PIP_START",
      path: "grid",
      message: `Level grid contains ${String(pipStarts.length)} Pip starts; expected exactly 1.`,
    });
  }

  const bossFootprint = new Set<string>();
  const boss = level.mode === "showcase" ? level.boss : undefined;
  if (boss !== undefined) {
    const validFootprintBounds =
      Number.isInteger(boss.anchorX) &&
      Number.isInteger(boss.anchorY) &&
      Number.isInteger(boss.width) &&
      Number.isInteger(boss.height) &&
      boss.width >= 1 &&
      boss.height >= 1 &&
      boss.anchorX >= 0 &&
      boss.anchorY >= 0 &&
      boss.anchorX + boss.width <= ARENA_WIDTH &&
      boss.anchorY + boss.height <= ARENA_HEIGHT;

    if (!validFootprintBounds) {
      issues.push({
        code: "BOSS_FOOTPRINT_OUT_OF_BOUNDS",
        path: "boss",
        message: "Boss footprint exceeds arena bounds.",
      });
    }

    // Width and height are untrusted and unbounded, so visit arena cells only.
    const endX = Math.min(ARENA_WIDTH, boss.anchorX + boss.width);
    const endY = Math.min(ARENA_HEIGHT, boss.anchorY + boss.height);
    for (let by = Math.max(0, boss.anchorY); by < endY; by += 1) {
      for (let bx = Math.max(0, boss.anchorX); bx < endX; bx += 1) {
        bossFootprint.add(coordKey(bx, by));
        if (getTile(level.grid, bx, by) !== ".") {
          issues.push({
            code: "BOSS_FOOTPRINT_BLOCKED",
            path: "boss",
            message: `Boss footprint tile (${String(bx)}, ${String(by)}) must be open floor ".".`,
          });
        }
      }
    }
  }

  if (level.enemies.length === 0 && boss === undefined) {
    issues.push({
      code: "NO_WIN_CONDITION",
      path: "enemies",
      message: "Level without a boss must define at least one enemy spawn.",
    });
  }

  for (let i = 0; i < level.enemies.length; i += 1) {
    const spawn = level.enemies[i];
    if (spawn === undefined) {
      continue;
    }
    if (!isInBounds(spawn.x, spawn.y)) {
      issues.push({
        code: "ENEMY_OUT_OF_BOUNDS",
        path: `enemies[${String(i)}]`,
        message: `Enemy spawn (${String(spawn.x)}, ${String(spawn.y)}) is out of bounds.`,
      });
      continue;
    }
    if (bossFootprint.has(coordKey(spawn.x, spawn.y))) {
      issues.push({
        code: "ENEMY_IN_BOSS_FOOTPRINT",
        path: `enemies[${String(i)}]`,
        message: `Enemy spawn (${String(spawn.x)}, ${String(spawn.y)}) overlaps boss footprint.`,
      });
      continue;
    }
    if (getTile(level.grid, spawn.x, spawn.y) !== ".") {
      issues.push({
        code: "ENEMY_INVALID_TILE",
        path: `enemies[${String(i)}]`,
        message: `Enemy spawn (${String(spawn.x)}, ${String(spawn.y)}) must sit on open floor ".".`,
      });
    }
  }

  if (jewels.length !== 0 && jewels.length !== 3 && jewels.length !== 4) {
    issues.push({
      code: "INVALID_JEWEL_COUNT",
      path: "grid",
      message: `Level has ${String(jewels.length)} Jewels; expected 0, 3, or 4.`,
    });
  }

  const pipStart = pipStarts.length === 1 ? (pipStarts[0] ?? null) : null;
  const reachable =
    pipStart !== null
      ? computeReachableCells(level.grid, pipStart, bossFootprint)
      : null;

  if (pipStart !== null && reachable !== null) {
    let openNeighbors = 0;
    for (const delta of CARDINAL_DELTAS) {
      const nx = pipStart.x + delta.x;
      const ny = pipStart.y + delta.y;
      if (
        isInBounds(nx, ny) &&
        !bossFootprint.has(coordKey(nx, ny)) &&
        getTile(level.grid, nx, ny) === "."
      ) {
        openNeighbors += 1;
      }
    }

    if (openNeighbors < 2) {
      issues.push({
        code: "PIP_INSUFFICIENT_OPEN_NEIGHBORS",
        path: "grid",
        message: `Pip start (${String(pipStart.x)}, ${String(pipStart.y)}) must have at least 2 orthogonally adjacent open floor tiles.`,
      });
    }

    for (let i = 0; i < level.enemies.length; i += 1) {
      const spawn = level.enemies[i];
      if (spawn === undefined || !isInBounds(spawn.x, spawn.y)) {
        continue;
      }

      const key = coordKey(spawn.x, spawn.y);
      if (
        !bossFootprint.has(key) &&
        getTile(level.grid, spawn.x, spawn.y) !== "#" &&
        !reachable.has(key)
      ) {
        issues.push({
          code: "ENEMY_UNREACHABLE",
          path: `enemies[${String(i)}]`,
          message: `Enemy spawn (${String(spawn.x)}, ${String(spawn.y)}) is unreachable from Pip.`,
        });
      }

      if ((spawn.spawnDelayTicks ?? 0) === 0) {
        const manhattan =
          Math.abs(spawn.x - pipStart.x) + Math.abs(spawn.y - pipStart.y);
        if (manhattan < 4) {
          issues.push({
            code: "ENEMY_TOO_CLOSE_TO_PIP",
            path: `enemies[${String(i)}]`,
            message: `Initial enemy (${String(spawn.x)}, ${String(spawn.y)}) starts at Manhattan distance ${String(manhattan)} (< 4).`,
          });
        }

        if (
          spawn.archetype === "squid" &&
          hasUnobstructedCardinalLos(level.grid, spawn, pipStart, bossFootprint)
        ) {
          issues.push({
            code: "SQUID_INITIAL_LOS",
            path: `enemies[${String(i)}]`,
            message: `Initial Ink Squid (${String(spawn.x)}, ${String(spawn.y)}) has unobstructed line of sight to Pip.`,
          });
        }
      }
    }
  }

  if (level.mode === "classic" || boss === undefined) {
    const requiredAmmo = 3 * level.enemies.length;
    if (pushableBubbles < requiredAmmo) {
      issues.push({
        code: "INSUFFICIENT_AMMO_FLOOR",
        path: "grid",
        message: `Level has ${String(pushableBubbles)} pushable Bubbles for ${String(level.enemies.length)} enemies; need at least ${String(requiredAmmo)}.`,
      });
    }

    const requiresSpecialAmmo =
      level.mode === "showcase" || !(level.act === 1 && level.order === 1);
    if (requiresSpecialAmmo && specialAmmo < 1) {
      issues.push({
        code: "MISSING_SPECIAL_AMMO",
        path: "grid",
        message:
          "Level must include at least one Bounce Bubble (1/2/3) or Dynamite (d/D).",
      });
    }
  }

  if (jewels.length > 0) {
    if (hasContiguousJewelCluster(jewels)) {
      issues.push({
        code: "CONTIGUOUS_INITIAL_JEWELS",
        path: "grid",
        message:
          "Initial Jewels must not form an orthogonally contiguous group of 3 or more.",
      });
    }

    for (const jewel of jewels) {
      const pushableHorizontal = isJewelPushableOnAxis(
        level.grid,
        jewel,
        1,
        0,
        bossFootprint,
        reachable,
      );
      const pushableVertical = isJewelPushableOnAxis(
        level.grid,
        jewel,
        0,
        1,
        bossFootprint,
        reachable,
      );
      if (!pushableHorizontal && !pushableVertical) {
        issues.push({
          code: "UNPUSHABLE_JEWEL",
          path: `grid[${String(jewel.y)}][${String(jewel.x)}]`,
          message: `Jewel at (${String(jewel.x)}, ${String(jewel.y)}) is not pushable along any cardinal axis.`,
        });
      }
    }
  }

  if (level.mode === "showcase") {
    if (level.currentGrid !== undefined) {
      validateCurrentGrid(
        level.currentGrid,
        level.grid,
        bossFootprint,
        "currentGrid",
        issues,
      );
    }

    if (boss !== undefined) {
      validateBossConfig(boss, level.grid, bossFootprint, reachable, issues);
    }
  }

  return issues.length === 0 ? { ok: true } : { ok: false, issues };
}

/** Parse an untrusted LevelDefinition input via Zod and run validateLevel(). */
export function parseAndValidateLevel(input: unknown): LevelValidationResult {
  const parsed = parseLevelDefinition(input);
  if (!parsed.ok) {
    return {
      ok: false,
      issues: parsed.issues.map((issue) => ({
        code: "INVALID_SCHEMA",
        path: issue.path,
        message: issue.message,
      })),
    };
  }
  return validateLevel(parsed.level);
}
