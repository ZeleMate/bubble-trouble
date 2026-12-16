import type { EnemyArchetype } from "../../sim/index.js";
import { hexToRgba } from "./palette.js";
import { createPixelBuffer } from "./pixelSurface.js";
import {
  HUD_EDGE_COLOR,
  HUD_RAINBOW_COLORS,
  getHudGlyphBuffer,
  type HudGlyphChar,
  type HudTiltSlot,
} from "./retroHud.js";
import { RETRO_TILE_SIZE, type PixelBuffer } from "./spriteManifest.js";

/** Vivid 1996 arcade 5-pointed star scatter palette. */
export const SCATTER_STAR_COLORS = Object.freeze([
  "#FF384B",
  "#2CEEFF",
  "#FF3EA5",
  "#5EFF4A",
  "#FFD426",
] as const);

/** Supported ambient rising hollow bubble diameters (px). */
export const AMBIENT_BUBBLE_DIAMETERS = Object.freeze([
  18, 20, 22, 24, 26,
] as const);

export type AmbientBubbleDiameter = (typeof AMBIENT_BUBBLE_DIAMETERS)[number];
export type StarburstVariant = "pop" | "crush" | "combo";
export type ScatterStarSize = "sm" | "md" | "lg";
export type ScatterStarRotationStep = 0 | 1 | 2 | 3;
export type CaptureFlashKind = "white_burst" | "capture_ring";
export type EnemySilhouetteMode = "incubating" | "trapped";

export const STARBURST_FRAME_COUNT = 4;
export const CAPTURE_FLASH_FRAME_COUNT = 4;

export interface PlannedScorePopupGlyph {
  readonly buffer: PixelBuffer;
  readonly offsetX: number;
  readonly offsetY: number;
}

const starburstCache = new Map<string, PixelBuffer>();
const scatterStarCache = new Map<string, PixelBuffer>();
const ambientBubbleCache = new Map<number, PixelBuffer>();
const captureFlashCache = new Map<string, PixelBuffer>();
const enemySilhouetteCache = new Map<string, PixelBuffer>();

const SUB_OFFSETS = [0.25, 0.75] as const;

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function mixRgb(a: number, b: number, t: number): number {
  const ct = Math.max(0, Math.min(1, t));
  return a + (b - a) * ct;
}

/**
 * Compute radial polygon distance (positive outside, negative inside) for a star shape.
 */
function starSignedDistance(
  dx: number,
  dy: number,
  spikes: number,
  outerR: number,
  innerR: number,
  rotationRad: number,
): number {
  const r = Math.hypot(dx, dy);
  if (r <= 1e-6) {
    return -innerR;
  }
  const period = (Math.PI * 2) / spikes;
  const halfPeriod = period * 0.5;
  let angle = Math.atan2(dy, dx) - rotationRad;
  angle = ((angle % period) + period) % period;
  const distToTip = Math.abs(angle - halfPeriod) / halfPeriod; // 1 at valley, 0 at spike tip? Let's make 0 at tip
  const t = 1 - distToTip; // 0 at tip, 1 at valley
  // Linear edge interpolation in polar space gives sharp cartoon star points
  const edgeR = outerR * (1 - t) + innerR * t;
  return r - edgeR;
}

