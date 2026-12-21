import { describe, expect, it, vi } from "vitest";
import { installFrameClock } from "../../scripts/bench/frameClock.js";
import {
  gpuBusyMs,
  interleave,
  percentile,
  summarize,
} from "../../scripts/bench/frameStats.js";

const pass = (
  startMs: number,
  endMs: number,
): { startNs: bigint; endNs: bigint } => ({
  startNs: BigInt(startMs * 1e6),
  endNs: BigInt(endMs * 1e6),
});

describe("Modern frame benchmark", () => {
  it("interpolates percentiles without reordering the samples", () => {
    const samples = [4, 1, 3, 2];
    expect(percentile(samples, 0.5)).toBe(2.5);
    expect(percentile(samples, 0.95)).toBeCloseTo(3.85);
    expect(percentile([7], 0.95)).toBe(7);
    expect(samples).toEqual([4, 1, 3, 2]);
    expect(() => percentile([], 0.5)).toThrow(RangeError);
  });

  it("pools the rounds and reports how far their medians disagree", () => {
    expect(
      summarize([
        [8, 8, 8],
        [10, 10, 10],
        [9, 9, 9],
      ]),
    ).toMatchObject({ median: 9, p95: 10, lowestRound: 8, highestRound: 10 });
  });

  it("counts GPU time shared by overlapping passes once and skips the gaps", () => {
    expect(gpuBusyMs([pass(4, 6), pass(0, 2), pass(1, 3)])).toBe(5);
    // A pass nested in a longer one adds nothing.
    expect(gpuBusyMs([pass(0, 10), pass(2, 3)])).toBe(10);
    // Some drivers report an end before the start for an empty pass.
    expect(gpuBusyMs([pass(5, 4)])).toBe(0);
    expect(gpuBusyMs([])).toBe(0);
  });

  it("runs every variant once per round, from a different starting point", () => {
    expect(interleave(["a", "b", "c"], 4)).toEqual([
      ["a", "b", "c"],
      ["b", "c", "a"],
      ["c", "a", "b"],
      ["a", "b", "c"],
    ]);
    expect(interleave([], 1)).toEqual([[]]);
  });

  it("runs queued frame callbacks on demand when uncapped", async () => {
    const native = vi.fn<typeof requestAnimationFrame>(() => 0);
    const target = {
      requestAnimationFrame: native,
      cancelAnimationFrame: vi.fn<typeof cancelAnimationFrame>(),
    };
    const clock = installFrameClock(target, "uncapped", () => 42);
    const seen: string[] = [];
    target.requestAnimationFrame((time) => {
      seen.push(`first at ${String(time)}`);
      target.requestAnimationFrame(() => seen.push("second"));
    });
    target.cancelAnimationFrame(
      target.requestAnimationFrame(() => seen.push("cancelled")),
    );

    expect(await clock.advance()).toBe(42);
    expect(seen).toEqual(["first at 42"]);
    await clock.advance();
    expect(seen).toEqual(["first at 42", "second"]);
    expect(native).not.toHaveBeenCalled();
  });

  it("waits for the display when paced by it", async () => {
    const target = {
      requestAnimationFrame: (callback: FrameRequestCallback): number => {
        callback(16);
        return 1;
      },
      cancelAnimationFrame: () => undefined,
    };
    const clock = installFrameClock(target, "display", () => 42);
    expect(await clock.advance()).toBe(16);
  });
});
