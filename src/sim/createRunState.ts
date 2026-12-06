import {
  CARDINAL_DIRS,
  DIR_DELTA,
  computeBossIdleTicks,
  isWalkableCell,
  parseCurrentGrid,
} from "./grid.js";
import { normalizeSeed, pickOne } from "./prng.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  EXTRA_LIFE_FIRST_SCORE,
  INITIAL_LIVES,
  SIM_RULES_VERSION,
  createRulesConfig,
  type RulesConfig,
  type RulesOverrides,
} from "./rules.js";
import type {
  ArenaState,
  BossState,
  BubbleKind,
  CardinalDir,
  CreateInitialRunStateOptions,
  CurrentDir,
  EnemyState,
  GridCoord,
  LevelDefinition,
  RestingBubble,
  RunState,
} from "./types.js";

function charToBubbleKind(ch: string): BubbleKind | null {
  switch (ch) {
    case "c":
      return "clear";
    case "1":
      return "bounce1";
    case "2":
      return "bounce2";
    case "3":
      return "bounce3";
    case "d":
      return "dynamite_std";
    case "D":
      return "dynamite_super";
    case "J":
      return "jewel";
    default:
      return null;
  }
}

export interface BuildArenaResult {
  readonly arena: ArenaState;
  readonly rngState: number;
}

/** Build a fresh ArenaState from a LevelDefinition using deterministic seeded PRNG. */
export function buildArenaFromLevel(
  level: LevelDefinition,
  rules: RulesConfig,
  seedState: number,
): BuildArenaResult {
  let rngState = normalizeSeed(seedState);
  let nextEntityId = 1;

  const walls: boolean[][] = [];
  const resting: (RestingBubble | null)[][] = [];
  let pipSpawn: GridCoord | null = null;

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    const row = level.grid[y] ?? "";
    const wallRow: boolean[] = [];
    const bubbleRow: (RestingBubble | null)[] = [];

    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const ch = row[x] ?? ".";
      if (ch === "#") {
        wallRow.push(true);
        bubbleRow.push(null);
        continue;
      }

      wallRow.push(false);
      if (ch === "P") {
        pipSpawn = { x, y };
        bubbleRow.push(null);
        continue;
      }

      const kind = charToBubbleKind(ch);
      if (kind !== null) {
        bubbleRow.push({
          entityId: nextEntityId,
          kind,
          x,
          y,
        });
        nextEntityId += 1;
      } else {
        bubbleRow.push(null);
      }
    }

    walls.push(wallRow);
    resting.push(bubbleRow);
  }

  if (pipSpawn === null) {
    throw new RangeError(
      `Level "${level.id}" is missing a Pip start "P" tile.`,
    );
  }

  const bossConfig = level.mode === "showcase" ? level.boss : undefined;
  let boss: BossState | undefined;
  if (bossConfig !== undefined) {
    const phase1Cfg = bossConfig.phases[0];
    boss = {
      kind: bossConfig.kind,
      anchorX: bossConfig.anchorX,
      anchorY: bossConfig.anchorY,
      width: bossConfig.width,
      height: bossConfig.height,
      hp: bossConfig.maxHp,
      maxHp: bossConfig.maxHp,
      phase: 1,
      shieldTicks: 0,
      slamState: {
        status: "idle",
        activeLanes: [],
        ticksRemaining: computeBossIdleTicks(bossConfig, phase1Cfg),
      },
      ammoSpawnTimerTicks: bossConfig.refillIntervalTicks,
      nextAmmoSpawnerIndex: 0,
      nextAmmoPoolIndex: 0,
    };
  }

  let currentGrid: CurrentDir[][] | undefined;
  if (level.mode === "showcase") {
    const rawCurrentGrid =
      bossConfig?.phases[0].currentGrid ?? level.currentGrid;
    if (rawCurrentGrid !== undefined) {
      currentGrid = parseCurrentGrid(rawCurrentGrid);
    }
  }

  const enemies: EnemyState[] = [];
  for (const spawn of level.enemies) {
    const openDirs: CardinalDir[] = [];
    for (const dir of CARDINAL_DIRS) {
      const delta = DIR_DELTA[dir];
      if (
        isWalkableCell(
          walls,
          resting,
          spawn.x + delta.x,
          spawn.y + delta.y,
          boss,
        )
      ) {
        openDirs.push(dir);
      }
    }

    const picked = pickOne(
      rngState,
      openDirs.length > 0 ? openDirs : CARDINAL_DIRS,
    );
    rngState = picked.nextState;

    const delay = spawn.spawnDelayTicks ?? 0;
    enemies.push({
      entityId: nextEntityId,
      archetype: spawn.archetype,
      state: delay > 0 ? "incubating" : "active",
      x: spawn.x,
      y: spawn.y,
      dir: picked.value,
      stateTicks: delay,
      cooldownTicks: 0,
    });
    nextEntityId += 1;
  }

  const parTicks = Math.round(level.parSeconds * rules.tickRateHz);

  const arena: ArenaState = {
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    theme: level.theme,
    musicTrack: level.musicTrack,
    walls,
    pipSpawn,
    pip: {
      x: pipSpawn.x,
      y: pipSpawn.y,
      facing: "up",
      alive: true,
      invulnTicks: 0,
      invisTicks: 0,
      pushCooldownTicks: 0,
      pushBufferTicks: 0,
      pushBufferedDir: null,
    },
    bubbles: {
      resting,
      sliding: [],
    },
    enemies,
    inkTraps: [],
    drifters: [],
    explosions: [],
    drifterSpawnTimerTicks: rules.drifterSpawnTicks,
    levelTicksRemaining: parTicks,
    parTicks,
    parTimeBonus: level.parTimeBonus,
    nextEntityId,
    ...(currentGrid !== undefined ? { currentGrid } : {}),
    ...(boss !== undefined ? { boss } : {}),
  };

  return { arena, rngState };
}

