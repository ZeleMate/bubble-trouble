import type { LevelTheme } from "../../sim/index.js";
import { THEME_PALETTES } from "./palette.js";
import { createPixelBuffer } from "./pixelSurface.js";
import { hexToRgbFloat, mixRgb, type RgbFloat } from "./ray3d.js";
import type { PixelBuffer } from "./spriteManifest.js";

export const SEABED_TILE_SIZE = 256;
export const DEFAULT_SEABED_DITHER_STRENGTH = 10 / 255;

export const ALL_LEVEL_THEMES: readonly LevelTheme[] = Object.freeze([
  "act1_shallows",
  "act2_coral",
  "act3_kelp",
  "act4_abyss",
  "showcase_biolum",
  "showcase_volcanic",
]);

/** Options controlling seabed tile baking. */
export interface SeabedBakeOptions {
  readonly ditherStrength?: number;
}

const TAU = Math.PI * 2;
const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

// Studio upper-left key light matching ray3d.ts
const KEY_LX = -0.55;
const KEY_LY = -0.62;
const KEY_LZ = 0.56;
const KEY_LEN = Math.hypot(KEY_LX, KEY_LY, KEY_LZ);
const LIGHT_X = KEY_LX / KEY_LEN;
const LIGHT_Y = KEY_LY / KEY_LEN;
const LIGHT_Z = KEY_LZ / KEY_LEN;

const cachedTiles = new Map<LevelTheme, PixelBuffer>();

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function wrapDelta(delta: number, size: number): number {
  const half = size * 0.5;
  let d = ((((delta + half) % size) + size) % size) - half;
  if (d >= half) {
    d -= size;
  }
  return d;
}

function wrapCoord(x: number, size: number): number {
  return ((x % size) + size) % size;
}

function hash2(ix: number, iy: number, seed: number): number {
  let h =
    (Math.imul(ix, 374761393) +
      Math.imul(iy, 668265263) +
      Math.imul(seed, 1442695041)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function seededPrng(seed: number): () => number {
  let state = seed | 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 2D periodic gradient (Perlin) noise with integer periods (px, py) on u,v in [0, 1). */
function periodicNoise2(
  u: number,
  v: number,
  px: number,
  py: number,
  seed: number,
): number {
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const wx = quintic(fx);
  const wy = quintic(fy);

  const ix0 = wrapCoord(x0, px);
  const iy0 = wrapCoord(y0, py);
  const ix1 = wrapCoord(x0 + 1, px);
  const iy1 = wrapCoord(y0 + 1, py);

  const gradDot = (gxCell: number, gyCell: number, dx: number, dy: number) => {
    const angle = hash2(gxCell, gyCell, seed) * TAU;
    return Math.cos(angle) * dx + Math.sin(angle) * dy;
  };

  const n00 = gradDot(ix0, iy0, fx, fy);
  const n10 = gradDot(ix1, iy0, fx - 1, fy);
  const n01 = gradDot(ix0, iy1, fx, fy - 1);
  const n11 = gradDot(ix1, iy1, fx - 1, fy - 1);

  const nx0 = n00 + (n10 - n00) * wx;
  const nx1 = n01 + (n11 - n01) * wx;
  return clamp01(0.5 + 0.65 * (nx0 + (nx1 - nx0) * wy));
}

/** Multi-octave periodic fractal Brownian motion in [0, 1] on u,v in [0, 1). */
function periodicFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
  persistence = 0.5,
): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * periodicNoise2(u, v, period, period, seed + i * 97);
    norm += amp;
    amp *= persistence;
    period *= 2;
  }
  return sum / norm;
}

interface VoronoiSample {
  readonly f1: number;
  readonly f2: number;
  readonly edge: number;
}

