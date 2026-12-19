/** Frame-time statistics for the Modern frame benchmark (docs/spec/02). */

export interface FrameSample {
  /** Time the GPU was busy with the frame's render passes, or `null` without timestamps. */
  readonly gpuMs: number | null;
  /** Main-thread time spent in `Renderer.render`. */
  readonly cpuMs: number;
  /**
   * Uncapped: from the start of `Renderer.render` until the GPU has finished the frame.
   * Display-paced: time since the previous animation frame, capped by the refresh rate.
   */
  readonly frameMs: number;
}

export interface Summary {
  readonly median: number;
  readonly p95: number;
  /** Lowest and highest median of any single round: how far the runs disagree. */
  readonly lowestRound: number;
  readonly highestRound: number;
}

export interface PassInterval {
  readonly startNs: bigint;
  readonly endNs: bigint;
}

/** The value below which `fraction` of the samples fall, with linear interpolation. */
export function percentile(
  samples: readonly number[],
  fraction: number,
): number {
  if (samples.length === 0) {
    throw new RangeError("percentile needs at least one sample.");
  }
  const sorted = samples.toSorted((a, b) => a - b);
  const rank = Math.max(0, Math.min(1, fraction)) * (sorted.length - 1);
  const low = sorted[Math.floor(rank)] ?? 0;
  const high = sorted[Math.ceil(rank)] ?? low;
  return low + (high - low) * (rank - Math.floor(rank));
}

/** Pool every round's samples, and keep the per-round medians as the spread. */
export function summarize(rounds: readonly (readonly number[])[]): Summary {
  const medians = rounds.map((round) => percentile(round, 0.5));
  const all = rounds.flat();
  return {
    median: percentile(all, 0.5),
    p95: percentile(all, 0.95),
    lowestRound: Math.min(...medians),
    highestRound: Math.max(...medians),
  };
}

/**
 * Milliseconds during which at least one pass was running. Apple GPUs overlap passes
 * so much that a single pass can appear to last the whole frame: never add them up.
 */
export function gpuBusyMs(passes: readonly PassInterval[]): number {
  const sorted = passes
    .filter(({ startNs, endNs }) => endNs > startNs)
    .sort((a, b) => (a.startNs < b.startNs ? -1 : 1));
  let busy = 0n;
  let coveredUntil = 0n;
  for (const { startNs, endNs } of sorted) {
    const from = startNs > coveredUntil ? startNs : coveredUntil;
    if (endNs > from) {
      busy += endNs - from;
      coveredUntil = endNs;
    }
  }
  return Number(busy) / 1e6;
}

/** Run every variant once per round, each round starting one further along the list. */
export function interleave<T>(items: readonly T[], rounds: number): T[][] {
  return Array.from({ length: rounds }, (_, round) => {
    const offset = items.length === 0 ? 0 : round % items.length;
    return [...items.slice(offset), ...items.slice(0, offset)];
  });
}
