import { z } from "zod";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BossAmmoKindSchema,
  EnemyArchetypeSchema,
  GridCoordSchema,
  LevelThemeSchema,
  MusicTrackIdSchema,
  RULES_SHAPE,
  RulesOverridesSchema,
  parseLevelDefinition,
  withoutUndefined,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../../index.js";

const NonNegIntSchema = z.number().int().nonnegative();
const PosIntSchema = z.number().int().positive();
const FiniteNumSchema = z.number();

const CardinalDirSchema = z.enum(["up", "down", "left", "right"]);
const RunPhaseSchema = z.enum([
  "ready",
  "playing",
  "player_dying",
  "level_clear",
  "run_won",
  "game_over",
]);
const BonusMultiplierSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);
const ClassicActSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
const BossPhaseSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const PearlLetterSchema = z.enum(["P", "E", "A", "R", "L"]);
const BubbleKindSchema = z.enum([
  "clear",
  "bounce1",
  "bounce2",
  "bounce3",
  "dynamite_std",
  "dynamite_super",
  "jewel",
]);
const EnemyLifecycleSchema = z.enum([
  "incubating",
  "active",
  "trapped",
  "eliminated",
]);
const EnemyTelegraphKindSchema = z.enum(["push", "spit"]);
const DrifterKindSchema = z.enum(["pearl", "freeze", "invis"]);
const BossSlamLaneIdSchema = z.enum(["N", "S", "W", "E"]);

const LevelIdSchema = z.string().min(1).max(128);
const PositionShape = { x: FiniteNumSchema, y: FiniteNumSchema };

/** Narrower than for a Level: Plans are compiled with Pip's speed, so it must be sensible. */
export const RulesConfigSchema = z
  .object({ ...RULES_SHAPE, pipSpeed: z.number().min(0.1).max(100) })
  .strict();

