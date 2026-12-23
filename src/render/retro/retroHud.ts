import { PEARL_LETTERS, type RunState } from "../../sim/index.js";
import type { ResolvedRendererOptions } from "../renderer.js";
import { HUD_DIVIDER_Y } from "./layoutPlanner.js";
import { RETRO_FOREGROUND_PALETTE, hexToRgba } from "./palette.js";
import { createPixelBuffer } from "./pixelSurface.js";
import {
  createStudioCanvas,
  downsampleStudioCanvas,
  drawCapsule3D,
  drawEllipsoid3D,
  drawGlowOrb3D,
  drawSoftShadow,
  hexToRgbFloat,
  mixRgb,
  type Material3D,
  type RgbFloat,
} from "./ray3d.js";
import type { PixelBuffer } from "./spriteManifest.js";
import { clampByte } from "../scalar.js";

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

/** Per-letter rainbow colors when each P-E-A-R-L slot lights up. */
export const HUD_PEARL_COLLECTED_COLORS = Object.freeze([
  "#FF7A1A",
  "#FFD426",
  "#FF3EA5",
  "#2CEEFF",
  "#5EFF4A",
] as const);

/** Crisp off-white tint for uncollected P-E-A-R-L letters. */
export const HUD_PEARL_UNCOLLECTED_COLOR = "#DCE6F5";

/** Low-time urgent colors (< 15s remaining). */
export const HUD_LOW_TIME_PRIMARY = "#FF3B30";
export const HUD_LOW_TIME_ALT = "#FFD426";
export const HUD_LOW_TIME_SECONDS = 15;

/**
 * Dark translucent scrim over the repeating seabed in y = 440..480. At this strength every
 * HUD colour keeps a contrast of 4.5:1 or more on all six seabeds.
 */
export const HUD_SCRIM_COLOR = "rgba(4, 8, 20, 0.86)";

/** Glowing emerald-cyan 1-2 px horizontal rule + subtle halo at y = 440. */
export const HUD_DIVIDER_UPPER_GLOW = "rgba(56, 242, 214, 0.28)";
export const HUD_DIVIDER_CORE_TOP = "#4BFF9E";
export const HUD_DIVIDER_CORE_BOTTOM = "#2CE8D8";
export const HUD_DIVIDER_LOWER_GLOW = "rgba(44, 232, 216, 0.24)";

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
export type HudOrbVariant = "active" | "shielded" | "empty";

/** Planned drawable item inside the 640×40 px Retro canvas HUD strip. */
export interface PlannedHudSpriteDraw {
  readonly buffer: PixelBuffer;
  readonly x: number;
  readonly y: number;
  readonly zone: "lives" | "score" | "pearl" | "time" | "multiplier" | "boss";
  /** Set when the Renderer may draw a baked sprite here instead of the buffer. */
  readonly icon?: "pip" | "kraken";
}

/** Complete planned Retro HUD draw list for one frame. */
export interface PlannedRetroHud {
  readonly draws: readonly PlannedHudSpriteDraw[];
}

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

const TALL_WIDTH = 22;
const TALL_HEIGHT = 32;
const COMPACT_WIDTH = 14;
const COMPACT_HEIGHT = 20;

const TILT_RADIANS: Readonly<Record<HudTiltSlot, number>> = {
  [-1]: -0.072,
  [0]: 0,
  [1]: 0.072,
};

const glyphCache = new Map<string, PixelBuffer>();
let cachedPipIcon: PixelBuffer | null = null;
const cachedKrakenIcons = new Map<boolean, PixelBuffer>();
const cachedHealthBars = new Map<string, PixelBuffer>();
const cachedHpOrbs = new Map<HudOrbVariant, PixelBuffer>();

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

