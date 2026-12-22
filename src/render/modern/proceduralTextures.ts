import {
  CanvasTexture,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  type Wrapping,
} from "three";
import { createCausticTexture } from "./causticTexture.js";

export interface PbrColorNormalRoughnessMaps {
  readonly map: Texture;
  readonly normalMap: Texture;
  readonly roughnessMap: Texture;
}

export interface PbrBronzeMaps {
  readonly normalMap: Texture;
  readonly roughnessMap: Texture;
}

export interface PbrEmissiveSkinMaps {
  readonly map: Texture;
  readonly emissiveMap: Texture;
}

export interface PbrVolcanicBasaltMaps {
  readonly map: Texture;
  readonly normalMap: Texture;
  readonly roughnessMap: Texture;
  readonly emissiveMap: Texture;
}

/** Boot-baked procedural PBR texture bundles for ModernRenderer (0 ms/frame runtime cost). */
export interface ProceduralPbrTextureSet {
  readonly anisotropy: number;
  readonly flagstone: PbrColorNormalRoughnessMaps;
  readonly sand: PbrColorNormalRoughnessMaps;
  readonly coralStone: PbrColorNormalRoughnessMaps;
  readonly bronze: PbrBronzeMaps;
  readonly chromatophore: PbrEmissiveSkinMaps;
  readonly volcanicBasalt: PbrVolcanicBasaltMaps;
  readonly contactShadow: Texture;
  readonly bubbleCausticPuddle: Texture;
  /** Sunlight focused by the waves above. See `causticTexture.ts`. */
  readonly caustics: Texture;
  readonly textures: readonly Texture[];
  dispose(): void;
}

interface TextureCreateOptions {
  readonly srgb: boolean;
  readonly wrap: Wrapping;
  readonly anisotropy: number;
}

interface BakedPixelsCache {
  flagstone?: {
    readonly size: number;
    readonly map: Uint8ClampedArray;
    readonly normal: Uint8ClampedArray;
    readonly roughness: Uint8ClampedArray;
  };
  sand?: {
    readonly size: number;
    readonly map: Uint8ClampedArray;
    readonly normal: Uint8ClampedArray;
    readonly roughness: Uint8ClampedArray;
  };
  coralStone?: {
    readonly size: number;
    readonly map: Uint8ClampedArray;
    readonly normal: Uint8ClampedArray;
    readonly roughness: Uint8ClampedArray;
  };
  bronze?: {
    readonly size: number;
    readonly normal: Uint8ClampedArray;
    readonly roughness: Uint8ClampedArray;
  };
  chromatophore?: {
    readonly size: number;
    readonly map: Uint8ClampedArray;
    readonly emissive: Uint8ClampedArray;
  };
  volcanicBasalt?: {
    readonly size: number;
    readonly map: Uint8ClampedArray;
    readonly normal: Uint8ClampedArray;
    readonly roughness: Uint8ClampedArray;
    readonly emissive: Uint8ClampedArray;
  };
  contactShadow?: {
    readonly size: number;
    readonly map: Uint8ClampedArray;
  };
  bubbleCausticPuddle?: {
    readonly size: number;
    readonly map: Uint8ClampedArray;
  };
}

const bakedPixelCache: BakedPixelsCache = {};

