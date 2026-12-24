import type { LevelTheme } from "../../../sim/index.js";
import { BufferCanvases } from "../bufferCanvases.js";
import {
  HUD_DIVIDER_Y,
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "../layoutPlanner.js";
import type { PlannedSpriteDraw } from "../scene/plannedDraws.js";
import { SEABED_TILE_SIZE, getSeabedTile } from "../seabedBackgrounds.js";
import {
  isPixelBuffer,
  type PixelBuffer,
  type SpriteAtlas,
  type SpriteId,
  type SpriteSource,
} from "../spriteManifest.js";

interface Placement {
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Paints sprites and drawn pixels onto a 2D canvas, on whole pixels. It hides where a picture is
 * kept and how it becomes something the canvas can draw. Drawn extras that a baked sheet already
 * shows are up to the caller, who asks `isBaked`.
 */
export class PixelPainter {
  private readonly bufferCanvases: BufferCanvases;

  constructor(
    private readonly atlas: SpriteAtlas,
    createCanvas: () => HTMLCanvasElement,
  ) {
    this.bufferCanvases = new BufferCanvases(createCanvas);
  }

  /** Whether a baked sheet holds this sprite. */
  isBaked(spriteId: SpriteId): boolean {
    return this.atlas.hasOverride?.(spriteId) === true;
  }

  /** Cover the canvas with the repeating seabed of a theme. */
  paintSeabed(ctx: CanvasRenderingContext2D, theme: LevelTheme): void {
    const seabed = this.atlas.getSeabedTile?.(theme) ?? getSeabedTile(theme);
    const drawable = this.drawableOf(seabed);
    const width = seabedSide("width" in seabed ? seabed.width : 0);
    const height = seabedSide("height" in seabed ? seabed.height : 0);
    for (let y = 0; y < LOGICAL_CANVAS_HEIGHT; y += height) {
      const h = Math.min(height, LOGICAL_CANVAS_HEIGHT - y);
      for (let x = 0; x < LOGICAL_CANVAS_WIDTH; x += width) {
        const w = Math.min(width, LOGICAL_CANVAS_WIDTH - x);
        ctx.drawImage(drawable, 0, 0, w, h, x, y, w, h);
      }
    }
  }

  /** Paint a planned sprite with its mirroring, squash and rotation. */
  paintSprite(ctx: CanvasRenderingContext2D, draw: PlannedSpriteDraw): void {
    const { source, sx, sy, sw, sh } = this.atlas.getFrame(
      draw.spriteId,
      draw.frameIndex,
    );
    const drawable = this.drawableOf(source);
    const blit = (x: number, y: number): void => {
      ctx.drawImage(drawable, sx, sy, sw, sh, x, y, sw, sh);
    };
    const x = Math.round(draw.x);
    const y = Math.round(draw.y);
    const { scaleX = 1, scaleY = 1, rotationRad = 0 } = draw;

    ctx.save();
    ctx.globalAlpha = draw.alpha;
    if (scaleX !== 1 || scaleY !== 1 || rotationRad !== 0) {
      // Rotate around the center; squash/stretch unrotated sprites from their feet.
      const pivotY = rotationRad !== 0 ? sh * 0.5 : sh;
      ctx.translate(x + sw * 0.5, y + pivotY);
      if (rotationRad !== 0) {
        ctx.rotate(rotationRad);
      }
      ctx.scale(draw.flipX ? -scaleX : scaleX, scaleY);
      blit(-sw * 0.5, -pivotY);
    } else if (draw.flipX) {
      ctx.translate(x + sw, y);
      ctx.scale(-1, 1);
      blit(0, 0);
    } else {
      blit(x, y);
    }
    ctx.restore();
  }

  /** Paint part of a sprite in another size, with smooth edges. */
  paintSmoothIcon(
    ctx: CanvasRenderingContext2D,
    spriteId: SpriteId,
    to: Rect,
    crop?: Rect,
  ): void {
    const { source, sx, sy, sw, sh } = this.atlas.getFrame(spriteId, 0);
    const from = crop ?? { x: 0, y: 0, width: sw, height: sh };
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      this.drawableOf(source),
      sx + from.x,
      sy + from.y,
      from.width,
      from.height,
      to.x,
      to.y,
      to.width,
      to.height,
    );
    ctx.imageSmoothingEnabled = false;
  }

  /** Paint drawn pixels as they are, anywhere on the canvas. */
  paintBuffer(
    ctx: CanvasRenderingContext2D,
    buffer: PixelBuffer,
    x: number,
    y: number,
  ): void {
    const { width, height } = buffer;
    ctx.drawImage(
      this.drawableOf(buffer),
      0,
      0,
      width,
      height,
      x,
      y,
      width,
      height,
    );
  }

  /** Paint drawn pixels on the playfield. What would cover the HUD is cut off. */
  paintOnPlayfield(
    ctx: CanvasRenderingContext2D,
    buffer: PixelBuffer,
    at: Placement,
  ): void {
    const { width } = buffer;
    const x = Math.round(at.x);
    const y = Math.round(at.y);
    const height = Math.min(buffer.height, HUD_DIVIDER_Y - y);
    if (height <= 0) {
      return;
    }
    const drawable = this.drawableOf(buffer);
    ctx.save();
    ctx.globalAlpha = at.alpha;
    ctx.drawImage(drawable, 0, 0, width, height, x, y, width, height);
    ctx.restore();
  }

  /** The same, with the middle of the picture at the given place. */
  paintCentred(
    ctx: CanvasRenderingContext2D,
    buffer: PixelBuffer,
    { x, y, alpha }: Placement,
  ): void {
    this.paintOnPlayfield(ctx, buffer, {
      x: x - Math.floor(buffer.width / 2),
      y: y - Math.floor(buffer.height / 2),
      alpha,
    });
  }

  private drawableOf(source: SpriteSource): CanvasImageSource {
    if (!isPixelBuffer(source)) {
      return source;
    }
    // The fallback is for test doubles of the 2D context that cannot take pixels.
    return (
      this.bufferCanvases.resolve(source) ??
      (source as unknown as CanvasImageSource)
    );
  }
}

/** An image that has not loaded yet has no size. */
function seabedSide(side: unknown): number {
  return typeof side === "number" && side > 0 ? side : SEABED_TILE_SIZE;
}
