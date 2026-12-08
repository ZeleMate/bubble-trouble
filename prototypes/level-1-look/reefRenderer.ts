import {
  INITIAL_RETRO_VFX_STATE,
  ProceduralSpriteAtlas,
  RETRO_TILE_SIZE,
  advanceVfxState,
  isPixelBuffer,
  planRetroScene,
  resolveRendererOptions,
  type PlannedSpriteDraw,
  type RenderFrame,
  type Renderer,
  type RendererOptions,
} from "../../src/render/index.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PEARL_LETTERS,
  type RunState,
} from "../../src/sim/index.js";
import {
  CELL,
  PEARL_COLORS,
  bakeBackground,
  bakeSprites,
  drawGlyph,
  makeCanvas,
} from "./reefArt.js";

const FIELD_W = ARENA_WIDTH * CELL;
const FIELD_H = ARENA_HEIGHT * CELL;
const STRIP_H = 44;
const VIEW_H = FIELD_H + STRIP_H;

/** The planner works in 32 px tiles with a one-tile border; this view has neither. */
function toField(planned: number): number {
  return Math.round((planned / RETRO_TILE_SIZE - 1) * CELL);
}

/** Prototype renderer: same scene planner as RetroRenderer, new art and layout. */
export class ReefRenderer implements Renderer {
  private readonly sprites = bakeSprites();
  private readonly background = bakeBackground(FIELD_W, VIEW_H);
  private readonly fallback = new ProceduralSpriteAtlas();
  private readonly fallbackSheet: HTMLCanvasElement;
  private options = resolveRendererOptions();
  private vfx = INITIAL_RETRO_VFX_STATE;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private observer: ResizeObserver | null = null;

  constructor() {
    const sheet = this.fallback.sheetBuffer;
    const [canvas, g] = makeCanvas(sheet.width, sheet.height);
    const img = g.createImageData(sheet.width, sheet.height);
    img.data.set(sheet.data);
    g.putImageData(img, 0, 0);
    this.fallbackSheet = canvas;
  }

  mount(container: HTMLElement): Promise<void> {
    this.dispose();
    const [canvas, ctx] = makeCanvas(FIELD_W, VIEW_H);
    ctx.imageSmoothingEnabled = false;
    canvas.style.display = "block";
    this.canvas = canvas;
    this.ctx = ctx;
    container.replaceChildren(canvas);
    const resize = (): void => {
      const scale = Math.min(
        container.clientWidth / FIELD_W,
        container.clientHeight / VIEW_H,
      );
      canvas.style.width = `${String(Math.floor(FIELD_W * scale))}px`;
      canvas.style.height = `${String(Math.floor(VIEW_H * scale))}px`;
      canvas.style.imageRendering = scale >= 2 ? "pixelated" : "auto";
    };
    this.observer = new ResizeObserver(resize);
    this.observer.observe(container);
    resize();
    return Promise.resolve();
  }

  setOptions(options: RendererOptions): void {
    this.options = resolveRendererOptions(options);
  }

  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.canvas?.remove();
    this.canvas = null;
    this.ctx = null;
    this.vfx = INITIAL_RETRO_VFX_STATE;
  }

  render(frame: RenderFrame): void {
    const g = this.ctx;
    if (g === null) {
      return;
    }
    this.vfx = advanceVfxState(this.vfx, frame);
    const scene = planRetroScene(frame, this.vfx, this.options);

    g.drawImage(this.background, 0, 0);
    g.save();
    g.beginPath();
    g.rect(0, 0, FIELD_W, FIELD_H);
    g.clip();
    this.drawAmbientBubbles(g, frame.currState.tick);
    for (const group of [
      scene.bubbles,
      scene.enemies,
      scene.inkTraps,
      [scene.pip],
      scene.drifters,
      scene.explosions,
      scene.vfx,
    ]) {
      for (const draw of group) {
        this.drawSprite(g, draw);
      }
    }
    g.restore();
    this.drawStrip(g, frame.currState);
  }

  private drawSprite(
    g: CanvasRenderingContext2D,
    draw: PlannedSpriteDraw,
  ): void {
    const frames = this.sprites.get(draw.spriteId);
    const own = frames?.[draw.frameIndex % frames.length];
    g.save();
    g.globalAlpha = draw.alpha;
    g.translate(toField(draw.x), toField(draw.y));
    if (draw.flipX) {
      g.translate(CELL, 0);
      g.scale(-1, 1);
    }
    if (own !== undefined) {
      g.drawImage(own, 0, 0);
    } else {
      const f = this.fallback.getFrame(draw.spriteId, draw.frameIndex);
      const source = isPixelBuffer(f.source) ? this.fallbackSheet : f.source;
      g.drawImage(source, f.sx, f.sy, f.sw, f.sh, 0, 0, CELL, CELL);
    }
    g.restore();
  }

  private drawAmbientBubbles(g: CanvasRenderingContext2D, tick: number): void {
    const frames = this.sprites.get("ambient") ?? [];
    const time = this.options.reducedMotion ? 0 : tick;
    for (let i = 0; i < 7; i += 1) {
      const sprite = frames[i % frames.length];
      if (sprite === undefined) {
        continue;
      }
      const span = FIELD_H + CELL * 2;
      const rise = (time * (0.5 + (i % 3) * 0.2) + i * 191) % span;
      const sway = Math.sin(time / 40 + i * 2) * 5;
      g.drawImage(
        sprite,
        Math.round(((i * 2 + 1) % ARENA_WIDTH) * CELL + sway),
        Math.round(FIELD_H + CELL - rise),
      );
    }
  }

  private drawStrip(g: CanvasRenderingContext2D, state: Readonly<RunState>) {
    g.fillStyle = "rgba(3, 4, 30, 0.72)";
    g.fillRect(0, FIELD_H, FIELD_W, STRIP_H);
    g.fillStyle = "#3df0c8";
    g.fillRect(0, FIELD_H, FIELD_W, 2);

    const y = FIELD_H + 11;
    const digits = (value: number, x: number, shift: number): void => {
      Array.from(String(Math.max(0, value))).forEach((char, i) => {
        const color = PEARL_COLORS[(i + shift) % PEARL_COLORS.length];
        drawGlyph(g, char, x + i * 19, y, 1.45, color ?? "#ffffff");
      });
    };

    const pip = this.sprites.get("pip_idle")?.[0];
    if (pip !== undefined) {
      g.drawImage(pip, 8, FIELD_H + 3);
    }
    digits(state.lives, 54, 0);
    digits(state.score, 118, 1);
    PEARL_LETTERS.forEach((letter, i) => {
      const lit = state.pearlProgress.includes(letter);
      const color = lit ? PEARL_COLORS[i] : "#66709c";
      drawGlyph(g, letter, 300 + i * 22, y, 1.45, color ?? "#ffffff");
    });
    const { levelTicksRemaining, parTicks, parTimeBonus } = state.arena;
    const ratio =
      parTicks > 0 ? Math.max(0, levelTicksRemaining) / parTicks : 0;
    digits(Math.floor((parTimeBonus * ratio) / 10) * 10, 500, 2);
  }
}