function buildTransformedSegments(
  char: HudGlyphChar,
  size: HudGlyphSize,
  tilt: HudTiltSlot,
): readonly Segment2D[] {
  const isCompact = size === "compact";
  const cx = isCompact ? COMPACT_WIDTH * 0.5 - 0.5 : TALL_WIDTH * 0.5 - 0.5;
  const cy = isCompact ? COMPACT_HEIGHT * 0.5 - 0.5 : TALL_HEIGHT * 0.5 - 0.5;
  const spanX = isCompact ? 7.2 : 12.2;
  const spanY = isCompact ? 8.2 : 22.0;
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

function mixChannel(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function bakeHudGlyphBuffer(
  char: HudGlyphChar,
  size: HudGlyphSize,
  tilt: HudTiltSlot,
  colorHex: string,
  glow: boolean,
): PixelBuffer {
  const width = size === "compact" ? COMPACT_WIDTH : TALL_WIDTH;
  const height = size === "compact" ? COMPACT_HEIGHT : TALL_HEIGHT;
  const fillRadius = size === "compact" ? 1.45 : 1.9;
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

function addCrispRimEdge(buf: PixelBuffer, edgeHex: string): PixelBuffer {
  const [er, eg, eb] = hexToRgba(edgeHex, 255);
  const copy = new Uint8ClampedArray(buf.data);
  const { width, height, data } = buf;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      if ((data[idx + 3] ?? 0) >= 64) {
        continue;
      }
      const hasOpaqueNeighbor =
        (x > 0 && (data[idx - 4 + 3] ?? 0) >= 120) ||
        (x + 1 < width && (data[idx + 4 + 3] ?? 0) >= 120) ||
        (y > 0 && (data[(y - 1) * width * 4 + x * 4 + 3] ?? 0) >= 120) ||
        (y + 1 < height && (data[(y + 1) * width * 4 + x * 4 + 3] ?? 0) >= 120);
      if (hasOpaqueNeighbor) {
        copy[idx] = er;
        copy[idx + 1] = eg;
        copy[idx + 2] = eb;
        copy[idx + 3] = 210;
      }
    }
  }

  return {
    kind: "pixel_buffer",
    width,
    height,
    data: copy,
  };
}

/** Return the cached 28×28 mini 3D Phong-shaded Pip icon for the HUD Lives slot. */
export function getHudPipIcon(): PixelBuffer {
  if (cachedPipIcon !== null) {
    return cachedPipIcon;
  }

  const size = 28;
  const ss = 4;
  const studio = createStudioCanvas(size * ss, size * ss); // 112x112
  const gold = hexToRgbFloat("#FFD33D");
  const deepAmber = hexToRgbFloat("#CC5F0C");
  const bellyCream = hexToRgbFloat("#FFEFA8");
  const finRed = hexToRgbFloat("#FF4E1B");
  const finDeep = hexToRgbFloat("#981B08");
  const lipCoral = hexToRgbFloat("#FF7256");
  const white: RgbFloat = [1, 1, 1];
  const darkPupil: RgbFloat = [0.05, 0.07, 0.14];

  const bodyMat: Material3D = {
    base: gold,
    deep: deepAmber,
    rim: [1.0, 0.9, 0.48],
    rimStrength: 0.45,
    specular: 0.82,
    shininess: 68,
  };
  const finMat: Material3D = {
    base: finRed,
    deep: finDeep,
    specular: 0.65,
    shininess: 48,
    rimStrength: 0.35,
  };

  drawSoftShadow(studio, 58, 66, 44, 38, 0.34);

  // Tail fins
  drawCapsule3D(studio, {
    p0: [34, 56, -4],
    p1: [14, 42, -8],
    r0: 10,
    r1: 4.5,
    material: finMat,
  });
  drawCapsule3D(studio, {
    p0: [34, 56, -4],
    p1: [14, 70, -8],
    r0: 10,
    r1: 4.5,
    material: finMat,
  });

  // Dorsal crest
  drawCapsule3D(studio, {
    p0: [50, 24, 4],
    p1: [38, 10, -2],
    r0: 9,
    r1: 3,
    material: finMat,
  });
  drawCapsule3D(studio, {
    p0: [62, 22, 5],
    p1: [53, 9, 0],
    r0: 8.5,
    r1: 3,
    material: finMat,
  });

  // Plump puffer body
  drawEllipsoid3D(studio, {
    cx: 58,
    cy: 57,
    cz: 0,
    rx: 38,
    ry: 35,
    rz: 36,
    material: bodyMat,
    surfaceModifier: (ctx) =>
      ctx.y > 0.25 ? { base: mixRgb(gold, bellyCream, 0.45) } : null,
  });

  // Pectoral fin
  drawCapsule3D(studio, {
    p0: [52, 64, 30],
    p1: [38, 72, 34],
    r0: 8.5,
    r1: 4.5,
    material: finMat,
  });

  // Glossy 3/4 eyes
  for (const [ex, ey, ez, er] of [
    [52, 48, 32, 9.5],
    [80, 48, 26, 8.8],
  ] as const) {
    drawEllipsoid3D(studio, {
      cx: ex,
      cy: ey,
      cz: ez,
      rx: er,
      ry: er * 1.08,
      rz: er,
      material: {
        base: white,
        deep: [0.78, 0.84, 0.94],
        specular: 0.95,
        shininess: 90,
      },
    });
    drawEllipsoid3D(studio, {
      cx: ex + er * 0.14,
      cy: ey,
      cz: ez + er * 0.66,
      rx: er * 0.56,
      ry: er * 0.6,
      rz: er * 0.52,
      material: {
        base: darkPupil,
        deep: [0.02, 0.03, 0.06],
        specular: 1.1,
        shininess: 140,
      },
    });
  }

  // Coral smile lip
  drawEllipsoid3D(studio, {
    cx: 69,
    cy: 66,
    cz: 33,
    rx: 7.5,
    ry: 5,
    rz: 6,
    material: {
      base: lipCoral,
      deep: finDeep,
      specular: 0.65,
      shininess: 48,
    },
  });

  cachedPipIcon = downsampleStudioCanvas(studio, size, size, 3 / 255);
  return cachedPipIcon;
}

/** Return the cached 26×26 mini 3D Phong-shaded Abyssal Kraken icon. */
export function getHudKrakenIcon(shielded: boolean): PixelBuffer {
  const existing = cachedKrakenIcons.get(shielded);
  if (existing !== undefined) {
    return existing;
  }

  const size = 26;
  const ss = 4;
  const studio = createStudioCanvas(size * ss, size * ss); // 104x104
  const bodyMat: Material3D = {
    // Lighter than the Arena Kraken, which would vanish on the dark HUD strip.
    base: hexToRgbFloat("#A8468A"),
    deep: hexToRgbFloat("#4A1840"),
    rim: hexToRgbFloat(
      shielded ? RETRO_FOREGROUND_PALETTE.freezeCyan : "#FF9AD2",
    ),
    rimStrength: shielded ? 0.92 : 0.8,
    specular: 0.85,
    shininess: 78,
  };
  const armorMat: Material3D = {
    base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenArmor),
    deep: hexToRgbFloat("#471710"),
    rim: hexToRgbFloat(
      shielded ? RETRO_FOREGROUND_PALETTE.freezeCyan : "#FF9B70",
    ),
    rimStrength: shielded ? 0.78 : 0.45,
    specular: 1.0,
    shininess: 96,
    metallic: 0.68,
  };

  drawSoftShadow(studio, 52, 58, 40, 36, 0.36);

  // Tiny curved tentacles
  for (let t = 0; t < 4; t += 1) {
    const tx = 24 + t * 18.5;
    drawCapsule3D(studio, {
      p0: [tx, 64, -2],
      p1: [tx + (t < 2 ? -4 : 4), 92, -10],
      r0: 7,
      r1: 3,
      material: bodyMat,
    });
  }

  // Mantle
  drawEllipsoid3D(studio, {
    cx: 52,
    cy: 46,
    cz: 0,
    rx: 34,
    ry: 28,
    rz: 28,
    material: bodyMat,
  });

  // Armor crest
  drawEllipsoid3D(studio, {
    cx: 52,
    cy: 34,
    cz: 10,
    rx: 26,
    ry: 15,
    rz: 20,
    material: armorMat,
  });

  // Molten amber eyes (or frost-tinted rim when shielded)
  const eyeGlow = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenGlow);
  for (const sign of [-1, 1] as const) {
    drawEllipsoid3D(studio, {
      cx: 52 + sign * 13,
      cy: 49,
      cz: 23,
      rx: 6.5,
      ry: 5.5,
      rz: 5.5,
      rotZ: sign * -0.22,
      material: {
        base: hexToRgbFloat("#FFF066"),
        deep: eyeGlow,
        emissive: [0.45, 0.2, 0.04],
        specular: 1.0,
        shininess: 110,
      },
    });
  }

  const baked = downsampleStudioCanvas(studio, size, size, 3 / 255);
  const result = shielded
    ? addCrispRimEdge(baked, RETRO_FOREGROUND_PALETTE.freezeCyan)
    : baked;
  cachedKrakenIcons.set(shielded, result);
  return result;
}

