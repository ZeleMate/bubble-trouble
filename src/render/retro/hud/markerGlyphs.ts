import { clampByte } from "../../scalar.js";
import { hexToRgba } from "../palette.js";
import { createPixelBuffer } from "../pixelSurface.js";
import type { PixelBuffer } from "../spriteManifest.js";

/** Crisp thin black outline edge for hand-drawn HUD lettering. */
export const HUD_EDGE_COLOR = "#060812";

/** Vivid 1996 rainbow marker palette (orange, gold, hot pink, cyan, lime, white). */
export const HUD_RAINBOW_COLORS = Object.freeze([
  "#FF7A1A",
  "#FFD426",
  "#FF3EA5",
  "#2CEEFF",
  "#5EFF4A",
  "#F4FAFF",
] as const);

export type HudGlyphChar =
  | "0"
  | "1"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "P"
  | "E"
  | "A"
  | "R"
  | "L"
  | "x";

export type HudGlyphSize = "tall" | "compact";
export type HudTiltSlot = -1 | 0 | 1;

interface GlyphShape {
  readonly width: number;
  readonly height: number;
  readonly spanX: number;
  readonly spanY: number;
  /** Half the width of the marker stroke. */
  readonly fillRadius: number;
}

/** The pixels of a letter, and the part of them that its strokes span. */
export const HUD_GLYPH_SHAPES: Readonly<Record<HudGlyphSize, GlyphShape>> = {
  tall: { width: 22, height: 32, spanX: 12.2, spanY: 22, fillRadius: 1.9 },
  compact: { width: 14, height: 20, spanX: 7.2, spanY: 8.2, fillRadius: 1.45 },
};

type QuadCurve = readonly [number, number, number, number, number, number];

