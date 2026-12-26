import { expect, it } from "vitest";

import {
  SIM_TICK_RATE_HZ,
  createInitialRunState,
  isLowOnTime,
  type RunState,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

it("is low on time in the last 15 seconds of play, and not once they are over", () => {
  const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
    mode: "classic",
    seed: 1,
  });
  const isLow = (
    levelTicksRemaining: number,
    phase: RunState["phase"] = "playing",
  ): boolean =>
    isLowOnTime({
      ...base,
      phase,
      arena: { ...base.arena, levelTicksRemaining },
    });
  const limit = 15 * SIM_TICK_RATE_HZ;
  expect([limit, limit - 1, 1, 0].map((ticks) => isLow(ticks))).toEqual([
    false,
    true,
    true,
    false,
  ]);
  expect(isLow(1, "ready")).toBe(false);
  expect(isLow(1, "level_clear")).toBe(false);
});
