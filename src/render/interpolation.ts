import type { RunState } from "../sim/index.js";

/** Check whether two RunStates represent continuous intra-level motion eligible for interpolation. */
export function canInterpolateStates(
  prevState: Readonly<RunState>,
  currState: Readonly<RunState>,
): boolean {
  if (prevState.levelId !== currState.levelId) {
    return false;
  }
  if (prevState.phase === "player_dying" && currState.phase === "playing") {
    return false;
  }
  return currState.tick >= prevState.tick;
}

/** Clamp interpolation factor alpha into [0, 1]. */
export function clampAlpha(alpha: number): number {
  if (!Number.isFinite(alpha) || alpha <= 0) {
    return 0;
  }
  if (alpha >= 1) {
    return 1;
  }
  return alpha;
}

/** Where every Bubble is, resting or sliding, by entity id. */
export function collectBubblePositions(
  state: Readonly<RunState>,
): ReadonlyMap<number, { readonly x: number; readonly y: number }> {
  const positions = new Map<
    number,
    { readonly x: number; readonly y: number }
  >();
  for (const row of state.arena.bubbles.resting) {
    for (const bubble of row) {
      if (bubble !== null) {
        positions.set(bubble.entityId, { x: bubble.x, y: bubble.y });
      }
    }
  }
  for (const bubble of state.arena.bubbles.sliding) {
    positions.set(bubble.entityId, { x: bubble.x, y: bubble.y });
  }
  return positions;
}

interface Entity {
  readonly entityId: number;
  readonly x: number;
  readonly y: number;
}

/** Entities in a stable draw order, each with where it was one Tick ago. */
export function pairWithPrevious<T extends Entity>(
  prev: readonly T[],
  curr: readonly T[],
): { readonly prev: T | undefined; readonly curr: T }[] {
  const prevById = new Map(prev.map((entity) => [entity.entityId, entity]));
  return [...curr]
    .sort((a, b) => a.entityId - b.entityId)
    .map((entity) => ({ prev: prevById.get(entity.entityId), curr: entity }));
}
