import {
  HUD_DIVIDER_Y,
  RETRO_HUD_HEIGHT,
  RETRO_PLAYFIELD_WIDTH,
} from "../layoutPlanner.js";

/**
 * Dark translucent scrim over the repeating seabed in y = 440..480. At this strength every
 * HUD colour keeps a contrast of 4.5:1 or more on all six seabeds.
 */
export const HUD_SCRIM_COLOR = "rgba(4, 8, 20, 0.86)";

/** Darken the strip under the playfield, where the shell shows its HUD. */
export function paintHudStrip(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.fillStyle = HUD_SCRIM_COLOR;
  ctx.fillRect(0, HUD_DIVIDER_Y, RETRO_PLAYFIELD_WIDTH, RETRO_HUD_HEIGHT);
  ctx.restore();
}