/** Return a cached 14×14 3D Phong-shaded Kraken HP orb. */
export function getHudKrakenHpOrb(variant: HudOrbVariant): PixelBuffer {
  const existing = cachedHpOrbs.get(variant);
  if (existing !== undefined) {
    return existing;
  }

  const size = 14;
  const ss = 4;
  const studio = createStudioCanvas(size * ss, size * ss); // 56x56

  if (variant === "active") {
    drawGlowOrb3D(
      studio,
      28,
      28,
      25,
      hexToRgbFloat("#FFF066"),
      hexToRgbFloat("#FF7838"),
      hexToRgbFloat("#8A1A08"),
      0.45,
    );
    drawEllipsoid3D(studio, {
      cx: 28,
      cy: 28,
      cz: 0,
      rx: 20,
      ry: 20,
      rz: 20,
      material: {
        base: hexToRgbFloat("#FF9436"),
        deep: hexToRgbFloat("#9E2210"),
        rim: hexToRgbFloat("#FFF066"),
        rimStrength: 0.72,
        emissive: [0.35, 0.14, 0.02],
        specular: 1.1,
        shininess: 100,
      },
    });
  } else if (variant === "shielded") {
    drawGlowOrb3D(
      studio,
      28,
      28,
      25,
      hexToRgbFloat("#FFFFFF"),
      hexToRgbFloat(RETRO_FOREGROUND_PALETTE.freezeCyan),
      hexToRgbFloat("#0F4A78"),
      0.45,
    );
    drawEllipsoid3D(studio, {
      cx: 28,
      cy: 28,
      cz: 0,
      rx: 20,
      ry: 20,
      rz: 20,
      material: {
        base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.freezeCyan),
        deep: hexToRgbFloat("#10548A"),
        rim: [1, 1, 1],
        rimStrength: 0.75,
        emissive: [0.12, 0.34, 0.42],
        specular: 1.15,
        shininess: 110,
      },
    });
  } else {
    drawEllipsoid3D(studio, {
      cx: 28,
      cy: 28,
      cz: 0,
      rx: 19,
      ry: 19,
      rz: 19,
      material: {
        base: hexToRgbFloat("#1D233D"),
        deep: hexToRgbFloat("#0C1020"),
        rim: hexToRgbFloat("#364572"),
        rimStrength: 0.28,
        specular: 0.35,
        shininess: 32,
      },
    });
  }

  const baked = addCrispRimEdge(
    downsampleStudioCanvas(studio, size, size, 2 / 255),
    HUD_EDGE_COLOR,
  );
  cachedHpOrbs.set(variant, baked);
  return baked;
}

