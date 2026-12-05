export interface PrngResult<T> {
  readonly value: T;
  readonly nextState: number;
}

const UINT32_SPAN = 0x1_0000_0000;
const MULBERRY32_STEP = 0x6d2b79f5;

/** Coerce any numeric seed into an unsigned 32-bit integer PRNG state. */
export function normalizeSeed(seed: number): number {
  return seed >>> 0;
}

/** Advance a Mulberry32 state by one step and return an unsigned 32-bit integer. */
export function nextUint32(state: number): PrngResult<number> {
  const nextState = ((state >>> 0) + MULBERRY32_STEP) >>> 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = (t ^ (t >>> 14)) >>> 0;
  return { value, nextState };
}

/** Draw a deterministic floating-point number in [0, 1). */
export function nextFloat(state: number): PrngResult<number> {
  const { value, nextState } = nextUint32(state);
  return {
    value: value / UINT32_SPAN,
    nextState,
  };
}

/** Draw a deterministic integer in [0, maxExclusive). */
export function nextInt(
  state: number,
  maxExclusive: number,
): PrngResult<number> {
  if (
    !Number.isInteger(maxExclusive) ||
    maxExclusive < 1 ||
    maxExclusive > UINT32_SPAN
  ) {
    throw new RangeError(
      `nextInt requires integer maxExclusive in [1, ${String(UINT32_SPAN)}], received ${String(maxExclusive)}.`,
    );
  }

  const { value: raw, nextState } = nextUint32(state);
  const value = Number((BigInt(raw) * BigInt(maxExclusive)) >> 32n);
  return { value, nextState };
}

/** Draw a deterministic index weighted by non-negative finite weights. */
export function nextWeightedIndex(
  state: number,
  weights: readonly number[],
): PrngResult<number> {
  if (weights.length === 0) {
    throw new RangeError(
      "nextWeightedIndex requires a non-empty weights array.",
    );
  }

  let total = 0;
  let lastPositiveIndex = -1;
  for (const [i, weight] of weights.entries()) {
    if (!Number.isFinite(weight) || weight < 0) {
      throw new RangeError(
        `nextWeightedIndex requires finite non-negative weights; invalid entry at index ${String(i)}.`,
      );
    }
    if (weight > 0) {
      total += weight;
      lastPositiveIndex = i;
    }
  }

  if (total <= 0 || lastPositiveIndex === -1) {
    throw new RangeError(
      "nextWeightedIndex requires at least one positive weight.",
    );
  }

  const { value: roll, nextState } = nextFloat(state);
  const target = roll * total;
  let cumulative = 0;

  for (const [i, weight] of weights.entries()) {
    if (weight <= 0) {
      continue;
    }
    cumulative += weight;
    if (target < cumulative) {
      return { value: i, nextState };
    }
  }

  return { value: lastPositiveIndex, nextState };
}

/** Pick one element uniformly from a non-empty readonly array. */
export function pickOne<T>(state: number, items: readonly T[]): PrngResult<T> {
  if (items.length === 0) {
    throw new RangeError("pickOne requires a non-empty array.");
  }

  const { value: index, nextState } = nextInt(state, items.length);
  return { value: items[index] as T, nextState };
}
