import {
  NoToneMapping,
  type RenderTarget,
  SRGBColorSpace,
  Vector2,
} from "three";
import type { WebGPURenderer } from "three/webgpu";
import { describe, expect, it } from "vitest";
import { createDiveCurtainPass } from "../../src/render/modern/diveCurtain.js";
import {
  advanceDive,
  DIVE_CLOSE_SEC,
  type DiveState,
  isDiveInto,
  NO_DIVE,
} from "../../src/render/modern/divePlanner.js";
import { getModernThemePalette } from "../../src/render/modern/palette3d.js";
import type { RenderFrame } from "../../src/render/renderer.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  createInitialRunState,
  type RunState,
} from "../../src/sim/index.js";

const DT = 1 / 60;
/** The last Level of the Shallows. The next one is in the Coral Canyons. */
const LAST_SHALLOWS = CLASSIC_CAMPAIGN_LEVELS.findLastIndex(
  (level) => level.theme === "act1_shallows",
);

function frameOf(
  levelIndex: number,
  phase: RunState["phase"],
  extra: Partial<RenderFrame> = {},
): RenderFrame {
  const state = {
    ...createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
      mode: "classic",
      seed: 1,
      startLevelIndex: levelIndex,
    }),
    phase,
  };
  return { prevState: state, currState: state, alpha: 1, events: [], ...extra };
}

const FROM = frameOf(LAST_SHALLOWS, "level_clear");
const INTO = frameOf(LAST_SHALLOWS + 1, "ready");

/** Every picture of the end of a Level. */
function close(calm = false): DiveState[] {
  const states: DiveState[] = [];
  let state = advanceDive(NO_DIVE, FROM, DT, calm);
  for (let left = 60; left >= 1; left -= 1) {
    const frame = { ...FROM, nextLevelInSec: left / 60 };
    state = advanceDive(state, frame, DT, calm);
    states.push(state);
  }
  return states;
}

/** Every picture of the start of the next Level. */
function open(from: DiveState, dt = DT): DiveState[] {
  const states: DiveState[] = [];
  let state = from;
  for (let i = 0; i < 90; i += 1) {
    state = advanceDive(state, INTO, dt, false);
    states.push(state);
  }
  return states;
}

function mustLast(states: readonly DiveState[]): DiveState {
  const last = states.at(-1);
  if (last === undefined) {
    throw new Error("Expected a state");
  }
  return last;
}