/** Clamp GPU texture anisotropy into [1, 16] for crisp grazing 3rd-person floor angles. */
export function clampAnisotropy(maxAnisotropy: number): number {
  if (!Number.isFinite(maxAnisotropy) || maxAnisotropy <= 1) {
    return 1;
  }
  return Math.min(16, Math.round(maxAnisotropy));
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function wrapInt(i: number, period: number): number {
  const m = i % period;
  return m < 0 ? m + period : m;
}

function hash2i(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function tileableNoise(
  u: number,
  v: number,
  period: number,
  seed: number,
): number {
  const px = u * period;
  const py = v * period;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const ix0 = wrapInt(x0, period);
  const iy0 = wrapInt(y0, period);
  const ix1 = wrapInt(x0 + 1, period);
  const iy1 = wrapInt(y0 + 1, period);

  const n00 = hash2i(ix0, iy0, seed);
  const n10 = hash2i(ix1, iy0, seed);
  const n01 = hash2i(ix0, iy1, seed);
  const n11 = hash2i(ix1, iy1, seed);

  return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy);
}

function tileableFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o += 1) {
    sum += tileableNoise(u, v, period, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

interface VoronoiSample {
  readonly f1: number;
  readonly edgeDist: number;
  readonly cellHash: number;
}

function tileableVoronoi(
  u: number,
  v: number,
  cells: number,
  seed: number,
  jitter = 0.78,
): VoronoiSample {
  const px = u * cells;
  const py = v * cells;
  const cx = Math.floor(px);
  const cy = Math.floor(py);

  let f1 = 99;
  let f2 = 99;
  let bestHash = 0;

  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const gx = wrapInt(cx + dx, cells);
      const gy = wrapInt(cy + dy, cells);
      const jx = 0.5 + (hash2i(gx, gy, seed) - 0.5) * jitter;
      const jy = 0.5 + (hash2i(gx, gy, seed + 31) - 0.5) * jitter;
      const fx = cx + dx + jx - px;
      const fy = cy + dy + jy - py;
      const dist = Math.hypot(fx, fy);
      if (dist < f1) {
        f2 = f1;
        f1 = dist;
        bestHash = hash2i(gx, gy, seed + 73);
      } else if (dist < f2) {
        f2 = dist;
      }
    }
  }

  return { f1, edgeDist: f2 - f1, cellHash: bestHash };
}

/**
 * Derive a toroidal seamless tangent-space normal map RGBA buffer from a scalar
 * heightfield via a 3×3 Sobel gradient filter.
 */
export function buildSobelNormalPixels(
  heightField: Float32Array,
  size: number,
  strength: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const sample = (x: number, y: number): number =>
    heightField[wrapInt(y, size) * size + wrapInt(x, size)] ?? 0;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);

      const nx = -dX * strength;
      const ny = -dY * strength;
      const nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * size + x) * 4;
      out[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

function bakeFlagstonePixels(
  size: number,
): NonNullable<BakedPixelsCache["flagstone"]> {
  const map = new Uint8ClampedArray(size * size * 4);
  const roughness = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;

      // One polished slab: soft clouds of colour, a few pale veins and a carved inner line
      const cloud = tileableFbm(u, v, 3, 5, 211);
      const drift = tileableFbm(u, v, 2, 4, 307);
      const vein =
        1 -
        smoothstep(
          0,
          0.05,
          Math.abs(tileableFbm(u, v, 2, 5, 131) - 0.5 + (drift - 0.5) * 0.12),
        );
      const borderDist = Math.min(u, 1 - u, v, 1 - v);
      const groove =
        smoothstep(0.088, 0.1, borderDist) *
        (1 - smoothstep(0.108, 0.12, borderDist));
      // Feet and tides wear the rim of a slab paler than its middle.
      const worn =
        1 - smoothstep(0.02, 0.17, borderDist + (drift - 0.5) * 0.12);

      height[idx] = clamp01(0.6 + (cloud - 0.5) * 0.12 - groove * 0.4);

      const lum = clamp01(
        0.72 + (cloud - 0.5) * 0.34 + vein * 0.12 + worn * 0.14 - groove * 0.26,
      );
      map[p] = clampByte(lum * (244 + vein * 10));
      map[p + 1] = clampByte(lum * 248);
      map[p + 2] = clampByte(lum * 255);
      map[p + 3] = 255;

      const roughByte = clampByte(
        clamp01(0.26 + cloud * 0.18 + groove * 0.3 + worn * 0.14) * 255,
      );
      roughness[p] = roughByte;
      roughness[p + 1] = roughByte;
      roughness[p + 2] = roughByte;
      roughness[p + 3] = 255;
    }
  }

  return {
    size,
    map,
    normal: buildSobelNormalPixels(height, size, 1.6),
    roughness,
  };
}

