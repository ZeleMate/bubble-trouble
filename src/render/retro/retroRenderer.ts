import {
  PEARL_LETTERS,
  SIM_TICK_RATE_HZ,
  type CardinalDir,
  type LevelTheme,
  type RunState,
} from "../../sim/index.js";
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
  type PlannedBossDraw,
  type PlannedFloorHighlight,
  type PlannedSpriteDraw,
  type RetroVfxState,
} from "./animationPlanner.js";
import {
  HUD_DIVIDER_Y,
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
  RETRO_HUD_HEIGHT,
  RETRO_PLAYFIELD_WIDTH,
  computeCanvasDisplaySize,
} from "./layoutPlanner.js";
import { RETRO_FOREGROUND_PALETTE } from "./palette.js";
import { ProceduralSpriteAtlas } from "./proceduralAtlas.js";
import { SEABED_TILE_SIZE, getSeabedTile } from "./seabedBackgrounds.js";
import {
  KRAKEN_SPRITE_SIZE,
  RETRO_TILE_SIZE,
  isPixelBuffer,
  type PixelBuffer,
  type SpriteAtlas,
  type SpriteSource,
} from "./spriteManifest.js";

const HUD_LOW_TIME_SECONDS = 15;
const HUD_PADDING_X = 14;
const HUD_TEXT_BASELINE_Y = HUD_DIVIDER_Y + 21;
const HUD_SCORE_X = 114;
const HUD_PEARL_START_X = 286;
const HUD_PEARL_STEP_X = 17;
const HUD_TIME_COL_WIDTH = 64;
const HUD_BOSS_COL_WIDTH = 104;
const HUD_DIVIDER_CORE_TOP_COLOR = "#5CFF9D";
const HUD_UNCOLLECTED_PEARL_COLOR = "#8FA3C7";
const HUD_SCRIM_COLOR = "rgba(4, 8, 20, 0.80)";
const HUD_DIVIDER_HALO_COLOR = "rgba(56, 242, 214, 0.32)";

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

