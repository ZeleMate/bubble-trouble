import {
  CARDINAL_DIRS,
  clampBonusMultiplier,
  computeBossIdleTicks,
  coordKey,
  DIR_DELTA,
  enemyBasePoints,
  findSafeRespawnBfs,
  inBounds,
  initialBouncesForKind,
  isWalkableCell,
  parseCurrentGrid,
} from "../grid.js";
import { pickOne } from "../prng.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  EXTRA_LIFE_FIRST_SCORE,
  EXTRA_LIFE_SECOND_SCORE,
  EXTRA_LIFE_STEP_SCORE,
  type RulesConfig,
  type RulesOverrides,
} from "../rules.js";
import type {
  ArenaState,
  BonusMultiplier,
  BossConfig,
  BossSlamLaneId,
  BossState,
  BubbleKind,
  CardinalDir,
  CurrentDir,
  DrifterState,
  EnemyArchetype,
  EnemyLifecycleState,
  EnemyTelegraphKind,
  GameMode,
  GridCoord,
  Intent,
  LevelDefinition,
  LevelTheme,
  MusicTrackId,
  PearlLetter,
  RunPhase,
  RunState,
  SimEvent,
} from "../types.js";

const BOSS_HIT_POINTS = 1_000;
const BOSS_DEFEAT_POINTS = 5_000;

export interface MutablePipState {
  x: number;
  y: number;
  facing: CardinalDir;
  alive: boolean;
  invulnTicks: number;
  invisTicks: number;
  pushCooldownTicks: number;
  pushBufferTicks: number;
  pushBufferedDir: CardinalDir | null;
}

export interface MutableRestingBubble {
  readonly entityId: number;
  readonly kind: BubbleKind;
  readonly x: number;
  readonly y: number;
  fuseTicksRemaining: number | undefined;
}

export interface MutableSlidingBubble {
  readonly entityId: number;
  readonly kind: BubbleKind;
  x: number;
  y: number;
  dir: CardinalDir;
  remainingBounces: number;
  launchGraceTicks: number;
  readonly startMultiplier: BonusMultiplier;
  slideKills: number;
  currentDeflections: number;
  fuseTicksRemaining: number | undefined;
}

export interface MutableEnemyState {
  readonly entityId: number;
  readonly archetype: EnemyArchetype;
  state: EnemyLifecycleState;
  x: number;
  y: number;
  dir: CardinalDir;
  stateTicks: number;
  cooldownTicks: number;
  telegraphKind: EnemyTelegraphKind | undefined;
  telegraphTicksRemaining: number | undefined;
  pushTarget: GridCoord | undefined;
}

export interface MutableInkTrapState {
  readonly entityId: number;
  x: number;
  y: number;
  dir: CardinalDir;
  hasBounced: boolean;
  readonly ownerId: number;
}

export type MutableDrifterState =
  | {
      readonly entityId: number;
      readonly kind: "pearl";
      readonly letter: PearlLetter;
      x: number;
      y: number;
      readonly spawnTick: number;
    }
  | {
      readonly entityId: number;
      readonly kind: "freeze" | "invis";
      x: number;
      y: number;
      readonly spawnTick: number;
    };

export interface MutableExplosionTile {
  readonly x: number;
  readonly y: number;
  ticksRemaining: number;
  isCore: boolean;
}

export interface BubbleSweep {
  readonly bubble: MutableSlidingBubble;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly launchGraceActive: boolean;
}

export interface InkTrapSweep {
  readonly trap: MutableInkTrapState;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly hasBounced: boolean;
}

export interface PendingDetonation {
  readonly entityId: number;
  readonly kind: "dynamite_std" | "dynamite_super";
  readonly x: number;
  readonly y: number;
}

export interface MutableBossSlamState {
  status: "idle" | "telegraphing" | "striking";
  activeLanes: BossSlamLaneId[];
  ticksRemaining: number;
}