function bakeSandPixels(size: number): NonNullable<BakedPixelsCache["sand"]> {
  const map = new Uint8ClampedArray(size * size * 4);
  const roughness = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;

      // Wind-like ripples that wander and fork, over fine grain
      const wander = tileableFbm(u, v, 3, 4, 419);
      const grain = hash2i(x, y, 503);
      const ripplePhase = (u * 2 + v * 9 + (wander - 0.5) * 2.6) * Math.PI * 2;
      const wave = Math.sin(ripplePhase) * 0.5 + 0.5;
      const ripple = wave ** 1.6;
      const calm = smoothstep(0.35, 0.65, tileableFbm(u, v, 2, 3, 433));
      const crest = ripple * (0.35 + 0.65 * calm);

      height[idx] = clamp01(crest * 0.6 + wander * 0.25 + grain * 0.035);

      const lum = clamp01(0.8 + crest * 0.12 + (grain - 0.5) * 0.09);
      map[p] = clampByte(lum * 252);
      map[p + 1] = clampByte(lum * 250);
      map[p + 2] = clampByte(lum * 246);
      map[p + 3] = 255;

      const roughByte = clampByte(clamp01(0.86 + grain * 0.1) * 255);
      roughness[p] = roughByte;
      roughness[p + 1] = roughByte;
      roughness[p + 2] = roughByte;
      roughness[p + 3] = 255;
    }
  }

  return {
    size,
    map,
    normal: buildSobelNormalPixels(height, size, 2.2),
    roughness,
  };
}

function bakeCoralStonePixels(
  size: number,
): NonNullable<BakedPixelsCache["coralStone"]> {
  const map = new Uint8ClampedArray(size * size * 4);
  const roughness = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;

      // Soft limestone: broad stains, faint layers and a few small pits
      const stain = tileableFbm(u, v, 3, 5, 607);
      const fine = tileableFbm(u, v, 14, 3, 641);
      const layer =
        Math.sin((v * 5 + (stain - 0.5) * 1.6) * Math.PI * 2) * 0.5 + 0.5;
      const pores = tileableVoronoi(u, v, 13, 701, 0.95);
      const pit =
        pores.cellHash > 0.62
          ? 1 - smoothstep(0.07, 0.2 + (fine - 0.5) * 0.2, pores.f1)
          : 0;

      height[idx] = clamp01(
        0.5 +
          (stain - 0.5) * 0.3 +
          (fine - 0.5) * 0.24 +
          layer * 0.06 -
          pit * 0.2,
      );

      const lum = clamp01(
        0.82 +
          (stain - 0.5) * 0.42 +
          (fine - 0.5) * 0.2 +
          (layer - 0.5) * 0.07 -
          pit * 0.16,
      );
      map[p] = clampByte(lum * 250);
      map[p + 1] = clampByte(lum * 247);
      map[p + 2] = clampByte(lum * 240);
      map[p + 3] = 255;

      const roughByte = clampByte(clamp01(0.8 + pit * 0.1 + fine * 0.08) * 255);
      roughness[p] = roughByte;
      roughness[p + 1] = roughByte;
      roughness[p + 2] = roughByte;
      roughness[p + 3] = 255;
    }
  }

  return {
    size,
    map,
    normal: buildSobelNormalPixels(height, size, 1.6),
    roughness,
  };
}

function bakeBronzePixels(
  size: number,
): NonNullable<BakedPixelsCache["bronze"]> {
  const roughness = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;

      // Anisotropic brushed metal grain along horizontal circumference + tarnished patina
      const brush = tileableNoise(u * 0.25, v * 4, 16, 809);
      const patina = tileableFbm(u, v, 5, 3, 863);
      const dent = tileableNoise(u, v, 24, 907);

      height[idx] = clamp01(brush * 0.55 + patina * 0.3 + dent * 0.15);

      const roughByte = clampByte(
        clamp01(0.22 + patina * 0.16 + brush * 0.06) * 255,
      );
      roughness[p] = roughByte;
      roughness[p + 1] = roughByte;
      roughness[p + 2] = roughByte;
      roughness[p + 3] = 255;
    }
  }

  return {
    size,
    normal: buildSobelNormalPixels(height, size, 1.5),
    roughness,
  };
}

