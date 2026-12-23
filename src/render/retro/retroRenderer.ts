import {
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
import { planRetroScene } from "./animationPlanner.js";
import {
  INITIAL_RETRO_VFX_STATE,
  advanceVfxState,
  type RetroVfxState,
} from "./retroEffects.js";
import { krakenSpriteId } from "./scene/planKraken.js";
import type {
  BouncePipOverlay,
  PlannedAmbientBubbleDraw,
  PlannedBossDraw,
  PlannedCaptureFlashDraw,
  PlannedFloorHighlight,
  PlannedScatterStarDraw,
  PlannedScorePopupDraw,
  PlannedSpriteDraw,
  PlannedStarburstDraw,
} from "./scene/plannedDraws.js";
import {
  HUD_DIVIDER_Y,
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
  RETRO_HUD_HEIGHT,
  RETRO_PLAYFIELD_WIDTH,
  computeCanvasDisplaySize,
} from "./layoutPlanner.js";
import { planLevelSlide, startsLevelSlide } from "./levelSlide.js";
import { RETRO_FOREGROUND_PALETTE } from "./palette.js";
import { ProceduralSpriteAtlas } from "./proceduralAtlas.js";
import {
  HUD_DIVIDER_CORE_BOTTOM,
  HUD_DIVIDER_CORE_TOP,
  HUD_DIVIDER_LOWER_GLOW,
  HUD_DIVIDER_UPPER_GLOW,
  HUD_SCRIM_COLOR,
  getKrakenHealthBar,
  planRetroHud,
} from "./retroHud.js";
import {
  AMBIENT_BUBBLE_PADDING,
  getAmbientBubbleBuffer,
  getCaptureFlashBuffer,
  getEnemySilhouetteBuffer,
  getPanicBadgeBuffer,
  getScatterStarBuffer,
  getStarburstBuffer,
  planScorePopupGlyphs,
} from "./retroVfx.js";
import { SEABED_TILE_SIZE, getSeabedTile } from "./seabedBackgrounds.js";
import {
  KRAKEN_SPRITE_SIZE,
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

/** Trims the empty margin of a baked 120x120 Kraken frame for the HUD icon. */
const KRAKEN_ICON_CROP = { x: 5, y: 2, size: 110 } as const;

/** 1996 Classic Mac pixel-snapped Canvas2D implementation of Renderer. */
export class RetroRenderer implements Renderer {
  private readonly atlas: SpriteAtlas;
  private readonly createCanvas: () => HTMLCanvasElement;
  private readonly observeResize: (
    container: HTMLElement,
    onResize: () => void,
  ) => () => void;
  private readonly now: () => number;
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
  private lastRenderMs: number | null = null;
  private slide: LevelSlide | null = null;
  private disposed = false;

  constructor(config?: RetroRendererConfig) {
    this.atlas = config?.atlas ?? new ProceduralSpriteAtlas();
    this.options = resolveRendererOptions(
      config?.options ?? DEFAULT_RENDERER_OPTIONS,
    );
    this.createCanvas = config?.createCanvas ?? defaultCreateCanvas;
    this.observeResize = config?.observeResize ?? defaultObserveResize;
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
    const seabed = this.atlas.getSeabedTile?.(theme) ?? getSeabedTile(theme);
    const drawable = this.resolveDrawableSource(seabed);
    const rawW = "width" in seabed ? seabed.width : SEABED_TILE_SIZE;
    const rawH = "height" in seabed ? seabed.height : SEABED_TILE_SIZE;
    const tileW =
      typeof rawW === "number" && rawW > 0 ? rawW : SEABED_TILE_SIZE;
    const tileH =
      typeof rawH === "number" && rawH > 0 ? rawH : SEABED_TILE_SIZE;
    for (let y = 0; y < LOGICAL_CANVAS_HEIGHT; y += tileH) {
      const drawH = Math.min(tileH, LOGICAL_CANVAS_HEIGHT - y);
      for (let x = 0; x < LOGICAL_CANVAS_WIDTH; x += tileW) {
        const drawW = Math.min(tileW, LOGICAL_CANVAS_WIDTH - x);
        ctx.drawImage(drawable, 0, 0, drawW, drawH, x, y, drawW, drawH);
      }
    }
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

    this.drawBottomHudSlot(ctx, frame.currState);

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
    this.drawSeabedBackground(ctx, frame.currState.arena.theme);

    const scene = planRetroScene(frame, vfxState, this.options, (id) =>
      this.atlas.getFrameCount(id),
    );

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

    for (const ambient of scene.ambientBubbles) {
      if (ambient.layer === "back") {
        this.drawAmbientBubble(ctx, ambient);
      }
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
      // Baked sheets already show the creature, so only procedural sprites need the overlay.
      if (
        enemy.silhouetteArchetype !== null &&
        enemy.silhouetteMode !== null &&
        this.atlas.hasOverride?.(enemy.spriteId) !== true
      ) {
        this.drawPixelBufferAt(
          ctx,
          getEnemySilhouetteBuffer(
            enemy.silhouetteArchetype,
            enemy.silhouetteMode,
          ),
          enemy.x,
          enemy.y,
          enemy.alpha,
        );
      }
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
      } else if (enemy.dread > 0) {
        const badge = getPanicBadgeBuffer();
        this.drawPixelBufferAt(
          ctx,
          badge,
          enemy.x + Math.floor((RETRO_TILE_SIZE - badge.width) / 2),
          Math.max(0, enemy.y - badge.height + 4),
          1,
        );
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

    if (scene.knockouts.length > 0) {
      ctx.save();
      if (
        typeof ctx.beginPath === "function" &&
        typeof ctx.rect === "function" &&
        typeof ctx.clip === "function"
      ) {
        ctx.beginPath();
        ctx.rect(0, 0, RETRO_PLAYFIELD_WIDTH, HUD_DIVIDER_Y);
        ctx.clip();
      }
      for (const knockout of scene.knockouts) {
        if (knockout.y < HUD_DIVIDER_Y) {
          this.drawPlannedSprite(ctx, knockout);
        }
      }
      ctx.restore();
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

    for (const flash of scene.flashes) {
      this.drawCaptureFlash(ctx, flash);
    }

    for (const starburst of scene.starbursts) {
      this.drawStarburst(ctx, starburst);
    }

    for (const star of scene.scatterStars) {
      this.drawScatterStar(ctx, star);
    }

    for (const ambient of scene.ambientBubbles) {
      if (ambient.layer === "front") {
        this.drawAmbientBubble(ctx, ambient);
      }
    }

    for (const popup of scene.scorePopups) {
      this.drawScorePopup(ctx, popup);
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
    const scaleX = draw.scaleX ?? 1;
    const scaleY = draw.scaleY ?? 1;
    const rotationRad = draw.rotationRad ?? 0;
    const hasTransform = scaleX !== 1 || scaleY !== 1 || rotationRad !== 0;

    ctx.save();
    ctx.globalAlpha = draw.alpha;
    if (hasTransform) {
      const pivotX = dx + slice.sw * 0.5;
      // Rotate around the center; squash/stretch unrotated sprites from their feet.
      const pivotY = rotationRad !== 0 ? dy + slice.sh * 0.5 : dy + slice.sh;
      ctx.translate(pivotX, pivotY);
      if (rotationRad !== 0 && typeof ctx.rotate === "function") {
        ctx.rotate(rotationRad);
      }
      ctx.scale(draw.flipX ? -scaleX : scaleX, scaleY);
      ctx.drawImage(
        drawable,
        slice.sx,
        slice.sy,
        slice.sw,
        slice.sh,
        -slice.sw * 0.5,
        rotationRad !== 0 ? -slice.sh * 0.5 : -slice.sh,
        slice.sw,
        slice.sh,
      );
    } else if (draw.flipX) {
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
    if (boss.shield !== null) {
      this.drawPlannedSprite(ctx, boss.shield);
    }
    if (boss.hurtFlash) {
      // Adding the sprite lights up the creature, not the box around it. A hit
      // also raises the shield, so the flash goes on top at full strength.
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      this.drawPlannedSprite(ctx, { ...boss, alpha: 1 });
      ctx.restore();
    }

    const bar = getKrakenHealthBar(boss.hp, boss.maxHp, !boss.vulnerable);
    this.drawPixelBufferAt(
      ctx,
      bar,
      boss.x + Math.floor((KRAKEN_SPRITE_SIZE - bar.width) / 2),
      // Below the arms, but inside the 3x3 footprint, so no other tile is covered.
      boss.y + KRAKEN_SPRITE_SIZE - bar.height,
      1,
    );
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

    // Razor-thin (1–2 px) glowing emerald-cyan horizontal divider rule at y = 440
    ctx.fillStyle = HUD_DIVIDER_UPPER_GLOW;
    ctx.fillRect(0, HUD_DIVIDER_Y - 1, LOGICAL_CANVAS_WIDTH, 1);
    ctx.fillStyle = HUD_DIVIDER_CORE_TOP;
    ctx.fillRect(0, HUD_DIVIDER_Y, LOGICAL_CANVAS_WIDTH, 1);
    ctx.fillStyle = HUD_DIVIDER_CORE_BOTTOM;
    ctx.fillRect(0, HUD_DIVIDER_Y + 1, LOGICAL_CANVAS_WIDTH, 1);
    ctx.fillStyle = HUD_DIVIDER_LOWER_GLOW;
    ctx.fillRect(0, HUD_DIVIDER_Y + 2, LOGICAL_CANVAS_WIDTH, 1);

    const plannedHud = planRetroHud(state, this.options);
    const useOverrideHudPip = this.atlas.hasOverride?.("pip_idle") === true;
    const bossSpriteId = krakenSpriteId(state.arena.boss?.phase ?? 1);
    const useOverrideHudKraken =
      this.atlas.hasOverride?.(bossSpriteId) === true;
    for (const item of plannedHud.draws) {
      if (useOverrideHudKraken && item.icon === "kraken") {
        const icon = this.atlas.getFrame(bossSpriteId, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(
          this.resolveDrawableSource(icon.source),
          icon.sx + KRAKEN_ICON_CROP.x,
          icon.sy + KRAKEN_ICON_CROP.y,
          KRAKEN_ICON_CROP.size,
          KRAKEN_ICON_CROP.size,
          item.x - 6,
          item.y - 5,
          36,
          36,
        );
        ctx.imageSmoothingEnabled = false;
        continue;
      }
      if (useOverrideHudPip && item.icon === "pip") {
        const pipFrame = this.atlas.getFrame("pip_idle", 0);
        const pipDrawable = this.resolveDrawableSource(pipFrame.source);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(
          pipDrawable,
          pipFrame.sx,
          pipFrame.sy,
          pipFrame.sw,
          pipFrame.sh,
          item.x,
          item.y,
          item.buffer.width,
          item.buffer.height,
        );
        ctx.imageSmoothingEnabled = false;
        continue;
      }
      const drawable = this.resolveDrawableSource(item.buffer);
      ctx.drawImage(
        drawable,
        0,
        0,
        item.buffer.width,
        item.buffer.height,
        item.x,
        item.y,
        item.buffer.width,
        item.buffer.height,
      );
    }

    ctx.restore();
  }

  private drawPixelBufferAt(
    ctx: CanvasRenderingContext2D,
    buffer: PixelBuffer,
    x: number,
    y: number,
    alpha: number,
  ): void {
    const dx = Math.round(x);
    const dy = Math.round(y);
    const maxH = Math.min(buffer.height, HUD_DIVIDER_Y - dy);
    if (maxH <= 0) {
      return;
    }
    const drawable = this.resolveDrawableSource(buffer);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(
      drawable,
      0,
      0,
      buffer.width,
      maxH,
      dx,
      dy,
      buffer.width,
      maxH,
    );
    ctx.restore();
  }

  private drawAmbientBubble(
    ctx: CanvasRenderingContext2D,
    bubble: PlannedAmbientBubbleDraw,
  ): void {
    const buffer = getAmbientBubbleBuffer(bubble.diameterPx, bubble.wobbleStep);
    this.drawPixelBufferAt(
      ctx,
      buffer,
      bubble.x - AMBIENT_BUBBLE_PADDING,
      bubble.y - AMBIENT_BUBBLE_PADDING,
      bubble.alpha,
    );
  }

  private drawCaptureFlash(
    ctx: CanvasRenderingContext2D,
    flash: PlannedCaptureFlashDraw,
  ): void {
    const buffer = getCaptureFlashBuffer(flash.kind, flash.frameIndex);
    this.drawPixelBufferAt(
      ctx,
      buffer,
      flash.x - Math.floor(buffer.width / 2),
      flash.y - Math.floor(buffer.height / 2),
      flash.alpha,
    );
  }

  private drawStarburst(
    ctx: CanvasRenderingContext2D,
    starburst: PlannedStarburstDraw,
  ): void {
    const buffer = getStarburstBuffer(starburst.variant, starburst.frameIndex);
    this.drawPixelBufferAt(
      ctx,
      buffer,
      starburst.x - Math.floor(buffer.width / 2),
      starburst.y - Math.floor(buffer.height / 2),
      starburst.alpha,
    );
  }

  private drawScatterStar(
    ctx: CanvasRenderingContext2D,
    star: PlannedScatterStarDraw,
  ): void {
    const buffer = getScatterStarBuffer(
      star.color,
      star.sizeVariant,
      star.rotationStep,
    );
    this.drawPixelBufferAt(
      ctx,
      buffer,
      star.x - Math.floor(buffer.width / 2),
      star.y - Math.floor(buffer.height / 2),
      star.alpha,
    );
  }

  private drawScorePopup(
    ctx: CanvasRenderingContext2D,
    popup: PlannedScorePopupDraw,
  ): void {
    const glyphs = planScorePopupGlyphs(popup.points, popup.paletteOffset);
    for (const glyph of glyphs) {
      this.drawPixelBufferAt(
        ctx,
        glyph.buffer,
        popup.x + glyph.offsetX,
        popup.y + glyph.offsetY,
        popup.alpha,
      );
    }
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
