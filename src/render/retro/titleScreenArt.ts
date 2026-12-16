import { createPixelBuffer } from "./pixelSurface.js";
import {
  createStudioCanvas,
  downsampleStudioCanvas,
  drawCapsule3D,
  drawEllipsoid3D,
  hexToRgbFloat,
  marbleField,
  marbleGradient,
  mixRgb,
  type Material3D,
  type RgbFloat,
  type StudioCanvas,
  type SurfaceEvalContext,
  type SurfacePatch,
} from "./ray3d.js";
import { getScatterStarBuffer, type ScatterStarSize } from "./retroVfx.js";
import { getSeabedTile } from "./seabedBackgrounds.js";
import type { PixelBuffer } from "./spriteManifest.js";

export const TITLE_EMBLEM_WIDTH = 580;
export const TITLE_EMBLEM_HEIGHT = 215;

/** Micro-bubble spec in logical emblem space (580×215) for the foamy cluster behind TIDE POPPERS. */
export interface TitleFoamBubbleSpec {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly cz: number;
  readonly shadeVariant: 0 | 1 | 2;
}

interface GlyphBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const backdropCache = new Map<string, PixelBuffer>();
let cachedEmblem: PixelBuffer | null = null;
let cachedFoamSpec: readonly TitleFoamBubbleSpec[] | null = null;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function deterministicHash(seed: number): number {
  let h = Math.imul(seed | 0, 1597334677) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function getTitleLetterBoxes(): readonly GlyphBox[] {
  const boxes: GlyphBox[] = [];
  // Upper row: T I D E (arched slightly)
  const topW = 54;
  const topH = 68;
  const topGap = 14;
  const topStartX = Math.round(
    (TITLE_EMBLEM_WIDTH - (4 * topW + 3 * topGap)) * 0.5,
  );
  const topArchOffsets = [8, 0, 0, 8] as const;
  for (let i = 0; i < 4; i += 1) {
    boxes.push({
      x: topStartX + i * (topW + topGap),
      y: 22 + (topArchOffsets[i] ?? 0),
      w: topW,
      h: topH,
    });
  }

  // Lower row: P O P P E R S
  const botW = 60;
  const botH = 82;
  const botGap = 12;
  const botStartX = Math.round(
    (TITLE_EMBLEM_WIDTH - (7 * botW + 6 * botGap)) * 0.5,
  );
  const botArchOffsets = [6, 2, 0, -1, 0, 2, 6] as const;
  for (let i = 0; i < 7; i += 1) {
    boxes.push({
      x: botStartX + i * (botW + botGap),
      y: 102 + (botArchOffsets[i] ?? 0),
      w: botW,
      h: botH,
    });
  }

  return boxes;
}

/**
 * Return the deterministic foamy cluster of 50+ small glossy dark-purple/indigo 3D micro-bubbles
 * hugging the TIDE POPPERS letter silhouette (radii strictly 5–13 logical px).
 */
export function getTitleFoamClusterSpec(): readonly TitleFoamBubbleSpec[] {
  if (cachedFoamSpec !== null) {
    return cachedFoamSpec;
  }

  const boxes = getTitleLetterBoxes();
  const bubbles: TitleFoamBubbleSpec[] = [];
  let idx = 1;

  // Perimeter & crevice micro-bubbles tightly hugging each letter box
  for (const box of boxes) {
    const cx = box.x + box.w * 0.5;
    const cy = box.y + box.h * 0.5;
    const samples = 6;
    for (let s = 0; s < samples; s += 1) {
      const h1 = deterministicHash(idx * 17 + 3);
      const h2 = deterministicHash(idx * 31 + 7);
      const h3 = deterministicHash(idx * 53 + 11);
      const angle = (s / samples) * Math.PI * 2 + (h1 - 0.5) * 0.48;
      const rx = box.w * 0.54 + (h2 - 0.35) * 14;
      const ry = box.h * 0.52 + (h3 - 0.35) * 12;
      const radius = 5.5 + h1 * 7.2; // strictly 5.5 .. 12.7 px
      bubbles.push({
        cx: cx + Math.cos(angle) * rx,
        cy: cy + Math.sin(angle) * ry,
        radius,
        cz: -18 + h2 * 12,
        shadeVariant: (idx % 3) as 0 | 1 | 2,
      });
      idx += 1;
    }
  }

  // Extra bridge foam micro-bubbles between the TIDE and POPPERS rows for a cohesive cluster
  for (let i = 0; i < 14; i += 1) {
    const h1 = deterministicHash(idx * 23 + 5);
    const h2 = deterministicHash(idx * 41 + 9);
    const t = (i + 0.5) / 14;
    bubbles.push({
      cx: 60 + t * (TITLE_EMBLEM_WIDTH - 120) + (h1 - 0.5) * 14,
      cy: 96 + (h2 - 0.5) * 24,
      radius: 5.5 + h2 * 6.8,
      cz: -22 + h1 * 10,
      shadeVariant: (idx % 3) as 0 | 1 | 2,
    });
    idx += 1;
  }

  cachedFoamSpec = Object.freeze(bubbles);
  return cachedFoamSpec;
}

export const TITLE_FOAM_BUBBLE_COUNT = getTitleFoamClusterSpec().length;

/**
 * Render and cache the full-bleed Act 1 coral/starfish repeating seabed backdrop
 * overlaid with a soft radial + bottom-menu vignette.
 */
export function renderTitleBackdropBuffer(
  width = 640,
  height = 480,
): PixelBuffer {
  const key = `${String(width)}x${String(height)}`;
  const cached = backdropCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const tile = getSeabedTile("act1_shallows");
  const out = createPixelBuffer(width, height);
  const halfW = width * 0.5;
  const focusY = height * 0.34;

  for (let y = 0; y < height; y += 1) {
    const sy = y % tile.height;
    const ny = (y - focusY) / Math.max(1, height * 0.66);
    // Darken lower half softly so yellow two-column menu & gold plaque read cleanly
    const menuShade =
      y > height * 0.44
        ? clamp01((y - height * 0.44) / (height * 0.42)) * 0.42
        : 0;

    for (let x = 0; x < width; x += 1) {
      const sx = x % tile.width;
      const nx = (x - halfW) / Math.max(1, halfW);
      const radial = Math.hypot(nx * 0.92, ny * 0.98);
      const vignette = clamp01((radial - 0.35) / 0.85) * 0.62;
      const dim = 1 - Math.min(0.84, vignette + menuShade);

      const sIdx = (sy * tile.width + sx) * 4;
      const dIdx = (y * width + x) * 4;
      out.data[dIdx] = clampByte((tile.data[sIdx] ?? 0) * dim);
      out.data[dIdx + 1] = clampByte((tile.data[sIdx + 1] ?? 0) * dim);
      out.data[dIdx + 2] = clampByte((tile.data[sIdx + 2] ?? 0) * dim);
      out.data[dIdx + 3] = 255;
    }
  }

  backdropCache.set(key, out);
  return out;
}

function paintBubbleLetterGlyph(
  studio: StudioCanvas,
  ch: string,
  box: GlyphBox,
  ss: number,
  mat: Material3D,
  surfaceModifier: (ctx: SurfaceEvalContext) => SurfacePatch | null,
): void {
  const padX = box.w * 0.16;
  const padY = box.h * 0.14;
  const x0 = (box.x + padX) * ss;
  const x1 = (box.x + box.w - padX) * ss;
  const xm = (x0 + x1) * 0.5;
  const y0 = (box.y + padY) * ss;
  const y1 = (box.y + box.h - padY) * ss;
  const ym = (y0 + y1) * 0.5;
  const r = Math.max(8, box.w * 0.155 * ss);
  const z = 14 * ss;

  const stroke = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    r0 = r,
    r1 = r,
  ): void => {
    drawCapsule3D(studio, {
      p0: [ax, ay, z],
      p1: [bx, by, z],
      r0,
      r1,
      material: mat,
      surfaceModifier,
    });
  };

  switch (ch) {
    case "T":
      stroke(x0 - 2 * ss, y0, x1 + 2 * ss, y0, r * 1.05, r * 1.05);
      stroke(xm, y0, xm, y1, r * 1.06, r * 1.06);
      break;
    case "I":
      stroke(x0 + 3 * ss, y0, x1 - 3 * ss, y0, r * 0.9, r * 0.9);
      stroke(xm, y0, xm, y1, r * 1.08, r * 1.08);
      stroke(x0 + 3 * ss, y1, x1 - 3 * ss, y1, r * 0.9, r * 0.9);
      break;
    case "D":
      stroke(x0, y0, x0, y1, r * 1.04, r * 1.04);
      stroke(x0, y0, xm + 4 * ss, y0, r, r);
      stroke(xm + 4 * ss, y0, x1, y0 + (y1 - y0) * 0.28, r, r);
      stroke(x1, y0 + (y1 - y0) * 0.28, x1, y1 - (y1 - y0) * 0.28, r, r);
      stroke(x1, y1 - (y1 - y0) * 0.28, xm + 4 * ss, y1, r, r);
      stroke(xm + 4 * ss, y1, x0, y1, r, r);
      break;
    case "E":
      stroke(x0, y0, x0, y1, r * 1.04, r * 1.04);
      stroke(x0, y0, x1, y0, r * 0.98, r * 0.98);
      stroke(x0, ym, x1 - 5 * ss, ym, r * 0.92, r * 0.92);
      stroke(x0, y1, x1, y1, r * 0.98, r * 0.98);
      break;
    case "P":
      stroke(x0, y0, x0, y1, r * 1.04, r * 1.04);
      stroke(x0, y0, xm + 5 * ss, y0, r, r);
      stroke(xm + 5 * ss, y0, x1, y0 + (ym - y0) * 0.42, r, r);
      stroke(x1, y0 + (ym - y0) * 0.42, xm + 4 * ss, ym + 2 * ss, r, r);
      stroke(xm + 4 * ss, ym + 2 * ss, x0, ym + 2 * ss, r, r);
      break;
    case "O": {
      const rx = (x1 - x0) * 0.5;
      const ry = (y1 - y0) * 0.5;
      const segs = 8;
      for (let i = 0; i < segs; i += 1) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        stroke(
          xm + Math.cos(a0) * rx,
          ym + Math.sin(a0) * ry,
          xm + Math.cos(a1) * rx,
          ym + Math.sin(a1) * ry,
          r,
          r,
        );
      }
      break;
    }
    case "R":
      stroke(x0, y0, x0, y1, r * 1.04, r * 1.04);
      stroke(x0, y0, xm + 5 * ss, y0, r, r);
      stroke(xm + 5 * ss, y0, x1, y0 + (ym - y0) * 0.42, r, r);
      stroke(x1, y0 + (ym - y0) * 0.42, xm + 3 * ss, ym + 2 * ss, r, r);
      stroke(xm + 3 * ss, ym + 2 * ss, x0, ym + 2 * ss, r, r);
      stroke(xm - 1 * ss, ym + 2 * ss, x1, y1, r * 1.02, r * 1.02);
      break;
    case "S":
      stroke(x1, y0 + 4 * ss, xm, y0, r * 0.96, r * 0.96);
      stroke(xm, y0, x0 + 2 * ss, y0 + (ym - y0) * 0.5, r * 0.96, r * 0.96);
      stroke(x0 + 2 * ss, y0 + (ym - y0) * 0.5, xm, ym, r * 0.98, r * 0.98);
      stroke(xm, ym, x1 - 1 * ss, ym + (y1 - ym) * 0.5, r * 0.98, r * 0.98);
      stroke(x1 - 1 * ss, ym + (y1 - ym) * 0.5, xm, y1, r * 0.98, r * 0.98);
      stroke(xm, y1, x0, y1 - 4 * ss, r * 0.96, r * 0.96);
      break;
    default:
      break;
  }
}