/** Periodic 2D Voronoi returning normalized F1, F2, and F2 - F1 ridge distance. */
function periodicVoronoi(
  u: number,
  v: number,
  cellsX: number,
  cellsY: number,
  seed: number,
  jitter = 0.86,
): VoronoiSample {
  const gx = u * cellsX;
  const gy = v * cellsY;
  const cx = Math.floor(gx);
  const cy = Math.floor(gy);

  let f1 = 10;
  let f2 = 10;
  for (let oy = -1; oy <= 1; oy += 1) {
    for (let ox = -1; ox <= 1; ox += 1) {
      const nx = cx + ox;
      const ny = cy + oy;
      const wx = wrapCoord(nx, cellsX);
      const wy = wrapCoord(ny, cellsY);
      const jx = (hash2(wx, wy, seed) - 0.5) * jitter + 0.5;
      const jy = (hash2(wx, wy, seed + 571) - 0.5) * jitter + 0.5;
      const dx = nx + jx - gx;
      const dy = ny + jy - gy;
      const d = Math.hypot(dx, dy);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return { f1, f2, edge: f2 - f1 };
}

function createFloatRgbBuffer(size: number): Float32Array {
  return new Float32Array(size * size * 3);
}

function setRgbPixel(
  buf: Float32Array,
  size: number,
  x: number,
  y: number,
  color: RgbFloat,
): void {
  const wx = x & (size - 1);
  const wy = y & (size - 1);
  const idx = (wy * size + wx) * 3;
  buf[idx] = color[0];
  buf[idx + 1] = color[1];
  buf[idx + 2] = color[2];
}

function blendRgbPixel(
  buf: Float32Array,
  size: number,
  x: number,
  y: number,
  color: RgbFloat,
  alpha: number,
): void {
  const a = clamp01(alpha);
  if (a <= 0) {
    return;
  }
  const wx = x & (size - 1);
  const wy = y & (size - 1);
  const idx = (wy * size + wx) * 3;
  const inv = 1 - a;
  buf[idx] = (buf[idx] ?? 0) * inv + color[0] * a;
  buf[idx + 1] = (buf[idx + 1] ?? 0) * inv + color[1] * a;
  buf[idx + 2] = (buf[idx + 2] ?? 0) * inv + color[2] * a;
}

function addRgbPixel(
  buf: Float32Array,
  size: number,
  x: number,
  y: number,
  color: RgbFloat,
  weight: number,
): void {
  const wx = x & (size - 1);
  const wy = y & (size - 1);
  const idx = (wy * size + wx) * 3;
  buf[idx] = clamp01((buf[idx] ?? 0) + color[0] * weight);
  buf[idx + 1] = clamp01((buf[idx + 1] ?? 0) + color[1] * weight);
  buf[idx + 2] = clamp01((buf[idx + 2] ?? 0) + color[2] * weight);
}

function shadeHeightfield(
  buf: Float32Array,
  heights: Float32Array,
  size: number,
  gradientScale: number,
  creviceColor: RgbFloat,
  baseColor: RgbFloat,
  midColor: RgbFloat,
  hiColor: RgbFloat,
  specularStrength = 0.14,
): void {
  for (let y = 0; y < size; y += 1) {
    const ym = (y - 1) & (size - 1);
    const yp = (y + 1) & (size - 1);
    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1) & (size - 1);
      const xp = (x + 1) & (size - 1);
      const hC = heights[y * size + x] ?? 0.5;
      const hx =
        ((heights[y * size + xp] ?? hC) - (heights[y * size + xm] ?? hC)) *
        gradientScale;
      const hy =
        ((heights[yp * size + x] ?? hC) - (heights[ym * size + x] ?? hC)) *
        gradientScale;

      const invLen = 1 / Math.hypot(-hx, -hy, 1);
      const nx = -hx * invLen;
      const ny = -hy * invLen;
      const nz = invLen;

      const diff = Math.max(0, nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z);
      const halfZ = LIGHT_Z + 1;
      const halfLen = Math.hypot(LIGHT_X, LIGHT_Y, halfZ);
      const specDot = Math.max(
        0,
        (nx * LIGHT_X + ny * LIGHT_Y + nz * halfZ) / halfLen,
      );
      const spec = Math.pow(specDot, 22) * specularStrength;

      let col: RgbFloat;
      if (hC < 0.34) {
        col = mixRgb(creviceColor, baseColor, hC / 0.34);
      } else if (hC < 0.68) {
        col = mixRgb(baseColor, midColor, (hC - 0.34) / 0.34);
      } else {
        col = mixRgb(midColor, hiColor, (hC - 0.68) / 0.32);
      }

      const shade = 0.54 + 0.56 * diff;
      const out: RgbFloat = [
        clamp01(col[0] * shade + spec * 0.85),
        clamp01(col[1] * shade + spec * 0.92),
        clamp01(col[2] * shade + spec),
      ];
      setRgbPixel(buf, size, x, y, out);
    }
  }
}

function finalizeRgbToPixelBuffer(
  rgb: Float32Array,
  size: number,
  ditherStrength: number,
): PixelBuffer {
  const out = createPixelBuffer(size, size);
  for (let y = 0; y < size; y += 1) {
    const bayerRow = BAYER_4X4[y & 3];
    for (let x = 0; x < size; x += 1) {
      const idx3 = (y * size + x) * 3;
      let r = rgb[idx3] ?? 0;
      let g = rgb[idx3 + 1] ?? 0;
      let b = rgb[idx3 + 2] ?? 0;
      if (ditherStrength > 0) {
        const threshold = ((bayerRow?.[x & 3] ?? 0) + 0.5) / 16 - 0.5;
        const delta = threshold * ditherStrength;
        r = clamp01(r + delta);
        g = clamp01(g + delta);
        b = clamp01(b + delta);
      }
      const idx4 = (y * size + x) * 4;
      out.data[idx4] = Math.round(r * 255);
      out.data[idx4 + 1] = Math.round(g * 255);
      out.data[idx4 + 2] = Math.round(b * 255);
      out.data[idx4 + 3] = 255;
    }
  }
  return out;
}