const PipStateSchema = z
  .object({
    ...PositionShape,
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
    ...PositionShape,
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
    ...PositionShape,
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
    ...PositionShape,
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
      ...PositionShape,
      spawnTick: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      entityId: NonNegIntSchema,
      kind: z.enum(["freeze", "invis"]),
      ...PositionShape,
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

function event<Type extends SimEvent["type"], Shape extends z.ZodRawShape>(
  type: Type,
  shape: Shape,
) {
  return z
    .object({ type: z.literal(type), tick: NonNegIntSchema, ...shape })
    .strict();
}

export const SimEventSchema = z.discriminatedUnion("type", [
  event("pipMoved", {
    ...PositionShape,
    dir: CardinalDirSchema,
  }),
  event("bubblePushed", {
    entityId: NonNegIntSchema,
    kind: BubbleKindSchema,
    ...PositionShape,
    dir: CardinalDirSchema,
  }),
  event("bubblePushBlocked", {
    entityId: NonNegIntSchema,
    kind: BubbleKindSchema,
    ...PositionShape,
    dir: CardinalDirSchema,
  }),
  event("bubbleBounced", {
    entityId: NonNegIntSchema,
    kind: BubbleKindSchema,
    ...PositionShape,
    dir: CardinalDirSchema,
    remainingBounces: NonNegIntSchema,
  }),
  event("bubbleStopped", {
    entityId: NonNegIntSchema,
    kind: BubbleKindSchema,
    ...PositionShape,
  }),
  event("bubblePopped", {
    entityId: NonNegIntSchema,
    kind: BubbleKindSchema,
    ...PositionShape,
    points: NonNegIntSchema,
    reason: z.enum(["blocked_push", "blast", "boss_armor"]),
  }),
  event("dynamiteFuseLit", {
    entityId: NonNegIntSchema,
    kind: z.enum(["dynamite_std", "dynamite_super"]),
    ...PositionShape,
    fuseTicks: NonNegIntSchema,
  }),
  event("dynamiteDetonated", {
    entityId: NonNegIntSchema,
    kind: z.enum(["dynamite_std", "dynamite_super"]),
    ...PositionShape,
    blastTiles: z.array(GridCoordSchema).max(ARENA_WIDTH * ARENA_HEIGHT),
  }),
  event("enemyCrushed", {
    entityId: NonNegIntSchema,
    archetype: EnemyArchetypeSchema,
    ...PositionShape,
    points: NonNegIntSchema,
    comboCount: NonNegIntSchema,
    multiplier: BonusMultiplierSchema,
  }),
  event("enemyTrapped", {
    entityId: NonNegIntSchema,
    archetype: EnemyArchetypeSchema,
    ...PositionShape,
    source: z.enum(["ink_trap", "freeze", "jewel_fusion", "pearl"]),
  }),
  event("enemyFreed", {
    entityId: NonNegIntSchema,
    archetype: EnemyArchetypeSchema,
    ...PositionShape,
  }),
  event("inkTrapFired", {
    entityId: NonNegIntSchema,
    ownerId: NonNegIntSchema,
    ...PositionShape,
    dir: CardinalDirSchema,
  }),
  event("jewelFused", {
    tiles: z.array(GridCoordSchema).max(16),
    points: NonNegIntSchema,
    pattern: z.enum(["edge", "interior_l", "interior_line"]),
  }),
  event("drifterSpawned", {
    entityId: NonNegIntSchema,
    kind: DrifterKindSchema,
    ...PositionShape,
    letter: PearlLetterSchema.optional(),
  }),
  event("drifterCollected", {
    entityId: NonNegIntSchema,
    kind: DrifterKindSchema,
    ...PositionShape,
    points: NonNegIntSchema,
    letter: PearlLetterSchema.optional(),
    pearlCompleted: z.boolean().optional(),
  }),
  event("extraLife", {
    lives: NonNegIntSchema,
    reason: z.enum(["score_threshold", "pearl_completed"]),
  }),
  event("pipDied", {
    ...PositionShape,
    cause: z.enum(["enemy", "bubble", "blast", "ink_trap", "tentacle_slam"]),
  }),
  event("pipRespawned", {
    ...PositionShape,
    lives: NonNegIntSchema,
  }),
  event("levelCleared", {
    levelId: LevelIdSchema,
    timeBonus: NonNegIntSchema,
    score: NonNegIntSchema,
  }),
  event("runWon", {
    levelId: LevelIdSchema,
    score: NonNegIntSchema,
  }),
  event("gameOver", {
    levelId: LevelIdSchema,
    score: NonNegIntSchema,
  }),
  event("currentDeflect", {
    entityId: NonNegIntSchema,
    ...PositionShape,
    fromDir: CardinalDirSchema,
    toDir: CardinalDirSchema,
    deflections: NonNegIntSchema,
  }),
  event("currentsShifted", {
    phase: BossPhaseSchema,
  }),
  event("bossTelegraph", {
    lanes: z.array(BossSlamLaneIdSchema).max(4),
    ticksRemaining: NonNegIntSchema,
  }),
  event("bossSlam", {
    lanes: z.array(BossSlamLaneIdSchema).max(4),
    tiles: z.array(GridCoordSchema).max(ARENA_WIDTH * ARENA_HEIGHT),
  }),
  event("bossDamaged", {
    hpRemaining: NonNegIntSchema,
    source: z.enum(["ricochet_bubble", "dynamite_blast"]),
    ...PositionShape,
  }),
  event("bossPhaseChanged", {
    phase: BossPhaseSchema,
  }),
  event("bossDefeated", {
    score: NonNegIntSchema,
  }),
  event("ammoRespawned", {
    entityId: NonNegIntSchema,
    kind: BossAmmoKindSchema,
    ...PositionShape,
  }),
]);

export type ParsedRunState = z.infer<typeof RunStateSchema>;
export type ParsedSimEvent = z.infer<typeof SimEventSchema>;

export type RunStateResult =
  | { readonly ok: true; readonly state: RunState }
  | { readonly ok: false; readonly reason: string };

/** Turn a parsed RunState into a real one. This is where its Levels are checked. */
export function toRunState(raw: ParsedRunState): RunStateResult {
  const levels: LevelDefinition[] = [];
  for (const [i, level] of raw.levels.entries()) {
    const parsed = parseLevelDefinition(level);
    if (!parsed.ok) {
      const issues = parsed.issues
        .map((issue) => `${issue.path || "<level>"}: ${issue.message}`)
        .join("; ");
      return {
        ok: false,
        reason: `state.levels[${String(i)}] invalid: ${issues}`,
      };
    }
    levels.push(parsed.level);
  }
  if (raw.levelIndex >= levels.length) {
    return {
      ok: false,
      reason: `state.levelIndex (${String(raw.levelIndex)}) is out of bounds for ${String(levels.length)} levels.`,
    };
  }
  return { ok: true, state: { ...withoutUndefined(raw), levels } };
}

export function toSimEvent(raw: ParsedSimEvent): SimEvent {
  return withoutUndefined(raw);
}
