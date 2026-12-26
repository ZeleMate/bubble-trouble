import type { RenderFrame } from "./renderer.js";

/**
 * The same Frame to be drawn again, for example because the options changed. It keeps every
 * cue of the picture. What happened in it must not happen twice.
 */
export function redrawOf(frame: RenderFrame): RenderFrame {
  return { ...frame, events: [], callouts: [] };
}