/** Pixels between the sockets of the health bar under the Abyssal Kraken. */
const HEALTH_SOCKET_STEP = 15;
const KRAKEN_HEALTH_BAR_HEIGHT = 18;

/** Return the cached health bar under the Abyssal Kraken: ember gems in a carved basalt setting. */
export function getKrakenHealthBar(
  hp: number,
  maxHp: number,
  shielded: boolean,
): PixelBuffer {
  const sockets = Math.max(1, maxHp);
  const key = `${String(hp)}/${String(sockets)}/${String(shielded)}`;
  const existing = cachedHealthBars.get(key);
  if (existing !== undefined) {
    return existing;
  }

  const ss = 4;
  const width = sockets * HEALTH_SOCKET_STEP + 17;
  const height = KRAKEN_HEALTH_BAR_HEIGHT;
  const studio = createStudioCanvas(width * ss, height * ss);
  const midY = (height * ss) / 2;
  const stone: Material3D = {
    base: hexToRgbFloat("#5A4262"),
    deep: hexToRgbFloat("#1A1024"),
    rim: hexToRgbFloat(
      shielded ? RETRO_FOREGROUND_PALETTE.freezeCyan : "#C88CB0",
    ),
    rimStrength: 0.5,
    specular: 0.8,
    shininess: 60,
  };
  // Horn tips at both ends echo the crown on its head.
  for (const [root, tip] of [
    [34, 5],
    [width * ss - 34, width * ss - 5],
  ] as const) {
    drawCapsule3D(studio, {
      p0: [root, midY, 0],
      p1: [tip, midY - 24, 0],
      r0: 14,
      r1: 3,
      material: {
        base: hexToRgbFloat("#D8C4A4"),
        deep: hexToRgbFloat("#5C4634"),
        specular: 0.8,
        shininess: 60,
      },
    });
  }
  drawCapsule3D(studio, {
    p0: [46, midY, 0],
    p1: [width * ss - 46, midY, 0],
    r0: 26,
    r1: 26,
    material: stone,
  });
  const bar = downsampleStudioCanvas(studio, width, height, 3 / 255);
  const result = addCrispRimEdge(bar, HUD_EDGE_COLOR);
  for (let i = 0; i < sockets; i += 1) {
    const orb = getHudKrakenHpOrb(
      i < hp ? (shielded ? "shielded" : "active") : "empty",
    );
    stampBuffer(result, orb, 9 + i * HEALTH_SOCKET_STEP, 2);
  }
  cachedHealthBars.set(key, result);
  return result;
}

