import { EPS, OPPOSITE_DIR, enemyBaseSpeed } from "../grid.js";
import type { CardinalDir } from "../types.js";
import { emit, type TickContext } from "./context.js";
import { enemiesInOrder } from "./enemies.js";
import {
  LANES,
  acrossOf,
  alongOf,
  approach,
  isOpenAt,
  isSameAxis,
  moveTo,
  nextCenter,
  type Lane,
} from "./lane.js";
import type { WorkingEnemy } from "./workingArena.js";

interface LanePosition {
  readonly along: number;
  readonly across: number;
}

/** The lanes on both sides, the closer one first. */
function nearestLanes(across: number): readonly number[] {
  const a = Math.floor(across);
  const b = Math.ceil(across);
  if (a === b) {
    return [a];
  }
  return Math.abs(a - across) <= Math.abs(b - across) ? [a, b] : [b, a];
}

/** Go forward, but no further than the center of the current cell. */
function advanceToCenter(lane: Lane, along: number, step: number): number {
  const target = along + lane.sign * step;
  const center = Math.round(along);
  return lane.sign > 0 ? Math.min(target, center) : Math.max(target, center);
}

/** Cut the corner into a lane. What is left of the step goes forward. */
function glideIntoLane(
  ctx: TickContext,
  lane: Lane,
  { along, across }: LanePosition,
  targetLane: number,
  step: number,
): LanePosition {
  const assist = Math.min(Math.abs(targetLane - across), step);
  const glided = approach(across, targetLane, step);
  if (Math.abs(targetLane - glided) <= EPS) {
    return {
      along: along + lane.sign * (step - assist),
      across: targetLane,
    };
  }
  const isClear = isOpenAt(
    ctx,
    lane,
    nextCenter(along, lane.sign),
    Math.round(across),
  );
  return {
    along: isClear ? along + lane.sign * step * 0.5 : along,
    across: glided,
  };
}

/** Pip's step under its own power, with help around corners that it almost lines up with. */
function swimStep(ctx: TickContext, lane: Lane): LanePosition {
  const { pip, rules } = ctx;
  const step = rules.pipSpeed / rules.tickRateHz;
  const along = alongOf(lane, pip);
  const across = acrossOf(lane, pip);
  const cell = Math.round(along);
  const next = nextCenter(along, lane.sign);
  const isBeforeCenter = lane.sign * (cell - along) > EPS;

  const targetLane = nearestLanes(across).find((candidate) => {
    const offset = Math.abs(candidate - across);
    return (
      offset <= rules.cornerSnapWindow + EPS &&
      isOpenAt(ctx, lane, cell, candidate) &&
      (isOpenAt(ctx, lane, next, candidate) ||
        (offset <= EPS && isBeforeCenter))
    );
  });

  if (targetLane === undefined) {
    const isBlocked = !isOpenAt(
      ctx,
      lane,
      cell + lane.sign,
      Math.round(across),
    );
    return {
      along: isBlocked ? advanceToCenter(lane, along, step) : along,
      across,
    };
  }
  if (Math.abs(targetLane - across) > EPS) {
    return glideIntoLane(ctx, lane, { along, across }, targetLane, step);
  }
  return {
    along: isOpenAt(ctx, lane, next, targetLane)
      ? along + lane.sign * step
      : advanceToCenter(lane, along, step),
    across: targetLane,
  };
}

/** How far a Current takes Pip along. */
function driftStep(
  ctx: TickContext,
  lane: Lane,
  currentDir: CardinalDir,
): LanePosition {
  const { pip, rules } = ctx;
  const step = rules.currentDriftSpeed / rules.tickRateHz;
  const along = alongOf(lane, pip);
  const across = acrossOf(lane, pip);
  const cell = Math.round(along);
  const next = nextCenter(along, lane.sign);
  const isOpenLane = (candidate: number): boolean =>
    isOpenAt(ctx, lane, cell, candidate) &&
    isOpenAt(ctx, lane, next, candidate);

  const ownLane = Math.round(across);
  if (Math.abs(across - ownLane) <= EPS) {
    if (isOpenAt(ctx, lane, next, ownLane)) {
      return { along: along + lane.sign * step, across: ownLane };
    }
    const isPastCenter = lane.sign * (along - cell) > EPS;
    return {
      along: isPastCenter ? along : advanceToCenter(lane, along, step),
      across: ownLane,
    };
  }

  const lanes = nearestLanes(across);
  if (lanes.every(isOpenLane)) {
    return { along: along + lane.sign * step, across };
  }
  // Pip that swims across the Current is not pulled out of its way.
  if (ctx.pipMoveDir === null || isSameAxis(ctx.pipMoveDir, currentDir)) {
    const targetLane = lanes.find(
      (candidate) =>
        Math.abs(candidate - across) <= rules.cornerSnapWindow + EPS &&
        isOpenLane(candidate),
    );
    if (targetLane !== undefined) {
      return glideIntoLane(ctx, lane, { along, across }, targetLane, step);
    }
  }
  return { along, across };
}

function movePip(ctx: TickContext, lane: Lane, to: LanePosition): void {
  moveTo(
    ctx.pip,
    lane,
    Math.max(0, Math.min(lane.maxAlong, to.along)),
    Math.max(0, Math.min(lane.maxAcross, to.across)),
  );
}

