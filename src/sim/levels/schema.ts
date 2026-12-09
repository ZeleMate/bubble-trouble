import { z } from "zod";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SIM_TICK_RATE_HZ,
  type RulesConfig,
  type RulesOverrides,
} from "../rules.js";
import type {
  BossConfig,
  BossPhaseConfig,
  ClassicLevelDefinition,
  EnemySpawn,
  LevelDefinition,
  ShowcaseLevelDefinition,
} from "../types.js";

const GRID_ROW_REGEX = new RegExp(`^[.#c123dDJP]{${String(ARENA_WIDTH)}}$`);
const CURRENT_ROW_REGEX = new RegExp(`^[.^v<>]{${String(ARENA_WIDTH)}}$`);

export const LevelThemeSchema = z.enum([
  "act1_shallows",
  "act2_coral",
  "act3_kelp",
  "act4_abyss",
  "showcase_biolum",
  "showcase_volcanic",
]);

export const MusicTrackIdSchema = z.enum([
  "act1",
  "act2",
  "act3",
  "act4",
  "kraken",
]);

export const EnemyArchetypeSchema = z.enum([
  "urchin",
  "crab",
  "squid",
  "jelly",
]);

export const SlamPatternSchema = z.enum([
  "single_cardinal",
  "double_perpendicular",
  "triple_aimed",
]);

export const BossAmmoKindSchema = z.enum([
  "bounce1",
  "bounce2",
  "bounce3",
  "dynamite_std",
  "dynamite_super",
]);

export const GridCoordSchema = z
  .object({
    x: z.number().int(),
    y: z.number().int(),
  })
  .strict();

export const EnemySpawnSchema = z
  .object({
    archetype: EnemyArchetypeSchema,
    x: z.number().int(),
    y: z.number().int(),
    spawnDelayTicks: z.number().int().nonnegative().optional(),
  })
  .strict();

export const RulesOverridesSchema = z
  .object({
    tickRateHz: z.literal(SIM_TICK_RATE_HZ).optional(),
    pipSpeed: z.number().positive().optional(),
    bubbleSpeed: z.number().positive().optional(),
    urchinSpeed: z.number().positive().optional(),
    crabSpeed: z.number().positive().optional(),
    squidSpeed: z.number().positive().optional(),
    jellySpeed: z.number().positive().optional(),
    enemySpeedScale: z.number().positive().optional(),
    inkTrapSpeed: z.number().positive().optional(),
    drifterSpeed: z.number().positive().optional(),
    cornerSnapWindow: z.number().nonnegative().optional(),
    cornerAssistMode: z.literal("smooth").optional(),
    pushBufferTicks: z.number().int().nonnegative().optional(),
    pushCooldownTicks: z.number().int().nonnegative().optional(),
    pushAlignTolerance: z.number().nonnegative().optional(),
    launchGraceTicks: z.number().int().nonnegative().optional(),
    actorHitRadius: z.number().positive().optional(),
    bubbleHitRadius: z.number().positive().optional(),
    readyTicks: z.number().int().nonnegative().optional(),
    playerDyingTicks: z.number().int().nonnegative().optional(),
    levelClearTicks: z.number().int().nonnegative().optional(),
    respawnInvulnTicks: z.number().int().nonnegative().optional(),
    incubationTicks: z.number().int().nonnegative().optional(),
    dynamiteFuseTicks: z.number().int().positive().optional(),
    dynamiteChainDelayTicks: z.number().int().nonnegative().optional(),
    blastLethalTicks: z.number().int().positive().optional(),
    trappedTicks: z.number().int().positive().optional(),
    trappedWarningTicks: z.number().int().nonnegative().optional(),
    invisTicks: z.number().int().positive().optional(),
    invisWarningTicks: z.number().int().nonnegative().optional(),
    drifterSpawnTicks: z.number().int().positive().optional(),
    maxActiveDrifters: z.number().int().nonnegative().optional(),
    currentDriftSpeed: z.number().nonnegative().optional(),
    maxCurrentDeflections: z.number().int().nonnegative().optional(),
  })
  .strict();

export const BossPhaseConfigSchema = z
  .object({
    phase: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    currentGrid: z
      .array(z.string().regex(CURRENT_ROW_REGEX))
      .length(ARENA_HEIGHT),
    slamIntervalTicks: z.number().int().positive(),
    slamPattern: SlamPatternSchema,
    ammoPool: z.array(BossAmmoKindSchema).min(1),
    minionWave: z.array(EnemySpawnSchema),
  })
  .strict();

