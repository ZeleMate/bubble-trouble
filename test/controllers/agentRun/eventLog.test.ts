import { describe, expect, it } from "vitest";

import { EventLog } from "../../../src/controllers/agentRun/eventLog.js";
import { MAX_RECENT_SNAPSHOT_EVENTS } from "../../../src/controllers/arenaSnapshot.js";
import type { SimEvent } from "../../../src/sim/index.js";

function runWon(tick: number): SimEvent {
  return { type: "runWon", tick, levelId: "level", score: 0 };
}

function runsWon(from: number, to: number): SimEvent[] {
  return Array.from({ length: to - from + 1 }, (_, i) => runWon(from + i));
}

function unseenTicks(log: EventLog): number[] {
  return log.unseen().events.map((event) => event.tick);
}

describe("EventLog", () => {
  it("keeps what happened while the model was thinking", () => {
    const log = new EventLog();
    log.record(runsWon(1, 3));
    const { mark } = log.unseen();
    log.record(runsWon(4, 5));

    expect(unseenTicks(log)).toEqual([1, 2, 3, 4, 5]);
    log.forget(mark);
    expect(unseenTicks(log)).toEqual([4, 5]);
    log.forget(log.unseen().mark);
    expect(unseenTicks(log)).toEqual([]);
  });

  it("keeps only the latest events, also when more came than fit", () => {
    const log = new EventLog();
    log.record(runsWon(1, 2));
    const { mark } = log.unseen();
    log.record(runsWon(3, MAX_RECENT_SNAPSHOT_EVENTS + 10));
    log.forget(mark);

    expect(unseenTicks(log)).toHaveLength(MAX_RECENT_SNAPSHOT_EVENTS);
    expect(unseenTicks(log)[0]).toBe(11);
  });

  it("leaves out Pip's own steps", () => {
    const log = new EventLog();
    log.record([
      { type: "pipMoved", tick: 1, x: 1, y: 1, dir: "up" },
      runWon(2),
    ]);
    expect(unseenTicks(log)).toEqual([2]);
  });
});
