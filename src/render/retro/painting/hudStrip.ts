import type { RunState } from "../../../sim/index.js";
import type { ResolvedRendererOptions } from "../../renderer.js";
import { krakenSpriteId } from "../animationPlanner.js";
import {
  HUD_DIVIDER_Y,
  LOGICAL_CANVAS_WIDTH,
  RETRO_HUD_HEIGHT,
  RETRO_PLAYFIELD_WIDTH,
} from "../layoutPlanner.js";
import {
  HUD_DIVIDER_CORE_BOTTOM,
  HUD_DIVIDER_CORE_TOP,
  HUD_DIVIDER_LOWER_GLOW,
  HUD_DIVIDER_UPPER_GLOW,
  HUD_SCRIM_COLOR,
  planRetroHud,
} from "../retroHud.js";
import type { PixelPainter } from "./pixelPainter.js";

/** The thin glowing line between the playfield and the HUD, from top to bottom. */
const DIVIDER_ROWS = [
  HUD_DIVIDER_UPPER_GLOW,
  HUD_DIVIDER_CORE_TOP,
  HUD_DIVIDER_CORE_BOTTOM,
  HUD_DIVIDER_LOWER_GLOW,
] as const;

/** Trims the empty margin of a baked 120x120 Kraken frame. */
const KRAKEN_ICON_CROP = { x: 5, y: 2, width: 110, height: 110 } as const;

/** Paint the HUD under the playfield. Baked sprites take the place of the drawn icons. */
export function paintHudStrip(
  ctx: CanvasRenderingContext2D,
  state: Readonly<RunState>,
  options: ResolvedRendererOptions,
  painter: PixelPainter,
): void {
  ctx.save();
  ctx.fillStyle = HUD_SCRIM_COLOR;
  ctx.fillRect(0, HUD_DIVIDER_Y, RETRO_PLAYFIELD_WIDTH, RETRO_HUD_HEIGHT);
  DIVIDER_ROWS.forEach((color, row) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, HUD_DIVIDER_Y - 1 + row, LOGICAL_CANVAS_WIDTH, 1);
  });

  const krakenId = krakenSpriteId(state.arena.boss?.phase ?? 1);
  const isKrakenBaked = painter.isBaked(krakenId);
  const isPipBaked = painter.isBaked("pip_idle");
  for (const { icon, buffer, x, y } of planRetroHud(state, options).draws) {
    if (icon === "kraken" && isKrakenBaked) {
      ctx.imageSmoothingQuality = "high";
      const to = { x: x - 6, y: y - 5, width: 36, height: 36 };
      painter.paintSmoothIcon(ctx, krakenId, to, KRAKEN_ICON_CROP);
    } else if (icon === "pip" && isPipBaked) {
      const { width, height } = buffer;
      painter.paintSmoothIcon(ctx, "pip_idle", { x, y, width, height });
    } else {
      painter.paintBuffer(ctx, buffer, x, y);
    }
  }
  ctx.restore();
}
