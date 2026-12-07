import { z } from "zod";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  AgentPlanSchema,
  AgentPlanStepSchema,
  BossAmmoKindSchema,
  EnemyArchetypeSchema,
  GridCoordSchema,
  LevelThemeSchema,
  MAX_AGENT_PLAN_JSON_BYTES,
  MAX_STRATEGY_PROMPT_LENGTH,
  MusicTrackIdSchema,
  RulesOverridesSchema,
  SIM_TICK_RATE_HZ,
  parseLevelDefinition,
  type ArenaState,
  type BossState,
  type CurrentDir,
  type EnemyState,
  type LevelDefinition,
  type RestingBubble,
  type RulesConfig,
  type RulesOverrides,
  type RunState,
  type SimEvent,
  type SlidingBubble,
} from "../index.js";

export const MAX_BRIDGE_LINE_BYTES = 512 * 1024;
export const MAX_RAW_PLAN_BYTES = MAX_AGENT_PLAN_JSON_BYTES;
export const MAX_STEP_TICKS = 6_000;
export const MAX_RECENT_EVENTS_INPUT = 64;
export const MAX_RETURNED_EVENTS = 256;
export const MAX_STRATEGY_INPUT_LENGTH = MAX_STRATEGY_PROMPT_LENGTH * 4;

const NonNegIntSchema = z.number().int().nonnegative();
const PosIntSchema = z.number().int().positive();
const FiniteNumSchema = z.number();

export const CardinalDirSchema = z.enum(["up", "down", "left", "right"]);
export const GameModeSchema = z.enum(["classic", "showcase"]);
export const RunPhaseSchema = z.enum([
  "ready",
  "playing",
  "player_dying",
  "level_clear",
  "run_won",
  "game_over",
]);
export const BonusMultiplierSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);
export const ClassicActSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export const BossPhaseSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);
export const PearlLetterSchema = z.enum(["P", "E", "A", "R", "L"]);
export const BubbleKindSchema = z.enum([
  "clear",
  "bounce1",
  "bounce2",
  "bounce3",
  "dynamite_std",
  "dynamite_super",
  "jewel",
]);
export const EnemyLifecycleSchema = z.enum([
  "incubating",
  "active",
  "trapped",
  "eliminated",
]);
export const EnemyTelegraphKindSchema = z.enum(["push", "spit"]);
export const DrifterKindSchema = z.enum(["pearl", "freeze", "invis"]);
export const BossSlamLaneIdSchema = z.enum(["N", "S", "W", "E"]);

export const RulesConfigSchema = z
  .object({
    tickRateHz: z.literal(SIM_TICK_RATE_HZ),
    pipSpeed: z.number().min(0.1).max(100),
    bubbleSpeed: z.number().positive(),
    urchinSpeed: z.number().positive(),
    crabSpeed: z.number().positive(),
    squidSpeed: z.number().positive(),
    jellySpeed: z.number().positive(),
    enemySpeedScale: z.number().positive(),
    inkTrapSpeed: z.number().positive(),
    drifterSpeed: z.number().positive(),
    cornerSnapWindow: z.number().nonnegative(),
    cornerAssistMode: z.literal("smooth"),
    pushBufferTicks: NonNegIntSchema,
    pushCooldownTicks: NonNegIntSchema,
    pushAlignTolerance: z.number().nonnegative(),
    launchGraceTicks: NonNegIntSchema,
    actorHitRadius: z.number().positive(),
    bubbleHitRadius: z.number().positive(),
    readyTicks: NonNegIntSchema,
    playerDyingTicks: NonNegIntSchema,
    levelClearTicks: NonNegIntSchema,
    respawnInvulnTicks: NonNegIntSchema,
    incubationTicks: NonNegIntSchema,
    dynamiteFuseTicks: PosIntSchema,
    dynamiteChainDelayTicks: NonNegIntSchema,
    blastLethalTicks: PosIntSchema,
    trappedTicks: PosIntSchema,
    trappedWarningTicks: NonNegIntSchema,
    invisTicks: PosIntSchema,
    invisWarningTicks: NonNegIntSchema,
    drifterSpawnTicks: PosIntSchema,
    maxActiveDrifters: NonNegIntSchema,
    currentDriftSpeed: z.number().nonnegative(),
    maxCurrentDeflections: NonNegIntSchema,
  })
  .strict();