export interface MutableBossState {
  readonly kind: "abyssal_kraken";
  readonly anchorX: number;
  readonly anchorY: number;
  readonly width: number;
  readonly height: number;
  hp: number;
  readonly maxHp: 3;
  phase: 1 | 2 | 3;
  shieldTicks: number;
  slamState: MutableBossSlamState;
  ammoSpawnTimerTicks: number;
  nextAmmoSpawnerIndex: number;
  nextAmmoPoolIndex: number;
}

export interface PendingBossBubbleHit {
  readonly bubble: MutableSlidingBubble;
  readonly hitX: number;
  readonly hitY: number;
  readonly isRicocheted: boolean;
}

export interface TickContext {
  readonly mode: GameMode;
  act: 1 | 2 | 3 | 4 | undefined;
  phase: RunPhase;
  readonly rulesVersion: string;
  rules: RulesConfig;
  readonly levels: readonly LevelDefinition[];
  readonly runRulesOverrides: RulesOverrides | undefined;
  levelIndex: number;
  levelId: string;
  score: number;
  lives: number;
  nextExtraLifeScore: number;
  bonusMultiplier: BonusMultiplier;
  pearlProgress: PearlLetter[];
  rngState: number;
  tick: number;
  phaseTicksRemaining: number;
  theme: LevelTheme;
  musicTrack: MusicTrackId;
  walls: boolean[][];
  pipSpawn: GridCoord;
  pip: MutablePipState;
  resting: (MutableRestingBubble | null)[][];
  sliding: MutableSlidingBubble[];
  enemies: MutableEnemyState[];
  inkTraps: MutableInkTrapState[];
  drifters: MutableDrifterState[];
  explosions: MutableExplosionTile[];
  drifterSpawnTimerTicks: number;
  levelTicksRemaining: number;
  parTicks: number;
  parTimeBonus: number;
  nextEntityId: number;
  currentGrid: CurrentDir[][] | undefined;
  boss: MutableBossState | undefined;
  bossConfig: BossConfig | undefined;
  readonly intent: Intent;
  readonly events: SimEvent[];
  pipMoveDir: CardinalDir | null;
  readonly bubbleSweeps: BubbleSweep[];
  readonly inkTrapSweeps: InkTrapSweep[];
  readonly immediateDetonations: PendingDetonation[];
  readonly stoppedJewels: GridCoord[];
  readonly justLaunchedBubbleIds: Set<number>;
  readonly pendingBossBubbleHits: PendingBossBubbleHit[];
  pipDiedThisTick: boolean;
  enteredPhaseThisTick: boolean;
}

