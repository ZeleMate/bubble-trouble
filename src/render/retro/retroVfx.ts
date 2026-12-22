import type { EnemyArchetype, LevelTheme } from "../../sim/index.js";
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

/** Star colours that disappear into a theme's seabed. */
const HIDDEN_STAR_COLORS: Readonly<Partial<Record<LevelTheme, string>>> = {
  act2_coral: "#FF384B",
  act3_kelp: "#FF3EA5",
};

/** Pick the one colour that every star of a hit shares, readable on the theme's seabed. */
export function pickScatterStarColor(theme: LevelTheme, seed: number): string {
  const visible = SCATTER_STAR_COLORS.filter(
    (color) => color !== HIDDEN_STAR_COLORS[theme],
  );
  return visible[Math.abs(Math.floor(seed)) % visible.length] ?? "#FFD426";
}

/** Supported ambient rising hollow bubble diameters (px). */
export const AMBIENT_BUBBLE_DIAMETERS = Object.freeze([
  18, 20, 22, 24, 26,
] as const);

export type AmbientBubbleDiameter = (typeof AMBIENT_BUBBLE_DIAMETERS)[number];
export type StarburstVariant = "pop" | "crush" | "combo";
export type ScatterStarSize = "sm" | "md" | "lg" | "xl";
export type ScatterStarRotationStep = 0 | 1 | 2 | 3;
export type CaptureFlashKind = "white_burst" | "capture_ring";
export type EnemySilhouetteMode = "incubating" | "trapped";

export const STARBURST_FRAME_COUNT = 4;
/** Shapes in one wobble of a rising air bubble's outline. */
export const AMBIENT_WOBBLE_STEPS = 12;
/** Clear margin around an air bubble buffer, so a stretched outline is never cut off. */
export const AMBIENT_BUBBLE_PADDING = 3;
export const CAPTURE_FLASH_FRAME_COUNT = 4;

export interface PlannedScorePopupGlyph {
  readonly buffer: PixelBuffer;
  readonly offsetX: number;
  readonly offsetY: number;
}

const starburstCache = new Map<string, PixelBuffer>();
const scatterStarCache = new Map<string, PixelBuffer>();
const ambientBubbleCache = new Map<string, PixelBuffer>();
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

/** Repeatable noise in [0, 1) that gives flat colour the grain of the baked sprites. */
function grainAt(px: number, py: number, seed: number): number {
  let h =
    Math.imul(px + 1, 374761393) ^
    Math.imul(py + 1, 668265263) ^
    Math.imul(seed + 1, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const STARBURST_SHAPES: Readonly<
  Record<StarburstVariant, { readonly size: number; readonly spikes: number }>
> = {
  pop: { size: 48, spikes: 9 },
  crush: { size: 68, spikes: 11 },
  combo: { size: 80, spikes: 13 },
};

/** Radius, hollow centre and opacity of the burst as it flares up and tears apart. */
const STARBURST_FRAMES = [
  { scale: 0.66, hole: 0, alpha: 1 },
  { scale: 1, hole: 0, alpha: 1 },
  { scale: 0.96, hole: 0.3, alpha: 0.96 },
  { scale: 0.86, hole: 0.52, alpha: 0.72 },
] as const;

function bakeStarburstBuffer(
  variant: StarburstVariant,
  frameIndex: number,
): PixelBuffer {
  const { size, spikes } = STARBURST_SHAPES[variant];
  const frame = STARBURST_FRAMES[frameIndex] ?? STARBURST_FRAMES[0];
  const half = size * 0.5;
  const outerR = (half - 2) * frame.scale;
  const holeR = outerR * frame.hole;
  const rimWidth = 1.5;
  const rotation = 0.08 + frameIndex * 0.05;
  const period = (Math.PI * 2) / spikes;

  const rim = hexToRgba("#4A1002", 255);
  const tip = hexToRgba("#E23A08", 255);
  const body = hexToRgba("#FF8A14", 255);
  const hot = hexToRgba("#FFD845", 255);
  const core = hexToRgba("#FFFBE0", 255);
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
          const angle = Math.atan2(dy, dx) + Math.PI * 2 - rotation;
          const spike = Math.floor(angle / period) % spikes;
          // Uneven spikes look like a blast; equal ones look like a badge.
          const reach = 0.74 + 0.26 * grainAt(spike, spikes, 7);
          const along = Math.abs((angle % period) / period - 0.5) * 2;
          const innerR = outerR * 0.46;
          const edgeR = innerR + (outerR * reach - innerR) * (1 - along);
          if (r > edgeR + rimWidth || r < holeR - rimWidth) {
            continue;
          }
          let color: readonly [number, number, number, number] = rim;
          if (r <= edgeR && r >= holeR) {
            const heat = r / Math.max(1, outerR);
            const [from, to, t] =
              heat < 0.24
                ? ([core, hot, heat / 0.24] as const)
                : heat < 0.46
                  ? ([hot, body, (heat - 0.24) / 0.22] as const)
                  : ([body, tip, (heat - 0.46) / 0.5] as const);
            color = [
              mixRgb(from[0], to[0], t),
              mixRgb(from[1], to[1], t),
              mixRgb(from[2], to[2], t),
              255,
            ];
          }
          sumR += color[0] * frame.alpha;
          sumG += color[1] * frame.alpha;
          sumB += color[2] * frame.alpha;
          sumA += frame.alpha;
        }
      }

      const avgA = sumA * 0.25;
      if (avgA <= 0.01) {
        continue;
      }
      const shade = 0.88 + grainAt(px, py, frameIndex) * 0.2;
      const idx = (py * size + px) * 4;
      out.data[idx] = clampByte((sumR / sumA) * shade);
      out.data[idx + 1] = clampByte((sumG / sumA) * shade);
      out.data[idx + 2] = clampByte((sumB / sumA) * shade);
      out.data[idx + 3] = clampByte(avgA * 255);
    }
  }

  return out;
}