/** Merge level and run rules overrides cleanly for a given LevelDefinition. */
export function resolveEffectiveRules(
  level: LevelDefinition,
  runRulesOverrides?: RulesOverrides,
): RulesConfig {
  if (level.rulesOverrides === undefined && runRulesOverrides === undefined) {
    return createRulesConfig();
  }
  return createRulesConfig({
    ...level.rulesOverrides,
    ...runRulesOverrides,
  });
}

/** Create the initial RunState for a Classic or Showcase campaign. */
export function createInitialRunState(
  levels: readonly LevelDefinition[],
  options: CreateInitialRunStateOptions,
): RunState {
  if (levels.length === 0) {
    throw new RangeError("createInitialRunState requires at least one level.");
  }

  const startLevelIndex = options.startLevelIndex ?? 0;
  const level =
    Number.isInteger(startLevelIndex) && startLevelIndex >= 0
      ? levels[startLevelIndex]
      : undefined;
  if (level === undefined) {
    throw new RangeError(
      `startLevelIndex ${String(startLevelIndex)} is out of bounds for ${String(levels.length)} levels.`,
    );
  }
  if (level.mode !== options.mode) {
    throw new RangeError(
      `Level "${level.id}" has mode "${level.mode}", expected "${options.mode}".`,
    );
  }

  const rules = resolveEffectiveRules(level, options.rulesOverrides);
  const { arena, rngState } = buildArenaFromLevel(level, rules, options.seed);
  const phase = rules.readyTicks > 0 ? "ready" : "playing";

  const base = {
    phase,
    rulesVersion: SIM_RULES_VERSION,
    rules,
    levels: [...levels],
    ...(options.rulesOverrides !== undefined
      ? { runRulesOverrides: options.rulesOverrides }
      : {}),
    levelIndex: startLevelIndex,
    levelId: level.id,
    score: 0,
    lives: INITIAL_LIVES,
    nextExtraLifeScore: EXTRA_LIFE_FIRST_SCORE,
    bonusMultiplier: 1,
    pearlProgress: [],
    rngState,
    tick: 0,
    phaseTicksRemaining: rules.readyTicks,
    arena,
  } as const;

  if (level.mode === "classic") {
    return {
      ...base,
      mode: "classic",
      act: level.act,
    };
  }

  return {
    ...base,
    mode: "showcase",
  };
}
