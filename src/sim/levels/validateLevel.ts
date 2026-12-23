import { coordKey } from "../grid.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import type {
  BossConfig,
  BossPhaseConfig,
  GridCoord,
  LevelDefinition,
} from "../types.js";
import {
  LevelSurvey,
  connectedCells,
  isInArena,
  neighborsOf,
} from "./levelSurvey.js";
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

const VALID_GRID_CHARS = ".#c123dDJP";
const PUSHABLE_BUBBLE_CHARS = "c123dDJ";
const SPECIAL_AMMO_CHARS = "123dD";
const VALID_CURRENT_CHARS = ".^v<>";

const BUBBLES_PER_ENEMY = 3;
const MIN_ENEMY_DISTANCE = 4;
const MIN_OPEN_NEIGHBORS = 2;
const FUSION_SIZE = 3;
const SLAM_LANE_IDS = ["N", "S", "W", "E"] as const;

type Issues = Iterable<LevelValidationIssue>;

function at({ x, y }: GridCoord): string {
  return `(${String(x)}, ${String(y)})`;
}

/** The path of a tile in a grid, which is a list of rows. */
function tilePath(grid: string, { x, y }: GridCoord): string {
  return `${grid}[${String(y)}][${String(x)}]`;
}

function hasArenaSize(grid: readonly string[]): boolean {
  return (
    grid.length === ARENA_HEIGHT &&
    grid.every((row) => row.length === ARENA_WIDTH)
  );
}

function* checkGridChars({ tiles }: LevelSurvey): Issues {
  for (const tile of tiles) {
    if (!VALID_GRID_CHARS.includes(tile.char)) {
      yield {
        code: "INVALID_GRID_CHAR",
        path: tilePath("grid", tile),
        message: `Invalid grid character "${tile.char}".`,
      };
    }
  }
}

function* checkPipStart(survey: LevelSurvey): Issues {
  const count = survey.tilesOf("P").length;
  if (count === 0) {
    yield {
      code: "MISSING_PIP_START",
      path: "grid",
      message: 'Level grid must contain exactly one Pip start "P".',
    };
  } else if (count > 1) {
    yield {
      code: "DUPLICATE_PIP_START",
      path: "grid",
      message: `Level grid contains ${String(count)} Pip starts; expected exactly 1.`,
    };
  }
}

function* checkBossFootprint(survey: LevelSurvey): Issues {
  const { boss, bossCells } = survey;
  if (boss === undefined) {
    return;
  }
  const { anchorX, anchorY, width, height } = boss;
  const isInsideArena =
    width >= 1 &&
    height >= 1 &&
    isInArena({ x: anchorX, y: anchorY }) &&
    isInArena({ x: anchorX + width - 1, y: anchorY + height - 1 });
  if (!isInsideArena) {
    yield {
      code: "BOSS_FOOTPRINT_OUT_OF_BOUNDS",
      path: "boss",
      message: "Boss footprint exceeds arena bounds.",
    };
  }
  for (const cell of bossCells) {
    if (!survey.isFloor(cell)) {
      yield {
        code: "BOSS_FOOTPRINT_BLOCKED",
        path: "boss",
        message: `Boss footprint tile ${at(cell)} must be open floor ".".`,
      };
    }
  }
}

function* checkWinCondition({ level, boss }: LevelSurvey): Issues {
  if (level.enemies.length === 0 && boss === undefined) {
    yield {
      code: "NO_WIN_CONDITION",
      path: "enemies",
      message: "Level without a boss must define at least one enemy spawn.",
    };
  }
}

function* checkEnemyTiles(survey: LevelSurvey): Issues {
  for (const [i, spawn] of survey.level.enemies.entries()) {
    const path = `enemies[${String(i)}]`;
    if (!isInArena(spawn)) {
      yield {
        code: "ENEMY_OUT_OF_BOUNDS",
        path,
        message: `Enemy spawn ${at(spawn)} is out of bounds.`,
      };
    } else if (survey.isBossCell(spawn)) {
      yield {
        code: "ENEMY_IN_BOSS_FOOTPRINT",
        path,
        message: `Enemy spawn ${at(spawn)} overlaps boss footprint.`,
      };
    } else if (!survey.isFloor(spawn)) {
      yield {
        code: "ENEMY_INVALID_TILE",
        path,
        message: `Enemy spawn ${at(spawn)} must sit on open floor ".".`,
      };
    }
  }
}

function* checkJewelCount(survey: LevelSurvey): Issues {
  const count = survey.tilesOf("J").length;
  if (count !== 0 && count !== 3 && count !== 4) {
    yield {
      code: "INVALID_JEWEL_COUNT",
      path: "grid",
      message: `Level has ${String(count)} Jewels; expected 0, 3, or 4.`,
    };
  }
}