function bakeChromatophorePixels(
  size: number,
): NonNullable<BakedPixelsCache["chromatophore"]> {
  const map = new Uint8ClampedArray(size * size * 4);
  const emissive = new Uint8ClampedArray(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const p = (y * size + x) * 4;

      const skinFbm = tileableFbm(u, v, 6, 3, 1009);
      const spotsA = tileableVoronoi(u, v, 10, 1051, 0.72);
      const spotsB = tileableVoronoi(u, v, 18, 1093, 0.75);

      const ringA =
        smoothstep(0.24, 0.15, spotsA.f1) *
        (0.55 + 0.45 * smoothstep(0.06, 0.15, spotsA.f1));
      const dotB = smoothstep(0.2, 0.07, spotsB.f1) * 0.75;
      const glow = clamp01(Math.max(ringA, dotB));

      const baseR = lerp(38, 86, skinFbm);
      const baseG = lerp(24, 52, skinFbm);
      const baseB = lerp(94, 168, skinFbm);

      const spotR = lerp(80, 128, spotsA.cellHash);
      const spotG = lerp(230, 255, spotsA.cellHash);
      const spotB = 255;

      map[p] = clampByte(lerp(baseR, spotR, glow));
      map[p + 1] = clampByte(lerp(baseG, spotG, glow));
      map[p + 2] = clampByte(lerp(baseB, spotB, glow));
      map[p + 3] = 255;

      emissive[p] = clampByte(spotR * glow * 0.9);
      emissive[p + 1] = clampByte(spotG * glow * 0.95);
      emissive[p + 2] = clampByte(spotB * glow);
      emissive[p + 3] = 255;
    }
  }

  return { size, map, emissive };
}

function bakeVolcanicBasaltPixels(
  size: number,
): NonNullable<BakedPixelsCache["volcanicBasalt"]> {
  const map = new Uint8ClampedArray(size * size * 4);
  const roughness = new Uint8ClampedArray(size * size * 4);
  const emissive = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;

      const vor = tileableVoronoi(u, v, 6, 1201, 0.34);
      const fbm = tileableFbm(u, v, 8, 4, 1249);

      const crack = 1 - smoothstep(0.015, 0.095, vor.edgeDist);
      const hotCore = 1 - smoothstep(0.008, 0.045, vor.edgeDist);
      const magmaHeat = clamp01(hotCore * (0.68 + fbm * 0.45));

      height[idx] = clamp01((1 - crack) * 0.8 + fbm * 0.25);

      const rockTone = 0.22 + vor.cellHash * 0.08 + fbm * 0.1;
      map[p] = clampByte(lerp(rockTone * 210, 255, magmaHeat));
      map[p + 1] = clampByte(lerp(rockTone * 185, 138, magmaHeat));
      map[p + 2] = clampByte(lerp(rockTone * 195, 52, magmaHeat));
      map[p + 3] = 255;

      // Obsidian stone is glossy-wet (0.28..0.44), fractured ridges slightly rougher
      const roughByte = clampByte(
        clamp01(lerp(0.28 + fbm * 0.16, 0.52, crack * (1 - magmaHeat))) * 255,
      );
      roughness[p] = roughByte;
      roughness[p + 1] = roughByte;
      roughness[p + 2] = roughByte;
      roughness[p + 3] = 255;

      emissive[p] = clampByte(magmaHeat * 255);
      emissive[p + 1] = clampByte(hotCore * 145 * (0.6 + fbm * 0.4));
      emissive[p + 2] = clampByte(hotCore * hotCore * 55);
      emissive[p + 3] = 255;
    }
  }

  return {
    size,
    map,
    normal: buildSobelNormalPixels(height, size, 3.0),
    roughness,
    emissive,
  };
}

function bakeContactShadowPixels(
  size: number,
): NonNullable<BakedPixelsCache["contactShadow"]> {
  const map = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const ny = (y + 0.5) / size - 0.5;
    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5) / size - 0.5;
      const dist = Math.hypot(nx, ny) * 2;
      const alpha = Math.pow(clamp01(1 - smoothstep(0.08, 0.96, dist)), 1.6);
      const p = (y * size + x) * 4;
      map[p] = 6;
      map[p + 1] = 10;
      map[p + 2] = 18;
      map[p + 3] = clampByte(alpha * 195);
    }
  }
  return { size, map };
}