function currentAt(
  { currentGrid }: TickContext,
  { x, y }: { readonly x: number; readonly y: number },
): CardinalDir | null {
  return currentGrid?.[Math.round(y)]?.[Math.round(x)] ?? null;
}

function advancePip(ctx: TickContext): void {
  const { pip, pipMoveDir } = ctx;
  if (!pip.alive) {
    return;
  }
  if (pipMoveDir !== null) {
    const { x, y } = pip;
    const lane = LANES[pipMoveDir];
    movePip(ctx, lane, swimStep(ctx, lane));
    if (pip.x !== x || pip.y !== y) {
      emit(ctx, { type: "pipMoved", x: pip.x, y: pip.y, dir: pipMoveDir });
    }
  }
  const currentDir = currentAt(ctx, pip);
  if (currentDir !== null && ctx.rules.currentDriftSpeed > 0) {
    const lane = LANES[currentDir];
    movePip(ctx, lane, driftStep(ctx, lane, currentDir));
  }
}

/** Without Currents, Enemies never leave the middle of their lane. */
function advanceEnemyInLane(
  ctx: TickContext,
  enemy: WorkingEnemy,
  step: number,
): void {
  const lane = LANES[enemy.dir];
  const along = alongOf(lane, enemy);
  const across = acrossOf(lane, enemy);
  const next = nextCenter(along, lane.sign);
  let to = approach(along, next, step);
  if (to === next && !isOpenAt(ctx, lane, next, Math.round(across))) {
    to = Math.round(along);
  }
  moveTo(enemy, lane, to, across);
}

/** Bring an Enemy that a Current has moved off its lane back to the middle of one. */
function returnToLane(
  ctx: TickContext,
  enemy: WorkingEnemy,
  lane: Lane,
  step: number,
): void {
  const along = alongOf(lane, enemy);
  const across = acrossOf(lane, enemy);
  const cell = Math.round(along);
  const targetLane = [
    Math.round(across),
    Math.floor(across),
    Math.ceil(across),
  ].find((candidate) => isOpenAt(ctx, lane, cell, candidate));
  moveTo(
    enemy,
    lane,
    along,
    targetLane === undefined ? across : approach(across, targetLane, step),
  );
}

/** Go forward to the next cell if it is open for both lanes that the Enemy touches. */
function advanceIfOpen(
  ctx: TickContext,
  lane: Lane,
  { along, across }: LanePosition,
  sign: number,
  distance: number,
): number {
  const next = nextCenter(along, sign);
  const canAdvance = nearestLanes(across).every((candidate) =>
    isOpenAt(ctx, lane, next, candidate),
  );
  // Blocked in front: back to the center that it has just left.
  return approach(along, canAdvance ? next : next - sign, distance);
}

/** Drift across the lanes, unless a cell that the Enemy touches is blocked on that side. */
function driftAcross(
  ctx: TickContext,
  lane: Lane,
  { along, across }: LanePosition,
  sign: number,
  distance: number,
): number {
  const nextLane = nextCenter(across, sign);
  const lastCell = Math.ceil(along - EPS);
  for (let cell = Math.floor(along + EPS); cell <= lastCell; cell += 1) {
    if (!isOpenAt(ctx, lane, cell, nextLane)) {
      return across;
    }
  }
  return approach(across, nextLane, distance);
}

/** A Current speeds an Enemy up, slows it down or carries it sideways. */
function advanceEnemyInCurrents(
  ctx: TickContext,
  enemy: WorkingEnemy,
  step: number,
): void {
  const { rules } = ctx;
  const lane = LANES[enemy.dir];
  const drift = rules.currentDriftSpeed / rules.tickRateHz;
  const currentDir = drift > 0 ? currentAt(ctx, enemy) : null;
  const sideCurrent =
    currentDir !== null && !isSameAxis(currentDir, enemy.dir)
      ? LANES[currentDir]
      : null;
  const across = acrossOf(lane, enemy);
  if (sideCurrent === null && Math.abs(across - Math.round(across)) > EPS) {
    returnToLane(ctx, enemy, lane, step);
    return;
  }

  let speed = step;
  if (currentDir === enemy.dir) {
    speed += drift;
  } else if (currentDir === OPPOSITE_DIR[enemy.dir]) {
    // A strong Current pushes it backwards.
    speed -= drift;
  }
  const from = { along: alongOf(lane, enemy), across };
  const along =
    speed === 0
      ? from.along
      : advanceIfOpen(
          ctx,
          lane,
          from,
          speed > 0 ? lane.sign : -lane.sign,
          Math.abs(speed),
        );
  moveTo(
    enemy,
    lane,
    along,
    sideCurrent === null
      ? across
      : driftAcross(ctx, lane, { along, across }, sideCurrent.sign, drift),
  );
}

/** Pass 3: Advance Pip (with smooth corner-assist), active Enemies, and Showcase Current swimmer drift. */
export function moveActors(ctx: TickContext): void {
  advancePip(ctx);
  const { rules } = ctx;
  for (const enemy of enemiesInOrder(ctx)) {
    if (enemy.state !== "active" || enemy.telegraphKind !== undefined) {
      continue;
    }
    const step =
      (enemyBaseSpeed(enemy.archetype, rules) * rules.enemySpeedScale) /
      rules.tickRateHz;
    if (ctx.currentGrid === undefined) {
      advanceEnemyInLane(ctx, enemy, step);
    } else {
      advanceEnemyInCurrents(ctx, enemy, step);
    }
  }
}
