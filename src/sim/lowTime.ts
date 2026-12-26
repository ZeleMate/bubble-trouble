import type { RunState } from "./types.js";

const LOW_TIME_SECONDS = 15;

/** Little is left of the time bonus. Only for show and sound: no rule depends on it. */
export function isLowOnTime({
  phase,
  arena,
  rules,
}: Readonly<RunState>): boolean {
  return (
    phase === "playing" &&
    arena.levelTicksRemaining > 0 &&
    arena.levelTicksRemaining < LOW_TIME_SECONDS * rules.tickRateHz
  );
}
