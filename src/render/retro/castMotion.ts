/**
 * Renderer-only memory of which way Pip and the Enemies are drawn.
 * The simulation turns them instantly; this steps the drawing through the
 * in-between angles and remembers when Pip last moved or pushed, and when an
 * Enemy began to act. Nothing here feeds back into the simulation or delays input.
 */
import type {
  CardinalDir,
  EnemyState,
  EnemyTelegraphKind,
  RunState,
} from "../../sim/index.js";

/** Drawn heading in eighths of a turn: 0 right, 2 up, 4 left, 6 down; odd values are in-between. */
export type CastView = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** How long each in-between angle stays on screen. */
export const TURN_STEP_TICKS = 4;
/** How long Pip's whole push animation takes. */
export const PIP_PUSH_TICKS = 18;
/** How long an Enemy's strike and recovery stay on screen after its warning. */
export const ENEMY_STRIKE_TICKS = 9;
/** Pip keeps swimming this long after the last movement, so tiny stops do not flicker. */
export const SWIM_HOLD_TICKS = 3;

const DIR_VIEW: Readonly<Record<CardinalDir, CastView>> = {
  right: 0,
  up: 2,
  left: 4,
  down: 6,
};

/** Which way round to go for a half turn, per starting view: sideways turns show the face. */
const HALF_TURN_STEP = [-1, -1, -1, 1, 1, 1, 1, -1] as const;

export interface TurnState {
  readonly view: CastView;
  /** Tick of the last change of `view`. */
  readonly steppedAtTick: number;
}

export interface PipMotion {
  readonly turn: TurnState;
  readonly lastMovedTick: number;
  readonly push: {
    readonly dir: CardinalDir;
    readonly startTick: number;
  } | null;
  /** Push cooldown seen last time; it only rises when Pip pushes. */
  readonly pushCooldownTicks: number;
}

/** An Enemy's warning before it pushes or spits, and the strike that follows. */
export interface AttackState {
  readonly kind: EnemyTelegraphKind;
  readonly dir: CardinalDir;
  readonly startTick: number;
  /** How long the warning lasts. */
  readonly warningTicks: number;
}

export interface EnemyMotion {
  readonly turn: TurnState;
  readonly attack: AttackState | null;
}

export interface CastMotion {
  readonly pip: PipMotion | null;
  /** Active Enemies by entity ID. */
  readonly enemies: ReadonlyMap<number, EnemyMotion>;
}

export const INITIAL_CAST_MOTION: CastMotion = Object.freeze({
  pip: null,
  enemies: new Map<number, EnemyMotion>(),
});

export function viewForDir(dir: CardinalDir): CastView {
  return DIR_VIEW[dir];
}

/** Move a drawn heading towards `dir`, one in-between angle at a time. */
export function advanceTurn(
  prev: TurnState | undefined,
  dir: CardinalDir,
  tick: number,
  instant: boolean,
): TurnState {
  const target = DIR_VIEW[dir];
  if (prev === undefined || instant) {
    return { view: target, steppedAtTick: tick };
  }
  if (prev.view === target || tick - prev.steppedAtTick < TURN_STEP_TICKS) {
    return prev;
  }
  const gap = (target - prev.view + 8) % 8;
  const step = gap === 4 ? HALF_TURN_STEP[prev.view] : gap < 4 ? 1 : -1;
  return {
    view: ((prev.view + step + 8) % 8) as CastView,
    steppedAtTick: tick,
  };
}

function advancePip(
  prev: PipMotion | null,
  prevState: Readonly<RunState>,
  currState: Readonly<RunState>,
  instant: boolean,
): PipMotion {
  const { tick } = currState;
  const { pip } = currState.arena;
  const before = prevState.arena.pip;
  const moved =
    prevState.levelId === currState.levelId &&
    (pip.x !== before.x || pip.y !== before.y);
  const pushed =
    pip.pushCooldownTicks >
    (prev?.pushCooldownTicks ?? before.pushCooldownTicks);
  return {
    turn: advanceTurn(prev?.turn, pip.facing, tick, instant || !pip.alive),
    lastMovedTick: moved ? tick : (prev?.lastMovedTick ?? -Infinity),
    push: pushed
      ? { dir: pip.facing, startTick: tick }
      : pip.alive
        ? (prev?.push ?? null)
        : null,
    pushCooldownTicks: pip.pushCooldownTicks,
  };
}

function advanceAttack(
  prev: AttackState | null,
  enemy: EnemyState,
  tick: number,
): AttackState | null {
  const { telegraphKind: kind, telegraphTicksRemaining: remaining } = enemy;
  if (kind !== undefined && remaining !== undefined) {
    const ongoing =
      prev !== null &&
      prev.kind === kind &&
      prev.dir === enemy.dir &&
      tick < prev.startTick + prev.warningTicks;
    return ongoing
      ? prev
      : { kind, dir: enemy.dir, startTick: tick, warningTicks: remaining };
  }
  // The strike plays out unless the Enemy turns away.
  return prev !== null &&
    prev.dir === enemy.dir &&
    tick < prev.startTick + prev.warningTicks + ENEMY_STRIKE_TICKS
    ? prev
    : null;
}

/** Advance the drawn headings for one rendered frame. Repeating a tick changes nothing. */
export function advanceCastMotion(
  prev: CastMotion,
  prevState: Readonly<RunState>,
  currState: Readonly<RunState>,
  instant: boolean,
): CastMotion {
  const enemies = new Map<number, EnemyMotion>();
  for (const enemy of currState.arena.enemies) {
    if (enemy.state === "active") {
      const before = prev.enemies.get(enemy.entityId);
      enemies.set(enemy.entityId, {
        turn: advanceTurn(before?.turn, enemy.dir, currState.tick, instant),
        attack: advanceAttack(before?.attack ?? null, enemy, currState.tick),
      });
    }
  }
  return {
    pip: advancePip(prev.pip, prevState, currState, instant),
    enemies,
  };
}
