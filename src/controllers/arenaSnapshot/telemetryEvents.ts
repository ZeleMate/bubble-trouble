import { z } from "zod";

import {
  BonusMultiplierSchema,
  BossAmmoKindSchema,
  BossPhaseSchema,
  BossSlamLaneIdSchema,
  BubbleKindSchema,
  CardinalDirSchema,
  DrifterKindSchema,
  DynamiteKindSchema,
  EnemyArchetypeSchema,
  PearlLetterSchema,
  type BossSlamLaneId,
  type GridCoord,
  type SimEvent,
} from "../../sim/index.js";
import { CoordSchema, CountSchema, toCoord, toCount } from "./wireNumbers.js";

export const MAX_RECENT_SNAPSHOT_EVENTS = 24;

/** One field of a telemetry event: its schema, and how the SimEvent's value becomes it. */
interface Field<Value, Schema extends z.ZodType = z.ZodType> {
  readonly schema: Schema;
  readonly toWire: (value: Value) => z.output<Schema>;
  /** The SimEvent's field, when it has another name there. */
  readonly from?: string;
}

const count: Field<number, typeof CountSchema> = {
  schema: CountSchema,
  toWire: toCount,
};
const coord: Field<number, typeof CoordSchema> = {
  schema: CoordSchema,
  toWire: toCoord,
};
const lanes: Field<
  readonly BossSlamLaneId[],
  z.ZodArray<typeof BossSlamLaneIdSchema>
> = {
  schema: z.array(BossSlamLaneIdSchema).max(4),
  toWire: (value) => value.slice(0, 4),
};
const letter: Field<
  z.output<typeof PearlLetterSchema> | undefined,
  z.ZodNullable<typeof PearlLetterSchema>
> = {
  schema: PearlLetterSchema.nullable(),
  toWire: (value) => value ?? null,
};
const flag: Field<boolean | undefined, z.ZodBoolean> = {
  schema: z.boolean(),
  toWire: (value) => value ?? false,
};
const blastTileCount: Field<readonly GridCoord[], typeof CountSchema> = {
  schema: CountSchema,
  toWire: (tiles) => tiles.length,
  from: "blastTiles",
};

function oneOf<Schema extends z.ZodType>(
  schema: Schema,
): Field<z.output<Schema>, Schema> {
  return { schema, toWire: (value) => value };
}

const kind = oneOf(BubbleKindSchema);
const dir = oneOf(CardinalDirSchema);
const dynamiteKind = oneOf(DynamiteKindSchema);
const archetype = oneOf(EnemyArchetypeSchema);
const drifterKind = oneOf(DrifterKindSchema);
const bossPhase = oneOf(BossPhaseSchema);

/** Pip's own steps are left out: they would push everything else out of the short list. */
type TelemetryType = Exclude<SimEvent["type"], "pipMoved">;
type EventOf<Type extends TelemetryType> = Extract<
  SimEvent,
  { readonly type: Type }
>;
/** Tile lists are too long for a prompt, and a Level id is free text. */
type LeftOut = "type" | "tick" | "tiles" | "blastTiles" | "levelId";
type FieldsFor<Event> = {
  readonly [Key in Exclude<keyof Event, LeftOut>]: Field<Event[Key]>;
} & (Event extends { readonly blastTiles: infer Tiles }
  ? { readonly blastTileCount: Field<Tiles> }
  : unknown);

/**
 * What a model is told about each SimEvent. The type makes it an error to forget an event or
 * one of its fields. The order of the fields is their order in the prompt.
 */