export const BossConfigSchema = z
  .object({
    kind: z.literal("abyssal_kraken"),
    anchorX: z.number().int(),
    anchorY: z.number().int(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    maxHp: z.literal(3),
    shieldTicks: z.literal(60),
    slamTelegraphTicks: z.literal(60),
    slamLanes: z
      .object({
        N: z.array(GridCoordSchema).min(1),
        S: z.array(GridCoordSchema).min(1),
        W: z.array(GridCoordSchema).min(1),
        E: z.array(GridCoordSchema).min(1),
      })
      .strict(),
    ammoSpawners: z.array(GridCoordSchema).min(1),
    minActiveAmmo: z.literal(4),
    refillIntervalTicks: z.literal(180),
    emergencyRefillTicks: z.literal(60),
    phases: z.tuple([
      BossPhaseConfigSchema,
      BossPhaseConfigSchema,
      BossPhaseConfigSchema,
    ]),
  })
  .strict();

const LevelBaseFields = {
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  order: z.number().int().min(1),
  name: z.string().min(1),
  theme: LevelThemeSchema,
  musicTrack: MusicTrackIdSchema,
  width: z.literal(ARENA_WIDTH),
  height: z.literal(ARENA_HEIGHT),
  grid: z.array(z.string().regex(GRID_ROW_REGEX)).length(ARENA_HEIGHT),
  enemies: z.array(EnemySpawnSchema),
  parSeconds: z.number().positive(),
  parTimeBonus: z.number().int().nonnegative(),
  rulesOverrides: RulesOverridesSchema.optional(),
};

export const ClassicLevelDefinitionSchema = z
  .object({
    ...LevelBaseFields,
    mode: z.literal("classic"),
    act: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  })
  .strict();

export const ShowcaseLevelDefinitionSchema = z
  .object({
    ...LevelBaseFields,
    mode: z.literal("showcase"),
    currentGrid: z
      .array(z.string().regex(CURRENT_ROW_REGEX))
      .length(ARENA_HEIGHT)
      .optional(),
    boss: BossConfigSchema.optional(),
  })
  .strict();

export const LevelDefinitionSchema = z.discriminatedUnion("mode", [
  ClassicLevelDefinitionSchema,
  ShowcaseLevelDefinitionSchema,
]);

export interface ParseLevelIssue {
  readonly path: string;
  readonly message: string;
}

export type ParseLevelResult =
  | { readonly ok: true; readonly level: LevelDefinition }
  | { readonly ok: false; readonly issues: readonly ParseLevelIssue[] };

type ParsedRulesOverrides = z.infer<typeof RulesOverridesSchema>;
type ParsedEnemySpawn = z.infer<typeof EnemySpawnSchema>;
type ParsedBossPhase = z.infer<typeof BossPhaseConfigSchema>;
type ParsedBoss = z.infer<typeof BossConfigSchema>;

function normalizeEnemySpawn(raw: ParsedEnemySpawn): EnemySpawn {
  if (raw.spawnDelayTicks === undefined) {
    return {
      archetype: raw.archetype,
      x: raw.x,
      y: raw.y,
    };
  }
  return {
    archetype: raw.archetype,
    x: raw.x,
    y: raw.y,
    spawnDelayTicks: raw.spawnDelayTicks,
  };
}

function normalizeRulesOverrides(
  raw: ParsedRulesOverrides | undefined,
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

function normalizeBossPhase(raw: ParsedBossPhase): BossPhaseConfig {
  return {
    phase: raw.phase,
    currentGrid: raw.currentGrid,
    slamIntervalTicks: raw.slamIntervalTicks,
    slamPattern: raw.slamPattern,
    ammoPool: raw.ammoPool,
    minionWave: raw.minionWave.map(normalizeEnemySpawn),
  };
}

function normalizeBossConfig(raw: ParsedBoss): BossConfig {
  return {
    kind: raw.kind,
    anchorX: raw.anchorX,
    anchorY: raw.anchorY,
    width: raw.width,
    height: raw.height,
    maxHp: raw.maxHp,
    shieldTicks: raw.shieldTicks,
    slamTelegraphTicks: raw.slamTelegraphTicks,
    slamLanes: raw.slamLanes,
    ammoSpawners: raw.ammoSpawners,
    minActiveAmmo: raw.minActiveAmmo,
    refillIntervalTicks: raw.refillIntervalTicks,
    emergencyRefillTicks: raw.emergencyRefillTicks,
    phases: [
      normalizeBossPhase(raw.phases[0]),
      normalizeBossPhase(raw.phases[1]),
      normalizeBossPhase(raw.phases[2]),
    ],
  };
}

/** Parse and normalize an untrusted input value into a LevelDefinition. */
export function parseLevelDefinition(input: unknown): ParseLevelResult {
  const parsed = LevelDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    };
  }

  const data = parsed.data;
  const rulesOverrides = normalizeRulesOverrides(data.rulesOverrides);
  const enemies = data.enemies.map(normalizeEnemySpawn);

  if (data.mode === "classic") {
    const level: ClassicLevelDefinition = {
      schemaVersion: data.schemaVersion,
      mode: "classic",
      act: data.act,
      id: data.id,
      order: data.order,
      name: data.name,
      theme: data.theme,
      musicTrack: data.musicTrack,
      width: data.width,
      height: data.height,
      grid: data.grid,
      enemies,
      parSeconds: data.parSeconds,
      parTimeBonus: data.parTimeBonus,
      ...(rulesOverrides !== undefined ? { rulesOverrides } : {}),
    };
    return { ok: true, level };
  }

  const boss =
    data.boss !== undefined ? normalizeBossConfig(data.boss) : undefined;
  const level: ShowcaseLevelDefinition = {
    schemaVersion: data.schemaVersion,
    mode: "showcase",
    id: data.id,
    order: data.order,
    name: data.name,
    theme: data.theme,
    musicTrack: data.musicTrack,
    width: data.width,
    height: data.height,
    grid: data.grid,
    enemies,
    parSeconds: data.parSeconds,
    parTimeBonus: data.parTimeBonus,
    ...(rulesOverrides !== undefined ? { rulesOverrides } : {}),
    ...(data.currentGrid !== undefined
      ? { currentGrid: data.currentGrid }
      : {}),
    ...(boss !== undefined ? { boss } : {}),
  };
  return { ok: true, level };
}