const PipStateSchema = z
  .object({
    x: FiniteNumSchema,
    y: FiniteNumSchema,
    facing: CardinalDirSchema,
    alive: z.boolean(),
    invulnTicks: NonNegIntSchema,
    invisTicks: NonNegIntSchema,
    pushCooldownTicks: NonNegIntSchema,
    pushBufferTicks: NonNegIntSchema,
    pushBufferedDir: CardinalDirSchema.nullable(),
  })
  .strict();

const RestingBubbleSchema = z
  .object({
    entityId: NonNegIntSchema,
    kind: BubbleKindSchema,
    x: NonNegIntSchema,
    y: NonNegIntSchema,
    fuseTicksRemaining: NonNegIntSchema.optional(),
  })
  .strict();

const SlidingBubbleSchema = z
  .object({
    entityId: NonNegIntSchema,
    kind: BubbleKindSchema,
    x: FiniteNumSchema,
    y: FiniteNumSchema,
    dir: CardinalDirSchema,
    remainingBounces: NonNegIntSchema,
    launchGraceTicks: NonNegIntSchema,
    startMultiplier: BonusMultiplierSchema,
    slideKills: NonNegIntSchema,
    currentDeflections: NonNegIntSchema,
    fuseTicksRemaining: NonNegIntSchema.optional(),
  })
  .strict();

const EnemyStateSchema = z
  .object({
    entityId: NonNegIntSchema,
    archetype: EnemyArchetypeSchema,
    state: EnemyLifecycleSchema,
    x: FiniteNumSchema,
    y: FiniteNumSchema,
    dir: CardinalDirSchema,
    stateTicks: NonNegIntSchema,
    cooldownTicks: NonNegIntSchema,
    telegraphKind: EnemyTelegraphKindSchema.optional(),
    telegraphTicksRemaining: NonNegIntSchema.optional(),
    pushTarget: GridCoordSchema.optional(),
  })
  .strict();

const InkTrapStateSchema = z
  .object({
    entityId: NonNegIntSchema,
    x: FiniteNumSchema,
    y: FiniteNumSchema,
    dir: CardinalDirSchema,
    hasBounced: z.boolean(),
    ownerId: NonNegIntSchema,
  })
  .strict();

const DrifterStateSchema = z.discriminatedUnion("kind", [
  z
    .object({
      entityId: NonNegIntSchema,
      kind: z.literal("pearl"),
      letter: PearlLetterSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      spawnTick: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      entityId: NonNegIntSchema,
      kind: z.enum(["freeze", "invis"]),
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      spawnTick: NonNegIntSchema,
    })
    .strict(),
]);

const ExplosionTileSchema = z
  .object({
    x: NonNegIntSchema,
    y: NonNegIntSchema,
    ticksRemaining: NonNegIntSchema,
    isCore: z.boolean(),
  })
  .strict();

const BossStateSchema = z
  .object({
    kind: z.literal("abyssal_kraken"),
    anchorX: NonNegIntSchema,
    anchorY: NonNegIntSchema,
    width: PosIntSchema,
    height: PosIntSchema,
    hp: NonNegIntSchema,
    maxHp: z.literal(3),
    phase: BossPhaseSchema,
    shieldTicks: NonNegIntSchema,
    slamState: z
      .object({
        status: z.enum(["idle", "telegraphing", "striking"]),
        activeLanes: z.array(BossSlamLaneIdSchema).max(4),
        ticksRemaining: NonNegIntSchema,
      })
      .strict(),
    ammoSpawnTimerTicks: NonNegIntSchema,
    nextAmmoSpawnerIndex: NonNegIntSchema,
    nextAmmoPoolIndex: NonNegIntSchema,
  })
  .strict();