function bakeStarburstBuffer(
  variant: StarburstVariant,
  frameIndex: number,
): PixelBuffer {
  const clampedFrame = Math.max(
    0,
    Math.min(STARBURST_FRAME_COUNT - 1, Math.floor(frameIndex)),
  );
  const size = variant === "pop" ? 48 : 56;
  const half = size * 0.5;
  const spikes = variant === "pop" ? 10 : variant === "crush" ? 12 : 14;
  const scaleFactors = [0.68, 0.92, 1.0, 0.84] as const;
  const alphaFactors = [0.95, 1.0, 0.9, 0.52] as const;
  const scale = scaleFactors[clampedFrame] ?? 1.0;
  const frameAlpha = alphaFactors[clampedFrame] ?? 1.0;
  const maxOuter = (half - 3) * scale;
  const minInner = maxOuter * (variant === "combo" ? 0.44 : 0.48);
  const coreRadius = maxOuter * 0.34;
  const outlineWidth = 1.6;
  const rotation = clampedFrame * 0.14 + (variant === "combo" ? 0.2 : 0.08);

  const [er, eg, eb] = hexToRgba(HUD_EDGE_COLOR, 255);
  const [yr, yg, yb] = hexToRgba("#FFE629", 255);
  const [or, og, ob] = hexToRgba(
    variant === "combo" ? "#FF5C28" : "#FF941A",
    255,
  );
  const [cr, cg, cb] = hexToRgba("#FFFBE0", 255);

  const out = createPixelBuffer(size, size);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (const oy of SUB_OFFSETS) {
        const dy = py + oy - half;
        for (const ox of SUB_OFFSETS) {
          const dx = px + ox - half;
          const dist = starSignedDistance(
            dx,
            dy,
            spikes,
            maxOuter,
            minInner,
            rotation,
          );
          if (dist <= 0) {
            const radial = Math.min(
              1,
              Math.hypot(dx, dy) / Math.max(1, maxOuter),
            );
            if (Math.hypot(dx, dy) <= coreRadius) {
              sumR += cr;
              sumG += cg;
              sumB += cb;
              sumA += frameAlpha;
            } else {
              const t = Math.max(0, (radial - 0.3) / 0.7);
              sumR += mixRgb(yr, or, t * 0.85);
              sumG += mixRgb(yg, og, t * 0.85);
              sumB += mixRgb(yb, ob, t * 0.85);
              sumA += frameAlpha;
            }
          } else if (dist <= outlineWidth) {
            sumR += er;
            sumG += eg;
            sumB += eb;
            sumA += frameAlpha;
          }
        }
      }

      const avgA = sumA * 0.25;
      if (avgA <= 0.01) {
        continue;
      }
      const idx = (py * size + px) * 4;
      out.data[idx] = clampByte(sumR / sumA);
      out.data[idx + 1] = clampByte(sumG / sumA);
      out.data[idx + 2] = clampByte(sumB / sumA);
      out.data[idx + 3] = clampByte(avgA * 255);
    }
  }

  return out;
}

/**
 * Return a cached chunky yellow cartoon starburst flash PixelBuffer.
 */
export function getStarburstBuffer(
  variant: StarburstVariant,
  frameIndex: number,
): PixelBuffer {
  const clamped = Math.max(
    0,
    Math.min(STARBURST_FRAME_COUNT - 1, Math.floor(frameIndex)),
  );
  const key = `${variant}|${String(clamped)}`;
  const cached = starburstCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const baked = bakeStarburstBuffer(variant, clamped);
  starburstCache.set(key, baked);
  return baked;
}

function scatterStarSizePx(sizeVariant: ScatterStarSize): number {
  switch (sizeVariant) {
    case "sm":
      return 12;
    case "md":
      return 16;
    case "lg":
      return 20;
  }
}

function bakeScatterStarBuffer(
  colorHex: string,
  sizeVariant: ScatterStarSize,
  rotationStep: ScatterStarRotationStep,
): PixelBuffer {
  const size = scatterStarSizePx(sizeVariant);
  const half = size * 0.5;
  const outerR = half - 1.9;
  const innerR = outerR * 0.44;
  const outlineWidth = 1.35;
  const rotation = -Math.PI * 0.5 + rotationStep * (Math.PI / 10);

  const [fr, fg, fb] = hexToRgba(colorHex, 255);
  const [er, eg, eb] = hexToRgba(HUD_EDGE_COLOR, 255);
  const out = createPixelBuffer(size, size);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (const oy of SUB_OFFSETS) {
        const dy = py + oy - half;
        for (const ox of SUB_OFFSETS) {
          const dx = px + ox - half;
          const dist = starSignedDistance(dx, dy, 5, outerR, innerR, rotation);
          if (dist <= 0) {
            const spec = Math.hypot(dx + outerR * 0.16, dy + outerR * 0.18);
            const hl = Math.max(0, 1 - spec / (outerR * 0.42)) * 0.58;
            sumR += mixRgb(fr, 255, hl);
            sumG += mixRgb(fg, 255, hl);
            sumB += mixRgb(fb, 255, hl);
            sumA += 1;
          } else if (dist <= outlineWidth) {
            sumR += er;
            sumG += eg;
            sumB += eb;
            sumA += 1;
          }
        }
      }

      const avgA = sumA * 0.25;
      if (avgA <= 0.01) {
        continue;
      }
      const idx = (py * size + px) * 4;
      out.data[idx] = clampByte(sumR / sumA);
      out.data[idx + 1] = clampByte(sumG / sumA);
      out.data[idx + 2] = clampByte(sumB / sumA);
      out.data[idx + 3] = clampByte(avgA * 255);
    }
  }

  return out;
}