/**
 * Return a cached grainy orange starburst PixelBuffer.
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
    case "xl":
      return 26;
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
  const innerR = outerR * 0.52;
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
            const spec = Math.hypot(dx + outerR * 0.2, dy + outerR * 0.24);
            const hl = Math.max(0, 1 - spec / (outerR * 0.46)) * 0.66;
            // Lit from the upper left like the baked sprites, with a little grain.
            const light =
              0.86 -
              ((dx + dy) / (outerR * 2)) * 0.3 +
              grainAt(px, py, rotationStep) * 0.12;
            sumR += mixRgb(fr * light, 255, hl);
            sumG += mixRgb(fg * light, 255, hl);
            sumB += mixRgb(fb * light, 255, hl);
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

/** Outline radius of a wobbling air bubble at an angle, as a share of its round radius. */
function wobbleRadius(angle: number, wobbleStep: number): number {
  const phase = (wobbleStep / AMBIENT_WOBBLE_STEPS) * Math.PI * 2;
  // The bubble squashes and stretches while a three-sided ripple runs around it.
  return (
    1 +
    0.1 * Math.cos(angle * 2) * Math.cos(phase) +
    0.055 * Math.cos(angle * 3 + phase)
  );
}

function bakeAmbientBubbleBuffer(
  diameterPx: AmbientBubbleDiameter,
  wobbleStep: number,
): PixelBuffer {
  const size = diameterPx + AMBIENT_BUBBLE_PADDING * 2;
  const half = size * 0.5;
  const outerR = diameterPx * 0.5 - 0.8;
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
          // Measuring against the wobbled outline bends the rim and the highlights together.
          const r =
            Math.hypot(dx, dy) / wobbleRadius(Math.atan2(dy, dx), wobbleStep);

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
 * Return a cached hollow air bubble PixelBuffer, 18–26 px plus padding, whose outline
 * bends through `AMBIENT_WOBBLE_STEPS` shapes.
 */
export function getAmbientBubbleBuffer(
  diameterPx: AmbientBubbleDiameter,
  wobbleStep = 0,
): PixelBuffer {
  const step =
    ((Math.floor(wobbleStep) % AMBIENT_WOBBLE_STEPS) + AMBIENT_WOBBLE_STEPS) %
    AMBIENT_WOBBLE_STEPS;
  const key = `${String(diameterPx)}|${String(step)}`;
  const cached = ambientBubbleCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const baked = bakeAmbientBubbleBuffer(diameterPx, step);
  ambientBubbleCache.set(key, baked);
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

let panicBadgeCache: PixelBuffer | null = null;

/**
 * Return a cached crisp 12×16 arcade `!` panic badge PixelBuffer shown above an Enemy
 * that sees a sliding Bubble coming.
 */
export function getPanicBadgeBuffer(): PixelBuffer {
  if (panicBadgeCache !== null) {
    return panicBadgeCache;
  }
  const width = 12;
  const height = 16;
  const out = createPixelBuffer(width, height);
  const edge = hexToRgba(HUD_EDGE_COLOR, 255);
  const bright = hexToRgba("#FFF04A", 255);
  const warm = hexToRgba("#FF8A18", 255);
  const rows = [
    "....oooo....",
    "...oYYYYo...",
    "...oYYYYo...",
    "...oYYYYo...",
    "...oYYYYo...",
    "...oYWWYo...",
    "....oWWo....",
    "....oWWo....",
    "....oWWo....",
    ".....oo.....",
    "............",
    "....oooo....",
    "...oYYYYo...",
    "...oYWWYo...",
    "....oooo....",
    "............",
  ] as const;

  for (let y = 0; y < height; y += 1) {
    const row = rows[y] ?? "";
    for (let x = 0; x < width; x += 1) {
      const ch = row[x];
      const rgba =
        ch === "o" ? edge : ch === "Y" ? bright : ch === "W" ? warm : null;
      if (rgba === null) {
        continue;
      }
      const idx = (y * width + x) * 4;
      out.data[idx] = rgba[0];
      out.data[idx + 1] = rgba[1];
      out.data[idx + 2] = rgba[2];
      out.data[idx + 3] = rgba[3];
    }
  }

  panicBadgeCache = out;
  return out;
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
