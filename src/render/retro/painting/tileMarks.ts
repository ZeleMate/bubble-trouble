import type { CardinalDir } from "../../../sim/index.js";
import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import type {
  BouncePipOverlay,
  PlannedFloorHighlight,
} from "../scene/plannedDraws.js";
import { RETRO_TILE_SIZE } from "../spriteManifest.js";

/** A square on the floor that warns of a blast, a push or an arm of the Kraken. */
export function paintFloorHighlight(
  ctx: CanvasRenderingContext2D,
  hl: PlannedFloorHighlight,
): void {
  ctx.save();
  ctx.strokeStyle = hl.color;
  ctx.lineWidth = 2;
  if (hl.dashed) {
    ctx.setLineDash([4, 4]);
  }
  ctx.strokeRect(hl.x + 2, hl.y + 2, RETRO_TILE_SIZE - 4, RETRO_TILE_SIZE - 4);
  ctx.restore();
}

/** One bead for each bounce a Bubble has left. */
export function paintBouncePips(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pips: BouncePipOverlay,
): void {
  ctx.save();
  if (pips.mode === "hollow_ring") {
    ctx.strokeStyle = pips.color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 27, y + 27, 6, 6);
    ctx.restore();
    return;
  }

  const offsets: readonly (readonly [number, number])[] =
    pips.count === 1
      ? [[29, 29]]
      : pips.count === 2
        ? [
            [24, 30],
            [30, 25],
          ]
        : [
            [20, 31],
            [26, 29],
            [30, 24],
          ];

  for (const [ox, oy] of offsets) {
    // A white bead with cut corners and a soft dark ring, like a small air bubble.
    ctx.fillStyle = "rgba(11, 16, 32, 0.5)";
    ctx.fillRect(x + ox - 1, y + oy, 5, 3);
    ctx.fillRect(x + ox, y + oy - 1, 3, 5);
    ctx.fillStyle = RETRO_FOREGROUND_PALETTE.pipDotFill;
    ctx.fillRect(x + ox, y + oy, 3, 3);
    ctx.fillStyle = pips.color;
    ctx.fillRect(x + ox + 2, y + oy + 2, 1, 1);
  }
  ctx.restore();
}

/** A small mark at the edge of an Enemy that is about to act in a direction. */
export function paintTelegraphChevron(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: CardinalDir,
): void {
  ctx.save();
  ctx.fillStyle = RETRO_FOREGROUND_PALETTE.telegraphWarn;
  ctx.strokeStyle = RETRO_FOREGROUND_PALETTE.outline;
  ctx.lineWidth = 1;

  const mid = Math.floor(RETRO_TILE_SIZE / 2) - 3;
  const far = RETRO_TILE_SIZE - 6;
  let rx = x + mid;
  let ry = y + 2;
  let rw = 6;
  let rh = 4;
  if (dir === "down") {
    ry = y + far;
  } else if (dir === "left") {
    rx = x + 2;
    ry = y + mid;
    rw = 4;
    rh = 6;
  } else if (dir === "right") {
    rx = x + far;
    ry = y + mid;
    rw = 4;
    rh = 6;
  }
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.restore();
}

/** A square outline around a creature. */
export function paintStatusRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 3, y + 3, RETRO_TILE_SIZE - 6, RETRO_TILE_SIZE - 6);
  ctx.restore();
}