function stampNautilusShell3D(
  buf: Float32Array,
  size: number,
  cx: number,
  cy: number,
  radius: number,
  rotation: number,
  shellColor: RgbFloat,
  shadowColor: RgbFloat,
): void {
  const bound = Math.ceil(radius * 1.2 + 4);
  const brightShell: RgbFloat = [
    clamp01(shellColor[0] * 1.28),
    clamp01(shellColor[1] * 1.24),
    clamp01(shellColor[2] * 1.16),
  ];
  const deepShell: RgbFloat = [
    shellColor[0] * 0.42,
    shellColor[1] * 0.38,
    shellColor[2] * 0.34,
  ];
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);

  for (let dy = -bound; dy <= bound; dy += 1) {
    for (let dx = -bound; dx <= bound; dx += 1) {
      const lx = dx * cos + dy * sin;
      const ly = dy * cos - dx * sin;
      const sx = lx + radius * 0.14;
      const sy = ly - radius * 0.08;
      const r = Math.hypot(sx, sy);
      const ang = Math.atan2(sy, sx);
      const flare = radius * (0.78 + 0.26 * Math.cos(ang - 0.55));
      if (r > flare + 2.5) {
        continue;
      }
      if (r > flare) {
        const s = smoothstep01(flare + 2.5, flare - 0.5, r);
        blendRgbPixel(buf, size, cx + dx, cy + dy, shadowColor, s * 0.45);
        continue;
      }

      const q = r / flare;
      const domeZ = Math.sqrt(Math.max(0.04, 1 - q * q));
      const spiral = Math.log(Math.max(0.1, q)) * 2.2 + ang / TAU;
      const groove = 0.5 + 0.5 * Math.cos(spiral * TAU);
      const bands = 0.5 + 0.5 * Math.cos((ang - q * 1.6) * 10);

      const nxRaw = (dx / Math.max(1, flare)) * 0.85;
      const nyRaw = (dy / Math.max(1, flare)) * 0.85;
      const nzRaw = domeZ + groove * 0.28;
      const invL = 1 / Math.hypot(nxRaw, nyRaw, nzRaw);
      const nx = nxRaw * invL;
      const ny = nyRaw * invL;
      const nz = nzRaw * invL;

      const diff = Math.max(0, nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z);
      const body = mixRgb(deepShell, shellColor, 0.3 + diff * 0.7);
      const banded = mixRgb(
        body,
        brightShell,
        clamp01(groove * 0.45 + bands * 0.25),
      );
      const aa = smoothstep01(flare, flare - 1.2, r);
      blendRgbPixel(buf, size, cx + dx, cy + dy, banded, aa);
    }
  }
}

function stampScallopShell3D(
  buf: Float32Array,
  size: number,
  cx: number,
  cy: number,
  radius: number,
  rotation: number,
  ivoryColor: RgbFloat,
  shadowColor: RgbFloat,
): void {
  const bound = Math.ceil(radius * 1.25 + 4);
  const darkIvory: RgbFloat = [
    ivoryColor[0] * 0.42,
    ivoryColor[1] * 0.46,
    ivoryColor[2] * 0.48,
  ];
  const hiIvory: RgbFloat = [
    clamp01(ivoryColor[0] * 1.24),
    clamp01(ivoryColor[1] * 1.22),
    clamp01(ivoryColor[2] * 1.18),
  ];
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);

  for (let dy = -bound; dy <= bound; dy += 1) {
    for (let dx = -bound; dx <= bound; dx += 1) {
      const lx = dx * cos + dy * sin + radius * 0.34;
      const ly = dy * cos - dx * sin;
      const r = Math.hypot(lx, ly);
      const ang = Math.atan2(ly, lx);
      const halfSpan = 0.94;
      if (Math.abs(ang) > halfSpan || r > radius * 1.18) {
        continue;
      }
      const ribWave = Math.cos((ang / halfSpan) * Math.PI * 6);
      const fanEdge =
        radius * (0.96 + 0.08 * ribWave) * Math.cos((ang / halfSpan) * 0.38);
      if (r > fanEdge + 2) {
        continue;
      }
      if (r > fanEdge) {
        const s = smoothstep01(fanEdge + 2, fanEdge - 0.5, r);
        blendRgbPixel(buf, size, cx + dx, cy + dy, shadowColor, s * 0.42);
        continue;
      }

      const q = r / fanEdge;
      const nz = Math.sqrt(Math.max(0.06, 1 - q * q));
      const nx = (dx / Math.max(1, fanEdge)) * 0.8;
      const ny = (dy / Math.max(1, fanEdge)) * 0.8;
      const invL = 1 / Math.hypot(nx, ny, nz);
      const diff = Math.max(
        0,
        (nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z) * invL,
      );
      const flute = 0.5 + 0.5 * ribWave;
      let col = mixRgb(darkIvory, ivoryColor, 0.32 + diff * 0.68);
      col = mixRgb(
        col,
        hiIvory,
        clamp01(flute * 0.38 + Math.pow(diff, 2) * 0.3),
      );
      const aa = smoothstep01(fanEdge, fanEdge - 1.1, r);
      blendRgbPixel(buf, size, cx + dx, cy + dy, col, aa);
    }
  }
}

function stampVentCluster3D(
  buf: Float32Array,
  size: number,
  cx: number,
  cy: number,
  scale: number,
  seed: number,
  copperColor: RgbFloat,
  creviceColor: RgbFloat,
): void {
  const rand = seededPrng(seed);
  const darkCopper: RgbFloat = [
    copperColor[0] * 0.42,
    copperColor[1] * 0.34,
    copperColor[2] * 0.28,
  ];
  const brightCopper: RgbFloat = [
    clamp01(copperColor[0] * 1.32),
    clamp01(copperColor[1] * 1.28),
    clamp01(copperColor[2] * 1.12),
  ];
  const tubes = 3 + (seed % 3);
  for (let t = 0; t < tubes; t += 1) {
    const a = (t / tubes) * TAU + rand() * 0.8;
    const dist = t === 0 ? 0 : scale * (0.5 + rand() * 0.3);
    const tx = Math.round(cx + Math.cos(a) * dist);
    const ty = Math.round(cy + Math.sin(a) * dist);
    const radius = scale * (t === 0 ? 0.56 : 0.36 + rand() * 0.14);
    const bound = Math.ceil(radius + 3);

    for (let dy = -bound; dy <= bound; dy += 1) {
      for (let dx = -bound; dx <= bound; dx += 1) {
        const r = Math.hypot(dx, dy);
        if (r > radius + 2) {
          continue;
        }
        if (r > radius) {
          const ao = smoothstep01(radius + 2, radius - 0.5, r);
          blendRgbPixel(buf, size, tx + dx, ty + dy, creviceColor, ao * 0.5);
          continue;
        }
        const q = r / radius;
        const throat = smoothstep01(0.55, 0.22, q);
        const lip = Math.exp(-(((q - 0.62) / 0.18) ** 2));
        const nz = Math.sqrt(Math.max(0.08, 1 - q * q));
        const nx = (dx / Math.max(1, radius)) * 0.85;
        const ny = (dy / Math.max(1, radius)) * 0.85;
        const invL = 1 / Math.hypot(nx, ny, nz);
        const diff = Math.max(
          0,
          (nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z) * invL,
        );
        let col = mixRgb(darkCopper, copperColor, 0.34 + diff * 0.66);
        col = mixRgb(col, brightCopper, lip * (0.28 + diff * 0.45));
        col = mixRgb(col, creviceColor, throat * 0.84);
        const aa = smoothstep01(radius, radius - 1.1, r);
        blendRgbPixel(buf, size, tx + dx, ty + dy, col, aa);
      }
    }
  }
}