interface Segment2D {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const GLYPH_CURVES: Readonly<Record<HudGlyphChar, readonly QuadCurve[]>> = {
  "0": [
    [0.0, -0.49, 0.46, -0.48, 0.44, 0.0],
    [0.44, 0.0, 0.42, 0.48, -0.02, 0.49],
    [-0.02, 0.49, -0.46, 0.48, -0.44, -0.02],
    [-0.44, -0.02, -0.42, -0.48, 0.0, -0.49],
  ],
  "1": [
    [-0.24, -0.28, -0.08, -0.4, 0.06, -0.49],
    [0.06, -0.49, 0.04, 0.0, 0.08, 0.48],
    [-0.3, 0.48, 0.02, 0.46, 0.34, 0.48],
  ],
  "2": [
    [-0.38, -0.26, -0.02, -0.58, 0.36, -0.34],
    [0.36, -0.34, 0.46, -0.06, -0.4, 0.48],
    [-0.4, 0.48, 0.02, 0.44, 0.42, 0.47],
  ],
  "3": [
    [-0.36, -0.36, 0.08, -0.56, 0.38, -0.32],
    [0.38, -0.32, 0.42, -0.1, -0.04, -0.03],
    [-0.04, -0.03, 0.48, 0.08, 0.38, 0.36],
    [0.38, 0.36, 0.04, 0.56, -0.38, 0.38],
  ],
  "4": [
    [0.14, -0.49, -0.16, -0.18, -0.44, 0.14],
    [-0.44, 0.14, 0.02, 0.12, 0.44, 0.13],
    [0.16, -0.49, 0.18, 0.02, 0.2, 0.49],
  ],
  "5": [
    [0.36, -0.47, 0.0, -0.49, -0.34, -0.46],
    [-0.34, -0.46, -0.36, -0.26, -0.34, -0.06],
    [-0.34, -0.06, 0.18, -0.16, 0.42, 0.12],
    [0.42, 0.12, 0.44, 0.48, -0.36, 0.42],
  ],
  "6": [
    [0.32, -0.44, -0.34, -0.5, -0.4, 0.08],
    [-0.4, 0.08, -0.38, 0.52, 0.06, 0.49],
    [0.06, 0.49, 0.46, 0.44, 0.4, 0.12],
    [0.4, 0.12, 0.24, -0.12, -0.36, 0.06],
  ],
  "7": [
    [-0.42, -0.46, 0.0, -0.49, 0.42, -0.47],
    [0.42, -0.47, 0.12, -0.02, -0.14, 0.49],
  ],
  "8": [
    [0.0, -0.49, 0.38, -0.48, 0.34, -0.24],
    [0.34, -0.24, 0.28, -0.04, 0.0, -0.03],
    [0.0, -0.03, -0.32, -0.05, -0.34, -0.26],
    [-0.34, -0.26, -0.36, -0.48, 0.0, -0.49],
    [0.0, -0.03, 0.44, 0.02, 0.42, 0.26],
    [0.42, 0.26, 0.38, 0.5, 0.0, 0.49],
    [0.0, 0.49, -0.42, 0.5, -0.42, 0.24],
    [-0.42, 0.24, -0.42, 0.01, 0.0, -0.03],
  ],
  "9": [
    [0.36, -0.14, 0.22, 0.08, -0.06, 0.06],
    [-0.06, 0.06, -0.44, 0.04, -0.42, -0.24],
    [-0.42, -0.24, -0.38, -0.52, 0.04, -0.49],
    [0.04, -0.49, 0.44, -0.46, 0.4, -0.04],
    [0.4, -0.04, 0.34, 0.36, -0.28, 0.48],
  ],
  P: [
    [-0.36, -0.48, -0.38, 0.0, -0.34, 0.49],
    [-0.36, -0.48, 0.44, -0.5, 0.42, -0.2],
    [0.42, -0.2, 0.38, 0.08, -0.36, 0.04],
  ],
  E: [
    [-0.34, -0.48, -0.36, 0.0, -0.32, 0.48],
    [-0.34, -0.48, 0.04, -0.5, 0.4, -0.46],
    [-0.35, -0.01, -0.04, -0.03, 0.26, -0.01],
    [-0.32, 0.48, 0.06, 0.46, 0.42, 0.47],
  ],
  A: [
    [0.0, -0.49, -0.22, -0.02, -0.44, 0.49],
    [0.0, -0.49, 0.24, -0.02, 0.44, 0.49],
    [-0.24, 0.16, 0.0, 0.13, 0.26, 0.16],
  ],
  R: [
    [-0.36, -0.48, -0.38, 0.0, -0.34, 0.49],
    [-0.36, -0.48, 0.42, -0.5, 0.4, -0.22],
    [0.4, -0.22, 0.36, 0.05, -0.35, 0.02],
    [-0.08, 0.02, 0.2, 0.24, 0.42, 0.49],
  ],
  L: [
    [-0.34, -0.48, -0.36, 0.0, -0.32, 0.48],
    [-0.32, 0.48, 0.06, 0.44, 0.42, 0.47],
  ],
  x: [
    [-0.38, -0.38, 0.0, 0.02, 0.38, 0.38],
    [0.38, -0.38, 0.02, 0.0, -0.38, 0.38],
  ],
};

const TILT_RADIANS: Readonly<Record<HudTiltSlot, number>> = {
  [-1]: -0.072,
  [0]: 0,
  [1]: 0.072,
};

/** The digit to draw for a character of a number, 0 for the letters of `NaN` and the like. */
export function asHudDigit(char: string): HudGlyphChar {
  return char >= "0" && char <= "9" ? (char as HudGlyphChar) : "0";
}

const glyphCache = new Map<string, PixelBuffer>();

/**
 * Return a cached, clean-room hand-drawn marker glyph PixelBuffer with thin #060812 edge.
 */
export function getHudGlyphBuffer(
  char: HudGlyphChar,
  size: HudGlyphSize,
  tilt: HudTiltSlot,
  colorHex: string,
  glow = false,
): PixelBuffer {
  const normalizedHex = colorHex.toUpperCase();
  const key = `${char}|${size}|${String(tilt)}|${normalizedHex}|${glow ? "1" : "0"}`;
  const existing = glyphCache.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const baked = bakeHudGlyphBuffer(char, size, tilt, normalizedHex, glow);
  glyphCache.set(key, baked);
  return baked;
}

function bakeHudGlyphBuffer(
  char: HudGlyphChar,
  size: HudGlyphSize,
  tilt: HudTiltSlot,
  colorHex: string,
  glow: boolean,
): PixelBuffer {
  const { width, height, fillRadius } = HUD_GLYPH_SHAPES[size];
  const edgeRadius = fillRadius + 1.0;
  const glowRadius = edgeRadius + 2.4;

  const segments = buildTransformedSegments(char, size, tilt);
  const [fr, fg, fb] = hexToRgba(colorHex, 255);
  const [er, eg, eb] = hexToRgba(HUD_EDGE_COLOR, 255);
  const out = createPixelBuffer(width, height);

  // 2x2 subpixel grid for crisp edges without soft fuzziness.
  const subOffsets = [0.25, 0.75] as const;

  for (let py = 0; py < height; py += 1) {
    const verticalNorm = py / Math.max(1, height - 1);
    // Glossy marker highlight at top, rich saturation depth at bottom
    const topHighlight = Math.max(0, 1 - verticalNorm * 2.2) * 0.24;
    const bottomShade = Math.max(0, (verticalNorm - 0.55) / 0.45) * 0.25;
    const bodyR = mixChannel(
      mixChannel(fr, 255, topHighlight),
      fr * 0.72,
      bottomShade,
    );
    const bodyG = mixChannel(
      mixChannel(fg, 255, topHighlight),
      fg * 0.72,
      bottomShade,
    );
    const bodyB = mixChannel(
      mixChannel(fb, 255, topHighlight),
      fb * 0.72,
      bottomShade,
    );

    for (let px = 0; px < width; px += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (const oy of subOffsets) {
        const sy = py + oy;
        for (const ox of subOffsets) {
          const sx = px + ox;
          const d = minDistanceToGlyph(sx, sy, segments);

          if (d <= fillRadius) {
            sumR += bodyR;
            sumG += bodyG;
            sumB += bodyB;
            sumA += 1;
          } else if (d <= edgeRadius) {
            sumR += er;
            sumG += eg;
            sumB += eb;
            sumA += 1;
          } else {
            const shadowDist = minDistanceToGlyph(sx - 1.0, sy - 1.0, segments);
            if (shadowDist <= edgeRadius) {
              const shadowAlpha = 0.5;
              sumR += 4 * shadowAlpha;
              sumG += 6 * shadowAlpha;
              sumB += 16 * shadowAlpha;
              sumA += shadowAlpha;
            } else if (glow && d <= glowRadius) {
              const glowAlpha =
                (1 - (d - edgeRadius) / (glowRadius - edgeRadius)) * 0.36;
              sumR += fr * glowAlpha;
              sumG += fg * glowAlpha;
              sumB += fb * glowAlpha;
              sumA += glowAlpha;
            }
          }
        }
      }

      const avgA = sumA * 0.25;
      if (avgA <= 0.01) {
        continue;
      }
      const idx = (py * width + px) * 4;
      out.data[idx] = clampByte(sumR / sumA);
      out.data[idx + 1] = clampByte(sumG / sumA);
      out.data[idx + 2] = clampByte(sumB / sumA);
      out.data[idx + 3] = clampByte(avgA * 255);
    }
  }

  return out;
}

function buildTransformedSegments(
  char: HudGlyphChar,
  size: HudGlyphSize,
  tilt: HudTiltSlot,
): readonly Segment2D[] {
  const { width, height, spanX, spanY } = HUD_GLYPH_SHAPES[size];
  const cx = width * 0.5 - 0.5;
  const cy = height * 0.5 - 0.5;
  const angle = TILT_RADIANS[tilt];
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  const transformPoint = (u: number, v: number): readonly [number, number] => {
    const lx = u * spanX;
    const ly = v * spanY;
    return [cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA];
  };

  const segments: Segment2D[] = [];
  const subdivisions = 8;
  for (const [u0, v0, uc, vc, u1, v1] of GLYPH_CURVES[char]) {
    let [prevX, prevY] = transformPoint(u0, v0);
    for (let s = 1; s <= subdivisions; s += 1) {
      const t = s / subdivisions;
      const omt = 1 - t;
      const u = omt * omt * u0 + 2 * omt * t * uc + t * t * u1;
      const v = omt * omt * v0 + 2 * omt * t * vc + t * t * v1;
      const [nextX, nextY] = transformPoint(u, v);
      segments.push({ x0: prevX, y0: prevY, x1: nextX, y1: nextY });
      prevX = nextX;
      prevY = nextY;
    }
  }
  return segments;
}

function minDistanceToGlyph(
  px: number,
  py: number,
  segments: readonly Segment2D[],
): number {
  let minD = Number.POSITIVE_INFINITY;
  for (const seg of segments) {
    const d = distToSegment(px, py, seg.x0, seg.y0, seg.x1, seg.y1);
    if (d < minD) {
      minD = d;
    }
  }
  return minD;
}

function distToSegment(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-8) {
    return Math.hypot(px - x0, py - y0);
  }
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / lenSq));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}

function mixChannel(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}
