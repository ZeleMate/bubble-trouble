import { SIM_TICK_RATE_HZ } from "../../sim/index.js";

export const FIXED_TICK_MS = 1000 / SIM_TICK_RATE_HZ;
const MAX_FRAME_DELTA_MS = 100;
const TICK_EPSILON_MS = 1e-4;

/**
 * Turns display timestamps into fixed simulation Ticks. Long gaps between Frames are
 * clamped, so a tab that slept does not fast-forward the Run when it wakes up.
 */
export class TickClock {
  private lastTimestampMs: number | null = null;
  private backlogMs = 0;

  /** Real time since the previous Frame, clamped. The first Frame after a reset is 0. */
  beginFrame(timestampMs: number): number {
    const elapsed = timestampMs - (this.lastTimestampMs ?? timestampMs);
    this.lastTimestampMs = timestampMs;
    return Number.isFinite(elapsed) && elapsed > 0
      ? Math.min(elapsed, MAX_FRAME_DELTA_MS)
      : 0;
  }

  /** Owe the simulation this much time. */
  accrue(simMs: number): void {
    this.backlogMs += simMs;
  }

  get tickDue(): boolean {
    return this.backlogMs + TICK_EPSILON_MS >= FIXED_TICK_MS;
  }

  consumeTick(): void {
    this.backlogMs = Math.max(0, this.backlogMs - FIXED_TICK_MS);
  }

  /** How far the display is between the last Tick and the next, 0 to 1. */
  get alpha(): number {
    return Math.min(1, this.backlogMs / FIXED_TICK_MS);
  }

  /** Real time at normal speed until this many more Ticks are done. */
  msUntilTick(ticks: number): number {
    return Math.max(0, ticks * FIXED_TICK_MS - this.backlogMs);
  }

  /** Drop owed time without losing track of the display. */
  dropBacklog(): void {
    this.backlogMs = 0;
  }

  /** Start over: time that passes until the next Frame does not count. */
  reset(): void {
    this.lastTimestampMs = null;
    this.backlogMs = 0;
  }
}