function stampKelpReefSilhouette(
  buf: Float32Array,
  size: number,
  cx: number,
  cy: number,
  radius: number,
  arms: number,
  seed: number,
  silhouetteColor: RgbFloat,
  rimColor: RgbFloat,
): void {
  // Draw holdfast core + undulating multi-tentacled reef silhouettes
  const coreR = radius * 0.34;
  const coreBound = Math.ceil(coreR + 2);
  for (let dy = -coreBound; dy <= coreBound; dy += 1) {
    for (let dx = -coreBound; dx <= coreBound; dx += 1) {
      const d = Math.hypot(dx, dy);
      if (d <= coreR) {
        const aa = smoothstep01(coreR, coreR - 1.2, d);
        blendRgbPixel(buf, size, cx + dx, cy + dy, silhouetteColor, aa * 0.92);
      }
    }
  }

  for (let a = 0; a < arms; a += 1) {
    const baseAngle = (a / arms) * TAU + (seed % 7) * 0.35;
    const armLen = radius * (0.78 + 0.25 * hash2(a, seed, 88));
    const steps = Math.ceil(armLen * 1.4);
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const curl = Math.sin(t * Math.PI * 2.1 + seed + a * 1.7) * 0.38 * t;
      const ang = baseAngle + curl;
      const dist = t * armLen;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      const thick = (1 - t) * (radius * 0.16) + 1.4;
      const tb = Math.ceil(thick + 1);
      for (let oy = -tb; oy <= tb; oy += 1) {
        for (let ox = -tb; ox <= tb; ox += 1) {
          const d = Math.hypot(ox, oy);
          if (d <= thick) {
            const rimFactor =
              d > thick - 1.15 && ox * LIGHT_X + oy * LIGHT_Y > 0 ? 0.22 : 0;
            const col = mixRgb(silhouetteColor, rimColor, rimFactor);
            const aa = smoothstep01(thick, thick - 0.9, d);
            blendRgbPixel(
              buf,
              size,
              Math.round(px) + ox,
              Math.round(py) + oy,
              col,
              aa * 0.9,
            );
          }
        }
      }
    }
  }
}

function stampFishSkeleton(
  buf: Float32Array,
  size: number,
  cx: number,
  cy: number,
  length: number,
  angle: number,
  boneColor: RgbFloat,
  haloColor: RgbFloat,
): void {
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  const plotPoint = (
    lx: number,
    ly: number,
    radius: number,
    col: RgbFloat,
    alpha: number,
  ) => {
    const wx = Math.round(cx + lx * cosA - ly * sinA);
    const wy = Math.round(cy + lx * sinA + ly * cosA);
    const rb = Math.ceil(radius);
    for (let dy = -rb; dy <= rb; dy += 1) {
      for (let dx = -rb; dx <= rb; dx += 1) {
        const d = Math.hypot(dx, dy);
        if (d <= radius) {
          const aa = smoothstep01(radius, Math.max(0, radius - 0.9), d);
          blendRgbPixel(buf, size, wx + dx, wy + dy, col, aa * alpha);
        }
      }
    }
  };

  // Spine curve
  const spineSteps = Math.ceil(length * 1.4);
  for (let i = 0; i <= spineSteps; i += 1) {
    const t = i / spineSteps - 0.5;
    const lx = t * length;
    const ly = Math.sin(t * Math.PI * 1.6) * (length * 0.08);
    plotPoint(lx, ly, 1.35, boneColor, 0.92);
  }

  // Skull + glowing socket hint
  const headX = length * 0.44;
  const headY = Math.sin(0.44 * Math.PI * 1.6) * (length * 0.08);
  plotPoint(headX, headY, length * 0.13, boneColor, 0.92);
  plotPoint(headX + length * 0.04, headY - 1.5, 1.4, haloColor, 0.45);

  // 5 paired ribs
  for (let r = 0; r < 5; r += 1) {
    const rt = -0.24 + r * 0.13;
    const rx = rt * length;
    const ry = Math.sin(rt * Math.PI * 1.6) * (length * 0.08);
    const ribLen = length * (0.24 - Math.abs(rt) * 0.25);
    const ribSteps = Math.ceil(ribLen);
    for (let s = 1; s <= ribSteps; s += 1) {
      const k = s / ribSteps;
      const curveBack = -k * k * 2.4;
      plotPoint(rx + curveBack, ry + k * ribLen, 0.95, boneColor, 0.88);
      plotPoint(rx + curveBack, ry - k * ribLen, 0.95, boneColor, 0.88);
    }
  }

  // Forked tail fin
  const tailX = -length * 0.46;
  const tailY = Math.sin(-0.46 * Math.PI * 1.6) * (length * 0.08);
  for (let s = 0; s <= 7; s += 1) {
    const k = s / 7;
    plotPoint(
      tailX - k * length * 0.14,
      tailY + k * length * 0.18,
      0.95,
      boneColor,
      0.88,
    );
    plotPoint(
      tailX - k * length * 0.14,
      tailY - k * length * 0.18,
      0.95,
      boneColor,
      0.88,
    );
  }
}