/** 1996 Classic Mac pixel-snapped Canvas2D implementation of Renderer. */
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

  private drawSeabedBackground(
    ctx: CanvasRenderingContext2D,
    theme: LevelTheme,
  ): void {
    const seabed = getSeabedTile(theme);
    const drawable = this.resolveDrawableSource(seabed);
    for (let y = 0; y < LOGICAL_CANVAS_HEIGHT; y += SEABED_TILE_SIZE) {
      const drawH = Math.min(SEABED_TILE_SIZE, LOGICAL_CANVAS_HEIGHT - y);
      for (let x = 0; x < LOGICAL_CANVAS_WIDTH; x += SEABED_TILE_SIZE) {
        const drawW = Math.min(SEABED_TILE_SIZE, LOGICAL_CANVAS_WIDTH - x);
        ctx.drawImage(drawable, 0, 0, drawW, drawH, x, y, drawW, drawH);
      }
    }
  }

  private drawScene(frame: RenderFrame, vfxState: RetroVfxState): void {
    const ctx = this.ctx;
    if (ctx === null) {
      return;
    }

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT);

    this.drawSeabedBackground(ctx, frame.currState.arena.theme);

    const scene = planRetroScene(frame, vfxState, this.options);

    for (const tile of scene.tiles) {
      if (!tile.spriteId.startsWith("tile_floor_")) {
        this.drawPlannedSprite(ctx, tile);
      }
    }

    for (const current of scene.currents) {
      this.drawPlannedSprite(ctx, current);
    }

    for (const spawner of scene.ammoSpawners) {
      this.drawPlannedSprite(ctx, spawner);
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

    if (scene.boss !== null) {
      this.drawBoss(ctx, scene.boss);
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

    for (const tentacle of scene.tentacles) {
      this.drawPlannedSprite(ctx, tentacle);
    }

    for (const blast of scene.explosions) {
      this.drawPlannedSprite(ctx, blast);
    }

    for (const vfx of scene.vfx) {
      this.drawPlannedSprite(ctx, vfx);
    }

    this.drawBottomHudSlot(ctx, frame.currState);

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
      ctx.fillStyle = "rgba(11, 16, 32, 0.55)";
      ctx.fillRect(x + ox - 1, y + oy - 1, 5, 5);
      ctx.fillStyle = pips.color;
      ctx.fillRect(x + ox, y + oy, 3, 3);
      ctx.fillStyle = RETRO_FOREGROUND_PALETTE.pipDotFill;
      ctx.fillRect(x + ox + 1, y + oy + 1, 1, 1);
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

  private drawBoss(ctx: CanvasRenderingContext2D, boss: PlannedBossDraw): void {
    this.drawPlannedSprite(ctx, boss);
    if (boss.hurtFlash) {
      ctx.save();
      ctx.fillStyle = "rgba(255, 240, 102, 0.35)";
      ctx.fillRect(
        boss.x + 8,
        boss.y + 8,
        KRAKEN_SPRITE_SIZE - 16,
        KRAKEN_SPRITE_SIZE - 16,
      );
      ctx.restore();
    }
    if (boss.shield !== null) {
      this.drawPlannedSprite(ctx, boss.shield);
    }

    ctx.save();
    const pipW = 12;
    const gap = 4;
    const totalW = boss.maxHp * pipW + (boss.maxHp - 1) * gap;
    const startX = boss.x + Math.floor((KRAKEN_SPRITE_SIZE - totalW) / 2);
    const barY = boss.y + 4;
    for (let i = 0; i < boss.maxHp; i += 1) {
      const px = startX + i * (pipW + gap);
      ctx.fillStyle = RETRO_FOREGROUND_PALETTE.outline;
      ctx.fillRect(px - 1, barY - 1, pipW + 2, 7);
      ctx.fillStyle =
        i < boss.hp
          ? boss.vulnerable
            ? RETRO_FOREGROUND_PALETTE.krakenGlow
            : RETRO_FOREGROUND_PALETTE.freezeCyan
          : "#1A1B33";
      ctx.fillRect(px, barY, pipW, 5);
    }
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

  private drawBottomHudSlot(
    ctx: CanvasRenderingContext2D,
    state: Readonly<RunState>,
  ): void {
    ctx.save();
    ctx.fillStyle = HUD_SCRIM_COLOR;
    ctx.fillRect(0, HUD_DIVIDER_Y, RETRO_PLAYFIELD_WIDTH, RETRO_HUD_HEIGHT);

    // 1–2 px glowing lime-green/cyan horizontal rule at y = 440
    ctx.fillStyle = HUD_DIVIDER_HALO_COLOR;
    ctx.fillRect(0, HUD_DIVIDER_Y - 1, LOGICAL_CANVAS_WIDTH, 1);
    ctx.fillRect(0, HUD_DIVIDER_Y + 2, LOGICAL_CANVAS_WIDTH, 1);
    ctx.fillStyle = HUD_DIVIDER_CORE_TOP_COLOR;
    ctx.fillRect(0, HUD_DIVIDER_Y, LOGICAL_CANVAS_WIDTH, 1);
    ctx.fillStyle = RETRO_FOREGROUND_PALETTE.freezeCyan;
    ctx.fillRect(0, HUD_DIVIDER_Y + 1, LOGICAL_CANVAS_WIDTH, 1);

    if (typeof ctx.fillText === "function") {
      ctx.font = 'bold 16px "Silkscreen", monospace';
      ctx.textBaseline = "middle";

      ctx.textAlign = "left";
      ctx.fillStyle = RETRO_FOREGROUND_PALETTE.pipPrimary;
      ctx.fillText(
        `PIP x${String(state.lives)}`,
        HUD_PADDING_X,
        HUD_TEXT_BASELINE_Y,
      );

      ctx.fillStyle = RETRO_FOREGROUND_PALETTE.bubbleClear;
      ctx.fillText(
        state.score.toLocaleString("en-US"),
        HUD_SCORE_X,
        HUD_TEXT_BASELINE_Y,
      );

      ctx.textAlign = "center";
      for (let i = 0; i < PEARL_LETTERS.length; i += 1) {
        const letter = PEARL_LETTERS[i];
        if (letter === undefined) {
          continue;
        }
        const collected = state.pearlProgress.includes(letter);
        ctx.fillStyle = collected
          ? RETRO_FOREGROUND_PALETTE.pearlGold
          : HUD_UNCOLLECTED_PEARL_COLOR;
        ctx.fillText(
          letter,
          HUD_PEARL_START_X + i * HUD_PEARL_STEP_X,
          HUD_TEXT_BASELINE_Y,
        );
      }

      ctx.textAlign = "right";
      const timeSeconds = Math.max(
        0,
        Math.ceil(state.arena.levelTicksRemaining / SIM_TICK_RATE_HZ),
      );
      let rightX = LOGICAL_CANVAS_WIDTH - HUD_PADDING_X;
      ctx.fillStyle =
        timeSeconds < HUD_LOW_TIME_SECONDS
          ? RETRO_FOREGROUND_PALETTE.telegraphDanger
          : RETRO_FOREGROUND_PALETTE.bubbleClear;
      ctx.fillText(`${String(timeSeconds)}s`, rightX, HUD_TEXT_BASELINE_Y);
      rightX -= HUD_TIME_COL_WIDTH;

      const boss = state.arena.boss;
      if (boss !== undefined && boss.hp > 0) {
        ctx.fillStyle = RETRO_FOREGROUND_PALETTE.krakenGlow;
        ctx.fillText(
          `BOSS ${String(boss.hp)}/${String(boss.maxHp)}`,
          rightX,
          HUD_TEXT_BASELINE_Y,
        );
        rightX -= HUD_BOSS_COL_WIDTH;
      }

      if (state.bonusMultiplier > 1) {
        ctx.fillStyle = RETRO_FOREGROUND_PALETTE.freezeCyan;
        ctx.fillText(
          `x${String(state.bonusMultiplier)}`,
          rightX,
          HUD_TEXT_BASELINE_Y,
        );
      }
    }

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