/** Copy the solid pixels of `source` onto `target`. */
function stampBuffer(
  target: PixelBuffer,
  source: PixelBuffer,
  left: number,
  top: number,
): void {
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const from = (y * source.width + x) * 4;
      const to = ((y + top) * target.width + x + left) * 4;
      const alpha = (source.data[from + 3] ?? 0) / 255;
      if (alpha === 0) continue;
      for (let c = 0; c < 3; c += 1) {
        target.data[to + c] = Math.round(
          (source.data[from + c] ?? 0) * alpha +
            (target.data[to + c] ?? 0) * (1 - alpha),
        );
      }
      target.data[to + 3] = Math.max(
        target.data[to + 3] ?? 0,
        source.data[from + 3] ?? 0,
      );
    }
  }
}

function asGlyphDigit(ch: string): HudGlyphChar {
  if (ch >= "0" && ch <= "9") {
    return ch as HudGlyphChar;
  }
  return "0";
}

function getMultiplierColor(multiplier: number): string {
  const palette = ["#5EFF4A", "#FFD426", "#FF3EA5", "#FF7A1A"] as const;
  const idx = Math.max(0, Math.floor(multiplier) - 2) % palette.length;
  return palette[idx] ?? "#5EFF4A";
}

/**
 * Plan the left-to-right 640×40 px Retro HUD draw list with zero horizontal overlaps.
 */