/**
 * Return a cached black-outlined 5-pointed arcade scatter star PixelBuffer.
 */
export function getScatterStarBuffer(
  colorHex: string,
  sizeVariant: ScatterStarSize,
  rotationStep: ScatterStarRotationStep,
): PixelBuffer {
  const normalizedHex = colorHex.toUpperCase();
  const key = `${normalizedHex}|${sizeVariant}|${String(rotationStep)}`;
  const cached = scatterStarCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const baked = bakeScatterStarBuffer(normalizedHex, sizeVariant, rotationStep);
  scatterStarCache.set(key, baked);
  return baked;
}

function bakeAmbientBubbleBuffer(
  diameterPx: AmbientBubbleDiameter,
): PixelBuffer {
  const size = diameterPx;
  const half = size * 0.5;
  const outerR = half - 0.8;
  const innerR = outerR - 1.65;
  const contrastR = outerR + 0.7;
  const out = createPixelBuffer(size, size);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (const oy of SUB_OFFSETS) {
        const dy = py + oy - half;
        for (const ox of SUB_OFFSETS) {
          const dx = px + ox - half;
          const r = Math.hypot(dx, dy);

          if (r > contrastR) {
            continue;
          }

          if (r > outerR) {
            const a = 0.28;
            sumR += 8 * a;
            sumG += 42 * a;
            sumB += 68 * a;
            sumA += a;
            continue;
          }

          if (r >= innerR) {
            // Thin pale-cyan rim with brighter upper-left highlight
            const rimShine = Math.max(
              0,
              (-dx - dy) / Math.max(1, outerR * 1.4),
            );
            const rimA = 0.48 + rimShine * 0.28;
            sumR += mixRgb(158, 255, rimShine * 0.7) * rimA;
            sumG += mixRgb(234, 255, rimShine * 0.7) * rimA;
            sumB += 255 * rimA;
            sumA += rimA;
            continue;
          }

          // Hollow interior: faint tint + crisp upper-left curved specular arc + lower-right glint dot
          const normX = dx / Math.max(1, innerR);
          const normY = dy / Math.max(1, innerR);
          const arcDist = Math.abs(Math.hypot(normX, normY) - 0.64);
          const arcSide = normX < 0.05 && normY < 0.05 && normX + normY < -0.35;
          const glintDot = Math.hypot(normX - 0.44, normY - 0.44) < 0.16;

          if (arcSide && arcDist < 0.14) {
            const specA = 0.82 * (1 - arcDist / 0.14);
            sumR += 255 * specA;
            sumG += 255 * specA;
            sumB += 255 * specA;
            sumA += specA;
          } else if (glintDot) {
            const dotA = 0.36;
            sumR += 230 * dotA;
            sumG += 252 * dotA;
            sumB += 255 * dotA;
            sumA += dotA;
          } else {
            const interiorA = 0.04;
            sumR += 180 * interiorA;
            sumG += 240 * interiorA;
            sumB += 255 * interiorA;
            sumA += interiorA;
          }
        }
      }

      const avgA = sumA * 0.25;
      if (avgA <= 0.005) {
        continue;
      }
      const idx = (py * size + px) * 4;
      out.data[idx] = clampByte(sumR / sumA);
      out.data[idx + 1] = clampByte(sumG / sumA);
      out.data[idx + 2] = clampByte(sumB / sumA);
      out.data[idx + 3] = clampByte(avgA * 255);
    }
  }

  return out;
}

/**
 * Return a cached hollow thin-rimmed 18–26 px ambient rising air bubble PixelBuffer.
 */
export function getAmbientBubbleBuffer(
  diameterPx: AmbientBubbleDiameter,
): PixelBuffer {
  const cached = ambientBubbleCache.get(diameterPx);
  if (cached !== undefined) {
    return cached;
  }
  const baked = bakeAmbientBubbleBuffer(diameterPx);
  ambientBubbleCache.set(diameterPx, baked);
  return baked;
}

