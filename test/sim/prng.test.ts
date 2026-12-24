import { describe, expect, it } from "vitest";

import { nextInt } from "../../src/sim/index.js";
import {
  nextFloat,
  nextUint32,
  nextWeightedIndex,
  normalizeSeed,
  pickOne,
} from "../../src/sim/prng.js";

function collectUint32Sequence(seed: number, count: number): number[] {
  const out: number[] = [];
  let state = normalizeSeed(seed);
  for (let i = 0; i < count; i += 1) {
    const step = nextUint32(state);
    out.push(step.value);
    state = step.nextState;
  }
  return out;
}

describe("seeded deterministic PRNG", () => {
  it("normalizes arbitrary seeds to unsigned 32-bit integers", () => {
    expect(normalizeSeed(0)).toBe(0);
    expect(normalizeSeed(-1)).toBe(0xffff_ffff);
    expect(normalizeSeed(42.9)).toBe(42);
    expect(normalizeSeed(0x1_0000_0005)).toBe(5);
  });

  it("produces identical sequences for identical seeds across independent runs", () => {
    for (const seed of [0, 1, 42, -999, 0xdead_beef]) {
      const seqA = collectUint32Sequence(seed, 32);
      const seqB = collectUint32Sequence(seed, 32);
      expect(seqA).toEqual(seqB);
      for (const value of seqA) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(0xffff_ffff);
      }
    }
  });

  it("produces distinct sequences for distinct seeds", () => {
    expect(collectUint32Sequence(1, 16)).not.toEqual(
      collectUint32Sequence(2, 16),
    );
  });

  it("generates floats in [0, 1) deterministically", () => {
    let state = normalizeSeed(12345);
    for (let i = 0; i < 200; i += 1) {
      const step = nextFloat(state);
      expect(step.value).toBeGreaterThanOrEqual(0);
      expect(step.value).toBeLessThan(1);
      state = step.nextState;
    }
  });

  it("generates bounded integers via nextInt and rejects invalid ranges", () => {
    let state = normalizeSeed(777);
    const counts = [0, 0, 0, 0];

    for (let i = 0; i < 400; i += 1) {
      const step = nextInt(state, 4);
      expect(Number.isInteger(step.value)).toBe(true);
      expect(step.value).toBeGreaterThanOrEqual(0);
      expect(step.value).toBeLessThan(4);
      counts[step.value] = (counts[step.value] ?? 0) + 1;
      state = step.nextState;
    }

    for (const count of counts) {
      expect(count).toBeGreaterThan(50);
    }

    expect(nextInt(0, 1).value).toBe(0);
    const maxStep = nextInt(99, 0x1_0000_0000);
    expect(maxStep.value).toBe(nextUint32(99).value);

    expect(() => nextInt(0, 0)).toThrow(RangeError);
    expect(() => nextInt(0, -3)).toThrow(RangeError);
    expect(() => nextInt(0, 2.5)).toThrow(RangeError);
    expect(() => nextInt(0, 0x1_0000_0001)).toThrow(RangeError);
  });

  it("samples weighted indices deterministically and guards against invalid weights", () => {
    const weights = [45, 0, 30, 25];
    let stateA = normalizeSeed(2026);
    let stateB = normalizeSeed(2026);
    const counts = [0, 0, 0, 0];

    for (let i = 0; i < 500; i += 1) {
      const a = nextWeightedIndex(stateA, weights);
      const b = nextWeightedIndex(stateB, weights);
      expect(a).toEqual(b);
      expect(a.value).not.toBe(1);
      counts[a.value] = (counts[a.value] ?? 0) + 1;
      stateA = a.nextState;
      stateB = b.nextState;
    }

    expect(counts[0]).toBeGreaterThan(150);
    expect(counts[1]).toBe(0);
    expect(counts[2]).toBeGreaterThan(80);
    expect(counts[3]).toBeGreaterThan(60);

    // Subnormal float precision edge: weights whose sum rounds so roll*total === cumulative
    const fallbackEdge = nextWeightedIndex(0, [1e-300, 1]);
    expect([0, 1]).toContain(fallbackEdge.value);

    expect(() => nextWeightedIndex(0, [])).toThrow(RangeError);
    expect(() => nextWeightedIndex(0, [0, 0])).toThrow(RangeError);
    expect(() => nextWeightedIndex(0, [10, -1])).toThrow(RangeError);
    expect(() => nextWeightedIndex(0, [Number.NaN])).toThrow(RangeError);
    expect(() => nextWeightedIndex(0, [Number.POSITIVE_INFINITY])).toThrow(
      RangeError,
    );
  });

  it("picks elements uniformly via pickOne and rejects empty arrays", () => {
    const items = ["P", "E", "A", "R", "L"] as const;
    const first = pickOne(42, items);
    const repeat = pickOne(42, items);
    expect(first).toEqual(repeat);
    expect(items).toContain(first.value);

    expect(() => pickOne(0, [])).toThrow(RangeError);
  });
});
