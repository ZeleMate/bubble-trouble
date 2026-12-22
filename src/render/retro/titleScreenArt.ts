import { createPixelBuffer } from "./pixelSurface.js";
import {
  createStudioCanvas,
  downsampleStudioCanvas,
  hexToRgbFloat,
  marbleField,
  mixRgb,
  shadeSurface3D,
  type Material3D,
  type RgbFloat,
  type StudioCanvas,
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

type Point = readonly [x: number, y: number];

/** A placed letter: its strokes as line segments in logical emblem space. */
interface TitleLetter {
  readonly segments: readonly (readonly [Point, Point])[];
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

/** Half the thickness of a letter stroke in logical pixels. */
const STROKE_RADIUS = 12.4;
/** How far the foam reaches past the letter strokes. */
const FOAM_REACH = 17;
/** Clear air bubbles in front of the letters. */
const GLASS_BUBBLE_COUNT = 64;
/** Offset of the shadow that the letters cast on the foam, and both on the seabed. */
const SHADOW_OFFSET: Point = [5, 7];

const backdropCache = new Map<string, PixelBuffer>();
const emblemCache = new Map<1 | 2, PixelBuffer>();
/** Pre-shadow emblems shared so switching Retro ↔ Modern skips re-rasterizing. */
let cachedLoResRaw: PixelBuffer | null = null;
let cachedHiResRaw: PixelBuffer | null = null;
let studioRenderCount = 0;
let cachedFoamSpec: readonly TitleFoamBubbleSpec[] | null = null;
let cachedLetters: readonly TitleLetter[] | null = null;

/** Number of times the shared emblem studio has been rasterized in this module instance. */
export function getTitleEmblemStudioRenderCount(): number {
  return studioRenderCount;
}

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

/** Points along an ellipse arc, in turns: 0 is right, 0.25 is down. */
function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from: number,
  to: number,
): readonly Point[] {
  const steps = Math.max(4, Math.ceil(Math.abs(to - from) * 20));
  return Array.from({ length: steps + 1 }, (_, i): Point => {
    const angle = (from + ((to - from) * i) / steps) * Math.PI * 2;
    return [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry];
  });
}

/** Upper bowl shared by P and R, running from the stem around and back to it. */
const BOWL: readonly Point[] = [
  [0, 0],
  ...arc(0.5, 0.27, 0.5, 0.27, -0.25, 0.25),
  [0, 0.54],
];

/** Letter strokes as polylines in a unit box. */
const LETTER_STROKES: Readonly<Record<string, readonly (readonly Point[])[]>> =
  {
    T: [
      [
        [0, 0.02],
        [1, 0],
      ],
      [
        [0.5, 0],
        [0.5, 1],
      ],
    ],
    I: [
      [
        [0.5, 0],
        [0.5, 1],
      ],
    ],
    D: [[[0, 0], [0, 1], ...arc(0.28, 0.5, 0.72, 0.5, 0.25, -0.25), [0, 0]]],
    E: [
      [
        [1, 0],
        [0, 0],
        [0, 1],
        [1, 1],
      ],
      [
        [0, 0.5],
        [0.8, 0.5],
      ],
    ],
    P: [
      [
        [0, 0],
        [0, 1],
      ],
      BOWL,
    ],
    O: [arc(0.5, 0.5, 0.55, 0.5, 0, 1)],
    R: [
      [
        [0, 0],
        [0, 1],
      ],
      BOWL,
      [
        [0.4, 0.54],
        [1, 1],
      ],
    ],
    S: [
      [
        ...arc(0.5, 0.25, 0.5, 0.25, -0.06, -0.75),
        ...arc(0.5, 0.75, 0.5, 0.25, -0.25, 0.44),
      ],
    ],
  };

/** Place the letters of one row: centred, arched and each a little askew. */
function placeRow(
  text: string,
  top: number,
  height: number,
  stepX: number,
  archPx: number,
): TitleLetter[] {
  const widths = Array.from(text).map((ch) => (ch === "I" ? 0 : stepX * 0.46));
  const gap = stepX * 0.54;
  const total = widths.reduce((sum, w) => sum + w, 0) + gap * (text.length - 1);
  let x = (TITLE_EMBLEM_WIDTH - total) * 0.5;

  return Array.from(text).map((ch, i) => {
    const width = widths[i] ?? 0;
    const cx = x + width * 0.5;
    x += width + gap;
    const fromMiddle = (i / (text.length - 1)) * 2 - 1;
    const cy = top + height * 0.5 + fromMiddle * fromMiddle * archPx;
    const tilt = fromMiddle * 0.07 + (i % 2 === 0 ? -0.035 : 0.035);
    const cos = Math.cos(tilt);
    const sin = Math.sin(tilt);

    const segments = (LETTER_STROKES[ch] ?? []).flatMap((stroke) => {
      const points = stroke.map(([u, v]): Point => {
        const dx = (u - 0.5) * width;
        const dy = (v - 0.5) * height;
        return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
      });
      return points
        .slice(1)
        .map((to, k): readonly [Point, Point] => [points[k] ?? to, to]);
    });
    const xs = segments.flatMap(([p, q]) => [p[0], q[0]]);
    const ys = segments.flatMap(([p, q]) => [p[1], q[1]]);
    return {
      segments,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  });
}

function getTitleLetters(): readonly TitleLetter[] {
  cachedLetters ??= [
    ...placeRow("TIDE", 28, 52, 76, 7),
    ...placeRow("POPPERS", 119, 63, 75, 6),
  ];
  return cachedLetters;
}

/** Vector from the nearest point on a letter's centre line to (x, y). */
function offsetFromStroke(letter: TitleLetter, x: number, y: number): Point {
  let bestX = Number.POSITIVE_INFINITY;
  let bestY = 0;
  let bestSq = Number.POSITIVE_INFINITY;
  for (const [[x0, y0], [x1, y1]] of letter.segments) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? clamp01(((x - x0) * dx + (y - y0) * dy) / lenSq) : 0;
    const ox = x - (x0 + dx * t);
    const oy = y - (y0 + dy * t);
    const sq = ox * ox + oy * oy;
    if (sq < bestSq) {
      bestSq = sq;
      bestX = ox;
      bestY = oy;
    }
  }
  return [bestX, bestY];
}

/** Distance from (x, y) to the nearest letter stroke's centre line, or `limit` if farther. */
function distanceToTitle(x: number, y: number, limit: number): number {
  let best = limit;
  for (const letter of getTitleLetters()) {
    const outsideX = Math.max(letter.minX - x, x - letter.maxX, 0);
    const outsideY = Math.max(letter.minY - y, y - letter.maxY, 0);
    if (outsideX < best && outsideY < best) {
      best = Math.min(best, Math.hypot(...offsetFromStroke(letter, x, y)));
    }
  }
  return best;
}

/**
 * Return the deterministic foam of small dark-purple/indigo 3D micro-bubbles packed around
 * the TIDE POPPERS letters. Bubbles get smaller towards the edge of the cluster.
 */
export function getTitleFoamClusterSpec(): readonly TitleFoamBubbleSpec[] {
  if (cachedFoamSpec !== null) {
    return cachedFoamSpec;
  }

  const bubbles: TitleFoamBubbleSpec[] = [];
  for (let i = 0; i < 5200; i += 1) {
    const cx = 14 + deterministicHash(i * 3 + 1) * (TITLE_EMBLEM_WIDTH - 28);
    const cy = 14 + deterministicHash(i * 3 + 2) * (TITLE_EMBLEM_HEIGHT - 28);
    const reach =
      (distanceToTitle(cx, cy, STROKE_RADIUS + FOAM_REACH) - STROKE_RADIUS) /
      FOAM_REACH;
    if (reach >= 1 || reach < -0.5) {
      continue;
    }
    const size = deterministicHash(i * 3 + 3);
    const radius = 5.2 + (1 - clamp01(reach) * 0.75) * size * 7.4;
    const overlaps = bubbles.some(
      (other) =>
        Math.hypot(other.cx - cx, other.cy - cy) <
        (other.radius + radius) * 0.62,
    );
    if (!overlaps) {
      bubbles.push({
        cx,
        cy,
        radius,
        cz: -20 - clamp01(reach) * 14 + size * 6,
        shadeVariant: (i % 3) as 0 | 1 | 2,
      });
    }
  }

  cachedFoamSpec = Object.freeze(bubbles);
  return cachedFoamSpec;
}

export const TITLE_FOAM_BUBBLE_COUNT = getTitleFoamClusterSpec().length;

/**
 * Render and cache the full-bleed Act 1 limestone and seashell repeating seabed backdrop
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

const GOLD: RgbFloat = hexToRgbFloat("#FFD824");
const ORANGE: RgbFloat = hexToRgbFloat("#FF8E08");
const VEIN: RgbFloat = hexToRgbFloat("#C94A06");
const RUST: RgbFloat = hexToRgbFloat("#6A1602");

const LETTER_MATERIAL: Material3D = {
  base: ORANGE,
  deep: RUST,
  rim: hexToRgbFloat("#FFB23A"),
  rimPower: 3,
  rimStrength: 0.22,
  specular: 0.95,
  shininess: 60,
};

/** Paint one letter as a smooth, glossy balloon that runs from gold at the top to orange below. */
function paintLetter(
  studio: StudioCanvas,
  letter: TitleLetter,
  ss: number,
): void {
  const reach = STROKE_RADIUS + 1;
  const x0 = Math.max(0, Math.floor((letter.minX - reach) * ss));
  const x1 = Math.min(studio.width - 1, Math.ceil((letter.maxX + reach) * ss));
  const y0 = Math.max(0, Math.floor((letter.minY - reach) * ss));
  const y1 = Math.min(studio.height - 1, Math.ceil((letter.maxY + reach) * ss));
  const invSpanY = 1 / Math.max(1, letter.maxY - letter.minY);
  const invStroke = 1 / STROKE_RADIUS;
  const maxDistSq = (STROKE_RADIUS + 0.5 / ss) ** 2;
  const segments = letter.segments;

  for (let py = y0; py <= y1; py += 1) {
    const y = (py + 0.5) / ss;
    const down = clamp01((y - letter.minY) * invSpanY);
    const veinMix = clamp01((down - 0.75) * 1.6) * 0.45;
    const rowOffset = py * studio.width;
    for (let px = x0; px <= x1; px += 1) {
      const x = (px + 0.5) / ss;
      let bestX = 0;
      let bestY = 0;
      let bestSq = Number.POSITIVE_INFINITY;
      for (const [p0, p1] of segments) {
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const lenSq = dx * dx + dy * dy;
        const t =
          lenSq > 0
            ? clamp01(((x - p0[0]) * dx + (y - p0[1]) * dy) / lenSq)
            : 0;
        const ox = x - (p0[0] + dx * t);
        const oy = y - (p0[1] + dy * t);
        const sq = ox * ox + oy * oy;
        if (sq < bestSq) {
          bestSq = sq;
          bestX = ox;
          bestY = oy;
        }
      }
      if (bestSq >= maxDistSq) {
        continue;
      }
      const dist = Math.sqrt(bestSq);
      const cov = clamp01((STROKE_RADIUS - dist) * ss + 0.5);
      if (cov <= 0) {
        continue;
      }
      const scaleN = dist > STROKE_RADIUS ? 1 / dist : invStroke;
      const nx = bestX * scaleN;
      const ny = bestY * scaleN;
      const flat = Math.min(1, nx * nx + ny * ny);
      const marble = marbleField(x * 0.03, y * 0.03, 0.4, 1.2);
      const light = mixRgb(
        GOLD,
        ORANGE,
        clamp01(0.12 + down * 0.72 + ny * 0.2 + (marble - 0.5) * 0.35),
      );
      const base = mixRgb(light, VEIN, veinMix);
      const [r, g, b] = shadeSurface3D(
        nx,
        ny,
        Math.sqrt(1 - flat),
        nx,
        ny,
        0,
        LETTER_MATERIAL,
        { base },
      );
      // The side facing away from the light falls into real shadow, as on Pip.
      const shade = 1 - clamp01((nx + ny) * 0.75 - 0.2) * 0.55;
      const lr = clamp01(r * shade);
      const lg = clamp01(g * shade);
      const lb = clamp01(b * shade);
      const idx = (rowOffset + px) * 4;
      if (cov >= 1) {
        studio.rgba[idx] = lr;
        studio.rgba[idx + 1] = lg;
        studio.rgba[idx + 2] = lb;
        studio.rgba[idx + 3] = 1;
      } else {
        const inv = 1 - cov;
        studio.rgba[idx] = lr * cov + (studio.rgba[idx] ?? 0) * inv;
        studio.rgba[idx + 1] = lg * cov + (studio.rgba[idx + 1] ?? 0) * inv;
        studio.rgba[idx + 2] = lb * cov + (studio.rgba[idx + 2] ?? 0) * inv;
        studio.rgba[idx + 3] = cov + (studio.rgba[idx + 3] ?? 0) * inv;
      }
    }
  }
}

/** Paint one axis-aligned marbled foam bubble with early Z rejection and smooth edge AA. */
function paintFoamBubble(
  studio: StudioCanvas,
  bubble: TitleFoamBubbleSpec,
  index: number,
  base: RgbFloat,
  deep: RgbFloat,
  milk: RgbFloat,
  material: Material3D,
  ss: number,
): void {
  const cx = bubble.cx * ss;
  const cy = bubble.cy * ss;
  const cz = bubble.cz * ss;
  const r = bubble.radius * ss;
  const invR = 1 / r;
  const outerSq = (r + 0.5) * (r + 0.5);
  const minX = Math.max(0, Math.floor(cx - r - 1));
  const maxX = Math.min(studio.width - 1, Math.ceil(cx + r + 1));
  const minY = Math.max(0, Math.floor(cy - r - 1));
  const maxY = Math.min(studio.height - 1, Math.ceil(cy + r + 1));
  const swirlOffset = index * 1.7;

  for (let py = minY; py <= maxY; py += 1) {
    const wy = py + 0.5 - cy;
    const wySq = wy * wy;
    const rowOffset = py * studio.width;
    for (let px = minX; px <= maxX; px += 1) {
      const wx = px + 0.5 - cx;
      const distSq = wx * wx + wySq;
      if (distSq >= outerSq) {
        continue;
      }
      const dist = Math.sqrt(distSq);
      const cov = clamp01(r - dist + 0.5);
      if (cov <= 0) {
        continue;
      }
      const pIdx = rowOffset + px;
      const scaleN = dist > r ? 1 / dist : invR;
      const nx = wx * scaleN;
      const ny = wy * scaleN;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const zWorld = cz + nz * r;
      if (zWorld <= (studio.depth[pIdx] ?? Number.NEGATIVE_INFINITY)) {
        continue;
      }

      // Each bubble gets its own swirl, like the marbled Bubbles of the Arena.
      const swirl = marbleField(nx + swirlOffset, ny, nz, 1.5);
      const patchedBase = mixRgb(base, milk, clamp01(swirl * 1.3 - 0.55) * 0.6);
      const [sr, sg, sb] = shadeSurface3D(nx, ny, nz, nx, ny, nz, material, {
        base: patchedBase,
        deep,
      });

      const idx = pIdx * 4;
      if (cov >= 1) {
        studio.depth[pIdx] = zWorld;
        studio.rgba[idx] = sr;
        studio.rgba[idx + 1] = sg;
        studio.rgba[idx + 2] = sb;
        studio.rgba[idx + 3] = 1;
      } else {
        const inv = 1 - cov;
        studio.rgba[idx] = sr * cov + (studio.rgba[idx] ?? 0) * inv;
        studio.rgba[idx + 1] = sg * cov + (studio.rgba[idx + 1] ?? 0) * inv;
        studio.rgba[idx + 2] = sb * cov + (studio.rgba[idx + 2] ?? 0) * inv;
        studio.rgba[idx + 3] = cov + (studio.rgba[idx + 3] ?? 0) * inv;
      }
    }
  }
}

/** See-through air bubbles that rest on the letters. */
function paintGlassBubbles(studio: StudioCanvas, ss: number): void {
  const letters = getTitleLetters();
  for (let i = 0; i < GLASS_BUBBLE_COUNT; i += 1) {
    const letter = letters[i % letters.length];
    if (letter === undefined) continue;
    const roll = (salt: number): number => deterministicHash(i * 7 + salt);
    const cx = letter.minX - 6 + roll(901) * (letter.maxX - letter.minX + 12);
    const cy = letter.minY - 4 + roll(902) * (letter.maxY - letter.minY + 8);
    const radius = 4 + roll(903) ** 2 * 12;
    const rPx = radius * ss;
    const reach = Math.ceil(rPx);
    const cxPx = Math.round(cx * ss);
    const cyPx = Math.round(cy * ss);
    for (let oy = -reach; oy <= reach; oy += 1) {
      const py = cyPx + oy;
      if (py < 0 || py >= studio.height) continue;
      const ny = oy / reach;
      const rowOffset = py * studio.width;
      for (let ox = -reach; ox <= reach; ox += 1) {
        const px = cxPx + ox;
        if (px < 0 || px >= studio.width) continue;
        const q = Math.hypot(ox, oy) / rPx;
        if (q >= 1) {
          continue;
        }
        const idx = (rowOffset + px) * 4;
        const underA = studio.rgba[idx + 3] ?? 0;
        if (underA <= 0) continue;
        const nx = ox / reach;
        const glint = clamp01(1.4 - Math.hypot(nx + 0.38, ny + 0.42) * 5.5);
        const edgeFade = clamp01((1 - q) * rPx);
        const veil = (0.09 + 0.34 * q ** 5 + glint * 0.85) * edgeFade;
        for (let c = 0; c < 3; c += 1) {
          const under = studio.rgba[idx + c] ?? 0;
          studio.rgba[idx + c] = clamp01(under + (underA - under) * veil);
        }
      }
    }
  }
}

/** Darken the foam where the letters stand in its light. */
function shadeFoamUnderLetters(studio: StudioCanvas, ss: number): void {
  const letters = getTitleLetters();
  const reach = STROKE_RADIUS + 4;
  const shiftX = SHADOW_OFFSET[0] * 0.8;
  const shiftY = SHADOW_OFFSET[1] * 0.8;
  let unionMinX = Number.POSITIVE_INFINITY;
  let unionMaxX = Number.NEGATIVE_INFINITY;
  let unionMinY = Number.POSITIVE_INFINITY;
  let unionMaxY = Number.NEGATIVE_INFINITY;
  for (const letter of letters) {
    unionMinX = Math.min(unionMinX, letter.minX);
    unionMaxX = Math.max(unionMaxX, letter.maxX);
    unionMinY = Math.min(unionMinY, letter.minY);
    unionMaxY = Math.max(unionMaxY, letter.maxY);
  }
  const x0 = Math.max(0, Math.floor((unionMinX + shiftX - reach) * ss));
  const x1 = Math.min(
    studio.width - 1,
    Math.ceil((unionMaxX + shiftX + reach) * ss),
  );
  const y0 = Math.max(0, Math.floor((unionMinY + shiftY - reach) * ss));
  const y1 = Math.min(
    studio.height - 1,
    Math.ceil((unionMaxY + shiftY + reach) * ss),
  );

  for (let py = y0; py <= y1; py += 1) {
    const sy = (py + 0.5) / ss - shiftY;
    const rowOffset = py * studio.width;
    for (let px = x0; px <= x1; px += 1) {
      const idx = (rowOffset + px) * 4;
      if ((studio.rgba[idx + 3] ?? 0) <= 0) {
        continue;
      }
      const sx = (px + 0.5) / ss - shiftX;
      let bestSq = reach * reach;
      for (const letter of letters) {
        const outsideX = Math.max(letter.minX - sx, sx - letter.maxX, 0);
        const outsideY = Math.max(letter.minY - sy, sy - letter.maxY, 0);
        if (outsideX * outsideX + outsideY * outsideY >= bestSq) {
          continue;
        }
        for (const [p0, p1] of letter.segments) {
          const dx = p1[0] - p0[0];
          const dy = p1[1] - p0[1];
          const lenSq = dx * dx + dy * dy;
          const t =
            lenSq > 0
              ? clamp01(((sx - p0[0]) * dx + (sy - p0[1]) * dy) / lenSq)
              : 0;
          const ox = sx - (p0[0] + dx * t);
          const oy = sy - (p0[1] + dy * t);
          const sq = ox * ox + oy * oy;
          if (sq < bestSq) {
            bestSq = sq;
          }
        }
      }
      if (bestSq < reach * reach) {
        const keep = 1 - 0.68 * clamp01((reach - Math.sqrt(bestSq)) / 8);
        studio.rgba[idx] = (studio.rgba[idx] ?? 0) * keep;
        studio.rgba[idx + 1] = (studio.rgba[idx + 1] ?? 0) * keep;
        studio.rgba[idx + 2] = (studio.rgba[idx + 2] ?? 0) * keep;
      }
    }
  }
}

/** Put a soft shadow of the whole emblem behind it, so it sits on the seabed. */
function addSeabedShadow(emblem: PixelBuffer, scale: number): void {
  const { width, height, data } = emblem;
  const step = 2 * scale;
  const shiftX = SHADOW_OFFSET[0] * scale;
  const shiftY = SHADOW_OFFSET[1] * scale;
  const horiz = new Float32Array(width * height);

  // Separable 5-tap horizontal pass over source alpha.
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const sx = x - shiftX;
      let sum = 0;
      for (let k = -2; k <= 2; k += 1) {
        const rx = sx + k * step;
        if (rx >= 0 && rx < width) {
          sum += data[(row + rx) * 4 + 3] ?? 0;
        }
      }
      horiz[row + x] = sum;
    }
  }

  // Separable 5-tap vertical pass and composite behind the emblem.
  const norm = 0.72 / (25 * 255);
  for (let y = 0; y < height; y += 1) {
    const sy = y - shiftY;
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let k = -2; k <= 2; k += 1) {
        const ry = sy + k * step;
        if (ry >= 0 && ry < height) {
          sum += horiz[ry * width + x] ?? 0;
        }
      }
      const sh = sum * norm;
      if (sh <= 0) {
        continue;
      }
      const idx = (row + x) * 4;
      const front = (data[idx + 3] ?? 0) / 255;
      const total = front + sh * (1 - front);
      if (total <= 0) {
        continue;
      }
      const scaleRgb = front / total;
      data[idx] = clampByte((data[idx] ?? 0) * scaleRgb);
      data[idx + 1] = clampByte((data[idx + 1] ?? 0) * scaleRgb);
      data[idx + 2] = clampByte((data[idx + 2] ?? 0) * scaleRgb);
      data[idx + 3] = clampByte(total * 255);
    }
  }
}