function stampSpikyUrchin(
  buf: Float32Array,
  size: number,
  cx: number,
  cy: number,
  radius: number,
  spikes: number,
  seed: number,
  bodyColor: RgbFloat,
  tipColor: RgbFloat,
): void {
  const coreR = radius * 0.44;
  const cb = Math.ceil(coreR + 1);
  for (let dy = -cb; dy <= cb; dy += 1) {
    for (let dx = -cb; dx <= cb; dx += 1) {
      const d = Math.hypot(dx, dy);
      if (d <= coreR) {
        const aa = smoothstep01(coreR, coreR - 1, d);
        blendRgbPixel(buf, size, cx + dx, cy + dy, bodyColor, aa * 0.94);
      }
    }
  }

  for (let s = 0; s < spikes; s += 1) {
    const ang = (s / spikes) * TAU + (seed % 5) * 0.2;
    const len = radius * (0.78 + 0.25 * hash2(s, seed, 601));
    const steps = Math.ceil(len * 1.5);
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const px = Math.round(cx + Math.cos(ang) * t * len);
      const py = Math.round(cy + Math.sin(ang) * t * len);
      const thick = (1 - t) * 1.4 + 0.55;
      const col =
        t > 0.78 ? mixRgb(bodyColor, tipColor, (t - 0.78) / 0.22) : bodyColor;
      const tb = Math.ceil(thick);
      for (let oy = -tb; oy <= tb; oy += 1) {
        for (let ox = -tb; ox <= tb; ox += 1) {
          if (Math.hypot(ox, oy) <= thick) {
            blendRgbPixel(buf, size, px + ox, py + oy, col, 0.85);
          }
        }
      }
    }
  }
}

function bakeAct1Shallows(ditherStrength: number): PixelBuffer {
  const size = SEABED_TILE_SIZE;
  const pal = THEME_PALETTES.act1_shallows.seabed;
  const crevice = hexToRgbFloat(pal.crevice);
  const base = hexToRgbFloat(pal.base);
  const mid = hexToRgbFloat(pal.mid);
  const hi = hexToRgbFloat(pal.highlight);
  const ochre = hexToRgbFloat(pal.accentPrimary);
  const ivory = hexToRgbFloat(pal.accentSecondary);

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const warpX = periodicFbm(u, v, 3, 2, 11) * 0.14;
      const warpY = periodicFbm(u + 0.37, v + 0.61, 3, 2, 29) * 0.14;
      const reef = periodicFbm(u + warpX, v + warpY, 4, 4, 101, 0.54);
      const gravel = periodicNoise2(u, v, 24, 24, 211);
      const vor = periodicVoronoi(u + warpX * 0.5, v + warpY * 0.5, 6, 6, 313);
      const shelf = smoothstep01(0.08, 0.45, vor.edge);
      heights[y * size + x] = clamp01(
        reef * 0.68 + shelf * 0.2 + gravel * 0.12,
      );
    }
  }

  const rgb = createFloatRgbBuffer(size);
  shadeHeightfield(rgb, heights, size, 3.6, crevice, base, mid, hi, 0.14);

  // Fluted pearl-ivory scallop shells nestled in reef pockets
  const scallops: readonly (readonly [number, number, number, number])[] = [
    [142, 44, 16, -0.75],
    [224, 204, 16, 2.45],
    [34, 156, 15, 1.15],
    [186, 218, 14, -2.1],
  ];
  for (const [sx, sy, sr, rot] of scallops) {
    stampScallopShell3D(rgb, size, sx, sy, sr, rot, ivory, crevice);
  }

  // Coiled warm sandy-ochre nautilus shells resting across the reef
  const shells: readonly (readonly [number, number, number, number])[] = [
    [54, 52, 17, 0.45],
    [178, 122, 16, 2.25],
    [94, 212, 16, -1.05],
  ];
  for (const [fx, fy, fr, rot] of shells) {
    stampNautilusShell3D(rgb, size, fx, fy, fr, rot, ochre, crevice);
  }

  return finalizeRgbToPixelBuffer(rgb, size, ditherStrength);
}

