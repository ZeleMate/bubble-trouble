import { z } from "zod";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BonusMultiplierSchema,
  BossPhaseSchema,
  BossSlamLaneIdSchema,
  BubbleKindSchema,
  CardinalDirSchema,
  ClassicActSchema,
  DrifterKindSchema,
  DynamiteKindSchema,
  EnemyArchetypeSchema,
  EnemyLifecycleSchema,
  EnemyTelegraphKindSchema,
  GameModeSchema,
  PearlLetterSchema,
  RunPhaseSchema,
  isDynamiteKind,
  type ArenaState,
  type RunState,
  type SimEvent,
} from "../sim/index.js";
import {
  SNAPSHOT_ASCII_ROW_REGEX,
  byEntityId,
  drawAsciiGrid,
} from "./arenaSnapshot/asciiGrid.js";
import {
  AgentTelemetryEventSchema,
  MAX_RECENT_SNAPSHOT_EVENTS,
  toTelemetryEvents,
} from "./arenaSnapshot/telemetryEvents.js";
import {
  CoordSchema,
  CountSchema,
  toCoord,
  toCount,
  toCountOrNull,
  toTile,
} from "./arenaSnapshot/wireNumbers.js";

export { MAX_RECENT_SNAPSHOT_EVENTS, SNAPSHOT_ASCII_ROW_REGEX };

export const ArenaSnapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    mode: GameModeSchema,
    act: ClassicActSchema.nullable(),
    levelIndex: CountSchema,
    phase: RunPhaseSchema,
    tick: CountSchema,
    score: CountSchema,
    lives: CountSchema,
    bonusMultiplier: BonusMultiplierSchema,
    pearlProgress: z.array(PearlLetterSchema).max(5),
    levelTicksRemaining: CountSchema,
    parTicks: CountSchema,
    width: z.literal(ARENA_WIDTH),
    height: z.literal(ARENA_HEIGHT),
    asciiGrid: z
      .array(z.string().regex(SNAPSHOT_ASCII_ROW_REGEX))
      .length(ARENA_HEIGHT),
    pip: z
      .object({
        x: CoordSchema,
        y: CoordSchema,
        tileX: CountSchema,
        tileY: CountSchema,
        facing: CardinalDirSchema,
        alive: z.boolean(),
        invulnTicks: CountSchema,
        invisTicks: CountSchema,
        pushCooldownTicks: CountSchema,
      })
      .strict(),
    slidingBubbles: z.array(
      z
        .object({
          id: CountSchema,
          kind: BubbleKindSchema,
          x: CoordSchema,
          y: CoordSchema,
          dir: CardinalDirSchema,
          remainingBounces: CountSchema,
          launchGraceTicks: CountSchema,
          fuseTicksRemaining: CountSchema.nullable(),
        })
        .strict(),
    ),
    litDynamites: z.array(
      z
        .object({
          id: CountSchema,
          kind: DynamiteKindSchema,
          x: CountSchema,
          y: CountSchema,
          fuseTicksRemaining: CountSchema,
        })
        .strict(),
    ),
    enemies: z.array(
      z
        .object({
          id: CountSchema,
          archetype: EnemyArchetypeSchema,
          state: EnemyLifecycleSchema.exclude(["eliminated"]),
          x: CoordSchema,
          y: CoordSchema,
          dir: CardinalDirSchema,
          stateTicks: CountSchema,
          cooldownTicks: CountSchema,
          telegraphKind: EnemyTelegraphKindSchema.nullable(),
          telegraphTicksRemaining: CountSchema.nullable(),
        })
        .strict(),
    ),
    inkTraps: z.array(
      z
        .object({
          id: CountSchema,
          x: CoordSchema,
          y: CoordSchema,
          dir: CardinalDirSchema,
          hasBounced: z.boolean(),
        })
        .strict(),
    ),
    drifters: z.array(
      z
        .object({
          id: CountSchema,
          kind: DrifterKindSchema,
          letter: PearlLetterSchema.nullable(),
          x: CoordSchema,
          y: CoordSchema,
        })
        .strict(),
    ),
    explosions: z.array(
      z
        .object({
          x: CountSchema,
          y: CountSchema,
          ticksRemaining: CountSchema,
        })
        .strict(),
    ),
    boss: z
      .object({
        hp: CountSchema,
        maxHp: CountSchema,
        phase: BossPhaseSchema,
        anchorX: CountSchema,
        anchorY: CountSchema,
        width: CountSchema,
        height: CountSchema,
        shieldTicks: CountSchema,
        slamStatus: z.enum(["idle", "telegraphing", "striking"]),
        activeSlamLanes: z.array(BossSlamLaneIdSchema).max(4),
        slamTicksRemaining: CountSchema,
      })
      .strict()
      .nullable(),
    recentEvents: z
      .array(AgentTelemetryEventSchema)
      .max(MAX_RECENT_SNAPSHOT_EVENTS),
  })
  .strict();

export type ArenaSnapshot = z.infer<typeof ArenaSnapshotSchema>;

function position(at: { readonly x: number; readonly y: number }) {
  return { x: toCoord(at.x), y: toCoord(at.y) };
}

