import { describe, expect, it } from "vitest";

import { FIXED_TICK_MS, TickClock } from "../../../src/app/host/tickClock.js";

describe("TickClock", () => {
  it("counts no time before the first Frame or after a reset", () => {
    const clock = new TickClock();
    expect(clock.beginFrame(5_000)).toBe(0);
    expect(clock.beginFrame(5_016)).toBe(16);

    clock.reset();
    expect(clock.beginFrame(9_000)).toBe(0);
  });

  it("clamps long gaps and ignores a display clock that jumps back", () => {
    const clock = new TickClock();
    clock.beginFrame(0);
    expect(clock.beginFrame(60_000)).toBe(100);
    expect(clock.beginFrame(10)).toBe(0);
    expect(clock.beginFrame(Number.NaN)).toBe(0);
  });

  it("releases one Tick per fixed step and interpolates the rest", () => {
    const clock = new TickClock();
    clock.accrue(FIXED_TICK_MS * 2.5);
    let ticks = 0;
    while (clock.tickDue) {
      clock.consumeTick();
      ticks += 1;
    }
    expect(ticks).toBe(2);
    expect(clock.alpha).toBeCloseTo(0.5);
  });

  it("counts down to a later Tick and stops at zero", () => {
    const clock = new TickClock();
    clock.accrue(FIXED_TICK_MS / 2);
    expect(clock.msUntilTick(3)).toBeCloseTo(FIXED_TICK_MS * 2.5);
    expect(clock.msUntilTick(0)).toBe(0);
  });

  it("drops owed time without losing track of the display", () => {
    const clock = new TickClock();
    clock.beginFrame(0);
    clock.accrue(FIXED_TICK_MS);
    clock.dropBacklog();
    expect(clock.tickDue).toBe(false);
    expect(clock.beginFrame(10)).toBe(10);
  });
});