function bakeAct2Coral(ditherStrength: number): PixelBuffer {
  const size = SEABED_TILE_SIZE;
  const pal = THEME_PALETTES.act2_coral.seabed;
  const crevice = hexToRgbFloat(pal.crevice);
  const base = hexToRgbFloat(pal.base);
  const mid = hexToRgbFloat(pal.mid);
  const hi = hexToRgbFloat(pal.highlight);
  const copper = hexToRgbFloat(pal.accentPrimary);
  const ember = hexToRgbFloat(pal.accentSecondary);

  const heights = new Float32Array(size * size);
  const creviceMask = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const wx = (periodicFbm(u, v, 3, 3, 401) - 0.5) * 0.22;
      const wy = (periodicFbm(u + 0.43, v + 0.19, 3, 3, 439) - 0.5) * 0.22;
      const rock = periodicFbm(u + wx, v + wy, 5, 4, 463, 0.56);
      const grain = periodicNoise2(u, v, 32, 32, 487);
      const plateVor = periodicVoronoi(u + wx * 0.7, v + wy * 0.7, 4, 4, 509);
      // Basalt plate seams along Voronoi borders (no radial starburst pits)
      const seam = 1 - smoothstep01(0.02, 0.14, plateVor.edge);
      creviceMask[y * size + x] = seam;
      heights[y * size + x] = clamp01(
        (rock * 0.78 + grain * 0.22) * (1 - seam * 0.58),
      );
    }
  }

  const rgb = createFloatRgbBuffer(size);
  shadeHeightfield(rgb, heights, size, 4.2, crevice, base, mid, hi, 0.16);

  // Glowing volcanic ember veins along ridges & deep basalt seams
  for (let i = 0; i < size * size; i += 1) {
    const h = heights[i] ?? 0;
    const seam = creviceMask[i] ?? 0;
    const idx3 = i * 3;
    if (seam > 0.25) {
      const k = clamp01((seam - 0.25) * 1.05);
      rgb[idx3] = (rgb[idx3] ?? 0) * (1 - k * 0.65) + crevice[0] * k * 0.65;
      rgb[idx3 + 1] =
        (rgb[idx3 + 1] ?? 0) * (1 - k * 0.65) + crevice[1] * k * 0.65;
      rgb[idx3 + 2] =
        (rgb[idx3 + 2] ?? 0) * (1 - k * 0.65) + crevice[2] * k * 0.65;
    } else if (h > 0.72) {
      const glow = smoothstep01(0.72, 0.96, h) * 0.35;
      rgb[idx3] = clamp01((rgb[idx3] ?? 0) + ember[0] * glow);
      rgb[idx3 + 1] = clamp01((rgb[idx3 + 1] ?? 0) + ember[1] * glow);
      rgb[idx3 + 2] = clamp01((rgb[idx3 + 2] ?? 0) + ember[2] * glow);
    }
  }

  // Clustered bronze-amber hydrothermal volcanic vent chimneys
  const vents: readonly (readonly [number, number, number, number])[] = [
    [40, 48, 12, 71],
    [130, 32, 13, 72],
    [214, 64, 11, 73],
    [82, 126, 13, 74],
    [176, 148, 12, 75],
    [48, 212, 13, 76],
    [152, 226, 11, 77],
  ];
  for (const [vx, vy, vs, vSeed] of vents) {
    stampVentCluster3D(rgb, size, vx, vy, vs, vSeed, copper, crevice);
  }

  return finalizeRgbToPixelBuffer(rgb, size, ditherStrength);
}

function bakeAct3Kelp(ditherStrength: number): PixelBuffer {
  const size = SEABED_TILE_SIZE;
  const pal = THEME_PALETTES.act3_kelp.seabed;
  const crevice = hexToRgbFloat(pal.crevice);
  const base = hexToRgbFloat(pal.base);
  const mid = hexToRgbFloat(pal.mid);
  const hi = hexToRgbFloat(pal.highlight);
  const silhouette = hexToRgbFloat(pal.accentPrimary);
  const plum = hexToRgbFloat(pal.accentSecondary);

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const warp = periodicFbm(u, v, 3, 3, 613) * 0.45;
      // Integer diagonal periodicity (3u + 3v) guarantees exact modulo-256 continuity
      const phase = (3 * u + 3 * v + warp) * TAU;
      const waveA = 0.5 + 0.5 * Math.sin(phase);
      const waveB =
        0.5 + 0.5 * Math.sin((5 * u + 4 * v - warp * 0.8) * TAU + 1.1);
      const fbm = periodicFbm(u + 0.2, v + 0.5, 4, 3, 647);
      heights[y * size + x] = clamp01(waveA * 0.48 + waveB * 0.26 + fbm * 0.26);
    }
  }

  const rgb = createFloatRgbBuffer(size);
  shadeHeightfield(rgb, heights, size, 3.2, crevice, base, mid, hi, 0.22);

  // Deepen undulating troughs subtly with plum accent
  for (let i = 0; i < size * size; i += 1) {
    const h = heights[i] ?? 0.5;
    if (h < 0.45) {
      const idx3 = i * 3;
      const mixK = (0.45 - h) * 0.45;
      rgb[idx3] = (rgb[idx3] ?? 0) * (1 - mixK) + plum[0] * mixK;
      rgb[idx3 + 1] = (rgb[idx3 + 1] ?? 0) * (1 - mixK) + plum[1] * mixK;
      rgb[idx3 + 2] = (rgb[idx3 + 2] ?? 0) * (1 - mixK) + plum[2] * mixK;
    }
  }

  // Dark maroon multi-tentacled reef silhouettes
  const silhouettes: readonly (readonly [
    number,
    number,
    number,
    number,
    number,
  ])[] = [
    [44, 52, 34, 7, 101],
    [168, 42, 38, 8, 102],
    [108, 134, 36, 8, 103],
    [226, 146, 32, 7, 104],
    [46, 212, 35, 7, 105],
    [174, 224, 32, 6, 106],
  ];
  for (const [rx, ry, rr, arms, rSeed] of silhouettes) {
    stampKelpReefSilhouette(
      rgb,
      size,
      rx,
      ry,
      rr,
      arms,
      rSeed,
      silhouette,
      mid,
    );
  }

  return finalizeRgbToPixelBuffer(rgb, size, ditherStrength);
}

