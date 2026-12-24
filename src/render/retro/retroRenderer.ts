import { observeResize } from "../observeResize.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  resolveRendererOptions,
  type RenderFrame,
  type Renderer,
  type RendererOptions,
  type ResolvedRendererOptions,
} from "../renderer.js";
import { planRetroScene } from "./animationPlanner.js";
import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
  computeCanvasDisplaySize,
} from "./layoutPlanner.js";
import { planLevelSlide, startsLevelSlide } from "./levelSlide.js";
import { paintHudStrip } from "./painting/hudStrip.js";
import { PixelPainter } from "./painting/pixelPainter.js";
import { paintScene } from "./painting/scene.js";
import { ProceduralSpriteAtlas } from "./proceduralAtlas.js";
import {
  INITIAL_RETRO_VFX_STATE,
  advanceVfxState,
  type RetroVfxState,
} from "./retroEffects.js";
import type { SpriteAtlas } from "./spriteManifest.js";

/** Optional dependency injection hooks for RetroRenderer testing and custom hosts. */
export interface RetroRendererConfig {
  readonly atlas?: SpriteAtlas;
  readonly options?: Partial<RendererOptions>;
  readonly createCanvas?: () => HTMLCanvasElement;
  readonly observeResize?: (
    container: HTMLElement,
    onResize: () => void,
  ) => () => void;
  /** Clock in milliseconds for effects and the Level slide (default `performance.now`). */
  readonly now?: () => number;
}

const FRAME_MS = 1000 / 60;
/** Longest step one rendered frame may advance effects by, e.g. after a pause. */
const MAX_FRAME_MS = 100;

/** The old Level's last picture and how long it has been sliding out. */
interface LevelSlide {
  readonly oldLevel: HTMLCanvasElement;
  readonly elapsedMs: number;
}

function defaultCreateCanvas(): HTMLCanvasElement {
  return document.createElement("canvas");
}

/** 1996 Classic Mac pixel-snapped Canvas2D implementation of Renderer. */
export class RetroRenderer implements Renderer {
  private readonly atlas: SpriteAtlas;
  private readonly createCanvas: () => HTMLCanvasElement;
  private readonly observeResize: (
    container: HTMLElement,
    onResize: () => void,
  ) => () => void;
  private readonly now: () => number;
  private readonly painter: PixelPainter;

  private options: ResolvedRendererOptions;
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private cleanupResize: (() => void) | null = null;
  private vfxState: RetroVfxState = INITIAL_RETRO_VFX_STATE;
  private lastFrame: RenderFrame | null = null;
  private lastRenderMs: number | null = null;
  private slide: LevelSlide | null = null;
  private disposed = false;

  constructor(config?: RetroRendererConfig) {
    this.atlas = config?.atlas ?? new ProceduralSpriteAtlas();
    this.options = resolveRendererOptions(
      config?.options ?? DEFAULT_RENDERER_OPTIONS,
    );
    this.createCanvas = config?.createCanvas ?? defaultCreateCanvas;
    this.painter = new PixelPainter(this.atlas, this.createCanvas);
    this.observeResize = config?.observeResize ?? observeResize;
    this.now = config?.now ?? (() => performance.now());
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
    if (this.options.reducedMotion) {
      this.slide = null;
    }
    this.updateCanvasDisplaySize();
    if (!this.disposed && this.lastFrame !== null) {
      this.drawScene(this.lastFrame, this.vfxState);
    }
  }

  render(frame: RenderFrame): void {
    if (this.disposed || this.ctx === null) {
      return;
    }

    const nowMs = this.now();
    const deltaMs =
      this.lastRenderMs === null
        ? FRAME_MS
        : Math.max(0, Math.min(MAX_FRAME_MS, nowMs - this.lastRenderMs));
    this.lastRenderMs = nowMs;

    if (startsLevelSlide(this.lastFrame, frame, this.options.reducedMotion)) {
      this.slide = this.captureOldLevel();
    } else if (this.slide !== null) {
      const elapsedMs = this.slide.elapsedMs + deltaMs;
      this.slide =
        planLevelSlide(elapsedMs) === null ||
        frame.currState.levelId !== this.lastFrame?.currState.levelId
          ? null
          : { ...this.slide, elapsedMs };
    }

    this.vfxState = advanceVfxState(
      this.vfxState,
      frame,
      this.options,
      deltaMs / FRAME_MS,
    );
    this.lastFrame = {
      prevState: frame.prevState,
      currState: frame.currState,
      alpha: frame.alpha,
      events: [],
      ...(frame.simSpeedMultiplier !== undefined
        ? { simSpeedMultiplier: frame.simSpeedMultiplier }
        : {}),
    };
    this.drawScene(frame, this.vfxState);
  }

  dispose(): void {
    this.disposed = true;
    this.cleanupMount();
    this.vfxState = INITIAL_RETRO_VFX_STATE;
    this.lastFrame = null;
    this.lastRenderMs = null;
    this.slide = null;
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

  /** Redraw the last frame without its HUD and keep it as the picture that slides out. */
  private captureOldLevel(): LevelSlide | null {
    const oldLevel = this.createCanvas();
    oldLevel.width = LOGICAL_CANVAS_WIDTH;
    oldLevel.height = LOGICAL_CANVAS_HEIGHT;
    const oldCtx = oldLevel.getContext("2d");
    if (oldCtx === null || this.lastFrame === null) {
      return null;
    }
    oldCtx.imageSmoothingEnabled = false;
    this.drawPlayfield(oldCtx, this.lastFrame, this.vfxState);
    return { oldLevel, elapsedMs: 0 };
  }

  private drawScene(frame: RenderFrame, vfxState: RetroVfxState): void {
    const ctx = this.ctx;
    if (ctx === null) {
      return;
    }

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT);

    const offsets =
      this.slide === null ? null : planLevelSlide(this.slide.elapsedMs);
    if (this.slide === null || offsets === null) {
      this.drawPlayfield(ctx, frame, vfxState);
    } else {
      ctx.save();
      ctx.translate(offsets.newX, 0);
      this.drawPlayfield(ctx, frame, vfxState);
      ctx.restore();
      ctx.drawImage(
        this.slide.oldLevel,
        0,
        0,
        LOGICAL_CANVAS_WIDTH,
        LOGICAL_CANVAS_HEIGHT,
        offsets.oldX,
        0,
        LOGICAL_CANVAS_WIDTH,
        LOGICAL_CANVAS_HEIGHT,
      );
    }

    paintHudStrip(ctx, frame.currState, this.options, this.painter);

    if (this.options.scanlines) {
      this.drawScanlines(ctx);
    }
  }

  /** Draw the seabed and everything on it, but not the HUD. */
  private drawPlayfield(
    ctx: CanvasRenderingContext2D,
    frame: RenderFrame,
    vfxState: RetroVfxState,
  ): void {
    const scene = planRetroScene(frame, vfxState, this.options, (id) =>
      this.atlas.getFrameCount(id),
    );
    this.painter.paintSeabed(ctx, frame.currState.arena.theme);
    paintScene(ctx, scene, this.painter);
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