const TELEMETRY = {
  bubblePushed: { entityId: count, kind, x: coord, y: coord, dir },
  bubblePushBlocked: { entityId: count, kind, x: coord, y: coord, dir },
  bubbleBounced: {
    entityId: count,
    kind,
    x: coord,
    y: coord,
    dir,
    remainingBounces: count,
  },
  bubbleStopped: { entityId: count, kind, x: coord, y: coord },
  bubblePopped: {
    entityId: count,
    kind,
    x: coord,
    y: coord,
    points: count,
    reason: oneOf(z.enum(["blocked_push", "blast", "boss_armor"])),
  },
  dynamiteFuseLit: {
    entityId: count,
    kind: dynamiteKind,
    x: coord,
    y: coord,
    fuseTicks: count,
  },
  dynamiteDetonated: {
    entityId: count,
    kind: dynamiteKind,
    x: coord,
    y: coord,
    blastTileCount,
  },
  enemyCrushed: {
    entityId: count,
    archetype,
    x: coord,
    y: coord,
    points: count,
    comboCount: count,
    bounces: count,
    multiplier: oneOf(BonusMultiplierSchema),
  },
  enemyTrapped: {
    entityId: count,
    archetype,
    x: coord,
    y: coord,
    source: oneOf(z.enum(["ink_trap", "freeze", "jewel_fusion", "pearl"])),
  },
  enemyFreed: { entityId: count, archetype, x: coord, y: coord },
  inkTrapFired: { entityId: count, ownerId: count, x: coord, y: coord, dir },
  jewelFused: {
    points: count,
    pattern: oneOf(z.enum(["edge", "interior_l", "interior_line"])),
  },
  drifterSpawned: {
    entityId: count,
    kind: drifterKind,
    x: coord,
    y: coord,
    letter,
  },
  drifterCollected: {
    entityId: count,
    kind: drifterKind,
    x: coord,
    y: coord,
    points: count,
    letter,
    pearlCompleted: flag,
  },
  extraLife: {
    lives: count,
    reason: oneOf(z.enum(["score_threshold", "pearl_completed"])),
  },
  pipDied: {
    x: coord,
    y: coord,
    cause: oneOf(
      z.enum(["enemy", "bubble", "blast", "ink_trap", "tentacle_slam"]),
    ),
  },
  pipRespawned: { x: coord, y: coord, lives: count },
  levelCleared: { timeBonus: count, score: count },
  runWon: { score: count },
  gameOver: { score: count },
  currentDeflect: {
    entityId: count,
    x: coord,
    y: coord,
    fromDir: dir,
    toDir: dir,
    deflections: count,
  },
  currentsShifted: { phase: bossPhase },
  bossTelegraph: { lanes, ticksRemaining: count },
  bossSlam: { lanes },
  bossDamaged: {
    hpRemaining: count,
    source: oneOf(z.enum(["ricochet_bubble", "dynamite_blast"])),
    x: coord,
    y: coord,
  },
  bossPhaseChanged: { phase: bossPhase },
  bossDefeated: { score: count },
  ammoRespawned: {
    entityId: count,
    kind: oneOf(BossAmmoKindSchema),
    x: coord,
    y: coord,
  },
} satisfies { readonly [Type in TelemetryType]: FieldsFor<EventOf<Type>> };

type Telemetry = typeof TELEMETRY;
type WireSchema<Type extends TelemetryType> = z.ZodObject<
  {
    type: z.ZodLiteral<Type>;
    tick: typeof CountSchema;
  } & {
    -readonly [Key in keyof Telemetry[Type]]: Telemetry[Type][Key] extends {
      readonly schema: infer Schema extends z.ZodType;
    }
      ? Schema
      : never;
  },
  z.core.$strict
>;
type AnyWireSchema = {
  [Type in TelemetryType]: WireSchema<Type>;
}[TelemetryType];

/** The same table for code that walks over it and so cannot know which event it holds. */
const FIELDS_BY_TYPE: Readonly<
  Record<TelemetryType, Readonly<Record<string, Field<never>>>>
> = TELEMETRY;

function wireSchema([type, fields]: [
  string,
  Readonly<Record<string, Field<never>>>,
]): AnyWireSchema {
  return z.strictObject({
    type: z.literal(type),
    tick: CountSchema,
    ...Object.fromEntries(
      Object.entries(fields).map(([key, field]) => [key, field.schema]),
    ),
  }) as unknown as AnyWireSchema;
}

export const AgentTelemetryEventSchema = z.discriminatedUnion(
  "type",
  Object.entries(FIELDS_BY_TYPE).map(wireSchema) as [
    AnyWireSchema,
    ...AnyWireSchema[],
  ],
);

type AgentTelemetryEvent = z.infer<typeof AgentTelemetryEventSchema>;

function toTelemetryEvent(
  event: Extract<SimEvent, { readonly type: TelemetryType }>,
): AgentTelemetryEvent {
  const values = event as unknown as Readonly<Record<string, never>>;
  const wire: Record<string, unknown> = {
    type: event.type,
    tick: toCount(event.tick),
  };
  for (const [key, field] of Object.entries(FIELDS_BY_TYPE[event.type])) {
    wire[key] = field.toWire(values[field.from ?? key] as never);
  }
  return wire as AgentTelemetryEvent;
}

/** The latest events in the form that a model may see, oldest first. */
export function toTelemetryEvents(
  events: readonly SimEvent[],
): AgentTelemetryEvent[] {
  return events
    .filter((event) => event.type !== "pipMoved")
    .slice(-MAX_RECENT_SNAPSHOT_EVENTS)
    .map(toTelemetryEvent);
}