function bakeAct4Abyss(ditherStrength: number): PixelBuffer {
  const size = SEABED_TILE_SIZE;
  const pal = THEME_PALETTES.act4_abyss.seabed;
  const crevice = hexToRgbFloat(pal.crevice);
  const base = hexToRgbFloat(pal.base);
  const mid = hexToRgbFloat(pal.mid);
  const hi = hexToRgbFloat(pal.highlight);
  const specTint = hexToRgbFloat(pal.accentPrimary);
  const deepCobalt = hexToRgbFloat(pal.accentSecondary);

  const rgb = createFloatRgbBuffer(size);
  const zBuf = new Float32Array(size * size);

  // Fill background with deep dark-navy AO crevices
  for (let i = 0; i < size * size; i += 1) {
    const idx3 = i * 3;
    rgb[idx3] = crevice[0];
    rgb[idx3 + 1] = crevice[1];
    rgb[idx3 + 2] = crevice[2];
    zBuf[i] = -1000;
  }

  const rand = seededPrng(9001);
  interface SphereSpec {
    readonly cx: number;
    readonly cy: number;
    readonly cz: number;
    readonly r: number;
    readonly tint: number;
  }

  const spheres: SphereSpec[] = [];
  // 3 depth layers totaling ~280 tightly packed spheres on the 256x256 torus
  const layers: readonly (readonly [number, number, number, number])[] = [
    [110, 10, 17, 0],
    [95, 7, 12, 10],
    [80, 4.5, 8.5, 22],
  ];
  for (const [count, minR, maxR, baseZ] of layers) {
    for (let i = 0; i < count; i += 1) {
      spheres.push({
        cx: rand() * size,
        cy: rand() * size,
        cz: baseZ + rand() * 8,
        r: minR + rand() * (maxR - minR),
        tint: rand(),
      });
    }
  }

  for (const s of spheres) {
    const bound = Math.ceil(s.r + 1);
    const sphereColor = mixRgb(deepCobalt, mid, 0.25 + s.tint * 0.75);
    const aoFloor = clamp01((s.cz - 2) / 28);

    for (let dy = -bound; dy <= bound; dy += 1) {
      const py = wrapCoord(Math.round(s.cy) + dy, size);
      for (let dx = -bound; dx <= bound; dx += 1) {
        const px = wrapCoord(Math.round(s.cx) + dx, size);
        const rx = wrapDelta(px + 0.5 - s.cx, size);
        const ry = wrapDelta(py + 0.5 - s.cy, size);
        const distSq = rx * rx + ry * ry;
        const rSq = s.r * s.r;
        if (distSq >= rSq) {
          continue;
        }
        const localZ = Math.sqrt(rSq - distSq);
        const worldZ = s.cz + localZ;
        const pIdx = py * size + px;
        if (worldZ <= (zBuf[pIdx] ?? -1000)) {
          continue;
        }
        zBuf[pIdx] = worldZ;

        const invR = 1 / s.r;
        const nx = rx * invR;
        const ny = ry * invR;
        const nz = localZ * invR;

        // Ambient occlusion darkens tucked sphere undersides & lower depth layers
        const ao = (0.38 + 0.62 * nz) * (0.55 + 0.45 * aoFloor);
        const diff = Math.max(0, nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z);
        const rim = Math.pow(1 - nz, 2.6) * 0.28;

        const halfZ = LIGHT_Z + 1;
        const specDot = Math.max(
          0,
          (nx * LIGHT_X + ny * LIGHT_Y + nz * halfZ) /
            Math.hypot(LIGHT_X, LIGHT_Y, halfZ),
        );
        const spec = Math.pow(specDot, 36) * 0.62;

        const lit = mixRgb(
          crevice,
          mixRgb(base, sphereColor, diff * 0.9 + 0.1),
          ao,
        );
        const rimmed = mixRgb(lit, hi, rim);
        setRgbPixel(rgb, size, px, py, [
          clamp01(rimmed[0] + specTint[0] * spec),
          clamp01(rimmed[1] + specTint[1] * spec),
          clamp01(rimmed[2] + specTint[2] * spec),
        ]);
      }
    }
  }

  return finalizeRgbToPixelBuffer(rgb, size, ditherStrength);
}