const ArenaStateSchema = z
  .object({
    width: z.literal(ARENA_WIDTH),
    height: z.literal(ARENA_HEIGHT),
    theme: LevelThemeSchema,
    musicTrack: MusicTrackIdSchema,
    walls: z
      .array(z.array(z.boolean()).length(ARENA_WIDTH))
      .length(ARENA_HEIGHT),
    pipSpawn: GridCoordSchema,
    pip: PipStateSchema,
    bubbles: z
      .object({
        resting: z
          .array(z.array(RestingBubbleSchema.nullable()).length(ARENA_WIDTH))
          .length(ARENA_HEIGHT),
        sliding: z.array(SlidingBubbleSchema).max(128),
      })
      .strict(),
    enemies: z.array(EnemyStateSchema).max(64),
    inkTraps: z.array(InkTrapStateSchema).max(64),
    drifters: z.array(DrifterStateSchema).max(16),
    explosions: z.array(ExplosionTileSchema).max(ARENA_WIDTH * ARENA_HEIGHT),
    drifterSpawnTimerTicks: NonNegIntSchema,
    levelTicksRemaining: NonNegIntSchema,
    parTicks: NonNegIntSchema,
    parTimeBonus: NonNegIntSchema,
    nextEntityId: NonNegIntSchema,
    currentGrid: z
      .array(z.array(CardinalDirSchema.nullable()).length(ARENA_WIDTH))
      .length(ARENA_HEIGHT)
      .optional(),
    boss: BossStateSchema.optional(),
  })
  .strict();

const RunStateBaseFields = {
  phase: RunPhaseSchema,
  rulesVersion: z.string().min(1).max(64),
  rules: RulesConfigSchema,
  levels: z.array(z.unknown()).min(1).max(32),
  runRulesOverrides: RulesOverridesSchema.optional(),
  levelIndex: NonNegIntSchema,
  levelId: z.string().min(1).max(128),
  score: NonNegIntSchema,
  lives: NonNegIntSchema,
  nextExtraLifeScore: NonNegIntSchema,
  bonusMultiplier: BonusMultiplierSchema,
  pearlProgress: z.array(PearlLetterSchema).max(5),
  rngState: z.number().int(),
  tick: NonNegIntSchema,
  phaseTicksRemaining: NonNegIntSchema,
  arena: ArenaStateSchema,
};

export const RunStateSchema = z.discriminatedUnion("mode", [
  z
    .object({
      ...RunStateBaseFields,
      mode: z.literal("classic"),
      act: ClassicActSchema,
    })
    .strict(),
  z
    .object({
      ...RunStateBaseFields,
      mode: z.literal("showcase"),
    })
    .strict(),
]);

