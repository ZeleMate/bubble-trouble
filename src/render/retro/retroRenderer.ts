import type { CardinalDir } from "../../sim/index.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  resolveRendererOptions,
  type RenderFrame,
  type Renderer,
  type RendererOptions,
  type ResolvedRendererOptions,
} from "../renderer.js";
import {
  INITIAL_RETRO_VFX_STATE,
  advanceVfxState,
  planRetroScene,
  type BouncePipOverlay,
  type PlannedFloorHighlight,
  type PlannedSpriteDraw,
  type RetroVfxState,
} from "./animationPlanner.js";
import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
  computeCanvasDisplaySize,
} from "./layoutPlanner.js";
import { RETRO_FOREGROUND_PALETTE } from "./palette.js";
import { ProceduralSpriteAtlas } from "./proceduralAtlas.js";
import {
  RETRO_TILE_SIZE,
  isPixelBuffer,
  type PixelBuffer,
  type SpriteAtlas,
  type SpriteSource,
} from "./spriteManifest.js";

/** Optional dependency injection hooks for RetroRenderer testing and custom hosts. */
export interface RetroRendererConfig {
  readonly atlas?: SpriteAtlas;
  readonly options?: Partial<RendererOptions>;
  readonly createCanvas?: () => HTMLCanvasElement;
  readonly observeResize?: (
    container: HTMLElement,
    onResize: () => void,
  ) => () => void;
}

function defaultCreateCanvas(): HTMLCanvasElement {
  return document.createElement("canvas");
}

function defaultObserveResize(
  container: HTMLElement,
  onResize: () => void,
): () => void {
  if (typeof ResizeObserver === "undefined") {
    return () => undefined;
  }
  const observer = new ResizeObserver(() => {
    onResize();
  });
  observer.observe(container);
  return () => {
    observer.disconnect();
  };
}

/** 1996 Classic Mac pixel-snapped 544x480 Canvas2D implementation of Renderer. */
export class RetroRenderer implements Renderer {
  private readonly atlas: SpriteAtlas;
  private readonly createCanvas: () => HTMLCanvasElement;
  private readonly observeResize: (
    container: HTMLElement,
    onResize: () => void,
  ) => () => void;
  private readonly pixelBufferCache = new WeakMap<
    PixelBuffer,
    CanvasImageSource
  >();

  private options: ResolvedRendererOptions;
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private cleanupResize: (() => void) | null = null;
  private vfxState: RetroVfxState = INITIAL_RETRO_VFX_STATE;
  private lastFrame: RenderFrame | null = null;
  private disposed = false;

  constructor(config?: RetroRendererConfig) {
    this.atlas = config?.atlas ?? new ProceduralSpriteAtlas();
    this.options = resolveRendererOptions(
      config?.options ?? DEFAULT_RENDERER_OPTIONS,
    );
    this.createCanvas = config?.createCanvas ?? defaultCreateCanvas;
    this.observeResize = config?.observeResize ?? defaultObserveResize;
  }

  async mount(container: HTMLElement): Promise<void> {
    if (this.canvas !== null) {
      this.cleanupMount();
    }
    this.disposed = false;
    this.container = container;

    const canvas = this.createCanvas();
    canvas.width = LOGICAL_CANVAS_WIDTH;
    canvas.height = LOGICAL_CANVAS_HEIGHT;
    canvas.style.display = "block";
    canvas.style.imageRendering = "pixelated";

    const ctx = canvas.getContext("2d");
    if (ctx === null) {
      throw new Error("RetroRenderer requires a 2D canvas rendering context.");
    }
    ctx.imageSmoothingEnabled = false;

    this.canvas = canvas;
    this.ctx = ctx;
    container.replaceChildren(canvas);
    this.updateCanvasDisplaySize();

    this.cleanupResize = this.observeResize(container, () => {
      this.updateCanvasDisplaySize();
    });

    await Promise.resolve();
  }

  setOptions(options: RendererOptions): void {
    this.options = resolveRendererOptions(options);
    this.updateCanvasDisplaySize();
    if (!this.disposed && this.lastFrame !== null) {
      this.drawScene(this.lastFrame, this.vfxState);
    }
  }