/** Clone a readonly RunState into a mutable per-tick working context. */
export function createTickContext(
  state: Readonly<RunState>,
  intent: Intent,
): TickContext {
  const { arena } = state;
  const walls: boolean[][] = [];
  const resting: (MutableRestingBubble | null)[][] = [];

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    const wallRow = arena.walls[y] ?? [];
    const restRow = arena.bubbles.resting[y] ?? [];
    walls.push([...wallRow]);
    resting.push(
      restRow.map((b) =>
        b === null
          ? null
          : {
              entityId: b.entityId,
              kind: b.kind,
              x: b.x,
              y: b.y,
              fuseTicksRemaining: b.fuseTicksRemaining,
            },
      ),
    );
  }

  const currentLevel = state.levels[state.levelIndex];
  const bossConfig =
    currentLevel?.mode === "showcase" ? currentLevel.boss : undefined;

  return {
    mode: state.mode,
    act: state.mode === "classic" ? state.act : undefined,
    phase: state.phase,
    rulesVersion: state.rulesVersion,
    rules: state.rules,
    levels: state.levels,
    runRulesOverrides: state.runRulesOverrides,
    levelIndex: state.levelIndex,
    levelId: state.levelId,
    score: state.score,
    lives: state.lives,
    nextExtraLifeScore: state.nextExtraLifeScore,
    bonusMultiplier: state.bonusMultiplier,
    pearlProgress: [...state.pearlProgress],
    rngState: state.rngState,
    tick: state.tick,
    phaseTicksRemaining: state.phaseTicksRemaining,
    theme: arena.theme,
    musicTrack: arena.musicTrack,
    walls,
    pipSpawn: { ...arena.pipSpawn },
    pip: { ...arena.pip },
    resting,
    sliding: arena.bubbles.sliding.map((b) => ({
      entityId: b.entityId,
      kind: b.kind,
      x: b.x,
      y: b.y,
      dir: b.dir,
      remainingBounces: b.remainingBounces,
      launchGraceTicks: b.launchGraceTicks,
      startMultiplier: b.startMultiplier,
      slideKills: b.slideKills,
      currentDeflections: b.currentDeflections,
      fuseTicksRemaining: b.fuseTicksRemaining,
    })),
    enemies: arena.enemies.map((e) => ({
      entityId: e.entityId,
      archetype: e.archetype,
      state: e.state,
      x: e.x,
      y: e.y,
      dir: e.dir,
      stateTicks: e.stateTicks,
      cooldownTicks: e.cooldownTicks,
      telegraphKind: e.telegraphKind,
      telegraphTicksRemaining: e.telegraphTicksRemaining,
      pushTarget: e.pushTarget !== undefined ? { ...e.pushTarget } : undefined,
    })),
    inkTraps: arena.inkTraps.map((t) => ({ ...t })),
    drifters: arena.drifters.map((d) => ({ ...d })),
    explosions: arena.explosions.map((ex) => ({ ...ex })),
    drifterSpawnTimerTicks: arena.drifterSpawnTimerTicks,
    levelTicksRemaining: arena.levelTicksRemaining,
    parTicks: arena.parTicks,
    parTimeBonus: arena.parTimeBonus,
    nextEntityId: arena.nextEntityId,
    currentGrid:
      arena.currentGrid !== undefined
        ? arena.currentGrid.map((row) => [...row])
        : undefined,
    boss:
      arena.boss !== undefined
        ? {
            ...arena.boss,
            slamState: {
              status: arena.boss.slamState.status,
              activeLanes: [...arena.boss.slamState.activeLanes],
              ticksRemaining: arena.boss.slamState.ticksRemaining,
            },
          }
        : undefined,
    bossConfig,
    intent,
    events: [],
    pipMoveDir: null,
    bubbleSweeps: [],
    inkTrapSweeps: [],
    immediateDetonations: [],
    stoppedJewels: [],
    justLaunchedBubbleIds: new Set<number>(),
    pendingBossBubbleHits: [],
    pipDiedThisTick: false,
    enteredPhaseThisTick: false,
  };
}

/** Add points and award any crossed 10k / 40k / +40k extra-life score milestones. */
export function addScore(ctx: TickContext, points: number): void {
  if (points <= 0) {
    return;
  }
  ctx.score += points;
  while (ctx.score >= ctx.nextExtraLifeScore) {
    ctx.lives += 1;
    ctx.events.push({
      type: "extraLife",
      tick: ctx.tick,
      lives: ctx.lives,
      reason: "score_threshold",
    });
    if (ctx.nextExtraLifeScore === EXTRA_LIFE_FIRST_SCORE) {
      ctx.nextExtraLifeScore = EXTRA_LIFE_SECOND_SCORE;
    } else {
      ctx.nextExtraLifeScore += EXTRA_LIFE_STEP_SCORE;
    }
  }
}

/** Mark Pip dead during the current tick and emit pipDied once. */
export function killPip(
  ctx: TickContext,
  cause: "enemy" | "bubble" | "blast" | "ink_trap" | "tentacle_slam",
): void {
  if (!ctx.pip.alive) {
    return;
  }
  ctx.pip.alive = false;
  ctx.pipDiedThisTick = true;
  ctx.events.push({
    type: "pipDied",
    tick: ctx.tick,
    x: ctx.pip.x,
    y: ctx.pip.y,
    cause,
  });
}