describe("dive to the next Level", () => {
  it("fills the picture from below just before the Level changes", () => {
    const states = close();
    const shown = states.filter((state) => state.curtain !== null);
    expect(shown.length * DT).toBeCloseTo(DIVE_CLOSE_SEC, 1);
    const tops = shown.map((state) => state.curtain?.top ?? NaN);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(tops[0]).toBeLessThan(0);
    // Beyond the edges, with room for their swell.
    expect(tops.at(-1)).toBeGreaterThan(1.2);
    expect(mustLast(shown).curtain?.bottom).toBeLessThan(-0.2);
  });

  it("covers the first picture of the next Level and clears well before play", () => {
    const states = open(mustLast(close()));
    expect(states[0]?.curtain?.top).toBeGreaterThan(1.2);
    expect(states[0]?.curtain?.bottom).toBeLessThan(-0.2);
    const bottoms = states.flatMap(({ curtain }) =>
      curtain === null ? [] : [curtain.bottom],
    );
    expect(bottoms).toEqual([...bottoms].sort((a, b) => a - b));
    expect(bottoms.at(-1)).toBeGreaterThan(1.1);
    expect(bottoms.length).toBeLessThan(50);
    expect(mustLast(states).curtain).toBeNull();
  });

  it("lets the bubbles rise steadily, also when a picture takes long", () => {
    const closed = close();
    const states = open(mustLast(closed));
    const rises = [...closed, ...states].flatMap(({ curtain }) =>
      curtain === null ? [] : [curtain.rise],
    );
    for (let i = 1; i < rises.length; i += 1) {
      const step = (rises[i] ?? NaN) - (rises[i - 1] ?? NaN);
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(0.05);
    }
    // The change itself makes one long picture. The bubbles must not be gone after it.
    const slow = open(mustLast(closed), 0.25);
    expect(slow[1]?.curtain?.bottom).toBeLessThan(-0.2);
  });

  it("goes from the water of the old biome to that of the new one", () => {
    const states = open(mustLast(close()));
    const colorAt = (i: number) =>
      states[i]?.curtain?.light.getHexString() ?? "";
    const hexOf = (theme: "act1_shallows" | "act2_coral") =>
      getModernThemePalette(theme).waterHorizon.replace("#", "").toLowerCase();
    expect(colorAt(0)).toBe(hexOf("act1_shallows"));
    expect(colorAt(30)).toBe(hexOf("act2_coral"));
  });

  it("covers the next Level too when the end of the last one was cut short", () => {
    const before = advanceDive(NO_DIVE, FROM, DT, false);
    expect(open(before)[0]?.curtain?.top).toBeGreaterThan(1.2);
  });

  it("only follows on the Level before it", () => {
    const at = LAST_SHALLOWS;
    expect(isDiveInto(at, INTO)).toBe(true);
    expect(isDiveInto(null, INTO)).toBe(false);
    expect(isDiveInto(at + 1, INTO)).toBe(false);
    expect(isDiveInto(at + 3, INTO)).toBe(false);
    expect(isDiveInto(at, { ...INTO, openingShot: true })).toBe(false);
    expect(isDiveInto(at, frameOf(at + 1, "playing"))).toBe(false);
    expect(isDiveInto(at, { ...INTO, simSpeedMultiplier: 2 })).toBe(false);
    // A Replay of the next Level can be loaded in the middle of this one.
    const playing = advanceDive(NO_DIVE, frameOf(at, "playing"), DT, false);
    expect(open(playing)[0]?.curtain).toBeNull();
    // Back to the title screen and into another Level: no dive.
    const menu = advanceDive(
      mustLast(close()),
      { ...FROM, openingShot: true },
      DT,
      false,
    );
    expect(menu.curtain).toBeNull();
    expect(open(menu)[0]?.curtain).toBeNull();
  });

  it("still follows a shot, which shows an older Tick", () => {
    const shot = frameOf(LAST_SHALLOWS, "playing", {
      actionShot: {
        target: { x: 1, y: 1 },
        subject: { x: 1, y: 1 },
        dir: "right",
        blast: false,
        progress: 1,
        timeScale: 0.5,
      },
    });
    const state = advanceDive(mustLast(close()), shot, DT, false);
    expect(open(state)[0]?.curtain).not.toBeNull();
  });

  it("is over before play starts, however slowly the pictures come", () => {
    let state = mustLast(close());
    const covered: number[] = [];
    for (let left = 90; left >= 0; left -= 6) {
      const { currState } = INTO;
      const now = { ...currState, phaseTicksRemaining: left };
      state = advanceDive(state, { ...INTO, currState: now }, 0.05, false);
      covered.push(state.curtain === null ? 0 : 1);
    }
    expect(covered[0]).toBe(1);
    expect(covered.at(-1)).toBe(0);
    const play = frameOf(LAST_SHALLOWS + 1, "playing");
    const early = open(mustLast(close()))[3] ?? NO_DIVE;
    expect(advanceDive(early, play, DT, false).curtain).toBeNull();
  });

  it("stays away in fast-forward", () => {
    const fast = { ...FROM, nextLevelInSec: 0.1, simSpeedMultiplier: 2 };
    expect(advanceDive(NO_DIVE, fast, DT, false).curtain).toBeNull();
  });

  it("stays away when motion is reduced", () => {
    expect(close(true).every((state) => state.curtain === null)).toBe(true);
    const state = advanceDive(mustLast(close()), INTO, DT, true);
    expect(state.curtain).toBeNull();
    expect(advanceDive(state, INTO, DT, false).curtain).toBeNull();
  });
});

describe("wall of bubbles", () => {
  it("is drawn over the finished picture, and only when there is one", () => {
    const canvas = new Vector2(2560, 1600);
    let target: RenderTarget | null = null;
    /** The size of every picture of the bubbles, and how each went over the canvas. */
    const small: number[][] = [];
    const draws: { toneMapping: number; autoClear: boolean }[] = [];
    const settings = {
      toneMapping: 4,
      outputColorSpace: SRGBColorSpace,
      autoClear: true,
    };
    const fake = {
      ...settings,
      getDrawingBufferSize: (into: Vector2) => into.copy(canvas),
      getRenderTarget: () => target,
      setRenderTarget(next: RenderTarget | null) {
        target = next;
      },
      render() {
        if (target !== null) {
          small.push([target.width, target.height]);
          return;
        }
        draws.push({
          toneMapping: this.toneMapping,
          autoClear: this.autoClear,
        });
      },
    };
    // The pass uses nothing else of a renderer.
    const renderer = fake as unknown as WebGPURenderer;
    const pass = createDiveCurtainPass();
    pass.render(renderer);
    expect(draws).toHaveLength(0);
    pass.warmUp(renderer);
    expect(draws).toHaveLength(1);

    pass.set(mustLast(close()).curtain);
    pass.render(renderer);
    // It keeps the picture below and leaves the renderer as it was.
    expect(draws[1]).toEqual({ toneMapping: NoToneMapping, autoClear: false });
    expect(fake).toMatchObject(settings);

    // A sharp screen gets a smaller picture of the bubbles, any other a full one.
    canvas.set(1280, 720);
    pass.render(renderer);
    expect(small).toEqual([
      [1280, 800],
      [1280, 800],
      [1280, 720],
    ]);

    pass.set(null);
    pass.render(renderer);
    expect(draws).toHaveLength(3);
    pass.dispose();
  });
});
