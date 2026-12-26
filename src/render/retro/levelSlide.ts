import { isFastForward } from "../frameFlow.js";
import type { RenderFrame } from "../renderer.js";
import { LOGICAL_CANVAS_WIDTH } from "./layoutPlanner.js";

/** How long the old Level takes to slide out while the new one slides in. */
export const LEVEL_SLIDE_MS = 500;

/** Horizontal positions of both Levels during a slide, in whole logical pixels. */
export interface LevelSlideOffsets {
  readonly oldX: number;
  readonly newX: number;
}

/**
 * Whether this frame should start a slide: the Run moved on to its next Level.
 *
 * A new Run, another Mode or a loaded Replay is a plain cut, and so is replay
 * fast-forward, which would only show a blur.
 */
export function startsLevelSlide(
  lastFrame: RenderFrame | null,
  frame: RenderFrame,
  reducedMotion: boolean,
): boolean {
  if (lastFrame === null || reducedMotion || isFastForward(frame)) {
    return false;
  }
  const last = lastFrame.currState;
  const next = frame.currState;
  return (
    next.mode === last.mode &&
    next.levelIndex === last.levelIndex + 1 &&
    next.tick >= last.tick
  );
}

/** Where both Levels are drawn after `elapsedMs`, or null once the slide is over. */
export function planLevelSlide(elapsedMs: number): LevelSlideOffsets | null {
  if (elapsedMs >= LEVEL_SLIDE_MS) {
    return null;
  }
  const t = Math.max(0, elapsedMs) / LEVEL_SLIDE_MS;
  const eased = t * t * (3 - 2 * t);
  const newX = Math.round(LOGICAL_CANVAS_WIDTH * (1 - eased));
  return { oldX: newX - LOGICAL_CANVAS_WIDTH, newX };
}