/** Rasterize the shared 2× emblem studio once (1160×430) with smooth analytic edges. */
function renderEmblemStudio(): StudioCanvas {
  studioRenderCount += 1;
  const ss = 2;
  const studio = createStudioCanvas(
    TITLE_EMBLEM_WIDTH * ss,
    TITLE_EMBLEM_HEIGHT * ss,
  );

  const foamColors: readonly (readonly [RgbFloat, RgbFloat])[] = [
    [hexToRgbFloat("#6C66B4"), hexToRgbFloat("#17123A")],
    [hexToRgbFloat("#4B4C9C"), hexToRgbFloat("#0E0C2C")],
    [hexToRgbFloat("#8A7CC4"), hexToRgbFloat("#221A44")],
  ];
  const milk = hexToRgbFloat("#B4AEE8");
  const foamRim = hexToRgbFloat("#B9B4F2");
  const foamMaterials: readonly Material3D[] = foamColors.map(
    ([base, deep]) => ({
      base,
      deep,
      rim: foamRim,
      rimPower: 3,
      rimStrength: 0.3,
      specular: 0.95,
      shininess: 48,
    }),
  );

  // Draw bubbles back-to-front so front anti-aliased rims composite cleanly over rear ones.
  const sortedFoam = getTitleFoamClusterSpec()
    .map((bubble, index) => ({ bubble, index }))
    .sort(
      (a, b) => a.bubble.cz + a.bubble.radius - (b.bubble.cz + b.bubble.radius),
    );
  for (const { bubble, index } of sortedFoam) {
    const [base, deep] = foamColors[bubble.shadeVariant] ?? [milk, milk];
    const material = foamMaterials[bubble.shadeVariant] ?? foamMaterials[0];
    if (material === undefined) continue;
    paintFoamBubble(studio, bubble, index, base, deep, milk, material, ss);
  }
  shadeFoamUnderLetters(studio, ss);
  for (const letter of getTitleLetters()) {
    paintLetter(studio, letter, ss);
  }
  paintGlassBubbles(studio, ss);
  return studio;
}

