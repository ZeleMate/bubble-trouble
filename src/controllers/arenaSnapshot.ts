import { z } from "zod";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type BossSlamLaneId,
  type BubbleKind,
  type CardinalDir,
  type EnemyArchetype,
  type EnemyState,
  type PearlLetter,
  type RunState,
  type SimEvent,
} from "../sim/index.js";

export const MAX_RECENT_SNAPSHOT_EVENTS = 24;

export const SNAPSHOT_ASCII_ROW_REGEX = new RegExp(
  `^[.#^v<>c123dDJPUCSVtiK*!@+]{${String(ARENA_WIDTH)}}$`,
);

export const AGENT_SNAPSHOT_ASCII_LEGEND = Object.freeze({
  wall: "#",
  floor: ".",
  currentUp: "^",
  currentDown: "v",
  currentLeft: "<",
  currentRight: ">",
  clearBubble: "c",
  bounce1Bubble: "1",
  bounce2Bubble: "2",
  bounce3Bubble: "3",
  dynamiteStd: "d",
  dynamiteSuper: "D",
  jewel: "J",
  pip: "P",
  urchin: "U",
  crab: "C",
  squid: "S",
  jelly: "V",
  trappedEnemy: "t",
  incubatingEnemy: "i",
  bossKraken: "K",
  explosion: "*",
  inkTrap: "!",
  slidingBubble: "@",
  drifter: "+",
} as const);

const CardinalDirSchema = z.enum(["up", "down", "left", "right"]);
const GameModeSchema = z.enum(["classic", "showcase"]);
const RunPhaseSchema = z.enum([
  "ready",
  "playing",
  "player_dying",
  "level_clear",
  "run_won",
  "game_over",
]);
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
const BossAmmoKindSchema = z.enum([
  "bounce1",
  "bounce2",
  "bounce3",
  "dynamite_std",
  "dynamite_super",
]);
const EnemyArchetypeSchema = z.enum(["urchin", "crab", "squid", "jelly"]);
const ActiveEnemyLifecycleSchema = z.enum(["incubating", "active", "trapped"]);
const EnemyTelegraphKindSchema = z.enum(["push", "spit"]);
const DrifterKindSchema = z.enum(["pearl", "freeze", "invis"]);
const BossSlamLaneIdSchema = z.enum(["N", "S", "W", "E"]);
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

const FiniteNumberSchema = z.number();
const NonNegIntSchema = z.number().int().min(0);