/** Trap all active Enemies in ascending entityId order. */
export function trapActiveEnemies(
  ctx: TickContext,
  source: "ink_trap" | "freeze" | "jewel_fusion" | "pearl",
): void {
  const ordered = [...ctx.enemies].sort((a, b) => a.entityId - b.entityId);
  for (const enemy of ordered) {
    if (enemy.state !== "active") {
      continue;
    }
    enemy.state = "trapped";
    enemy.stateTicks = ctx.rules.trappedTicks;
    enemy.telegraphKind = undefined;
    enemy.telegraphTicksRemaining = undefined;
    enemy.pushTarget = undefined;
    ctx.events.push({
      type: "enemyTrapped",
      tick: ctx.tick,
      entityId: enemy.entityId,
      archetype: enemy.archetype,
      x: enemy.x,
      y: enemy.y,
      source,
    });
  }
}

/** Eliminate an Enemy and award single-kill or single-slide multi-kill combo points. */
export function awardEnemyKill(
  ctx: TickContext,
  enemy: MutableEnemyState,
  comboCount: number,
  startMultiplier?: BonusMultiplier,
): void {
  if (enemy.state === "eliminated") {
    return;
  }
  enemy.state = "eliminated";
  enemy.telegraphKind = undefined;
  enemy.telegraphTicksRemaining = undefined;
  enemy.pushTarget = undefined;

  const base = enemyBasePoints(enemy.archetype);
  const baseMult = startMultiplier ?? ctx.bonusMultiplier;
  let points: number;

  if (comboCount === 2) {
    points = base * 2 * ctx.bonusMultiplier;
  } else if (comboCount === 3) {
    ctx.bonusMultiplier = clampBonusMultiplier(
      Math.max(ctx.bonusMultiplier, baseMult + 1, 2),
    );
    points = base * ctx.bonusMultiplier;
  } else if (comboCount === 4) {
    ctx.bonusMultiplier = clampBonusMultiplier(
      Math.max(ctx.bonusMultiplier, baseMult + 2, 3),
    );
    points = base * ctx.bonusMultiplier;
  } else if (comboCount >= 5) {
    ctx.bonusMultiplier = 5;
    points = base * ctx.bonusMultiplier;
  } else {
    points = base * ctx.bonusMultiplier;
  }

  addScore(ctx, points);
  ctx.events.push({
    type: "enemyCrushed",
    tick: ctx.tick,
    entityId: enemy.entityId,
    archetype: enemy.archetype,
    x: enemy.x,
    y: enemy.y,
    points,
    comboCount,
    multiplier: ctx.bonusMultiplier,
  });
}

/** Find a resting bubble at integer coordinates, if any. */
export function getRestingBubble(
  ctx: TickContext,
  x: number,
  y: number,
): MutableRestingBubble | null {
  if (!inBounds(x, y)) {
    return null;
  }
  return ctx.resting[y]?.[x] ?? null;
}

/** Remove a resting bubble at (x, y). */
export function clearRestingBubble(
  ctx: TickContext,
  x: number,
  y: number,
): void {
  const row = ctx.resting[y];
  if (row !== undefined && x >= 0 && x < ARENA_WIDTH) {
    row[x] = null;
  }
}