export function planRetroHud(
  state: Readonly<RunState>,
  options: Pick<ResolvedRendererOptions, "reducedMotion">,
): PlannedRetroHud {
  const draws: PlannedHudSpriteDraw[] = [];
  const reducedMotion = options.reducedMotion;
  const baseTallY = HUD_DIVIDER_Y + 4; // 444 (444..476 inside 440..480)
  const boss = state.arena.boss;
  const bossActive = boss !== undefined && boss.hp > 0;

  // 1. Lives: mini 3D Pip + compact × + tall bouncy life count
  draws.push({
    buffer: getHudPipIcon(),
    x: 12,
    y: HUD_DIVIDER_Y + 6,
    zone: "lives",
    icon: "pip",
  });
  draws.push({
    buffer: getHudGlyphBuffer("x", "compact", 0, "#F4FAFF", false),
    x: 40,
    y: HUD_DIVIDER_Y + 12,
    zone: "lives",
  });

  const safeLives = Math.max(0, Math.floor(state.lives));
  const livesStr = String(safeLives);
  const livesColors =
    safeLives === 0
      ? [HUD_LOW_TIME_PRIMARY]
      : (["#FFD426", "#5EFF4A"] as const);
  for (let i = 0; i < livesStr.length; i += 1) {
    const ch = asGlyphDigit(livesStr[i] ?? "0");
    const tilt: HudTiltSlot = i % 2 === 0 ? -1 : 1;
    const bounceY = reducedMotion ? 0 : i % 2 === 0 ? 0 : 1;
    draws.push({
      buffer: getHudGlyphBuffer(
        ch,
        "tall",
        tilt,
        livesColors[i % livesColors.length] ?? "#FFD426",
        false,
      ),
      x: 52 + i * 15,
      y: baseTallY + bounceY,
      zone: "lives",
    });
  }

  // 2. Score: 6+ tall multi-colored bouncy digits
  const safeScore = Math.max(0, Math.floor(state.score));
  const scoreStr = String(safeScore).padStart(6, "0");
  const scoreStepX = scoreStr.length > 6 ? 15 : 16;
  for (let i = 0; i < scoreStr.length; i += 1) {
    const ch = asGlyphDigit(scoreStr[i] ?? "0");
    const tilt: HudTiltSlot = i % 2 === 0 ? -1 : 1;
    const bounceY = reducedMotion ? 0 : i % 2 === 0 ? 0 : 1;
    const color =
      HUD_RAINBOW_COLORS[i % HUD_RAINBOW_COLORS.length] ?? "#FFD426";
    draws.push({
      buffer: getHudGlyphBuffer(ch, "tall", tilt, color, false),
      x: 96 + i * scoreStepX,
      y: baseTallY + bounceY,
      zone: "score",
    });
  }

  // 3. P-E-A-R-L Tracker: centered at x = 320 (5 letters at x = 265..375)
  for (let i = 0; i < PEARL_LETTERS.length; i += 1) {
    const letter = PEARL_LETTERS[i];
    if (letter === undefined) {
      continue;
    }
    const collected = state.pearlProgress.includes(letter);
    const tilt: HudTiltSlot = i % 2 === 0 ? -1 : 1;
    const color = collected
      ? (HUD_PEARL_COLLECTED_COLORS[i] ?? "#FFD426")
      : HUD_PEARL_UNCOLLECTED_COLOR;
    const liftY = collected && !reducedMotion ? -1 : 0;
    draws.push({
      buffer: getHudGlyphBuffer(letter, "tall", tilt, color, collected),
      x: 265 + i * 22,
      y: baseTallY + liftY,
      zone: "pearl",
    });
  }

  // 4. Time Bonus: tall multi-colored countdown digits
  const tickRate = Math.max(1, state.rules.tickRateHz);
  const timeSeconds = Math.max(
    0,
    Math.ceil(state.arena.levelTicksRemaining / tickRate),
  );
  const lowTime =
    state.arena.levelTicksRemaining > 0 && timeSeconds < HUD_LOW_TIME_SECONDS;
  const timeStr = String(timeSeconds);
  const timeRightEdge = bossActive ? 460 : 574;
  const timeStepX = 16;
  const timeStartX =
    timeRightEdge - (timeStr.length - 1) * timeStepX - TALL_WIDTH;
  const lowTimePulseAlt =
    !reducedMotion && Math.floor(state.tick / 12) % 2 === 1;

  // Without a time bonus there is nothing to be quick for.
  const digits = state.arena.parTimeBonus > 0 ? timeStr.length : 0;
  for (let i = 0; i < digits; i += 1) {
    const ch = asGlyphDigit(timeStr[i] ?? "0");
    const tilt: HudTiltSlot = i % 2 === 0 ? 1 : -1;
    const bounceY = reducedMotion ? 0 : i % 2 === 0 ? 0 : 1;
    const color = lowTime
      ? lowTimePulseAlt
        ? HUD_LOW_TIME_ALT
        : HUD_LOW_TIME_PRIMARY
      : (HUD_RAINBOW_COLORS[(i + 1) % HUD_RAINBOW_COLORS.length] ?? "#2CEEFF");
    draws.push({
      buffer: getHudGlyphBuffer(ch, "tall", tilt, color, lowTime),
      x: timeStartX + i * timeStepX,
      y: baseTallY + bounceY,
      zone: "time",
    });
  }

  // 5. Bonus Multiplier (×2–×5 when active)
  if (state.bonusMultiplier > 1) {
    const multStartX = bossActive ? 472 : 584;
    const multStr = String(Math.floor(state.bonusMultiplier));
    const multColor = getMultiplierColor(state.bonusMultiplier);
    draws.push({
      buffer: getHudGlyphBuffer("x", "compact", 0, "#2CEEFF", true),
      x: multStartX,
      y: HUD_DIVIDER_Y + 12,
      zone: "multiplier",
    });
    for (let i = 0; i < multStr.length; i += 1) {
      const ch = asGlyphDigit(multStr[i] ?? "2");
      draws.push({
        buffer: getHudGlyphBuffer(
          ch,
          "tall",
          i % 2 === 0 ? 1 : -1,
          multColor,
          true,
        ),
        x: multStartX + 12 + i * 15,
        y: baseTallY,
        zone: "multiplier",
      });
    }
  }

  // 6. Kraken HP indicator on showcase-03
  if (bossActive) {
    const shielded = boss.shieldTicks > 0;
    draws.push({
      buffer: getHudKrakenIcon(shielded),
      x: 524,
      y: HUD_DIVIDER_Y + 7,
      zone: "boss",
      icon: "kraken",
    });

    const maxHp = Math.max(1, boss.maxHp);
    const orbStep =
      maxHp <= 4
        ? 18
        : Math.max(8, Math.floor((72 - 14) / Math.max(1, maxHp - 1)));
    for (let i = 0; i < maxHp; i += 1) {
      const variant: HudOrbVariant =
        i < boss.hp ? (shielded ? "shielded" : "active") : "empty";
      draws.push({
        buffer: getHudKrakenHpOrb(variant),
        x: 556 + i * orbStep,
        y: HUD_DIVIDER_Y + 13,
        zone: "boss",
      });
    }
  }

  return { draws };
}