export const AgentTelemetryEventSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("bubblePushed"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      dir: CardinalDirSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bubblePushBlocked"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      dir: CardinalDirSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bubbleBounced"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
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
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("bubblePopped"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: BubbleKindSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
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
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      fuseTicks: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("dynamiteDetonated"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: z.enum(["dynamite_std", "dynamite_super"]),
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      blastTileCount: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("enemyCrushed"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      archetype: EnemyArchetypeSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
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
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      source: z.enum(["ink_trap", "freeze", "jewel_fusion", "pearl"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("enemyFreed"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      archetype: EnemyArchetypeSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("inkTrapFired"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      ownerId: NonNegIntSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      dir: CardinalDirSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("jewelFused"),
      tick: NonNegIntSchema,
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
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      letter: PearlLetterSchema.nullable(),
    })
    .strict(),
  z
    .object({
      type: z.literal("drifterCollected"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      kind: DrifterKindSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      points: NonNegIntSchema,
      letter: PearlLetterSchema.nullable(),
      pearlCompleted: z.boolean(),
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
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      cause: z.enum(["enemy", "bubble", "blast", "ink_trap", "tentacle_slam"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("pipRespawned"),
      tick: NonNegIntSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
      lives: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("levelCleared"),
      tick: NonNegIntSchema,
      timeBonus: NonNegIntSchema,
      score: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("runWon"),
      tick: NonNegIntSchema,
      score: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("gameOver"),
      tick: NonNegIntSchema,
      score: NonNegIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("currentDeflect"),
      tick: NonNegIntSchema,
      entityId: NonNegIntSchema,
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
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
    })
    .strict(),
  z
    .object({
      type: z.literal("bossDamaged"),
      tick: NonNegIntSchema,
      hpRemaining: NonNegIntSchema,
      source: z.enum(["ricochet_bubble", "dynamite_blast"]),
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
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
      x: FiniteNumberSchema,
      y: FiniteNumberSchema,
    })
    .strict(),
]);

export type AgentTelemetryEvent = z.infer<typeof AgentTelemetryEventSchema>;

export const ArenaSnapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    mode: GameModeSchema,
    act: ClassicActSchema.nullable(),
    levelIndex: NonNegIntSchema,
    phase: RunPhaseSchema,
    tick: NonNegIntSchema,
    score: NonNegIntSchema,
    lives: NonNegIntSchema,
    bonusMultiplier: BonusMultiplierSchema,
    pearlProgress: z.array(PearlLetterSchema).max(5),
    levelTicksRemaining: NonNegIntSchema,
    parTicks: NonNegIntSchema,
    width: z.literal(ARENA_WIDTH),
    height: z.literal(ARENA_HEIGHT),
    asciiGrid: z
      .array(z.string().regex(SNAPSHOT_ASCII_ROW_REGEX))
      .length(ARENA_HEIGHT),
    pip: z
      .object({
        x: FiniteNumberSchema,
        y: FiniteNumberSchema,
        tileX: NonNegIntSchema,
        tileY: NonNegIntSchema,
        facing: CardinalDirSchema,
        alive: z.boolean(),
        invulnTicks: NonNegIntSchema,
        invisTicks: NonNegIntSchema,
        pushCooldownTicks: NonNegIntSchema,
      })
      .strict(),
    slidingBubbles: z.array(
      z
        .object({
          id: NonNegIntSchema,
          kind: BubbleKindSchema,
          x: FiniteNumberSchema,
          y: FiniteNumberSchema,
          dir: CardinalDirSchema,
          remainingBounces: NonNegIntSchema,
          launchGraceTicks: NonNegIntSchema,
          fuseTicksRemaining: NonNegIntSchema.nullable(),
        })
        .strict(),
    ),
    litDynamites: z.array(
      z
        .object({
          id: NonNegIntSchema,
          kind: z.enum(["dynamite_std", "dynamite_super"]),
          x: NonNegIntSchema,
          y: NonNegIntSchema,
          fuseTicksRemaining: NonNegIntSchema,
        })
        .strict(),
    ),
    enemies: z.array(
      z
        .object({
          id: NonNegIntSchema,
          archetype: EnemyArchetypeSchema,
          state: ActiveEnemyLifecycleSchema,
          x: FiniteNumberSchema,
          y: FiniteNumberSchema,
          dir: CardinalDirSchema,
          stateTicks: NonNegIntSchema,
          cooldownTicks: NonNegIntSchema,
          telegraphKind: EnemyTelegraphKindSchema.nullable(),
          telegraphTicksRemaining: NonNegIntSchema.nullable(),
        })
        .strict(),
    ),
    inkTraps: z.array(
      z
        .object({
          id: NonNegIntSchema,
          x: FiniteNumberSchema,
          y: FiniteNumberSchema,
          dir: CardinalDirSchema,
          hasBounced: z.boolean(),
        })
        .strict(),
    ),
    drifters: z.array(
      z
        .object({
          id: NonNegIntSchema,
          kind: DrifterKindSchema,
          letter: PearlLetterSchema.nullable(),
          x: FiniteNumberSchema,
          y: FiniteNumberSchema,
        })
        .strict(),
    ),
    explosions: z.array(
      z
        .object({
          x: NonNegIntSchema,
          y: NonNegIntSchema,
          ticksRemaining: NonNegIntSchema,
        })
        .strict(),
    ),
    boss: z
      .object({
        hp: NonNegIntSchema,
        maxHp: NonNegIntSchema,
        phase: BossPhaseSchema,
        anchorX: NonNegIntSchema,
        anchorY: NonNegIntSchema,
        width: NonNegIntSchema,
        height: NonNegIntSchema,
        shieldTicks: NonNegIntSchema,
        slamStatus: z.enum(["idle", "telegraphing", "striking"]),
        activeSlamLanes: z.array(BossSlamLaneIdSchema).max(4),
        slamTicksRemaining: NonNegIntSchema,
      })
      .strict()
      .nullable(),
    recentEvents: z
      .array(AgentTelemetryEventSchema)
      .max(MAX_RECENT_SNAPSHOT_EVENTS),
  })
  .strict();

export type ArenaSnapshot = z.infer<typeof ArenaSnapshotSchema>;

function normalizeCoord(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function toNonNegInt(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.max(0, Math.round(value));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function clampGridCoord(value: number, max: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(max, Math.round(value)));
}

function bubbleKindToChar(kind: BubbleKind): string {
  switch (kind) {
    case "clear":
      return AGENT_SNAPSHOT_ASCII_LEGEND.clearBubble;
    case "bounce1":
      return AGENT_SNAPSHOT_ASCII_LEGEND.bounce1Bubble;
    case "bounce2":
      return AGENT_SNAPSHOT_ASCII_LEGEND.bounce2Bubble;
    case "bounce3":
      return AGENT_SNAPSHOT_ASCII_LEGEND.bounce3Bubble;
    case "dynamite_std":
      return AGENT_SNAPSHOT_ASCII_LEGEND.dynamiteStd;
    case "dynamite_super":
      return AGENT_SNAPSHOT_ASCII_LEGEND.dynamiteSuper;
    case "jewel":
      return AGENT_SNAPSHOT_ASCII_LEGEND.jewel;
  }
}

function currentDirToChar(dir: CardinalDir | null | undefined): string {
  switch (dir) {
    case "up":
      return AGENT_SNAPSHOT_ASCII_LEGEND.currentUp;
    case "down":
      return AGENT_SNAPSHOT_ASCII_LEGEND.currentDown;
    case "left":
      return AGENT_SNAPSHOT_ASCII_LEGEND.currentLeft;
    case "right":
      return AGENT_SNAPSHOT_ASCII_LEGEND.currentRight;
    default:
      return AGENT_SNAPSHOT_ASCII_LEGEND.floor;
  }
}

function activeEnemyArchetypeToChar(archetype: EnemyArchetype): string {
  switch (archetype) {
    case "urchin":
      return AGENT_SNAPSHOT_ASCII_LEGEND.urchin;
    case "crab":
      return AGENT_SNAPSHOT_ASCII_LEGEND.crab;
    case "squid":
      return AGENT_SNAPSHOT_ASCII_LEGEND.squid;
    case "jelly":
      return AGENT_SNAPSHOT_ASCII_LEGEND.jelly;
  }
}

function getGridChar(
  grid: readonly (readonly string[])[],
  x: number,
  y: number,
): string {
  return (
    grid[clampGridCoord(y, ARENA_HEIGHT - 1)]?.[
      clampGridCoord(x, ARENA_WIDTH - 1)
    ] ?? AGENT_SNAPSHOT_ASCII_LEGEND.floor
  );
}

function setGridChar(grid: string[][], x: number, y: number, ch: string): void {
  const row = grid[clampGridCoord(y, ARENA_HEIGHT - 1)];
  if (row !== undefined) {
    row[clampGridCoord(x, ARENA_WIDTH - 1)] = ch;
  }
}

function isFloorOrCurrentChar(ch: string): boolean {
  return (
    ch === AGENT_SNAPSHOT_ASCII_LEGEND.floor ||
    ch === AGENT_SNAPSHOT_ASCII_LEGEND.currentUp ||
    ch === AGENT_SNAPSHOT_ASCII_LEGEND.currentDown ||
    ch === AGENT_SNAPSHOT_ASCII_LEGEND.currentLeft ||
    ch === AGENT_SNAPSHOT_ASCII_LEGEND.currentRight
  );
}

const PRESERVED_EXPLOSION_UNDERLAY_CHARS = new Set<string>([
  AGENT_SNAPSHOT_ASCII_LEGEND.wall,
  AGENT_SNAPSHOT_ASCII_LEGEND.bossKraken,
  AGENT_SNAPSHOT_ASCII_LEGEND.clearBubble,
  AGENT_SNAPSHOT_ASCII_LEGEND.bounce1Bubble,
  AGENT_SNAPSHOT_ASCII_LEGEND.bounce2Bubble,
  AGENT_SNAPSHOT_ASCII_LEGEND.bounce3Bubble,
  AGENT_SNAPSHOT_ASCII_LEGEND.dynamiteStd,
  AGENT_SNAPSHOT_ASCII_LEGEND.dynamiteSuper,
  AGENT_SNAPSHOT_ASCII_LEGEND.jewel,
]);

function serializeSimEvent(event: SimEvent): AgentTelemetryEvent | null {
  switch (event.type) {
    case "pipMoved":
      return null;
    case "bubblePushed":
      return {
        type: "bubblePushed",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        dir: event.dir,
      };
    case "bubblePushBlocked":
      return {
        type: "bubblePushBlocked",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        dir: event.dir,
      };
    case "bubbleBounced":
      return {
        type: "bubbleBounced",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        dir: event.dir,
        remainingBounces: toNonNegInt(event.remainingBounces),
      };
    case "bubbleStopped":
      return {
        type: "bubbleStopped",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
      };
    case "bubblePopped":
      return {
        type: "bubblePopped",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        points: toNonNegInt(event.points),
        reason: event.reason,
      };
    case "dynamiteFuseLit":
      return {
        type: "dynamiteFuseLit",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        fuseTicks: toNonNegInt(event.fuseTicks),
      };
    case "dynamiteDetonated":
      return {
        type: "dynamiteDetonated",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        blastTileCount: toNonNegInt(event.blastTiles.length),
      };
    case "enemyCrushed":
      return {
        type: "enemyCrushed",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        archetype: event.archetype,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        points: toNonNegInt(event.points),
        comboCount: toNonNegInt(event.comboCount),
        multiplier: event.multiplier,
      };
    case "enemyTrapped":
      return {
        type: "enemyTrapped",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        archetype: event.archetype,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        source: event.source,
      };
    case "enemyFreed":
      return {
        type: "enemyFreed",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        archetype: event.archetype,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
      };
    case "inkTrapFired":
      return {
        type: "inkTrapFired",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        ownerId: toNonNegInt(event.ownerId),
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        dir: event.dir,
      };
    case "jewelFused":
      return {
        type: "jewelFused",
        tick: toNonNegInt(event.tick),
        points: toNonNegInt(event.points),
        pattern: event.pattern,
      };
    case "drifterSpawned":
      return {
        type: "drifterSpawned",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        letter: event.letter ?? null,
      };
    case "drifterCollected":
      return {
        type: "drifterCollected",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        points: toNonNegInt(event.points),
        letter: event.letter ?? null,
        pearlCompleted: event.pearlCompleted ?? false,
      };
    case "extraLife":
      return {
        type: "extraLife",
        tick: toNonNegInt(event.tick),
        lives: toNonNegInt(event.lives),
        reason: event.reason,
      };
    case "pipDied":
      return {
        type: "pipDied",
        tick: toNonNegInt(event.tick),
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        cause: event.cause,
      };
    case "pipRespawned":
      return {
        type: "pipRespawned",
        tick: toNonNegInt(event.tick),
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        lives: toNonNegInt(event.lives),
      };
    case "levelCleared":
      return {
        type: "levelCleared",
        tick: toNonNegInt(event.tick),
        timeBonus: toNonNegInt(event.timeBonus),
        score: toNonNegInt(event.score),
      };
    case "runWon":
      return {
        type: "runWon",
        tick: toNonNegInt(event.tick),
        score: toNonNegInt(event.score),
      };
    case "gameOver":
      return {
        type: "gameOver",
        tick: toNonNegInt(event.tick),
        score: toNonNegInt(event.score),
      };
    case "currentDeflect":
      return {
        type: "currentDeflect",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
        fromDir: event.fromDir,
        toDir: event.toDir,
        deflections: toNonNegInt(event.deflections),
      };
    case "currentsShifted":
      return {
        type: "currentsShifted",
        tick: toNonNegInt(event.tick),
        phase: event.phase,
      };
    case "bossTelegraph":
      return {
        type: "bossTelegraph",
        tick: toNonNegInt(event.tick),
        lanes: [...event.lanes].slice(0, 4),
        ticksRemaining: toNonNegInt(event.ticksRemaining),
      };
    case "bossSlam":
      return {
        type: "bossSlam",
        tick: toNonNegInt(event.tick),
        lanes: [...event.lanes].slice(0, 4),
      };
    case "bossDamaged":
      return {
        type: "bossDamaged",
        tick: toNonNegInt(event.tick),
        hpRemaining: toNonNegInt(event.hpRemaining),
        source: event.source,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
      };
    case "bossPhaseChanged":
      return {
        type: "bossPhaseChanged",
        tick: toNonNegInt(event.tick),
        phase: event.phase,
      };
    case "bossDefeated":
      return {
        type: "bossDefeated",
        tick: toNonNegInt(event.tick),
        score: toNonNegInt(event.score),
      };
    case "ammoRespawned":
      return {
        type: "ammoRespawned",
        tick: toNonNegInt(event.tick),
        entityId: toNonNegInt(event.entityId),
        kind: event.kind,
        x: normalizeCoord(event.x),
        y: normalizeCoord(event.y),
      };
  }
}

function serializeRecentEvents(
  events: readonly SimEvent[],
): AgentTelemetryEvent[] {
  const serialized: AgentTelemetryEvent[] = [];
  for (const event of events) {
    const mapped = serializeSimEvent(event);
    if (mapped !== null) {
      serialized.push(mapped);
    }
  }
  if (serialized.length > MAX_RECENT_SNAPSHOT_EVENTS) {
    return serialized.slice(serialized.length - MAX_RECENT_SNAPSHOT_EVENTS);
  }
  return serialized;
}

type LiveEnemyState = EnemyState & {
  readonly state: "incubating" | "active" | "trapped";
};

function isLiveEnemy(enemy: EnemyState): enemy is LiveEnemyState {
  return enemy.state !== "eliminated";
}

function plotEnemyChar(grid: string[][], enemy: LiveEnemyState): void {
  const ch =
    enemy.state === "trapped"
      ? AGENT_SNAPSHOT_ASCII_LEGEND.trappedEnemy
      : enemy.state === "incubating"
        ? AGENT_SNAPSHOT_ASCII_LEGEND.incubatingEnemy
        : activeEnemyArchetypeToChar(enemy.archetype);
  setGridChar(grid, enemy.x, enemy.y, ch);
}

/**
 * Serialize RunState and recent SimEvents into a compact, deterministic,
 * strictly numeric/enum/ASCII ArenaSnapshot with zero free-form injectable strings (LLM01).
 */
export function serializeArenaSnapshot(
  state: Readonly<RunState>,
  recentEvents: readonly SimEvent[] = [],
): ArenaSnapshot {
  const { arena } = state;
  const grid: string[][] = Array.from({ length: ARENA_HEIGHT }, (_, y) =>
    Array.from({ length: ARENA_WIDTH }, (__, x) => {
      if (arena.walls[y]?.[x] === true) {
        return AGENT_SNAPSHOT_ASCII_LEGEND.wall;
      }
      const currentDir = arena.currentGrid?.[y]?.[x];
      return currentDirToChar(currentDir);
    }),
  );

  if (arena.boss !== undefined) {
    for (let dy = 0; dy < arena.boss.height; dy += 1) {
      for (let dx = 0; dx < arena.boss.width; dx += 1) {
        setGridChar(
          grid,
          arena.boss.anchorX + dx,
          arena.boss.anchorY + dy,
          AGENT_SNAPSHOT_ASCII_LEGEND.bossKraken,
        );
      }
    }
  }

  const litDynamites: {
    readonly id: number;
    readonly kind: "dynamite_std" | "dynamite_super";
    readonly x: number;
    readonly y: number;
    readonly fuseTicksRemaining: number;
  }[] = [];

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const bubble = arena.bubbles.resting[y]?.[x] ?? null;
      if (bubble === null) {
        continue;
      }
      setGridChar(grid, x, y, bubbleKindToChar(bubble.kind));
      if (
        (bubble.kind === "dynamite_std" || bubble.kind === "dynamite_super") &&
        bubble.fuseTicksRemaining !== undefined
      ) {
        litDynamites.push({
          id: toNonNegInt(bubble.entityId),
          kind: bubble.kind,
          x: clampGridCoord(bubble.x, ARENA_WIDTH - 1),
          y: clampGridCoord(bubble.y, ARENA_HEIGHT - 1),
          fuseTicksRemaining: toNonNegInt(bubble.fuseTicksRemaining),
        });
      }
    }
  }

  litDynamites.sort((a, b) => a.id - b.id);

  const sortedDrifters = [...arena.drifters].sort(
    (a, b) => a.entityId - b.entityId,
  );
  for (const drifter of sortedDrifters) {
    if (isFloorOrCurrentChar(getGridChar(grid, drifter.x, drifter.y))) {
      setGridChar(
        grid,
        drifter.x,
        drifter.y,
        AGENT_SNAPSHOT_ASCII_LEGEND.drifter,
      );
    }
  }

  const activeEnemies = arena.enemies
    .filter(isLiveEnemy)
    .sort((a, b) => a.entityId - b.entityId);

  for (const enemy of activeEnemies) {
    if (enemy.state === "incubating" || enemy.state === "trapped") {
      plotEnemyChar(grid, enemy);
    }
  }
  for (const enemy of activeEnemies) {
    if (enemy.state === "active") {
      plotEnemyChar(grid, enemy);
    }
  }

  const sortedSliding = [...arena.bubbles.sliding].sort(
    (a, b) => a.entityId - b.entityId,
  );
  for (const bubble of sortedSliding) {
    setGridChar(
      grid,
      bubble.x,
      bubble.y,
      AGENT_SNAPSHOT_ASCII_LEGEND.slidingBubble,
    );
  }

  const sortedInkTraps = [...arena.inkTraps].sort(
    (a, b) => a.entityId - b.entityId,
  );
  for (const trap of sortedInkTraps) {
    setGridChar(grid, trap.x, trap.y, AGENT_SNAPSHOT_ASCII_LEGEND.inkTrap);
  }

  const sortedExplosions = [...arena.explosions].sort(
    (a, b) => a.y - b.y || a.x - b.x,
  );
  for (const explosion of sortedExplosions) {
    const current = getGridChar(grid, explosion.x, explosion.y);
    if (!PRESERVED_EXPLOSION_UNDERLAY_CHARS.has(current)) {
      setGridChar(
        grid,
        explosion.x,
        explosion.y,
        AGENT_SNAPSHOT_ASCII_LEGEND.explosion,
      );
    }
  }

  if (arena.pip.alive) {
    setGridChar(
      grid,
      arena.pip.x,
      arena.pip.y,
      AGENT_SNAPSHOT_ASCII_LEGEND.pip,
    );
  }

  const asciiGrid = grid.map((row) => row.join(""));

  const bossSnapshot =
    arena.boss !== undefined
      ? {
          hp: toNonNegInt(arena.boss.hp),
          maxHp: toNonNegInt(arena.boss.maxHp),
          phase: arena.boss.phase,
          anchorX: toNonNegInt(arena.boss.anchorX),
          anchorY: toNonNegInt(arena.boss.anchorY),
          width: toNonNegInt(arena.boss.width),
          height: toNonNegInt(arena.boss.height),
          shieldTicks: toNonNegInt(arena.boss.shieldTicks),
          slamStatus: arena.boss.slamState.status,
          activeSlamLanes: [
            ...arena.boss.slamState.activeLanes,
          ] as BossSlamLaneId[],
          slamTicksRemaining: toNonNegInt(arena.boss.slamState.ticksRemaining),
        }
      : null;

  const snapshot: ArenaSnapshot = {
    schemaVersion: 1,
    mode: state.mode,
    act: state.mode === "classic" ? state.act : null,
    levelIndex: toNonNegInt(state.levelIndex),
    phase: state.phase,
    tick: toNonNegInt(state.tick),
    score: toNonNegInt(state.score),
    lives: toNonNegInt(state.lives),
    bonusMultiplier: state.bonusMultiplier,
    pearlProgress: [...state.pearlProgress] as PearlLetter[],
    levelTicksRemaining: toNonNegInt(arena.levelTicksRemaining),
    parTicks: toNonNegInt(arena.parTicks),
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    asciiGrid,
    pip: {
      x: normalizeCoord(arena.pip.x),
      y: normalizeCoord(arena.pip.y),
      tileX: clampGridCoord(arena.pip.x, ARENA_WIDTH - 1),
      tileY: clampGridCoord(arena.pip.y, ARENA_HEIGHT - 1),
      facing: arena.pip.facing,
      alive: arena.pip.alive,
      invulnTicks: toNonNegInt(arena.pip.invulnTicks),
      invisTicks: toNonNegInt(arena.pip.invisTicks),
      pushCooldownTicks: toNonNegInt(arena.pip.pushCooldownTicks),
    },
    slidingBubbles: sortedSliding.map((b) => ({
      id: toNonNegInt(b.entityId),
      kind: b.kind,
      x: normalizeCoord(b.x),
      y: normalizeCoord(b.y),
      dir: b.dir,
      remainingBounces: toNonNegInt(b.remainingBounces),
      launchGraceTicks: toNonNegInt(b.launchGraceTicks),
      fuseTicksRemaining:
        b.fuseTicksRemaining !== undefined
          ? toNonNegInt(b.fuseTicksRemaining)
          : null,
    })),
    litDynamites,
    enemies: activeEnemies.map((e) => ({
      id: toNonNegInt(e.entityId),
      archetype: e.archetype,
      state: e.state,
      x: normalizeCoord(e.x),
      y: normalizeCoord(e.y),
      dir: e.dir,
      stateTicks: toNonNegInt(e.stateTicks),
      cooldownTicks: toNonNegInt(e.cooldownTicks),
      telegraphKind: e.telegraphKind ?? null,
      telegraphTicksRemaining:
        e.telegraphTicksRemaining !== undefined
          ? toNonNegInt(e.telegraphTicksRemaining)
          : null,
    })),
    inkTraps: sortedInkTraps.map((t) => ({
      id: toNonNegInt(t.entityId),
      x: normalizeCoord(t.x),
      y: normalizeCoord(t.y),
      dir: t.dir,
      hasBounced: t.hasBounced,
    })),
    drifters: sortedDrifters.map((d) => ({
      id: toNonNegInt(d.entityId),
      kind: d.kind,
      letter: d.kind === "pearl" ? d.letter : null,
      x: normalizeCoord(d.x),
      y: normalizeCoord(d.y),
    })),
    explosions: sortedExplosions.map((ex) => ({
      x: clampGridCoord(ex.x, ARENA_WIDTH - 1),
      y: clampGridCoord(ex.y, ARENA_HEIGHT - 1),
      ticksRemaining: toNonNegInt(ex.ticksRemaining),
    })),
    boss: bossSnapshot,
    recentEvents: serializeRecentEvents(recentEvents),
  };

  return snapshot;
}