/** Attempt to push a resting Bubble in `dir`, applying blocked-push or launch rules. */
export function tryPushBubble(
  ctx: TickContext,
  bubble: MutableRestingBubble,
  dir: CardinalDir,
  isPip: boolean,
): void {
  const delta = DIR_DELTA[dir];
  const bx = bubble.x + delta.x;
  const by = bubble.y + delta.y;

  if (isWalkableCell(ctx.walls, ctx.resting, bx, by, ctx.boss)) {
    clearRestingBubble(ctx, bubble.x, bubble.y);
    ctx.justLaunchedBubbleIds.add(bubble.entityId);
    ctx.sliding.push({
      entityId: bubble.entityId,
      kind: bubble.kind,
      x: bubble.x,
      y: bubble.y,
      dir,
      remainingBounces: initialBouncesForKind(bubble.kind),
      launchGraceTicks: isPip ? ctx.rules.launchGraceTicks : 0,
      startMultiplier: ctx.bonusMultiplier,
      slideKills: 0,
      currentDeflections: 0,
      fuseTicksRemaining: bubble.fuseTicksRemaining,
    });
    ctx.events.push({
      type: "bubblePushed",
      tick: ctx.tick,
      entityId: bubble.entityId,
      kind: bubble.kind,
      x: bubble.x,
      y: bubble.y,
      dir,
    });
    return;
  }

  if (bubble.kind === "clear") {
    clearRestingBubble(ctx, bubble.x, bubble.y);
    const incubating = ctx.enemies.find(
      (e) =>
        e.state === "incubating" &&
        Math.round(e.x) === bubble.x &&
        Math.round(e.y) === bubble.y,
    );
    let points = 1;
    if (incubating !== undefined) {
      incubating.state = "eliminated";
      points = 50;
    }
    addScore(ctx, points);
    ctx.events.push({
      type: "bubblePopped",
      tick: ctx.tick,
      entityId: bubble.entityId,
      kind: bubble.kind,
      x: bubble.x,
      y: bubble.y,
      points,
      reason: "blocked_push",
    });
    return;
  }

  if (bubble.kind === "dynamite_std" || bubble.kind === "dynamite_super") {
    if (bubble.fuseTicksRemaining === undefined) {
      bubble.fuseTicksRemaining = ctx.rules.dynamiteFuseTicks;
      ctx.events.push({
        type: "dynamiteFuseLit",
        tick: ctx.tick,
        entityId: bubble.entityId,
        kind: bubble.kind,
        x: bubble.x,
        y: bubble.y,
        fuseTicks: ctx.rules.dynamiteFuseTicks,
      });
      return;
    }
    ctx.events.push({
      type: "bubblePushBlocked",
      tick: ctx.tick,
      entityId: bubble.entityId,
      kind: bubble.kind,
      x: bubble.x,
      y: bubble.y,
      dir,
    });
    return;
  }

  ctx.events.push({
    type: "bubblePushBlocked",
    tick: ctx.tick,
    entityId: bubble.entityId,
    kind: bubble.kind,
    x: bubble.x,
    y: bubble.y,
    dir,
  });
}

/** Collect all integer coordinates currently occupied by non-eliminated enemies. */
export function getOccupiedEnemyCoords(ctx: TickContext): Set<string> {
  const occupied = new Set<string>();
  for (const enemy of ctx.enemies) {
    if (enemy.state !== "eliminated") {
      occupied.add(coordKey(Math.round(enemy.x), Math.round(enemy.y)));
    }
  }
  return occupied;
}

/** Collect all tile coordinates for the Boss's currently active Tentacle Slam lanes. */
export function getActiveSlamTiles(ctx: TickContext): GridCoord[] {
  const { boss, bossConfig } = ctx;
  if (boss === undefined || bossConfig === undefined) {
    return [];
  }
  const tiles: GridCoord[] = [];
  for (const laneId of boss.slamState.activeLanes) {
    tiles.push(...bossConfig.slamLanes[laneId]);
  }
  return tiles;
}

