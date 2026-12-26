import { describe, expect, it } from "vitest";
import {
  hasJumped,
  isFastForward,
  redrawOf,
} from "../../src/render/frameFlow.js";
import type { RenderFrame } from "../../src/render/index.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  createInitialRunState,
} from "../../src/sim/index.js";

const STATE = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
  mode: "classic",
  seed: 1,
});

/** A Frame with every cue there is. */
const FULL_FRAME: Required<RenderFrame> = {
  prevState: STATE,
  currState: { ...STATE, tick: STATE.tick + 1 },
  alpha: 0.5,
  events: [{ type: "pipMoved", tick: 1, x: 1, y: 1, dir: "left" }],
  simSpeedMultiplier: 2,
  callouts: [{ kind: "close_call", x: 1, y: 1 }],
  ghost: {
    x: 2,
    y: 3,
    facing: "left",
    moving: true,
    opacity: 0.4,
    byAgent: false,
  },
  openingShot: true,
  actionShot: {
    target: { x: 1, y: 1 },
    subject: { x: 2, y: 1 },
    dir: "left",
    blast: false,
    progress: 0.5,
    timeScale: 0.25,
  },
  nextLevelInSec: 0.3,
};

describe("hasJumped", () => {
  const last = { levelId: STATE.levelId, lastTick: 10 };
  const at = (tick: number, levelId = STATE.levelId) => ({
    currState: { ...STATE, levelId, tick },
  });

  it("follows on the same Tick and on any later one", () => {
    expect(hasJumped(last, at(10))).toBe(false);
    expect(hasJumped(last, at(11))).toBe(false);
    expect(hasJumped(last, at(500))).toBe(false);
  });

  it("jumps to an earlier Tick and to another Level", () => {
    expect(hasJumped(last, at(9))).toBe(true);
    expect(hasJumped(last, at(11, "classic-02"))).toBe(true);
  });
});

describe("isFastForward", () => {
  it("is on above normal speed only, which is the default", () => {
    expect(isFastForward({})).toBe(false);
    expect(isFastForward({ simSpeedMultiplier: 1 })).toBe(false);
    expect(isFastForward({ simSpeedMultiplier: 2 })).toBe(true);
    expect(isFastForward({ simSpeedMultiplier: 4 })).toBe(true);
  });
});

describe("redrawOf", () => {
  /** What the picture shows is kept, what happens in it is dropped. A new cue has to choose. */
  const IN_A_REDRAW: Record<keyof RenderFrame, "kept" | "dropped"> = {
    prevState: "kept",
    currState: "kept",
    alpha: "kept",
    events: "dropped",
    simSpeedMultiplier: "kept",
    callouts: "dropped",
    ghost: "kept",
    openingShot: "kept",
    actionShot: "kept",
    nextLevelInSec: "kept",
  };

  it("keeps what the picture shows and drops what happened in it", () => {
    const fields = Object.keys(IN_A_REDRAW) as (keyof RenderFrame)[];
    const redraw = redrawOf(FULL_FRAME);
    for (const field of fields) {
      expect(redraw[field], field).toEqual(
        IN_A_REDRAW[field] === "kept" ? FULL_FRAME[field] : [],
      );
    }
    expect(Object.keys(redraw).sort()).toEqual([...fields].sort());
  });
});