function bakeCaptureFlashBuffer(
  kind: CaptureFlashKind,
  frameIndex: number,
): PixelBuffer {
  const f = Math.max(
    0,
    Math.min(CAPTURE_FLASH_FRAME_COUNT - 1, Math.floor(frameIndex)),
  );
  const size = kind === "white_burst" ? 44 : 48;
  const half = size * 0.5;
  const out = createPixelBuffer(size, size);

  if (kind === "white_burst") {
    const radii = [14, 19, 13, 7] as const;
    const alphas = [0.95, 0.85, 0.52, 0.24] as const;
    const coreR = radii[f] ?? 12;
    const peakAlpha = alphas[f] ?? 0.5;

    for (let py = 0; py < size; py += 1) {
      for (let px = 0; px < size; px += 1) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumA = 0;

        for (const oy of SUB_OFFSETS) {
          const dy = py + oy - half;
          for (const ox of SUB_OFFSETS) {
            const dx = px + ox - half;
            const d = starSignedDistance(
              dx,
              dy,
              8,
              coreR,
              coreR * 0.62,
              f * 0.2,
            );
            if (d <= 0) {
              sumR += 255 * peakAlpha;
              sumG += 255 * peakAlpha;
              sumB += 255 * peakAlpha;
              sumA += peakAlpha;
            } else if (d <= 1.8) {
              const rimA = peakAlpha * 0.72;
              sumR += 184 * rimA;
              sumG += 246 * rimA;
              sumB += 255 * rimA;
              sumA += rimA;
            }
          }
        }

        const avgA = sumA * 0.25;
        if (avgA <= 0.01) {
          continue;
        }
        const idx = (py * size + px) * 4;
        out.data[idx] = clampByte(sumR / sumA);
        out.data[idx + 1] = clampByte(sumG / sumA);
        out.data[idx + 2] = clampByte(sumB / sumA);
        out.data[idx + 3] = clampByte(avgA * 255);
      }
    }

    return out;
  }

  // capture_ring
  const ringRadii = [10, 14, 18, 21] as const;
  const ringAlphas = [0.92, 0.84, 0.6, 0.3] as const;
  const ringR = ringRadii[f] ?? 14;
  const ringAlpha = ringAlphas[f] ?? 0.6;
  const ringThickness = 2.4;

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (const oy of SUB_OFFSETS) {
        const dy = py + oy - half;
        for (const ox of SUB_OFFSETS) {
          const dx = px + ox - half;
          const dist = Math.abs(Math.hypot(dx, dy) - ringR);
          if (dist <= ringThickness * 0.5) {
            const innerMix = 1 - dist / (ringThickness * 0.5);
            sumR += mixRgb(116, 255, innerMix) * ringAlpha;
            sumG += mixRgb(242, 255, innerMix) * ringAlpha;
            sumB += 255 * ringAlpha;
            sumA += ringAlpha;
          } else if (dist <= ringThickness * 0.5 + 1.1) {
            const edgeA = ringAlpha * 0.55;
            sumR += 6 * edgeA;
            sumG += 8 * edgeA;
            sumB += 18 * edgeA;
            sumA += edgeA;
          }
        }
      }

      const avgA = sumA * 0.25;
      if (avgA <= 0.01) {
        continue;
      }
      const idx = (py * size + px) * 4;
      out.data[idx] = clampByte(sumR / sumA);
      out.data[idx + 1] = clampByte(sumG / sumA);
      out.data[idx + 2] = clampByte(sumB / sumA);
      out.data[idx + 3] = clampByte(avgA * 255);
    }
  }

  return out;
}

/**
 * Return a cached stark-white silhouette burst or circular capture ring PixelBuffer.
 */
export function getCaptureFlashBuffer(
  kind: CaptureFlashKind,
  frameIndex: number,
): PixelBuffer {
  const clamped = Math.max(
    0,
    Math.min(CAPTURE_FLASH_FRAME_COUNT - 1, Math.floor(frameIndex)),
  );
  const key = `${kind}|${String(clamped)}`;
  const cached = captureFlashCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const baked = bakeCaptureFlashBuffer(kind, clamped);
  captureFlashCache.set(key, baked);
  return baked;
}

