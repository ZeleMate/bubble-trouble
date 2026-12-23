import { isWalkableCell, openDirections } from "../grid.js";
import type { PrngResult } from "../prng.js";
import type { RulesConfig, RulesOverrides } from "../rules.js";
import type {
  BonusMultiplier,
  BossConfig,
  BubbleKind,
  CardinalDir,
  ClassicRunState,
  GridCoord,
  Intent,
  LevelDefinition,
  PearlLetter,
  RunPhase,
  RunState,
  SimEvent,
} from "../types.js";
import {
  freezeArena,
  thawArena,
  type WorkingArena,
  type WorkingInkTrap,
  type WorkingSlidingBubble,
} from "./workingArena.js";

export type DynamiteKind = Extract<BubbleKind, `dynamite_${string}`>;

/** A straight piece of the path that something flew during this Tick. */
export interface Sweep {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface BubbleSweep extends Sweep {
  readonly bubble: WorkingSlidingBubble;
  readonly launchGraceActive: boolean;
  /** Rebounds before this piece of the path. */
  readonly bounces: number;
}

export interface InkTrapSweep extends Sweep {
  readonly trap: WorkingInkTrap;
  readonly hasBounced: boolean;
}

export interface PendingDetonation extends GridCoord {
  readonly entityId: number;
  readonly kind: DynamiteKind;
}

export interface BossBubbleHit {
  readonly bubble: WorkingSlidingBubble;
  readonly tile: GridCoord;
  readonly isRicocheted: boolean;
}

/**
 * Everything the passes of one Tick read and write: the Run, its Arena laid out flat, and
 * the notes that an earlier pass leaves for a later one.
 */
export interface TickContext extends WorkingArena {
  readonly mode: RunState["mode"];
  readonly rulesVersion: string;
  readonly levels: readonly LevelDefinition[];
  readonly runRulesOverrides: RulesOverrides | undefined;
  readonly intent: Intent;
  readonly events: SimEvent[];

  act: ClassicRunState["act"] | undefined;
  phase: RunPhase;
  phaseTicksRemaining: number;
  /** A phase that began in this Tick starts to count down in the next. */
  enteredPhaseThisTick: boolean;
  rules: RulesConfig;
  levelIndex: number;
  levelId: string;
  bossConfig: BossConfig | undefined;
  score: number;
  lives: number;
  nextExtraLifeScore: number;
  bonusMultiplier: BonusMultiplier;
  pearlProgress: readonly PearlLetter[];
  rngState: number;
  tick: number;

  pipMoveDir: CardinalDir | null;
  readonly justLaunchedBubbleIds: Set<number>;
  readonly bubbleSweeps: BubbleSweep[];
  readonly inkTrapSweeps: InkTrapSweep[];
  readonly immediateDetonations: PendingDetonation[];
  readonly stoppedJewels: GridCoord[];
  readonly bossBubbleHits: BossBubbleHit[];
}

export function bossConfigOf(
  level: LevelDefinition | undefined,
): BossConfig | undefined {
  return level?.mode === "showcase" ? level.boss : undefined;
}

/** Copy a RunState into a working context for one Tick. */
export function createTickContext(
  state: Readonly<RunState>,
  intent: Intent,
): TickContext {
  const { arena, ...run } = state;
  return {
    ...run,
    ...thawArena(arena),
    act: state.mode === "classic" ? state.act : undefined,
    runRulesOverrides: state.runRulesOverrides,
    bossConfig: bossConfigOf(state.levels[state.levelIndex]),
    intent,
    events: [],
    enteredPhaseThisTick: false,
    pipMoveDir: null,
    justLaunchedBubbleIds: new Set(),
    bubbleSweeps: [],
    inkTrapSweeps: [],
    immediateDetonations: [],
    stoppedJewels: [],
    bossBubbleHits: [],
  };
}

/** The RunState after the Tick. The context must not be written to after this. */
export function finalizeRunState(ctx: TickContext): RunState {
  const { runRulesOverrides } = ctx;
  const base = {
    phase: ctx.phase,
    rulesVersion: ctx.rulesVersion,
    rules: ctx.rules,
    levels: ctx.levels,
    ...(runRulesOverrides === undefined ? {} : { runRulesOverrides }),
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
    arena: freezeArena(ctx),
  } as const;
  return ctx.mode === "classic"
    ? { ...base, mode: "classic", act: ctx.act ?? 1 }
    : { ...base, mode: "showcase" };
}

type WithoutTick<E> = E extends SimEvent ? Omit<E, "tick"> : never;

/** Report a Sim Event of this Tick. */
export function emit(ctx: TickContext, event: WithoutTick<SimEvent>): void {
  ctx.events.push({ ...event, tick: ctx.tick });
}

/** Take a value that was drawn from `ctx.rngState`, and move the generator on. */
export function draw<T>(ctx: TickContext, result: PrngResult<T>): T {
  ctx.rngState = result.nextState;
  return result.value;
}

export function takeEntityId(ctx: TickContext): number {
  const id = ctx.nextEntityId;
  ctx.nextEntityId += 1;
  return id;
}

/** Whether an actor or a Bubble could move into this cell. */
export function isOpen(ctx: TickContext, x: number, y: number): boolean {
  return isWalkableCell(ctx.walls, ctx.resting, x, y, ctx.boss);
}

export function openDirectionsFrom(
  ctx: TickContext,
  { x, y }: GridCoord,
): CardinalDir[] {
  return openDirections(ctx.walls, ctx.resting, x, y, ctx.boss);
}

/** The cell that something is in, or closest to. */
export function cellOf({ x, y }: GridCoord): GridCoord {
  return { x: Math.round(x), y: Math.round(y) };
}

export function isInCell(thing: GridCoord, x: number, y: number): boolean {
  return Math.round(thing.x) === x && Math.round(thing.y) === y;
}
