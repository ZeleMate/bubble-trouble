import { z } from "zod";

import type {
  BossAmmoKind,
  BonusMultiplier,
  BossSlamLaneId,
  BubbleKind,
  CardinalDir,
  DrifterKind,
  DynamiteKind,
  EnemyArchetype,
  EnemyLifecycleState,
  EnemyTelegraphKind,
  GameMode,
  LevelTheme,
  MusicTrackId,
  PearlLetter,
  RunPhase,
  SlamPattern,
} from "./types.js";

/**
 * Schemas for the closed sets of values in the simulation's types, for everything that reads
 * them from outside: Levels, Replays, Arena snapshots and the eval bridge. The annotations
 * make it a type error when a schema and its type stop listing the same values.
 */
type NamesOf<Name extends string> = z.ZodEnum<{ [K in Name]: K }>;

export const CardinalDirSchema: NamesOf<CardinalDir> = z.enum([
  "up",
  "down",
  "left",
  "right",
]);

export const GameModeSchema: NamesOf<GameMode> = z.enum([
  "classic",
  "showcase",
]);

export const RunPhaseSchema: NamesOf<RunPhase> = z.enum([
  "ready",
  "playing",
  "player_dying",
  "level_clear",
  "run_won",
  "game_over",
]);

export const PearlLetterSchema: NamesOf<PearlLetter> = z.enum([
  "P",
  "E",
  "A",
  "R",
  "L",
]);

export const BubbleKindSchema: NamesOf<BubbleKind> = z.enum([
  "clear",
  "bounce1",
  "bounce2",
  "bounce3",
  "dynamite_std",
  "dynamite_super",
  "jewel",
]);

export const DynamiteKindSchema: NamesOf<DynamiteKind> = z.enum([
  "dynamite_std",
  "dynamite_super",
]);

export const BossAmmoKindSchema: NamesOf<BossAmmoKind> = z.enum([
  "bounce1",
  "bounce2",
  "bounce3",
  "dynamite_std",
  "dynamite_super",
]);

export const EnemyArchetypeSchema: NamesOf<EnemyArchetype> = z.enum([
  "urchin",
  "crab",
  "squid",
  "jelly",
]);

export const EnemyLifecycleSchema: NamesOf<EnemyLifecycleState> = z.enum([
  "incubating",
  "active",
  "trapped",
  "eliminated",
]);

export const EnemyTelegraphKindSchema: NamesOf<EnemyTelegraphKind> = z.enum([
  "push",
  "spit",
]);

export const DrifterKindSchema: NamesOf<DrifterKind> = z.enum([
  "pearl",
  "freeze",
  "invis",
]);

export const BossSlamLaneIdSchema: NamesOf<BossSlamLaneId> = z.enum([
  "N",
  "S",
  "W",
  "E",
]);

export const SlamPatternSchema: NamesOf<SlamPattern> = z.enum([
  "single_cardinal",
  "double_perpendicular",
  "triple_aimed",
]);

export const LevelThemeSchema: NamesOf<LevelTheme> = z.enum([
  "act1_shallows",
  "act2_coral",
  "act3_kelp",
  "act4_abyss",
  "showcase_biolum",
  "showcase_volcanic",
]);

export const MusicTrackIdSchema: NamesOf<MusicTrackId> = z.enum([
  "act1",
  "act2",
  "act3",
  "act4",
  "kraken",
]);

export const BonusMultiplierSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]) satisfies z.ZodType<BonusMultiplier>;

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