function bakeShowcaseBiolum(ditherStrength: number): PixelBuffer {
  const size = SEABED_TILE_SIZE;
  const pal = THEME_PALETTES.showcase_biolum.seabed;
  const crevice = hexToRgbFloat(pal.crevice);
  const base = hexToRgbFloat(pal.base);
  const mid = hexToRgbFloat(pal.mid);
  const hi = hexToRgbFloat(pal.highlight);
  const cyanGlow = hexToRgbFloat(pal.accentPrimary);
  const darkNavy = hexToRgbFloat(pal.accentSecondary);

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const warpX = periodicFbm(u, v, 3, 2, 701) * 0.15;
      const warpY = periodicFbm(u + 0.5, v + 0.25, 3, 2, 727) * 0.15;
      const reef = periodicFbm(u + warpX, v + warpY, 5, 4, 743, 0.55);
      const texture = periodicNoise2(u, v, 28, 28, 761);
      heights[y * size + x] = clamp01(reef * 0.78 + texture * 0.22);
    }
  }

  const rgb = createFloatRgbBuffer(size);
  shadeHeightfield(rgb, heights, size, 3.8, crevice, base, mid, hi, 0.15);

  // Subtle domain-warped bioluminescent veins in deep reef fissures
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const wx = periodicFbm(u, v, 3, 2, 701) * 0.14;
      const wy = periodicFbm(u + 0.5, v + 0.25, 3, 2, 727) * 0.14;
      const vor = periodicVoronoi(u + wx, v + wy, 5, 5, 787);
      if (vor.edge < 0.034) {
        const vein = smoothstep01(0.034, 0.006, vor.edge) * 0.24;
        addRgbPixel(rgb, size, x, y, cyanGlow, vein);
      }
    }
  }

  // Dark-navy fish skeleton motifs
  const skeletons: readonly (readonly [number, number, number, number])[] = [
    [48, 44, 38, 0.28],
    [164, 52, 36, -0.45],
    [98, 134, 42, 0.72],
    [206, 154, 38, -0.22],
    [46, 214, 34, -0.62],
    [154, 218, 36, 0.15],
  ];
  for (const [fx, fy, flen, fang] of skeletons) {
    stampFishSkeleton(rgb, size, fx, fy, flen, fang, darkNavy, cyanGlow);
  }

  // Spiky dark-navy sea urchins with subtle cyan tip glints
  const urchins: readonly (readonly [
    number,
    number,
    number,
    number,
    number,
  ])[] = [
    [104, 36, 17, 15, 801],
    [218, 42, 16, 15, 802],
    [40, 122, 18, 16, 803],
    [162, 118, 16, 14, 804],
    [118, 198, 17, 16, 805],
    [216, 222, 15, 14, 806],
    [16, 82, 15, 14, 807],
    [238, 114, 15, 14, 808],
  ];
  for (const [ux, uy, ur, spikes, uSeed] of urchins) {
    stampSpikyUrchin(rgb, size, ux, uy, ur, spikes, uSeed, darkNavy, cyanGlow);
  }

  // Localized #38F2D6 bioluminescent reef polyps and micro-spores
  const rand = seededPrng(8821);
  for (let i = 0; i < 42; i += 1) {
    const px = Math.floor(rand() * size);
    const py = Math.floor(rand() * size);
    const pr = 1.6 + rand() * 2.4;
    const rb = Math.ceil(pr * 2.2);
    for (let dy = -rb; dy <= rb; dy += 1) {
      for (let dx = -rb; dx <= rb; dx += 1) {
        const d = Math.hypot(dx, dy);
        if (d < pr * 2.2) {
          const glow = Math.pow(1 - d / (pr * 2.2), 2.1) * 0.72;
          addRgbPixel(rgb, size, px + dx, py + dy, cyanGlow, glow);
        }
      }
    }
  }

  return finalizeRgbToPixelBuffer(rgb, size, ditherStrength);
}

function bakeShowcaseVolcanic(ditherStrength: number): PixelBuffer {
  const size = SEABED_TILE_SIZE;
  const pal = THEME_PALETTES.showcase_volcanic.seabed;
  const crevice = hexToRgbFloat(pal.crevice);
  const base = hexToRgbFloat(pal.base);
  const mid = hexToRgbFloat(pal.mid);
  const hi = hexToRgbFloat(pal.highlight);
  const glint = hexToRgbFloat(pal.accentPrimary);

  const rgb = createFloatRgbBuffer(size);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const wx = (periodicFbm(u, v, 3, 3, 911) - 0.5) * 0.14;
      const wy = (periodicFbm(u + 0.31, v + 0.73, 3, 3, 929) - 0.5) * 0.14;

      const vorA = periodicVoronoi(u + wx, v + wy, 6, 6, 941, 0.9);
      const vorB = periodicVoronoi(
        u - wx * 0.75 + 0.17,
        v - wy * 0.75 + 0.41,
        10,
        10,
        967,
        0.88,
      );

      const webA = Math.pow(1 - smoothstep01(0.01, 0.24, vorA.edge), 2.1);
      const webB = Math.pow(1 - smoothstep01(0.01, 0.26, vorB.edge), 2.3);
      const undulate = periodicFbm(u + wx * 0.4, v + wy * 0.4, 4, 3, 991);

      let col = mixRgb(crevice, base, undulate * 0.85);
      col = mixRgb(col, mid, clamp01(webB * 0.72 + undulate * 0.2));
      col = mixRgb(col, hi, clamp01(webA * 0.72));
      const hotNode = clamp01(webA * webB * 1.5);
      col = mixRgb(col, glint, hotNode * 0.56);

      setRgbPixel(rgb, size, x, y, col);
    }
  }

  return finalizeRgbToPixelBuffer(rgb, size, ditherStrength);
}

/** Bake a fresh deterministic 256×256 seamless toroidal seabed PixelBuffer for a LevelTheme. */
export function bakeSeabedTile(
  theme: LevelTheme,
  options?: SeabedBakeOptions,
): PixelBuffer {
  const ditherStrength =
    options?.ditherStrength ?? DEFAULT_SEABED_DITHER_STRENGTH;
  switch (theme) {
    case "act1_shallows":
      return bakeAct1Shallows(ditherStrength);
    case "act2_coral":
      return bakeAct2Coral(ditherStrength);
    case "act3_kelp":
      return bakeAct3Kelp(ditherStrength);
    case "act4_abyss":
      return bakeAct4Abyss(ditherStrength);
    case "showcase_biolum":
      return bakeShowcaseBiolum(ditherStrength);
    case "showcase_volcanic":
      return bakeShowcaseVolcanic(ditherStrength);
  }
}

/** Return the cached default 256×256 seamless seabed PixelBuffer for a LevelTheme. */
export function getSeabedTile(theme: LevelTheme): PixelBuffer {
  const existing = cachedTiles.get(theme);
  if (existing !== undefined) {
    return existing;
  }
  const baked = bakeSeabedTile(theme);
  cachedTiles.set(theme, baked);
  return baked;
}