/** Apply 1 damage to the Abyssal Kraken, clearing active blasts/traps and advancing phase or victory. */
export function damageBoss(
  ctx: TickContext,
  source: "ricochet_bubble" | "dynamite_blast",
  hitX: number,
  hitY: number,
): void {
  const boss = ctx.boss;
  if (boss === undefined || boss.hp <= 0 || boss.shieldTicks > 0) {
    return;
  }

  boss.hp -= 1;
  addScore(ctx, BOSS_HIT_POINTS);
  ctx.events.push({
    type: "bossDamaged",
    tick: ctx.tick,
    hpRemaining: boss.hp,
    source,
    x: hitX,
    y: hitY,
  });

  ctx.explosions = [];
  ctx.inkTraps = [];
  ctx.inkTrapSweeps.length = 0;

  if (boss.hp <= 0) {
    boss.hp = 0;
    boss.shieldTicks = 0;
    boss.slamState = {
      status: "idle",
      activeLanes: [],
      ticksRemaining: 0,
    };
    for (const enemy of ctx.enemies) {
      if (enemy.state !== "eliminated") {
        enemy.state = "eliminated";
        enemy.telegraphKind = undefined;
        enemy.telegraphTicksRemaining = undefined;
        enemy.pushTarget = undefined;
      }
    }
    addScore(ctx, BOSS_DEFEAT_POINTS);
    ctx.events.push({
      type: "bossDefeated",
      tick: ctx.tick,
      score: ctx.score,
    });
    return;
  }

  const nextPhase = Math.max(1, Math.min(3, boss.maxHp - boss.hp + 1)) as
    1 | 2 | 3;
  const bossCfg = ctx.bossConfig;
  const nextPhaseCfg = bossCfg?.phases[nextPhase - 1];

  boss.phase = nextPhase;
  boss.shieldTicks = bossCfg?.shieldTicks ?? 60;
  boss.slamState = {
    status: "idle",
    activeLanes: [],
    ticksRemaining:
      bossCfg !== undefined && nextPhaseCfg !== undefined
        ? computeBossIdleTicks(bossCfg, nextPhaseCfg)
        : 120,
  };
  ctx.events.push({
    type: "bossPhaseChanged",
    tick: ctx.tick,
    phase: nextPhase,
  });

  if (nextPhaseCfg === undefined) {
    return;
  }

  ctx.currentGrid = parseCurrentGrid(nextPhaseCfg.currentGrid);
  ctx.events.push({
    type: "currentsShifted",
    tick: ctx.tick,
    phase: nextPhase,
  });

  for (const spawn of nextPhaseCfg.minionWave) {
    const delay = spawn.spawnDelayTicks ?? 0;
    let sx = spawn.x;
    let sy = spawn.y;
    if (
      delay === 0 &&
      !isWalkableCell(ctx.walls, ctx.resting, sx, sy, ctx.boss)
    ) {
      const safe = findSafeRespawnBfs(
        ctx.walls,
        ctx.resting,
        { x: sx, y: sy },
        getOccupiedEnemyCoords(ctx),
        ctx.boss,
      );
      sx = safe.x;
      sy = safe.y;
    }

    const openDirs: CardinalDir[] = [];
    for (const dir of CARDINAL_DIRS) {
      const delta = DIR_DELTA[dir];
      if (
        isWalkableCell(
          ctx.walls,
          ctx.resting,
          sx + delta.x,
          sy + delta.y,
          ctx.boss,
        )
      ) {
        openDirs.push(dir);
      }
    }
    const picked = pickOne(
      ctx.rngState,
      openDirs.length > 0 ? openDirs : CARDINAL_DIRS,
    );
    ctx.rngState = picked.nextState;

    const entityId = ctx.nextEntityId;
    ctx.nextEntityId += 1;
    ctx.enemies.push({
      entityId,
      archetype: spawn.archetype,
      state: delay > 0 ? "incubating" : "active",
      x: sx,
      y: sy,
      dir: picked.value,
      stateTicks: delay,
      cooldownTicks: 0,
      telegraphKind: undefined,
      telegraphTicksRemaining: undefined,
      pushTarget: undefined,
    });
  }
}