function bakeBubbleCausticPuddlePixels(
  size: number,
): NonNullable<BakedPixelsCache["bubbleCausticPuddle"]> {
  const map = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const ny = (y + 0.5) / size - 0.5;
    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5) / size - 0.5;
      const dist = Math.hypot(nx, ny) * 2;

      // Soft dark outer AO puddle + focused optical refraction lens in the middle
      const aoHalo =
        smoothstep(0.98, 0.48, dist) * (1 - smoothstep(0.45, 0.16, dist));
      const lensCenter = Math.pow(clamp01(1 - smoothstep(0, 0.44, dist)), 2.1);
      const rimRing =
        smoothstep(0.32, 0.44, dist) * smoothstep(0.58, 0.44, dist);

      const r = lerp(12, 228, clamp01(lensCenter * 0.95 + rimRing * 0.45));
      const g = lerp(18, 250, clamp01(lensCenter + rimRing * 0.55));
      const b = lerp(28, 255, clamp01(lensCenter + rimRing * 0.72));
      const alpha = clamp01(aoHalo * 0.48 + lensCenter * 0.85 + rimRing * 0.52);

      const p = (y * size + x) * 4;
      map[p] = clampByte(r);
      map[p + 1] = clampByte(g);
      map[p + 2] = clampByte(b);
      map[p + 3] = clampByte(alpha * 255);
    }
  }
  return { size, map };
}

function createTextureFromPixels(
  pixels: Uint8ClampedArray,
  size: number,
  options: TextureCreateOptions,
): Texture {
  let texture: Texture | null = null;
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx =
      typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    if (ctx !== null && typeof ctx.createImageData === "function") {
      const imageData = ctx.createImageData(size, size);
      imageData.data.set(pixels);
      ctx.putImageData(imageData, 0, 0);
      texture = new CanvasTexture(canvas);
    }
  }

  texture ??= new DataTexture(new Uint8Array(pixels), size, size, RGBAFormat);

  // Align CanvasTexture and DataTexture orientation so normal-map green (+Y) matches across both paths.
  texture.flipY = false;
  texture.colorSpace = options.srgb ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = options.wrap;
  texture.wrapT = options.wrap;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = clampAnisotropy(options.anisotropy);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Bake and upload the procedural PBR maps for ModernRenderer (`0 ms/frame` runtime).
 * Environment surfaces (`flagstone`, `sand`, `coralStone`, `volcanicBasalt`) bake eagerly
 * on mount; prop/cast bundles (`bronze`, `chromatophore`, `contactShadow`,
 * `bubbleCausticPuddle`) bake lazily on first access so unused textures pay zero boot/VRAM cost.
 * All GPU Texture instances are tracked in `textures` and freed by `dispose()`.
 */
