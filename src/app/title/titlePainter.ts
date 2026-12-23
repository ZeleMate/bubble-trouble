import { planRisingAirBubbles } from "../../render/retro/airBubbles.js";
import { BufferCanvases } from "../../render/retro/bufferCanvases.js";
import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "../../render/retro/layoutPlanner.js";
import {
  AMBIENT_BUBBLE_PADDING,
  getAmbientBubbleBuffer,
} from "../../render/retro/retroVfx.js";
import {
  loadSeabedTile,
  type SeabedTile,
} from "../../render/retro/sheetAtlas.js";
import { isPixelBuffer } from "../../render/retro/spriteManifest.js";
import {
  TITLE_EMBLEM_HEIGHT,
  TITLE_EMBLEM_WIDTH,
  getTitleStarBuffer,
  renderTitleBackdropBuffer,
  renderTitleEmblemBuffer,
} from "../../render/retro/titleScreenArt.js";
import { createEl } from "../dom.js";
import type { TrailStar } from "./starTrail.js";

/** What moves on the title screen. With reduced motion nothing does. */
export interface TitleMotion {
  /** How long the air bubbles have been rising, in 60ths of a second. */
  readonly ambientFrames: number;
  readonly trail: readonly TrailStar[];
}

/**
 * Paints the title screen: the emblem once, and the backdrop, air bubbles and star trail on
 * demand. In Modern the live reef shows behind the title, so nothing is painted over it.
 */
export class TitlePainter {
  readonly canvas: HTMLCanvasElement;
  readonly emblem: HTMLCanvasElement;
  private readonly emblemScale: 1 | 2;
  private readonly buffers: BufferCanvases;
  private emblemPainted = false;
  private seabedTile: SeabedTile | null = null;
  /** The tiled and shaded seabed, once its image has loaded. */
  private seabedBackdrop: HTMLCanvasElement | null = null;
  private disposed = false;

  constructor(
    private readonly doc: Document,
    private readonly showsReef: boolean,
  ) {
    this.buffers = new BufferCanvases(() => doc.createElement("canvas"));
    this.canvas = createEl(doc, "canvas", "title-canvas");
    this.canvas.width = LOGICAL_CANVAS_WIDTH;
    this.canvas.height = LOGICAL_CANVAS_HEIGHT;
    this.canvas.setAttribute("data-testid", "title-canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    this.emblemScale = showsReef ? 2 : 1;
    this.emblem = createEl(doc, "canvas", "title-emblem-canvas");
    this.emblem.width = TITLE_EMBLEM_WIDTH * this.emblemScale;
    this.emblem.height = TITLE_EMBLEM_HEIGHT * this.emblemScale;
    this.emblem.setAttribute("data-testid", "title-emblem");
    this.emblem.setAttribute("aria-label", "Tide Poppers");
  }

  /** Load the seabed image. Until it is there, a drawn backdrop stands in for it. */
  async loadSeabed(onLoaded: () => void): Promise<void> {
    if (this.showsReef || typeof Image === "undefined") {
      return;
    }
    const tile = await loadSeabedTile("act1_shallows", {
      onWarning: (message) => {
        if (!this.disposed) {
          console.warn(message);
        }
      },
    });
    if (tile !== null && !this.disposed) {
      this.seabedTile = tile;
      onLoaded();
    }
  }

  paint(motion: TitleMotion | null): void {
    this.paintEmblem();
    const ctx = this.canvas.getContext("2d");
    if (ctx === null) {
      return;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT);
    const backdrop = this.showsReef ? null : this.backdrop();
    if (backdrop !== null) {
      ctx.drawImage(backdrop, 0, 0);
    }
    if (motion === null) {
      return;
    }

    const airBubbles = this.showsReef
      ? []
      : planRisingAirBubbles(motion.ambientFrames, LOGICAL_CANVAS_HEIGHT);
    for (const air of airBubbles) {
      drawFaded(
        ctx,
        this.buffers.resolve(
          getAmbientBubbleBuffer(air.diameterPx, air.wobbleStep),
        ),
        air.x - AMBIENT_BUBBLE_PADDING,
        air.y - AMBIENT_BUBBLE_PADDING,
        air.alpha,
      );
    }
    for (const star of motion.trail) {
      drawFaded(
        ctx,
        this.buffers.resolve(getTitleStarBuffer(star.sizePx)),
        Math.round(star.x - star.sizePx * 0.5),
        Math.round(star.y - star.sizePx * 0.5),
        Math.max(0, 1 - star.ageFrames / Math.max(1, star.durationFrames)),
      );
    }
  }

  dispose(): void {
    this.disposed = true;
  }

  private paintEmblem(): void {
    const ctx = this.emblemPainted ? null : this.emblem.getContext("2d");
    if (ctx === null) {
      return;
    }
    const emblem = this.buffers.resolve(
      renderTitleEmblemBuffer(this.emblemScale),
    );
    if (emblem !== null) {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, this.emblem.width, this.emblem.height);
      ctx.drawImage(emblem, 0, 0);
      this.emblemPainted = true;
    }
  }

  private backdrop(): HTMLCanvasElement | null {
    this.seabedBackdrop ??= this.paintSeabedBackdrop();
    return (
      this.seabedBackdrop ??
      this.buffers.resolve(
        renderTitleBackdropBuffer(LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT),
      )
    );
  }

  private paintSeabedBackdrop(): HTMLCanvasElement | null {
    if (this.seabedTile === null) {
      return null;
    }
    const { source, width, height } = this.seabedTile;
    const image = isPixelBuffer(source) ? this.buffers.resolve(source) : source;
    const canvas = this.doc.createElement("canvas");
    canvas.width = LOGICAL_CANVAS_WIDTH;
    canvas.height = LOGICAL_CANVAS_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (image === null || ctx === null) {
      return null;
    }
    for (let y = 0; y < LOGICAL_CANVAS_HEIGHT; y += height) {
      for (let x = 0; x < LOGICAL_CANVAS_WIDTH; x += width) {
        ctx.drawImage(image, x, y);
      }
    }

    const vignette = ctx.createRadialGradient(
      LOGICAL_CANVAS_WIDTH * 0.5,
      LOGICAL_CANVAS_HEIGHT * 0.34,
      LOGICAL_CANVAS_WIDTH * 0.14,
      LOGICAL_CANVAS_WIDTH * 0.5,
      LOGICAL_CANVAS_HEIGHT * 0.44,
      LOGICAL_CANVAS_WIDTH * 0.62,
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0.08)");
    vignette.addColorStop(1, "rgba(2, 6, 14, 0.54)");
    const menuShade = ctx.createLinearGradient(
      0,
      LOGICAL_CANVAS_HEIGHT * 0.42,
      0,
      LOGICAL_CANVAS_HEIGHT,
    );
    menuShade.addColorStop(0, "rgba(2, 6, 14, 0)");
    menuShade.addColorStop(1, "rgba(2, 6, 14, 0.48)");
    for (const shade of [vignette, menuShade]) {
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT);
    }
    return canvas;
  }
}

function drawFaded(
  ctx: CanvasRenderingContext2D,
  image: HTMLCanvasElement | null,
  x: number,
  y: number,
  alpha: number,
): void {
  if (image !== null) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, x, y);
    ctx.restore();
  }
}