export const SimEventSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("pipMoved"),
      tick: NonNegIntSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      dir: CardinalDirSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bubblePushed"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      dir: CardinalDirSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bubblePushBlocked"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      dir: CardinalDirSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bubbleBounced"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      dir: CardinalDirSchema,
      remainingBounces: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bubbleStopped"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bubblePopped"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      points: NonNegIntSchema,
      reason: z.enum(["blocked_push", "blast", "boss_armor"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("dynamiteFuseLit"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: z.enum(["dynamite_std", "dynamite_super"]),
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      fuseTicks: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("dynamiteDetonated"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: z.enum(["dynamite_std", "dynamite_super"]),
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      blastTiles: z.array(GridCoordSchema).max(ARENA_WIDTH * ARENA_HEIGHT),
    })
    .strict(),
  z
    .object({
      type: z.literal("enemyCrushed"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      archetype: EnemyArchetypeSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      points: NonNegIntSchema,
      comboCount: NonNegIntSchema,
      multiplier: BonusMultiplierSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("enemyTrapped"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      archetype: EnemyArchetypeSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      source: z.enum(["ink_trap", "freeze", "jewel_fusion", "pearl"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("enemyFreed"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      archetype: EnemyArchetypeSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("inkTrapFired"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      ownerId: NonNegIntSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      dir: CardinalDirSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("jewelFused"),
      tick: NonNegIntSchema,
      tiles: z.array(GridCoordSchema).max(16),
      points: NonNegIntSchema,
      pattern: z.enum(["edge", "interior_l", "interior_line"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("drifterSpawned"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: DrifterKindSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      letter: PearlLetterSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("drifterCollected"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: DrifterKindSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      points: NonNegIntSchema,
      letter: PearlLetterSchema.optional(),
      pearlCompleted: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("extraLife"),
      tick: NonNegIntSchema,
      lives: NonNegIntSchema,
      reason: z.enum(["score_threshold", "pearl_completed"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("pipDied"),
      tick: NonNegIntSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      cause: z.enum(["enemy", "bubble", "blast", "ink_trap", "tentacle_slam"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("pipRespawned"),
      tick: NonNegIntSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      lives: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("levelCleared"),
      tick: NonNegIntSchema,
      levelId: z.string().min(1).max(128),
      timeBonus: NonNegIntSchema,
      score: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("runWon"),
      tick: NonNegIntSchema,
      levelId: z.string().min(1).max(128),
      score: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("gameOver"),
      tick: NonNegIntSchema,
      levelId: z.string().min(1).max(128),
      score: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("currentDeflect"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
      fromDir: CardinalDirSchema,
      toDir: CardinalDirSchema,
      deflections: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("currentsShifted"),
      tick: NonNegIntSchema,
      phase: BossPhaseSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bossTelegraph"),
      tick: NonNegIntSchema,
      lanes: z.array(BossSlamLaneIdSchema).max(4),
      ticksRemaining: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bossSlam"),
      tick: NonNegIntSchema,
      lanes: z.array(BossSlamLaneIdSchema).max(4),
      tiles: z.array(GridCoordSchema).max(ARENA_WIDTH * ARENA_HEIGHT),
    })
    .strict(),
  z
    .object({
      type: z.literal("bossDamaged"),
      tick: NonNegIntSchema,
      hpRemaining: NonNegIntSchema,
      source: z.enum(["ricochet_bubble", "dynamite_blast"]),
      x: FiniteNumSchema,
      y: FiniteNumSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bossPhaseChanged"),
      tick: NonNegIntSchema,
      phase: BossPhaseSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bossDefeated"),
      tick: NonNegIntSchema,
      score: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("ammoRespawned"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BossAmmoKindSchema,
      x: FiniteNumSchema,
      y: FiniteNumSchema,
    })
    .strict(),
]);

export const IntentSchema = z
  .object({
    move: CardinalDirSchema.nullable(),
    push: z.boolean(),
  })
  .strict();

const RequestIdSchema = z.union([z.string().max(128), z.number().int()]);

export const StartRequestSchema = z
  .object({
    id: RequestIdSchema.optional(),
    command: z.literal("start"),
    levelId: z.string().min(1).max(64),
    seed: z.number().int().optional(),
    skipReady: z.boolean().optional(),
    singleLevel: z.boolean().optional(),
    strategyPrompt: z.string().max(MAX_STRATEGY_INPUT_LENGTH).optional(),
  })
  .strict();

export const StepRequestSchema = z
  .object({
    id: RequestIdSchema.optional(),
    command: z.literal("step"),
    intent: IntentSchema.optional(),
    planStep: AgentPlanStepSchema.optional(),
    plan: AgentPlanSchema.optional(),
    rawPlanText: z.string().max(MAX_BRIDGE_LINE_BYTES).optional(),
    settleNonPlaying: z.boolean().optional(),
    maxTicks: z.number().int().min(1).max(MAX_STEP_TICKS).optional(),
    strategyPrompt: z.string().max(MAX_STRATEGY_INPUT_LENGTH).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const provided = [
      val.intent !== undefined,
      val.planStep !== undefined,
      val.plan !== undefined,
      val.rawPlanText !== undefined,
    ].filter(Boolean).length;

    if (provided !== 1) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message:
          "step requires exactly one of: intent, planStep, plan, or rawPlanText.",
      });
    }
  });

export const CompileSnapshotRequestSchema = z
  .object({
    id: RequestIdSchema.optional(),
    command: z.literal("compile_snapshot"),
    state: RunStateSchema,
    recentEvents: z
      .array(SimEventSchema)
      .max(MAX_RECENT_EVENTS_INPUT)
      .optional(),
    strategyPrompt: z.string().max(MAX_STRATEGY_INPUT_LENGTH).optional(),
  })
  .strict();

export const EvaluatePlanRequestSchema = z
  .object({
    id: RequestIdSchema.optional(),
    command: z.literal("evaluate_plan"),
    rawPlanText: z.string().max(MAX_BRIDGE_LINE_BYTES),
    state: RunStateSchema.optional(),
    commit: z.boolean().optional(),
    maxTicks: z.number().int().min(1).max(MAX_STEP_TICKS).optional(),
  })
  .strict();

export const BridgeRequestSchema = z.discriminatedUnion("command", [
  StartRequestSchema,
  StepRequestSchema,
  CompileSnapshotRequestSchema,
  EvaluatePlanRequestSchema,
]);

export type ParsedBridgeRequest = z.infer<typeof BridgeRequestSchema>;
export type ParsedRunState = z.infer<typeof RunStateSchema>;
export type ParsedSimEvent = z.infer<typeof SimEventSchema>;

type ParsedRestingBubble = z.infer<typeof RestingBubbleSchema>;
type ParsedSlidingBubble = z.infer<typeof SlidingBubbleSchema>;
type ParsedEnemyState = z.infer<typeof EnemyStateSchema>;
type ParsedArenaState = z.infer<typeof ArenaStateSchema>;

function normalizeRestingBubble(raw: ParsedRestingBubble): RestingBubble {
  return {
    entityId: raw.entityId,
    kind: raw.kind,
    x: raw.x,
    y: raw.y,
    ...(raw.fuseTicksRemaining !== undefined
      ? { fuseTicksRemaining: raw.fuseTicksRemaining }
      : {}),
  };
}

function normalizeSlidingBubble(raw: ParsedSlidingBubble): SlidingBubble {
  return {
    entityId: raw.entityId,
    kind: raw.kind,
    x: raw.x,
    y: raw.y,
    dir: raw.dir,
    remainingBounces: raw.remainingBounces,
    launchGraceTicks: raw.launchGraceTicks,
    startMultiplier: raw.startMultiplier,
    slideKills: raw.slideKills,
    currentDeflections: raw.currentDeflections,
    ...(raw.fuseTicksRemaining !== undefined
      ? { fuseTicksRemaining: raw.fuseTicksRemaining }
      : {}),
  };
}

function normalizeEnemyState(raw: ParsedEnemyState): EnemyState {
  return {
    entityId: raw.entityId,
    archetype: raw.archetype,
    state: raw.state,
    x: raw.x,
    y: raw.y,
    dir: raw.dir,
    stateTicks: raw.stateTicks,
    cooldownTicks: raw.cooldownTicks,
    ...(raw.telegraphKind !== undefined
      ? { telegraphKind: raw.telegraphKind }
      : {}),
    ...(raw.telegraphTicksRemaining !== undefined
      ? { telegraphTicksRemaining: raw.telegraphTicksRemaining }
      : {}),
    ...(raw.pushTarget !== undefined ? { pushTarget: raw.pushTarget } : {}),
  };
}

function normalizeBossState(raw: z.infer<typeof BossStateSchema>): BossState {
  return {
    kind: raw.kind,
    anchorX: raw.anchorX,
    anchorY: raw.anchorY,
    width: raw.width,
    height: raw.height,
    hp: raw.hp,
    maxHp: raw.maxHp,
    phase: raw.phase,
    shieldTicks: raw.shieldTicks,
    slamState: {
      status: raw.slamState.status,
      activeLanes: [...raw.slamState.activeLanes],
      ticksRemaining: raw.slamState.ticksRemaining,
    },
    ammoSpawnTimerTicks: raw.ammoSpawnTimerTicks,
    nextAmmoSpawnerIndex: raw.nextAmmoSpawnerIndex,
    nextAmmoPoolIndex: raw.nextAmmoPoolIndex,
  };
}

function normalizeArenaState(raw: ParsedArenaState): ArenaState {
  const resting: (RestingBubble | null)[][] = raw.bubbles.resting.map((row) =>
    row.map((cell) => (cell === null ? null : normalizeRestingBubble(cell))),
  );
  const currentGrid: CurrentDir[][] | undefined = raw.currentGrid?.map(
    (row) => [...row],
  );
  const boss: BossState | undefined =
    raw.boss !== undefined ? normalizeBossState(raw.boss) : undefined;

  return {
    width: raw.width,
    height: raw.height,
    theme: raw.theme,
    musicTrack: raw.musicTrack,
    walls: raw.walls.map((row) => [...row]),
    pipSpawn: raw.pipSpawn,
    pip: raw.pip,
    bubbles: {
      resting,
      sliding: raw.bubbles.sliding.map(normalizeSlidingBubble),
    },
    enemies: raw.enemies.map(normalizeEnemyState),
    inkTraps: raw.inkTraps,
    drifters: raw.drifters,
    explosions: raw.explosions,
    drifterSpawnTimerTicks: raw.drifterSpawnTimerTicks,
    levelTicksRemaining: raw.levelTicksRemaining,
    parTicks: raw.parTicks,
    parTimeBonus: raw.parTimeBonus,
    nextEntityId: raw.nextEntityId,
    ...(currentGrid !== undefined ? { currentGrid } : {}),
    ...(boss !== undefined ? { boss } : {}),
  };
}

function normalizeRulesOverrides(
  raw: z.infer<typeof RulesOverridesSchema> | undefined,
): RulesOverrides | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const normalized: { -readonly [K in keyof RulesConfig]?: RulesConfig[K] } =
    {};
  for (const key of Object.keys(raw) as (keyof RulesConfig)[]) {
    const value = raw[key];
    if (value !== undefined) {
      Object.assign(normalized, { [key]: value });
    }
  }
  return normalized;
}

/** Normalize a validated RunState payload into exact RunState contracts. */
export function normalizeParsedRunState(
  raw: ParsedRunState,
):
  | { readonly ok: true; readonly state: RunState }
  | { readonly ok: false; readonly reason: string } {
  const levels: LevelDefinition[] = [];
  for (let i = 0; i < raw.levels.length; i += 1) {
    const parsedLevel = parseLevelDefinition(raw.levels[i]);
    if (!parsedLevel.ok) {
      const msg = parsedLevel.issues
        .map((issue) => `${issue.path || "<level>"}: ${issue.message}`)
        .join("; ");
      return {
        ok: false,
        reason: `state.levels[${String(i)}] invalid: ${msg}`,
      };
    }
    levels.push(parsedLevel.level);
  }

  if (raw.levelIndex >= levels.length) {
    return {
      ok: false,
      reason: `state.levelIndex (${String(raw.levelIndex)}) is out of bounds for ${String(levels.length)} levels.`,
    };
  }

  const runRulesOverrides = normalizeRulesOverrides(raw.runRulesOverrides);
  const arena = normalizeArenaState(raw.arena);
  const base = {
    phase: raw.phase,
    rulesVersion: raw.rulesVersion,
    rules: raw.rules,
    levels,
    ...(runRulesOverrides !== undefined ? { runRulesOverrides } : {}),
    levelIndex: raw.levelIndex,
    levelId: raw.levelId,
    score: raw.score,
    lives: raw.lives,
    nextExtraLifeScore: raw.nextExtraLifeScore,
    bonusMultiplier: raw.bonusMultiplier,
    pearlProgress: raw.pearlProgress,
    rngState: raw.rngState,
    tick: raw.tick,
    phaseTicksRemaining: raw.phaseTicksRemaining,
    arena,
  } as const;

  if (raw.mode === "classic") {
    return {
      ok: true,
      state: {
        ...base,
        mode: "classic",
        act: raw.act,
      },
    };
  }

  return {
    ok: true,
    state: {
      ...base,
      mode: "showcase",
    },
  };
}

/** Normalize a validated SimEvent into exact SimEvent contracts. */
export function normalizeParsedSimEvent(raw: ParsedSimEvent): SimEvent {
  if (raw.type === "drifterSpawned") {
    return {
      type: raw.type,
      tick: raw.tick,
      entityId: raw.entityId,
      kind: raw.kind,
      x: raw.x,
      y: raw.y,
      ...(raw.letter !== undefined ? { letter: raw.letter } : {}),
    };
  }
  if (raw.type === "drifterCollected") {
    return {
      type: raw.type,
      tick: raw.tick,
      entityId: raw.entityId,
      kind: raw.kind,
      x: raw.x,
      y: raw.y,
      points: raw.points,
      ...(raw.letter !== undefined ? { letter: raw.letter } : {}),
      ...(raw.pearlCompleted !== undefined
        ? { pearlCompleted: raw.pearlCompleted }
        : {}),
    };
  }
  return raw;
}