export function createProceduralPbrTextureSet(
  maxAnisotropy = 1,
): ProceduralPbrTextureSet {
  const anisotropy = clampAnisotropy(maxAnisotropy);
  const textures: Texture[] = [];

  const register = (
    pixels: Uint8ClampedArray,
    size: number,
    srgb: boolean,
    wrap: Wrapping,
  ): Texture => {
    const tex = createTextureFromPixels(pixels, size, {
      srgb,
      wrap,
      anisotropy,
    });
    textures.push(tex);
    return tex;
  };

  bakedPixelCache.flagstone ??= bakeFlagstonePixels(512);
  bakedPixelCache.sand ??= bakeSandPixels(256);
  bakedPixelCache.coralStone ??= bakeCoralStonePixels(256);
  bakedPixelCache.volcanicBasalt ??= bakeVolcanicBasaltPixels(512);

  const flagstone: PbrColorNormalRoughnessMaps = {
    map: register(
      bakedPixelCache.flagstone.map,
      bakedPixelCache.flagstone.size,
      true,
      RepeatWrapping,
    ),
    normalMap: register(
      bakedPixelCache.flagstone.normal,
      bakedPixelCache.flagstone.size,
      false,
      RepeatWrapping,
    ),
    roughnessMap: register(
      bakedPixelCache.flagstone.roughness,
      bakedPixelCache.flagstone.size,
      false,
      RepeatWrapping,
    ),
  };

  const sand: PbrColorNormalRoughnessMaps = {
    map: register(
      bakedPixelCache.sand.map,
      bakedPixelCache.sand.size,
      true,
      RepeatWrapping,
    ),
    normalMap: register(
      bakedPixelCache.sand.normal,
      bakedPixelCache.sand.size,
      false,
      RepeatWrapping,
    ),
    roughnessMap: register(
      bakedPixelCache.sand.roughness,
      bakedPixelCache.sand.size,
      false,
      RepeatWrapping,
    ),
  };

  const coralStone: PbrColorNormalRoughnessMaps = {
    map: register(
      bakedPixelCache.coralStone.map,
      bakedPixelCache.coralStone.size,
      true,
      RepeatWrapping,
    ),
    normalMap: register(
      bakedPixelCache.coralStone.normal,
      bakedPixelCache.coralStone.size,
      false,
      RepeatWrapping,
    ),
    roughnessMap: register(
      bakedPixelCache.coralStone.roughness,
      bakedPixelCache.coralStone.size,
      false,
      RepeatWrapping,
    ),
  };

  const volcanicBasalt: PbrVolcanicBasaltMaps = {
    map: register(
      bakedPixelCache.volcanicBasalt.map,
      bakedPixelCache.volcanicBasalt.size,
      true,
      RepeatWrapping,
    ),
    normalMap: register(
      bakedPixelCache.volcanicBasalt.normal,
      bakedPixelCache.volcanicBasalt.size,
      false,
      RepeatWrapping,
    ),
    roughnessMap: register(
      bakedPixelCache.volcanicBasalt.roughness,
      bakedPixelCache.volcanicBasalt.size,
      false,
      RepeatWrapping,
    ),
    emissiveMap: register(
      bakedPixelCache.volcanicBasalt.emissive,
      bakedPixelCache.volcanicBasalt.size,
      true,
      RepeatWrapping,
    ),
  };

  let bronzeCache: PbrBronzeMaps | null = null;
  let chromatophoreCache: PbrEmissiveSkinMaps | null = null;
  let contactShadowCache: Texture | null = null;
  let bubbleCausticPuddleCache: Texture | null = null;
  let causticsCache: Texture | null = null;
  let disposed = false;

  return {
    anisotropy,
    flagstone,
    sand,
    coralStone,
    get bronze(): PbrBronzeMaps {
      if (bronzeCache === null) {
        bakedPixelCache.bronze ??= bakeBronzePixels(256);
        bronzeCache = {
          normalMap: register(
            bakedPixelCache.bronze.normal,
            bakedPixelCache.bronze.size,
            false,
            RepeatWrapping,
          ),
          roughnessMap: register(
            bakedPixelCache.bronze.roughness,
            bakedPixelCache.bronze.size,
            false,
            RepeatWrapping,
          ),
        };
      }
      return bronzeCache;
    },
    get chromatophore(): PbrEmissiveSkinMaps {
      if (chromatophoreCache === null) {
        bakedPixelCache.chromatophore ??= bakeChromatophorePixels(256);
        chromatophoreCache = {
          map: register(
            bakedPixelCache.chromatophore.map,
            bakedPixelCache.chromatophore.size,
            true,
            RepeatWrapping,
          ),
          emissiveMap: register(
            bakedPixelCache.chromatophore.emissive,
            bakedPixelCache.chromatophore.size,
            true,
            RepeatWrapping,
          ),
        };
      }
      return chromatophoreCache;
    },
    volcanicBasalt,
    get contactShadow(): Texture {
      if (contactShadowCache === null) {
        bakedPixelCache.contactShadow ??= bakeContactShadowPixels(256);
        contactShadowCache = register(
          bakedPixelCache.contactShadow.map,
          bakedPixelCache.contactShadow.size,
          true,
          ClampToEdgeWrapping,
        );
      }
      return contactShadowCache;
    },
    get bubbleCausticPuddle(): Texture {
      if (bubbleCausticPuddleCache === null) {
        bakedPixelCache.bubbleCausticPuddle ??=
          bakeBubbleCausticPuddlePixels(256);
        bubbleCausticPuddleCache = register(
          bakedPixelCache.bubbleCausticPuddle.map,
          bakedPixelCache.bubbleCausticPuddle.size,
          true,
          ClampToEdgeWrapping,
        );
      }
      return bubbleCausticPuddleCache;
    },
    get caustics(): Texture {
      if (causticsCache === null) {
        causticsCache = createCausticTexture();
        textures.push(causticsCache);
      }
      return causticsCache;
    },
    textures,
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const tex of textures) {
        tex.dispose();
      }
    },
  };
}