/**
 * Render and cache the 580×215 sculpted 3D marbled orange-gold TIDE POPPERS emblem
 * backed by the dense foamy cluster of 50+ small glossy dark-purple/indigo 3D micro-bubbles.
 */
export function renderTitleEmblemBuffer(): PixelBuffer {
  if (cachedEmblem !== null) {
    return cachedEmblem;
  }

  const ss = 2;
  const studio = createStudioCanvas(
    TITLE_EMBLEM_WIDTH * ss,
    TITLE_EMBLEM_HEIGHT * ss,
  );
  const foamSpec = getTitleFoamClusterSpec();

  const foamPalettes: readonly {
    readonly base: RgbFloat;
    readonly deep: RgbFloat;
  }[] = [
    {
      base: hexToRgbFloat("#4E2C92"),
      deep: hexToRgbFloat("#14072C"),
    },
    {
      base: hexToRgbFloat("#3A2078"),
      deep: hexToRgbFloat("#0F0524"),
    },
    {
      base: hexToRgbFloat("#683CB8"),
      deep: hexToRgbFloat("#1E0C42"),
    },
  ];
  const foamRim = hexToRgbFloat("#B794FF");

  // 1. Dense foamy micro-bubble backing cluster
  for (const bubble of foamSpec) {
    const pal = foamPalettes[bubble.shadeVariant] ?? foamPalettes[0];
    if (pal === undefined) {
      continue;
    }
    const r = bubble.radius * ss;
    drawEllipsoid3D(studio, {
      cx: bubble.cx * ss,
      cy: bubble.cy * ss,
      cz: bubble.cz * ss,
      rx: r,
      ry: r,
      rz: r,
      material: {
        base: pal.base,
        deep: pal.deep,
        rim: foamRim,
        rimPower: 2.2,
        rimStrength: 0.58,
        specular: 1.15,
        shininess: 110,
      },
    });
  }

  // 2. Sculpted marbled glossy orange-gold 3D bubble-letter TIDE POPPERS
  const goldLight = hexToRgbFloat("#FFE04A");
  const orangeMid = hexToRgbFloat("#FF7A14");
  const copperDeep = hexToRgbFloat("#8A2404");
  const goldRim = hexToRgbFloat("#FFF2A8");

  const letterMaterial: Material3D = {
    base: orangeMid,
    deep: copperDeep,
    rim: goldRim,
    rimPower: 2.4,
    rimStrength: 0.44,
    specular: 1.08,
    shininess: 96,
  };

  const letterSurface = (ctx: SurfaceEvalContext): SurfacePatch => {
    const m = marbleField(ctx.x * 1.4, ctx.y * 1.4, ctx.z, 2.3);
    const [gx, gy] = marbleGradient(ctx.x * 1.4, ctx.y * 1.4, ctx.z, 2.3);
    const verticalGlow = clamp01(0.55 - ctx.y * 0.45);
    const mixed = mixRgb(
      orangeMid,
      goldLight,
      clamp01(m * 0.72 + verticalGlow * 0.32),
    );
    return {
      base: mixed,
      deep: mixRgb(copperDeep, orangeMid, m * 0.35),
      bumpDx: gx * 0.08,
      bumpDy: gy * 0.08,
    };
  };

  const boxes = getTitleLetterBoxes();
  const letters = ["T", "I", "D", "E", "P", "O", "P", "P", "E", "R", "S"];
  for (let i = 0; i < letters.length; i += 1) {
    const ch = letters[i];
    const box = boxes[i];
    if (ch !== undefined && box !== undefined) {
      paintBubbleLetterGlyph(
        studio,
        ch,
        box,
        ss,
        letterMaterial,
        letterSurface,
      );
    }
  }

  cachedEmblem = downsampleStudioCanvas(
    studio,
    TITLE_EMBLEM_WIDTH,
    TITLE_EMBLEM_HEIGHT,
    3 / 255,
  );
  return cachedEmblem;
}

/**
 * Return a cached black-outlined 5-pointed yellow star icon/cursor trail PixelBuffer.
 */
export function getTitleStarBuffer(sizePx: 12 | 16 | 20 = 16): PixelBuffer {
  const variant: ScatterStarSize =
    sizePx === 12 ? "sm" : sizePx === 20 ? "lg" : "md";
  return getScatterStarBuffer("#FFE033", variant, 0);
}