/** Pip must be able to move, and must not be attacked right away. */
function* checkFairStart(survey: LevelSurvey): Issues {
  const { pipStart } = survey;
  if (pipStart === null) {
    return;
  }
  const openNeighbors = neighborsOf(pipStart).filter((cell) =>
    survey.isFreeFloor(cell),
  );
  if (openNeighbors.length < MIN_OPEN_NEIGHBORS) {
    yield {
      code: "PIP_INSUFFICIENT_OPEN_NEIGHBORS",
      path: "grid",
      message: `Pip start ${at(pipStart)} must have at least ${String(MIN_OPEN_NEIGHBORS)} orthogonally adjacent open floor tiles.`,
    };
  }

  for (const [i, spawn] of survey.level.enemies.entries()) {
    const path = `enemies[${String(i)}]`;
    if (survey.isPassable(spawn) && !survey.isReachable(spawn)) {
      yield {
        code: "ENEMY_UNREACHABLE",
        path,
        message: `Enemy spawn ${at(spawn)} is unreachable from Pip.`,
      };
    }
    if (!isInArena(spawn) || (spawn.spawnDelayTicks ?? 0) !== 0) {
      continue;
    }
    const distance =
      Math.abs(spawn.x - pipStart.x) + Math.abs(spawn.y - pipStart.y);
    if (distance < MIN_ENEMY_DISTANCE) {
      yield {
        code: "ENEMY_TOO_CLOSE_TO_PIP",
        path,
        message: `Initial enemy ${at(spawn)} starts at Manhattan distance ${String(distance)} (< ${String(MIN_ENEMY_DISTANCE)}).`,
      };
    }
    if (spawn.archetype === "squid" && survey.hasLineOfSight(spawn, pipStart)) {
      yield {
        code: "SQUID_INITIAL_LOS",
        path,
        message: `Initial Ink Squid ${at(spawn)} has unobstructed line of sight to Pip.`,
      };
    }
  }
}

/** There must be enough to push at the Enemies. The Kraken's ammo respawns. */
function* checkAmmo(survey: LevelSurvey): Issues {
  const { level, boss } = survey;
  if (boss !== undefined) {
    return;
  }
  const bubbles = survey.tilesOf(PUSHABLE_BUBBLE_CHARS).length;
  const required = BUBBLES_PER_ENEMY * level.enemies.length;
  if (bubbles < required) {
    yield {
      code: "INSUFFICIENT_AMMO_FLOOR",
      path: "grid",
      message: `Level has ${String(bubbles)} pushable Bubbles for ${String(level.enemies.length)} enemies; need at least ${String(required)}.`,
    };
  }
  const isFirstLevel =
    level.mode === "classic" && level.act === 1 && level.order === 1;
  if (!isFirstLevel && survey.tilesOf(SPECIAL_AMMO_CHARS).length === 0) {
    yield {
      code: "MISSING_SPECIAL_AMMO",
      path: "grid",
      message:
        "Level must include at least one Bounce Bubble (1/2/3) or Dynamite (d/D).",
    };
  }
}

/** Jewels must not be fused from the start, and Pip must be able to push each of them. */
function* checkJewels(survey: LevelSurvey): Issues {
  const jewels = survey.tilesOf("J");
  const isJewel = (cell: GridCoord): boolean =>
    jewels.some(({ x, y }) => x === cell.x && y === cell.y);
  if (
    jewels.some((jewel) => connectedCells(jewel, isJewel).size >= FUSION_SIZE)
  ) {
    yield {
      code: "CONTIGUOUS_INITIAL_JEWELS",
      path: "grid",
      message:
        "Initial Jewels must not form an orthogonally contiguous group of 3 or more.",
    };
  }

  const canBeEntered = (cell: GridCoord): boolean =>
    survey.isPassable(cell) && survey.isReachable(cell);
  for (const jewel of jewels) {
    const [up, right, down, left] = neighborsOf(jewel).map(canBeEntered);
    const isPushable =
      (left === true && right === true) || (up === true && down === true);
    if (!isPushable) {
      yield {
        code: "UNPUSHABLE_JEWEL",
        path: tilePath("grid", jewel),
        message: `Jewel at ${at(jewel)} is not pushable along any cardinal axis.`,
      };
    }
  }
}

function* checkCurrents(
  survey: LevelSurvey,
  currentGrid: readonly string[],
  path: string,
): Issues {
  if (!hasArenaSize(currentGrid)) {
    yield {
      code: "INVALID_CURRENT_GRID_DIMENSIONS",
      path,
      message: `currentGrid must be exactly ${String(ARENA_WIDTH)}x${String(ARENA_HEIGHT)}.`,
    };
    return;
  }
  for (const { x, y } of survey.tiles) {
    const char = currentGrid[y]?.[x] ?? "";
    if (!VALID_CURRENT_CHARS.includes(char)) {
      yield {
        code: "INVALID_CURRENT_GRID_CHAR",
        path: tilePath(path, { x, y }),
        message: `Invalid currentGrid character "${char}".`,
      };
    } else if (char !== "." && !survey.isPassable({ x, y })) {
      yield {
        code: "CURRENT_ON_OBSTACLE",
        path: tilePath(path, { x, y }),
        message: `Current arrow "${char}" at ${at({ x, y })} overlaps a wall or boss footprint.`,
      };
    }
  }
}

