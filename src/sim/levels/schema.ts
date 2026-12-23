import { z } from "zod";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SIM_TICK_RATE_HZ,
  type RulesConfig,
} from "../rules.js";
import type { LevelDefinition } from "../types.js";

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
    spawnDelayTicks: z.number().int().nonnegative().exactOptional(),
  })
  .strict();

/** The limits of every rule. */
export const RULES_SHAPE = {
  tickRateHz: z.literal(SIM_TICK_RATE_HZ),
  pipSpeed: z.number().positive(),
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
  pushBufferTicks: z.number().int().nonnegative(),
  pushCooldownTicks: z.number().int().nonnegative(),
  pushAlignTolerance: z.number().nonnegative(),
  launchGraceTicks: z.number().int().nonnegative(),
  actorHitRadius: z.number().positive(),
  bubbleHitRadius: z.number().positive(),
  readyTicks: z.number().int().nonnegative(),
  playerDyingTicks: z.number().int().nonnegative(),
  levelClearTicks: z.number().int().nonnegative(),
  respawnInvulnTicks: z.number().int().nonnegative(),
  incubationTicks: z.number().int().nonnegative(),
  dynamiteFuseTicks: z.number().int().positive(),
  dynamiteChainDelayTicks: z.number().int().nonnegative(),
  blastLethalTicks: z.number().int().positive(),
  trappedTicks: z.number().int().positive(),
  trappedWarningTicks: z.number().int().nonnegative(),
  invisTicks: z.number().int().positive(),
  invisWarningTicks: z.number().int().nonnegative(),
  drifterSpawnTicks: z.number().int().positive(),
  maxActiveDrifters: z.number().int().nonnegative(),
  currentDriftSpeed: z.number().nonnegative(),
  maxCurrentDeflections: z.number().int().nonnegative(),
} satisfies Record<keyof RulesConfig, z.ZodType>;

/** The same fields, but each may be left out. An explicit `undefined` is not accepted. */
function exactPartial<Shape extends z.ZodRawShape>(
  shape: Shape,
): { [K in keyof Shape]: z.ZodExactOptional<Shape[K]> } {
  return Object.fromEntries(
    Object.entries(shape).map(([key, field]) => [key, z.exactOptional(field)]),
  ) as { [K in keyof Shape]: z.ZodExactOptional<Shape[K]> };
}

export const RulesOverridesSchema = z
  .object(exactPartial(RULES_SHAPE))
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
  rulesOverrides: RulesOverridesSchema.exactOptional(),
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
      .exactOptional(),
    boss: BossConfigSchema.exactOptional(),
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

/** Parse an untrusted input value into a LevelDefinition. */
export function parseLevelDefinition(input: unknown): ParseLevelResult {
  const parsed = LevelDefinitionSchema.safeParse(input);
  if (parsed.success) {
    return { ok: true, level: parsed.data };
  }
  return {
    ok: false,
    issues: parsed.error.issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      message: issue.message,
    })),
  };
}
