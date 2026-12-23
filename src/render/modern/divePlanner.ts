import { Color } from "three";
import { SIM_TICK_RATE_HZ, type LevelTheme } from "../../sim/index.js";
import type { RenderFrame } from "../renderer.js";
import { clamp01, smoothstep } from "../scalar.js";
import { getModernThemePalette } from "./palette3d.js";

/** How long the bubbles take to fill the picture before the next Level. */
export const DIVE_CLOSE_SEC = 0.45;
/** The next Level waits behind them this long, since its first pictures take longer to draw. */
const DIVE_HOLD_SEC = 0.1;
/** How long they take to stream away again. */
const DIVE_OPEN_SEC = 0.62;
/** How far beyond the edge of the picture the wall of bubbles starts and ends, in heights. */
const OVERSCAN = 0.3;
/** A picture that took long to draw doesn't make the bubbles jump. */
const MAX_STEP_SEC = 1 / 30;
/** How fast the bubbles rise, in heights of the picture. */
const RISE_PER_SEC = 1.9;

/** A wall of bubbles across the picture. Heights go from 0 at the bottom to 1 at the top. */
export interface DiveCurtain {
  readonly top: number;
  readonly bottom: number;
  /** How far the bubbles have risen, in heights of the picture. */
  readonly rise: number;
  /** Colours of the water between them, at the bottom and at the top. */
  readonly deep: Color;
  readonly light: Color;
}

export interface DiveState {
  readonly levelIndex: number | null;
  /** The Level that is cleared and about to end, if any. */
  readonly clearedLevel: number | null;
  readonly theme: LevelTheme;
  /** The biome that the dive leaves. The water starts in its colours. */
  readonly fromTheme: LevelTheme;
  /** Time since the next Level came up behind the bubbles, or null outside a dive. */
  readonly openSec: number | null;
  readonly rise: number;
  readonly curtain: DiveCurtain | null;
}

export const NO_DIVE: DiveState = {
  levelIndex: null,
  clearedLevel: null,
  theme: "act1_shallows",
  fromTheme: "act1_shallows",
  openSec: null,
  rise: 0,
  curtain: null,
};

/** The Level that is cleared and about to end after this picture, if any. */
export function clearedLevel(
  prev: number | null,
  { currState, openingShot, actionShot }: RenderFrame,
): number | null {
  if (openingShot === true) {
    return null;
  }
  // A shot shows an older Tick, while the Run still waits at the end of the Level.
  if (actionShot !== undefined) {
    return prev;
  }
  return currState.phase === "level_clear" ? currState.levelIndex : null;
}

/** Whether this picture is the first one of the Level that follows on the cleared one. */
export function isDiveInto(
  cleared: number | null,
  { currState, openingShot, simSpeedMultiplier = 1 }: RenderFrame,
): boolean {
  return (
    cleared !== null &&
    currState.levelIndex === cleared + 1 &&
    currState.phase === "ready" &&
    openingShot !== true &&
    simSpeedMultiplier <= 1
  );
}

/** Height of an edge of the wall after a share of its way up the picture. */
function edgeAt(share: number): number {
  return -OVERSCAN + (1 + 2 * OVERSCAN) * clamp01(share);
}

/**
 * Hide the change to the next Level behind bubbles that rush up: a wall of them fills the
 * picture from below, the Level changes, and its lower edge runs up and out of the picture.
 */
export function advanceDive(
  prev: DiveState,
  frame: RenderFrame,
  dtSec: number,
  reducedMotion: boolean,
): DiveState {
  const { levelIndex, arena, phase, phaseTicksRemaining } = frame.currState;
  const isMenu = frame.openingShot === true;
  const here = {
    levelIndex: isMenu ? null : levelIndex,
    clearedLevel: clearedLevel(prev.clearedLevel, frame),
    theme: arena.theme,
    fromTheme: arena.theme,
  };
  if (reducedMotion || isMenu || (frame.simSpeedMultiplier ?? 1) > 1) {
    return { ...NO_DIVE, ...here };
  }
  const dt = Math.min(MAX_STEP_SEC, Math.max(0, dtSec));
  const rise = prev.rise + dt * RISE_PER_SEC;

  const starts = isDiveInto(prev.clearedLevel, frame);
  const isOpening =
    prev.openSec !== null &&
    prev.levelIndex === levelIndex &&
    phase === "ready";
  if (starts || isOpening) {
    const fromTheme = starts ? prev.theme : prev.fromTheme;
    // However slow the pictures come, the Arena is clear before play starts.
    const latest =
      DIVE_HOLD_SEC + DIVE_OPEN_SEC - phaseTicksRemaining / SIM_TICK_RATE_HZ;
    const openSec = starts ? 0 : Math.max((prev.openSec ?? 0) + dt, latest);
    const share = (openSec - DIVE_HOLD_SEC) / DIVE_OPEN_SEC;
    if (share >= 1) {
      return { ...NO_DIVE, ...here };
    }
    const change = smoothstep(0, 0.5, openSec / DIVE_OPEN_SEC);
    return {
      ...here,
      fromTheme,
      openSec,
      rise,
      curtain: {
        top: edgeAt(1),
        // Slow at first and then away.
        bottom: edgeAt(clamp01(share) ** 1.25),
        rise,
        ...waterColors(fromTheme, arena.theme, change),
      },
    };
  }

  const left = frame.nextLevelInSec;
  if (left === undefined || left >= DIVE_CLOSE_SEC) {
    return { ...NO_DIVE, ...here };
  }
  // Full a little early, so that no gap is left in the last picture.
  const share = (DIVE_CLOSE_SEC - left) / (DIVE_CLOSE_SEC - 0.06);
  return {
    ...here,
    openSec: null,
    rise,
    curtain: {
      top: edgeAt(share),
      bottom: -1,
      rise,
      ...waterColors(arena.theme, arena.theme, 0),
    },
  };
}

function waterColors(
  from: LevelTheme,
  to: LevelTheme,
  change: number,
): Pick<DiveCurtain, "deep" | "light"> {
  const a = getModernThemePalette(from);
  const b = getModernThemePalette(to);
  return {
    deep: new Color(a.waterDeep).lerp(new Color(b.waterDeep), change),
    light: new Color(a.waterHorizon).lerp(new Color(b.waterHorizon), change),
  };
}