function* checkLevelCurrents(survey: LevelSurvey): Issues {
  const { level } = survey;
  if (level.mode === "showcase" && level.currentGrid !== undefined) {
    yield* checkCurrents(survey, level.currentGrid, "currentGrid");
  }
}

function isReachableFloor(survey: LevelSurvey, cell: GridCoord): boolean {
  return survey.isFreeFloor(cell) && survey.isReachable(cell);
}

function* checkAmmoSpawners(survey: LevelSurvey, boss: BossConfig): Issues {
  if (boss.ammoSpawners.length === 0) {
    yield {
      code: "BOSS_SPAWNER_INVALID",
      path: "boss.ammoSpawners",
      message: "Boss ammoSpawners must contain at least one coordinate.",
    };
  }
  const seen = new Set<string>();
  for (const [i, spawner] of boss.ammoSpawners.entries()) {
    const key = coordKey(spawner.x, spawner.y);
    if (seen.has(key) || !isReachableFloor(survey, spawner)) {
      yield {
        code: "BOSS_SPAWNER_INVALID",
        path: `boss.ammoSpawners[${String(i)}]`,
        message: `Boss ammoSpawner at ${at(spawner)} must be a unique reachable floor tile.`,
      };
    }
    seen.add(key);
  }
}

function* checkSlamLanes(survey: LevelSurvey, boss: BossConfig): Issues {
  for (const laneId of SLAM_LANE_IDS) {
    const lane = boss.slamLanes[laneId];
    if (lane.length === 0) {
      yield {
        code: "BOSS_SLAM_LANE_INVALID",
        path: `boss.slamLanes.${laneId}`,
        message: `Boss slamLane ${laneId} must not be empty.`,
      };
    }
    for (const [i, tile] of lane.entries()) {
      if (!isReachableFloor(survey, tile)) {
        yield {
          code: "BOSS_SLAM_LANE_INVALID",
          path: `boss.slamLanes.${laneId}[${String(i)}]`,
          message: `Boss slamLane ${laneId} tile ${at(tile)} must be a reachable floor tile.`,
        };
      }
    }
  }
}

function* checkBossPhases(survey: LevelSurvey, boss: BossConfig): Issues {
  const phases: readonly BossPhaseConfig[] = boss.phases;
  if (phases.length !== 3) {
    yield {
      code: "BOSS_PHASE_INVALID",
      path: "boss.phases",
      message: "Boss must define exactly 3 phases.",
    };
    return;
  }
  for (const [i, phase] of phases.entries()) {
    const path = `boss.phases[${String(i)}]`;
    if (
      phase.phase !== i + 1 ||
      phase.slamIntervalTicks <= boss.slamTelegraphTicks ||
      phase.ammoPool.length === 0
    ) {
      yield {
        code: "BOSS_PHASE_INVALID",
        path,
        message: `Boss phase ${String(i + 1)} must have ordered phase index, slamIntervalTicks > slamTelegraphTicks, and non-empty ammoPool.`,
      };
    }
    yield* checkCurrents(survey, phase.currentGrid, `${path}.currentGrid`);
    for (const [m, minion] of phase.minionWave.entries()) {
      if (!isReachableFloor(survey, minion)) {
        yield {
          code: "BOSS_MINION_INVALID",
          path: `${path}.minionWave[${String(m)}]`,
          message: `Boss minion at ${at(minion)} must be on a reachable floor tile.`,
        };
      }
    }
  }
}

function* checkBoss(survey: LevelSurvey): Issues {
  const { boss } = survey;
  if (boss !== undefined) {
    yield* checkAmmoSpawners(survey, boss);
    yield* checkSlamLanes(survey, boss);
    yield* checkBossPhases(survey, boss);
  }
}

const CHECKS: readonly ((survey: LevelSurvey) => Issues)[] = [
  checkGridChars,
  checkPipStart,
  checkBossFootprint,
  checkWinCondition,
  checkEnemyTiles,
  checkJewelCount,
  checkFairStart,
  checkAmmo,
  checkJewels,
  checkLevelCurrents,
  checkBoss,
];

/** Validate structural, fairness, and geometry invariants for a LevelDefinition. */
export function validateLevel(level: LevelDefinition): LevelValidationResult {
  if (
    (level.width as number) !== ARENA_WIDTH ||
    (level.height as number) !== ARENA_HEIGHT ||
    !hasArenaSize(level.grid)
  ) {
    return {
      ok: false,
      issues: [
        {
          code: "INVALID_GRID_DIMENSIONS",
          path: "grid",
          message: `Level grid must be exactly ${String(ARENA_WIDTH)}x${String(ARENA_HEIGHT)}.`,
        },
      ],
    };
  }
  const survey = new LevelSurvey(level);
  const issues = CHECKS.flatMap((check) => [...check(survey)]);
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