function insideArchetypeSilhouette(
  archetype: EnemyArchetype,
  dx: number,
  dy: number,
): boolean {
  switch (archetype) {
    case "urchin": {
      return starSignedDistance(dx, dy, 8, 9.6, 5.8, 0.2) <= 0;
    }
    case "crab": {
      const body = (dx / 8.5) ** 2 + ((dy - 1.2) / 5.5) ** 2 <= 1;
      const leftClaw = Math.hypot(dx + 7.2, dy + 4.4) <= 3.1;
      const rightClaw = Math.hypot(dx - 7.2, dy + 4.4) <= 3.1;
      return body || leftClaw || rightClaw;
    }
    case "squid": {
      const mantle = (dx / 6.2) ** 2 + ((dy + 2.2) / 7.2) ** 2 <= 1;
      const leftTent = Math.abs(dx + 3.4) <= 1.5 && dy >= 2.5 && dy <= 9.2;
      const midTent = Math.abs(dx) <= 1.5 && dy >= 2.5 && dy <= 10.2;
      const rightTent = Math.abs(dx - 3.4) <= 1.5 && dy >= 2.5 && dy <= 9.2;
      return mantle || leftTent || midTent || rightTent;
    }
    case "jelly": {
      const dome = dy <= 1.2 && (dx / 7.8) ** 2 + ((dy + 1.5) / 6.4) ** 2 <= 1;
      const leftFil = Math.abs(dx + 3.6) <= 1.2 && dy > 1.2 && dy <= 9.5;
      const rightFil = Math.abs(dx - 3.6) <= 1.2 && dy > 1.2 && dy <= 9.5;
      return dome || leftFil || rightFil;
    }
  }
}

function bakeEnemySilhouetteBuffer(
  archetype: EnemyArchetype,
  mode: EnemySilhouetteMode,
): PixelBuffer {
  const size = RETRO_TILE_SIZE;
  const half = size * 0.5;
  const out = createPixelBuffer(size, size);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (const oy of SUB_OFFSETS) {
        const dy = py + oy - half;
        for (const ox of SUB_OFFSETS) {
          const dx = px + ox - half;
          const r = Math.hypot(dx, dy);

          if (mode === "incubating") {
            if (insideArchetypeSilhouette(archetype, dx, dy)) {
              const a = 0.44;
              sumR += 242 * a;
              sumG += 210 * a;
              sumB += 255 * a;
              sumA += a;
            }
          } else {
            // Trapped bubble sheen ring + faint archetype inner rim reinforcement
            const ringDist = Math.abs(r - 15.2);
            if (ringDist <= 1.4) {
              const arcBoost = dx < 2 && dy < 2 ? 0.54 : 0.34;
              sumR += 224 * arcBoost;
              sumG += 249 * arcBoost;
              sumB += 255 * arcBoost;
              sumA += arcBoost;
            } else if (insideArchetypeSilhouette(archetype, dx, dy)) {
              const a = 0.14;
              sumR += 240 * a;
              sumG += 250 * a;
              sumB += 255 * a;
              sumA += a;
            }
          }
        }
      }

      const avgA = sumA * 0.25;
      if (avgA <= 0.01) {
        continue;
      }
      const idx = (py * size + px) * 4;
      out.data[idx] = clampByte(sumR / sumA);
      out.data[idx + 1] = clampByte(sumG / sumA);
      out.data[idx + 2] = clampByte(sumB / sumA);
      out.data[idx + 3] = clampByte(avgA * 255);
    }
  }

  return out;
}

/**
 * Return a cached 40×40 faint Enemy silhouette / bubble sheen PixelBuffer for incubating/trapped states.
 */
export function getEnemySilhouetteBuffer(
  archetype: EnemyArchetype,
  mode: EnemySilhouetteMode,
): PixelBuffer {
  const key = `${archetype}|${mode}`;
  const cached = enemySilhouetteCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const baked = bakeEnemySilhouetteBuffer(archetype, mode);
  enemySilhouetteCache.set(key, baked);
  return baked;
}

/**
 * Plan black-outlined multi-colored compact floating score pop-up glyphs using retroHud's rasterizer.
 */
export function planScorePopupGlyphs(
  points: number,
  paletteOffset = 0,
): readonly PlannedScorePopupGlyph[] {
  const text = String(Math.max(0, Math.round(points)));
  const stepX = 10;
  const totalWidth = (text.length - 1) * stepX + 14;
  const startOffsetX = -Math.round(totalWidth * 0.5);
  const result: PlannedScorePopupGlyph[] = [];

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "0";
    const digit: HudGlyphChar =
      ch >= "0" && ch <= "9" ? (ch as HudGlyphChar) : "0";
    const tilt: HudTiltSlot = i % 2 === 0 ? -1 : 1;
    const color =
      HUD_RAINBOW_COLORS[
        Math.abs(paletteOffset + i) % HUD_RAINBOW_COLORS.length
      ] ?? "#FFD426";
    result.push({
      buffer: getHudGlyphBuffer(digit, "compact", tilt, color, true),
      offsetX: startOffsetX + i * stepX,
      offsetY: i % 2 === 0 ? -10 : -9,
    });
  }

  return result;
}