/**
 * Render and cache the 580×215 TIDE POPPERS emblem: glossy gold balloon letters on a dense
 * foam of slate-violet micro-bubbles, with clear air bubbles in front. With `scale` 2 it has
 * twice the pixels and no grain, for Modern, where nothing else on screen is pixelated.
 */
export function renderTitleEmblemBuffer(scale: 1 | 2 = 1): PixelBuffer {
  const cached = emblemCache.get(scale);
  if (cached !== undefined) {
    return cached;
  }

  if (scale === 1 && cachedLoResRaw !== null) {
    const emblem = cachedLoResRaw;
    cachedLoResRaw = null;
    addSeabedShadow(emblem, 1);
    emblemCache.set(1, emblem);
    return emblem;
  }
  if (scale === 2 && cachedHiResRaw !== null) {
    const emblem = cachedHiResRaw;
    cachedHiResRaw = null;
    addSeabedShadow(emblem, 2);
    emblemCache.set(2, emblem);
    return emblem;
  }

  const studio = renderEmblemStudio();
  if (scale === 1) {
    const emblem = downsampleStudioCanvas(
      studio,
      TITLE_EMBLEM_WIDTH,
      TITLE_EMBLEM_HEIGHT,
      14 / 255,
    );
    addSeabedShadow(emblem, 1);
    emblemCache.set(1, emblem);
    // Keep the unshadowed 2× copy so switching to Modern skips re-rendering.
    if (!emblemCache.has(2)) {
      cachedHiResRaw = downsampleStudioCanvas(
        studio,
        TITLE_EMBLEM_WIDTH * 2,
        TITLE_EMBLEM_HEIGHT * 2,
        0,
      );
    }
    return emblem;
  }

  const emblem = downsampleStudioCanvas(
    studio,
    TITLE_EMBLEM_WIDTH * 2,
    TITLE_EMBLEM_HEIGHT * 2,
    0,
  );
  addSeabedShadow(emblem, 2);
  emblemCache.set(2, emblem);
  // Keep the unshadowed 1× copy so switching to Retro skips re-rendering.
  if (!emblemCache.has(1)) {
    cachedLoResRaw = downsampleStudioCanvas(
      studio,
      TITLE_EMBLEM_WIDTH,
      TITLE_EMBLEM_HEIGHT,
      14 / 255,
    );
  }
  return emblem;
}

/**
 * Return a cached black-outlined 5-pointed yellow star icon/cursor trail PixelBuffer.
 */
export function getTitleStarBuffer(sizePx: 12 | 16 | 20 = 16): PixelBuffer {
  const variant: ScatterStarSize =
    sizePx === 12 ? "sm" : sizePx === 20 ? "lg" : "md";
  return getScatterStarBuffer("#FFE033", variant, 0);
}