/** Materialize an immutable RunState snapshot from TickContext. */
export function finalizeRunState(ctx: TickContext): RunState {
  const arena: ArenaState = {
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    theme: ctx.theme,
    musicTrack: ctx.musicTrack,
    walls: ctx.walls,
    pipSpawn: ctx.pipSpawn,
    pip: { ...ctx.pip },
    bubbles: {
      resting: ctx.resting.map((row) =>
        row.map((b) =>
          b === null
            ? null
            : {
                entityId: b.entityId,
                kind: b.kind,
                x: b.x,
                y: b.y,
                ...(b.fuseTicksRemaining !== undefined
                  ? { fuseTicksRemaining: b.fuseTicksRemaining }
                  : {}),
              },
        ),
      ),
      sliding: ctx.sliding.map((b) => ({
        entityId: b.entityId,
        kind: b.kind,
        x: b.x,
        y: b.y,
        dir: b.dir,
        remainingBounces: b.remainingBounces,
        launchGraceTicks: b.launchGraceTicks,
        startMultiplier: b.startMultiplier,
        slideKills: b.slideKills,
        currentDeflections: b.currentDeflections,
        ...(b.fuseTicksRemaining !== undefined
          ? { fuseTicksRemaining: b.fuseTicksRemaining }
          : {}),
      })),
    },
    enemies: ctx.enemies.map((e) => ({
      entityId: e.entityId,
      archetype: e.archetype,
      state: e.state,
      x: e.x,
      y: e.y,
      dir: e.dir,
      stateTicks: e.stateTicks,
      cooldownTicks: e.cooldownTicks,
      ...(e.telegraphKind !== undefined
        ? { telegraphKind: e.telegraphKind }
        : {}),
      ...(e.telegraphTicksRemaining !== undefined
        ? { telegraphTicksRemaining: e.telegraphTicksRemaining }
        : {}),
      ...(e.pushTarget !== undefined ? { pushTarget: e.pushTarget } : {}),
    })),
    inkTraps: ctx.inkTraps.map((t) => ({ ...t })),
    drifters: ctx.drifters.map((d): DrifterState => ({ ...d })),
    explosions: ctx.explosions.map((ex) => ({ ...ex })),
    drifterSpawnTimerTicks: ctx.drifterSpawnTimerTicks,
    levelTicksRemaining: ctx.levelTicksRemaining,
    parTicks: ctx.parTicks,
    parTimeBonus: ctx.parTimeBonus,
    nextEntityId: ctx.nextEntityId,
    ...(ctx.currentGrid !== undefined
      ? { currentGrid: ctx.currentGrid.map((row) => [...row]) }
      : {}),
    ...(ctx.boss !== undefined
      ? {
          boss: {
            kind: ctx.boss.kind,
            anchorX: ctx.boss.anchorX,
            anchorY: ctx.boss.anchorY,
            width: ctx.boss.width,
            height: ctx.boss.height,
            hp: ctx.boss.hp,
            maxHp: ctx.boss.maxHp,
            phase: ctx.boss.phase,
            shieldTicks: ctx.boss.shieldTicks,
            slamState: {
              status: ctx.boss.slamState.status,
              activeLanes: [...ctx.boss.slamState.activeLanes],
              ticksRemaining: ctx.boss.slamState.ticksRemaining,
            },
            ammoSpawnTimerTicks: ctx.boss.ammoSpawnTimerTicks,
            nextAmmoSpawnerIndex: ctx.boss.nextAmmoSpawnerIndex,
            nextAmmoPoolIndex: ctx.boss.nextAmmoPoolIndex,
          } satisfies BossState,
        }
      : {}),
  };

  const base = {
    phase: ctx.phase,
    rulesVersion: ctx.rulesVersion,
    rules: ctx.rules,
    levels: ctx.levels,
    ...(ctx.runRulesOverrides !== undefined
      ? { runRulesOverrides: ctx.runRulesOverrides }
      : {}),
    levelIndex: ctx.levelIndex,
    levelId: ctx.levelId,
    score: ctx.score,
    lives: ctx.lives,
    nextExtraLifeScore: ctx.nextExtraLifeScore,
    bonusMultiplier: ctx.bonusMultiplier,
    pearlProgress: ctx.pearlProgress,
    rngState: ctx.rngState,
    tick: ctx.tick,
    phaseTicksRemaining: ctx.phaseTicksRemaining,
    arena,
  } as const;

  if (ctx.mode === "classic") {
    return {
      ...base,
      mode: "classic",
      act: ctx.act ?? 1,
    };
  }

  return {
    ...base,
    mode: "showcase",
  };
}