  render(frame: RenderFrame): void {
    if (this.disposed || this.ctx === null) {
      return;
    }

    this.vfxState = advanceVfxState(this.vfxState, frame);
    this.lastFrame = {
      prevState: frame.prevState,
      currState: frame.currState,
      alpha: frame.alpha,
      events: [],
    };
    this.drawScene(frame, this.vfxState);
  }

  dispose(): void {
    this.disposed = true;
    this.cleanupMount();
    this.vfxState = INITIAL_RETRO_VFX_STATE;
    this.lastFrame = null;
  }

  private cleanupMount(): void {
    if (this.cleanupResize !== null) {
      this.cleanupResize();
      this.cleanupResize = null;
    }
    if (this.canvas !== null) {
      this.canvas.remove();
      this.canvas = null;
    }
    this.ctx = null;
    this.container = null;
  }

  private updateCanvasDisplaySize(): void {
    if (this.canvas === null || this.container === null) {
      return;
    }
    const size = computeCanvasDisplaySize(
      this.container.clientWidth,
      this.container.clientHeight,
      this.options.retroScaling,
    );
    this.canvas.style.width = `${String(size.width)}px`;
    this.canvas.style.height = `${String(size.height)}px`;
  }

  private resolveDrawableSource(source: SpriteSource): CanvasImageSource {
    if (!isPixelBuffer(source)) {
      return source;
    }
    const cached = this.pixelBufferCache.get(source);
    if (cached !== undefined) {
      return cached;
    }

    const offscreen = this.createCanvas();
    offscreen.width = source.width;
    offscreen.height = source.height;
    const offCtx = offscreen.getContext("2d");
    if (
      offCtx !== null &&
      typeof offCtx.createImageData === "function" &&
      typeof offCtx.putImageData === "function"
    ) {
      const imgData = offCtx.createImageData(source.width, source.height);
      imgData.data.set(source.data);
      offCtx.putImageData(imgData, 0, 0);
      this.pixelBufferCache.set(source, offscreen);
      return offscreen;
    }

    // Fallback when running under a non-browser mock 2D context without ImageData.
    const fallback = source as unknown as CanvasImageSource;
    this.pixelBufferCache.set(source, fallback);
    return fallback;
  }

  private drawScene(frame: RenderFrame, vfxState: RetroVfxState): void {
    const ctx = this.ctx;
    if (ctx === null) {
      return;
    }

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT);

    const scene = planRetroScene(frame, vfxState, this.options);

    for (const tile of scene.tiles) {
      this.drawPlannedSprite(ctx, tile);
    }

    for (const hl of scene.floorHighlights) {
      this.drawFloorHighlight(ctx, hl);
    }

    for (const bubble of scene.bubbles) {
      this.drawPlannedSprite(ctx, bubble);
      if (bubble.bouncePips !== null) {
        this.drawBouncePips(ctx, bubble.x, bubble.y, bubble.bouncePips);
      }
    }

    for (const enemy of scene.enemies) {
      this.drawPlannedSprite(ctx, enemy);
      if (enemy.trappedWarningRing) {
        this.drawStatusRing(
          ctx,
          enemy.x,
          enemy.y,
          RETRO_FOREGROUND_PALETTE.telegraphWarn,
        );
      }
      if (enemy.telegraphDir !== null) {
        this.drawTelegraphChevron(ctx, enemy.x, enemy.y, enemy.telegraphDir);
      }
    }

    for (const trap of scene.inkTraps) {
      this.drawPlannedSprite(ctx, trap);
    }

    this.drawPlannedSprite(ctx, scene.pip);
    if (scene.pip.statusRingColor !== null) {
      this.drawStatusRing(
        ctx,
        scene.pip.x,
        scene.pip.y,
        scene.pip.statusRingColor,
      );
    }

    for (const drifter of scene.drifters) {
      this.drawPlannedSprite(ctx, drifter);
    }

