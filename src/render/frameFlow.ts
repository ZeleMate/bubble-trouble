import type { RenderFrame } from "./renderer.js";

/** What has to be remembered of the last Frame to tell whether the next one follows on it. */
interface LastFrame {
  readonly levelId: string;
  readonly lastTick: number;
}

/**
 * Whether this Frame doesn't follow on the last one: it shows another Level, or an earlier
 * Tick. Whatever moved or glowed before has to start over.
 */
export function hasJumped(
  last: LastFrame,
  { currState }: Pick<RenderFrame, "currState">,
): boolean {
  return currState.levelId !== last.levelId || currState.tick < last.lastTick;
}

/** Whether the Frame is from a fast Replay, where effects would only be a blur. */
export function isFastForward({
  simSpeedMultiplier = 1,
}: Pick<RenderFrame, "simSpeedMultiplier">): boolean {
  return simSpeedMultiplier > 1;
}

/**
 * The same Frame to be drawn again, for example because the options changed. It keeps every
 * cue of the picture. What happened in it must not happen twice.
 */
export function redrawOf(frame: RenderFrame): RenderFrame {
  return { ...frame, events: [], callouts: [] };
}