function describePip({ pip }: ArenaState): ArenaSnapshot["pip"] {
  return {
    ...position(pip),
    tileX: toTile(pip.x, ARENA_WIDTH),
    tileY: toTile(pip.y, ARENA_HEIGHT),
    facing: pip.facing,
    alive: pip.alive,
    invulnTicks: toCount(pip.invulnTicks),
    invisTicks: toCount(pip.invisTicks),
    pushCooldownTicks: toCount(pip.pushCooldownTicks),
  };
}

function describeSlidingBubbles({
  bubbles,
}: ArenaState): ArenaSnapshot["slidingBubbles"] {
  return [...bubbles.sliding].sort(byEntityId).map((bubble) => ({
    id: toCount(bubble.entityId),
    kind: bubble.kind,
    ...position(bubble),
    dir: bubble.dir,
    remainingBounces: toCount(bubble.remainingBounces),
    launchGraceTicks: toCount(bubble.launchGraceTicks),
    fuseTicksRemaining: toCountOrNull(bubble.fuseTicksRemaining),
  }));
}

function describeLitDynamites({
  bubbles,
}: ArenaState): ArenaSnapshot["litDynamites"] {
  return bubbles.resting
    .flat()
    .flatMap((bubble) =>
      bubble !== null &&
      isDynamiteKind(bubble.kind) &&
      bubble.fuseTicksRemaining !== undefined
        ? [
            {
              id: toCount(bubble.entityId),
              kind: bubble.kind,
              x: toTile(bubble.x, ARENA_WIDTH),
              y: toTile(bubble.y, ARENA_HEIGHT),
              fuseTicksRemaining: toCount(bubble.fuseTicksRemaining),
            },
          ]
        : [],
    )
    .sort((a, b) => a.id - b.id);
}

function describeEnemies({ enemies }: ArenaState): ArenaSnapshot["enemies"] {
  return [...enemies].sort(byEntityId).flatMap((enemy) =>
    enemy.state === "eliminated"
      ? []
      : [
          {
            id: toCount(enemy.entityId),
            archetype: enemy.archetype,
            state: enemy.state,
            ...position(enemy),
            dir: enemy.dir,
            stateTicks: toCount(enemy.stateTicks),
            cooldownTicks: toCount(enemy.cooldownTicks),
            telegraphKind: enemy.telegraphKind ?? null,
            telegraphTicksRemaining: toCountOrNull(
              enemy.telegraphTicksRemaining,
            ),
          },
        ],
  );
}

function describeInkTraps({ inkTraps }: ArenaState): ArenaSnapshot["inkTraps"] {
  return [...inkTraps].sort(byEntityId).map((trap) => ({
    id: toCount(trap.entityId),
    ...position(trap),
    dir: trap.dir,
    hasBounced: trap.hasBounced,
  }));
}

function describeDrifters({ drifters }: ArenaState): ArenaSnapshot["drifters"] {
  return [...drifters].sort(byEntityId).map((drifter) => ({
    id: toCount(drifter.entityId),
    kind: drifter.kind,
    letter: drifter.kind === "pearl" ? drifter.letter : null,
    ...position(drifter),
  }));
}

function describeExplosions({
  explosions,
}: ArenaState): ArenaSnapshot["explosions"] {
  return [...explosions]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((explosion) => ({
      x: toTile(explosion.x, ARENA_WIDTH),
      y: toTile(explosion.y, ARENA_HEIGHT),
      ticksRemaining: toCount(explosion.ticksRemaining),
    }));
}

function describeBoss({ boss }: ArenaState): ArenaSnapshot["boss"] {
  if (boss === undefined) return null;
  return {
    hp: toCount(boss.hp),
    maxHp: toCount(boss.maxHp),
    phase: boss.phase,
    anchorX: toCount(boss.anchorX),
    anchorY: toCount(boss.anchorY),
    width: toCount(boss.width),
    height: toCount(boss.height),
    shieldTicks: toCount(boss.shieldTicks),
    slamStatus: boss.slamState.status,
    activeSlamLanes: [...boss.slamState.activeLanes],
    slamTicksRemaining: toCount(boss.slamState.ticksRemaining),
  };
}

/**
 * Everything a model may know about the Run: numbers, closed sets of names and the ASCII
 * grid. No free text gets in, so nothing in a Level can speak to the model (LLM01).
 */
export function serializeArenaSnapshot(
  state: Readonly<RunState>,
  recentEvents: readonly SimEvent[] = [],
): ArenaSnapshot {
  const { arena } = state;
  return {
    schemaVersion: 1,
    mode: state.mode,
    act: state.mode === "classic" ? state.act : null,
    levelIndex: toCount(state.levelIndex),
    phase: state.phase,
    tick: toCount(state.tick),
    score: toCount(state.score),
    lives: toCount(state.lives),
    bonusMultiplier: state.bonusMultiplier,
    pearlProgress: [...state.pearlProgress],
    levelTicksRemaining: toCount(arena.levelTicksRemaining),
    parTicks: toCount(arena.parTicks),
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    asciiGrid: drawAsciiGrid(arena),
    pip: describePip(arena),
    slidingBubbles: describeSlidingBubbles(arena),
    litDynamites: describeLitDynamites(arena),
    enemies: describeEnemies(arena),
    inkTraps: describeInkTraps(arena),
    drifters: describeDrifters(arena),
    explosions: describeExplosions(arena),
    boss: describeBoss(arena),
    recentEvents: toTelemetryEvents(recentEvents),
  };
}
