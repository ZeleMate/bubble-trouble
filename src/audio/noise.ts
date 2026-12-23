/** Deterministic random 32-bit numbers, so the sound never depends on `Math.random()`. */
export function noiseBits(seed: number): () => number {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
}

/** Turn random bits into a sample in [-1, 1]. */
export function toSample(bits: number): number {
  return (bits / 0xffffffff) * 2 - 1;
}