    for (const blast of scene.explosions) {
      this.drawPlannedSprite(ctx, blast);
    }

    for (const vfx of scene.vfx) {
      this.drawPlannedSprite(ctx, vfx);
    }

    if (this.options.scanlines) {
      this.drawScanlines(ctx);
    }
  }

  private drawPlannedSprite(
    ctx: CanvasRenderingContext2D,
    draw: PlannedSpriteDraw,
  ): void {
    const slice = this.atlas.getFrame(draw.spriteId, draw.frameIndex);
    const drawable = this.resolveDrawableSource(slice.source);
    const dx = Math.round(draw.x);
    const dy = Math.round(draw.y);

    ctx.save();
    ctx.globalAlpha = draw.alpha;
    if (draw.flipX) {
      ctx.translate(dx + slice.sw, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(
        drawable,
        slice.sx,
        slice.sy,
        slice.sw,
        slice.sh,
        0,
        0,
        slice.sw,
        slice.sh,
      );
    } else {
      ctx.drawImage(
        drawable,
        slice.sx,
        slice.sy,
        slice.sw,
        slice.sh,
        dx,
        dy,
        slice.sw,
        slice.sh,
      );
    }
    ctx.restore();
  }

  private drawFloorHighlight(
    ctx: CanvasRenderingContext2D,
    hl: PlannedFloorHighlight,
  ): void {
    ctx.save();
    ctx.strokeStyle = hl.color;
    ctx.lineWidth = 2;
    if (hl.dashed) {
      ctx.setLineDash([4, 4]);
    }
    ctx.strokeRect(
      hl.x + 2,
      hl.y + 2,
      RETRO_TILE_SIZE - 4,
      RETRO_TILE_SIZE - 4,
    );
    ctx.restore();
  }

  private drawBouncePips(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    pips: BouncePipOverlay,
  ): void {
    ctx.save();
    if (pips.mode === "hollow_ring") {
      ctx.strokeStyle = pips.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 11, y + 11, 10, 10);
      ctx.restore();
      return;
    }

    const offsets: readonly (readonly [number, number])[] =
      pips.count === 1
        ? [[14, 14]]
        : pips.count === 2
          ? [
              [10, 14],
              [18, 14],
            ]
          : [
              [14, 10],
              [10, 17],
              [18, 17],
            ];

    for (const [ox, oy] of offsets) {
      ctx.fillStyle = RETRO_FOREGROUND_PALETTE.outline;
      ctx.fillRect(x + ox - 1, y + oy - 1, 6, 6);
      ctx.fillStyle = pips.color;
      ctx.fillRect(x + ox, y + oy, 4, 4);
      ctx.fillStyle = RETRO_FOREGROUND_PALETTE.pipDotFill;
      ctx.fillRect(x + ox + 1, y + oy + 1, 2, 2);
    }
    ctx.restore();
  }

  private drawTelegraphChevron(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    dir: CardinalDir,
  ): void {
    ctx.save();
    ctx.fillStyle = RETRO_FOREGROUND_PALETTE.telegraphWarn;
    ctx.strokeStyle = RETRO_FOREGROUND_PALETTE.outline;
    ctx.lineWidth = 1;

    let rx = x + 13;
    let ry = y + 2;
    let rw = 6;
    let rh = 4;
    if (dir === "down") {
      ry = y + 26;
    } else if (dir === "left") {
      rx = x + 2;
      ry = y + 13;
      rw = 4;
      rh = 6;
    } else if (dir === "right") {
      rx = x + 26;
      ry = y + 13;
      rw = 4;
      rh = 6;
    }
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }

  private drawStatusRing(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string,
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 3, y + 3, RETRO_TILE_SIZE - 6, RETRO_TILE_SIZE - 6);
    ctx.restore();
  }

  private drawScanlines(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.fillStyle = "rgba(5, 8, 18, 0.22)";
    for (let y = 1; y < LOGICAL_CANVAS_HEIGHT; y += 2) {
      ctx.fillRect(0, y, LOGICAL_CANVAS_WIDTH, 1);
    }
    ctx.restore();
  }
}
