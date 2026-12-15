import { hexToRgba } from "./palette.js";
import { createPixelBuffer } from "./pixelSurface.js";
import type { PixelBuffer } from "./spriteManifest.js";

/** 3D vector tuple. */
export type Vec3 = readonly [number, number, number];

/** Linear/normalized RGB color tuple in [0, 1]. */
export type RgbFloat = readonly [number, number, number];

/** Studio material parameters for 1996 Ray Dream / Bryce 3D shading. */
export interface Material3D {
  readonly base: RgbFloat;
  readonly deep: RgbFloat;
  readonly rim?: RgbFloat;
  readonly rimPower?: number;
  readonly rimStrength?: number;
  readonly specular?: number;
  readonly shininess?: number;
  readonly metallic?: number;
  readonly bumpScale?: number;
  readonly bumpFreq?: number;
  readonly emissive?: RgbFloat;
  readonly opacity?: number;
}

/** Local surface context passed to procedural surface modifiers. */
export interface SurfaceEvalContext {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly u: number;
  readonly v: number;
}

/** Per-pixel material override returned by a procedural surface modifier. */
export interface SurfacePatch {
  readonly base?: RgbFloat;
  readonly deep?: RgbFloat;
  readonly emissive?: RgbFloat;
  readonly specular?: number;
  readonly metallic?: number;
  readonly bumpDx?: number;
  readonly bumpDy?: number;
  readonly opacity?: number;
}

/** Floating-point premultiplied RGBA + Z-buffer studio render target. */
export interface StudioCanvas {
  readonly width: number;
  readonly height: number;
  readonly rgba: Float32Array;
  readonly depth: Float32Array;
}

/** Options for ellipsoid primitive rendering. */
export interface Ellipsoid3DOptions {
  readonly cx: number;
  readonly cy: number;
  readonly cz?: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly rotX?: number;
  readonly rotY?: number;
  readonly rotZ?: number;
  readonly material: Material3D;
  readonly translucent?: boolean;
  readonly surfaceModifier?: (ctx: SurfaceEvalContext) => SurfacePatch | null;
}

/** Options for tapered 3D capsule primitive rendering. */
export interface Capsule3DOptions {
  readonly p0: Vec3;
  readonly p1: Vec3;
  readonly r0: number;
  readonly r1: number;
  readonly material: Material3D;
  readonly surfaceModifier?: (ctx: SurfaceEvalContext) => SurfacePatch | null;
}

/** Options for flat-capped 3D cylinder primitive rendering. */
export interface Cylinder3DOptions {
  readonly p0: Vec3;
  readonly p1: Vec3;
  readonly radius: number;
  readonly material: Material3D;
  readonly capMaterial: Material3D;
  readonly surfaceModifier?: (ctx: SurfaceEvalContext) => SurfacePatch | null;
}

/** Options for faceted brilliant-cut 3D gem rendering. */
export interface BrilliantGem3DOptions {
  readonly cx: number;
  readonly cy: number;
  readonly cz?: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly rotX?: number;
  readonly rotY?: number;
  readonly rotZ?: number;
  readonly material: Material3D;
  readonly facetFlashSeed?: number;
}

/** Options for 3D beveled torus rendering. */
export interface Torus3DOptions {
  readonly cx: number;
  readonly cy: number;
  readonly cz?: number;
  readonly majorRadius: number;
  readonly minorRadius: number;
  readonly rotX?: number;
  readonly rotY?: number;
  readonly rotZ?: number;
  readonly material: Material3D;
  readonly translucent?: boolean;
}

/** Options for smooth chamfered 3D wall/stone block rendering. */
export interface BeveledBlock3DOptions {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly bevel: number;
  readonly cz?: number;
  readonly depthThickness?: number;
  readonly material: Material3D;
}

const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z);
  if (len <= 1e-8) {
    return [0, 0, 1];
  }
  return [x / len, y / len, z / len];
}

// 3-point Ray Dream studio rig (Y-down screen coordinates, +Z toward viewer).
const KEY_LIGHT = normalize3(-0.55, -0.62, 0.56);
const RIM_LIGHT = normalize3(0.62, 0.56, 0.55);
const FILL_LIGHT = normalize3(0.42, -0.32, 0.85);
const KEY_HALF = normalize3(KEY_LIGHT[0], KEY_LIGHT[1], KEY_LIGHT[2] + 1);
const RIM_HALF = normalize3(RIM_LIGHT[0], RIM_LIGHT[1], RIM_LIGHT[2] + 1);

const WARM_KEY_TINT: RgbFloat = [1.04, 1.01, 0.96];
const COOL_FILL_TINT: RgbFloat = [0.76, 0.86, 1.08];

/** Convert a #RRGGBB hex string to normalized [0, 1] RGB floats. */
export function hexToRgbFloat(hex: string): RgbFloat {
  const [r, g, b] = hexToRgba(hex, 255);
  return [r / 255, g / 255, b / 255];
}

/** Mix two RGB float colors linearly by t in [0, 1]. */
export function mixRgb(a: RgbFloat, b: RgbFloat, t: number): RgbFloat {
  const k = clamp01(t);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function hash3(ix: number, iy: number, iz: number): number {
  let h =
    (Math.imul(ix, 374761393) +
      Math.imul(iy, 668265263) +
      Math.imul(iz, 2147483647)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const fz = smoothstep(z - iz);

  const c000 = hash3(ix, iy, iz);
  const c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz);
  const c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1);
  const c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1);
  const c111 = hash3(ix + 1, iy + 1, iz + 1);

  const x00 = c000 + (c100 - c000) * fx;
  const x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx;
  const x11 = c011 + (c111 - c011) * fx;

  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;

  return y0 + (y1 - y0) * fz;
}

/** Deterministic multi-octave 3D fBm noise returning values in [0, 1]. */
export function fbm3(x: number, y: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoise3(x * freq, y * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return norm > 0 ? sum / norm : 0.5;
}

/** Marbled pearlescent swirl scalar in [0, 1] for 3D bubble & crystal textures. */
export function marbleField(
  x: number,
  y: number,
  z: number,
  freq = 2.4,
): number {
  const n = fbm3(x * freq, y * freq, z * freq, 3);
  const swirl = Math.sin((x * 1.45 - y * 1.15 + z * 0.7) * freq + n * 5.2);
  return 0.5 + 0.5 * swirl;
}

/** Finite-difference gradient of marbleField in (x, y) for normal perturbation. */
export function marbleGradient(
  x: number,
  y: number,
  z: number,
  freq = 2.4,
): readonly [number, number] {
  const eps = 0.04;
  const gx =
    (marbleField(x + eps, y, z, freq) - marbleField(x - eps, y, z, freq)) /
    (2 * eps);
  const gy =
    (marbleField(x, y + eps, z, freq) - marbleField(x, y - eps, z, freq)) /
    (2 * eps);
  return [gx, gy];
}

/** Allocate an empty studio float RGBA + Z-buffer canvas. */
export function createStudioCanvas(
  width: number,
  height: number,
): StudioCanvas {
  const count = width * height;
  const depth = new Float32Array(count);
  depth.fill(Number.NEGATIVE_INFINITY);
  return {
    width,
    height,
    rgba: new Float32Array(count * 4),
    depth,
  };
}

function compositeTranslucentPixel(
  canvas: StudioCanvas,
  px: number,
  py: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  if (px < 0 || px >= canvas.width || py < 0 || py >= canvas.height) {
    return;
  }
  const a = clamp01(alpha);
  if (a <= 0) {
    return;
  }
  const baseIdx = (py * canvas.width + px) * 4;
  const inv = 1 - a;
  const dr = canvas.rgba[baseIdx] ?? 0;
  const dg = canvas.rgba[baseIdx + 1] ?? 0;
  const db = canvas.rgba[baseIdx + 2] ?? 0;
  const da = canvas.rgba[baseIdx + 3] ?? 0;

  canvas.rgba[baseIdx] = r * a + dr * inv;
  canvas.rgba[baseIdx + 1] = g * a + dg * inv;
  canvas.rgba[baseIdx + 2] = b * a + db * inv;
  canvas.rgba[baseIdx + 3] = a + da * inv;
}

function writeDepthPixel(
  canvas: StudioCanvas,
  px: number,
  py: number,
  z: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
  translucent: boolean,
): void {
  if (px < 0 || px >= canvas.width || py < 0 || py >= canvas.height) {
    return;
  }
  if (translucent) {
    compositeTranslucentPixel(canvas, px, py, r, g, b, alpha);
    return;
  }
  const idx = py * canvas.width + px;
  const existingZ = canvas.depth[idx] ?? Number.NEGATIVE_INFINITY;
  if (z < existingZ) {
    return;
  }
  canvas.depth[idx] = z;
  if (alpha >= 0.999) {
    const baseIdx = idx * 4;
    canvas.rgba[baseIdx] = clamp01(r);
    canvas.rgba[baseIdx + 1] = clamp01(g);
    canvas.rgba[baseIdx + 2] = clamp01(b);
    canvas.rgba[baseIdx + 3] = 1;
    return;
  }
  compositeTranslucentPixel(canvas, px, py, r, g, b, alpha);
}

/** Paint a feathered elliptical drop shadow without modifying the Z-buffer. */
export function drawSoftShadow(
  canvas: StudioCanvas,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  maxAlpha = 0.36,
): void {
  const minX = Math.max(0, Math.floor(cx - rx));
  const maxX = Math.min(canvas.width - 1, Math.ceil(cx + rx));
  const minY = Math.max(0, Math.floor(cy - ry));
  const maxY = Math.min(canvas.height - 1, Math.ceil(cy + ry));

  for (let py = minY; py <= maxY; py += 1) {
    const dy = (py + 0.5 - cy) / ry;
    for (let px = minX; px <= maxX; px += 1) {
      const dx = (px + 0.5 - cx) / rx;
      const d2 = dx * dx + dy * dy;
      if (d2 >= 1) {
        continue;
      }
      const falloff = 1 - d2;
      compositeTranslucentPixel(
        canvas,
        px,
        py,
        0.02,
        0.04,
        0.1,
        maxAlpha * falloff * falloff,
      );
    }
  }
}

/** Evaluate 3-point Ray Dream studio lighting for a surface sample. */
export function shadeSurface3D(
  nxIn: number,
  nyIn: number,
  nzIn: number,
  lx: number,
  ly: number,
  lz: number,
  material: Material3D,
  patch: SurfacePatch | null = null,
): readonly [number, number, number, number] {
  const base = patch?.base ?? material.base;
  const deep = patch?.deep ?? material.deep;
  const emissive = patch?.emissive ?? material.emissive;
  const specStrength = patch?.specular ?? material.specular ?? 0.55;
  const shininess = material.shininess ?? 42;
  const metallic = patch?.metallic ?? material.metallic ?? 0;
  const bumpScale = material.bumpScale ?? 0;
  const bumpFreq = material.bumpFreq ?? 2.4;
  const opacity = patch?.opacity ?? material.opacity ?? 1;

  let nx = nxIn;
  let ny = nyIn;
  let nz = nzIn;

  if (bumpScale > 0) {
    const [gx, gy] = marbleGradient(lx, ly, lz, bumpFreq);
    nx -= gx * bumpScale;
    ny -= gy * bumpScale;
  }
  if (patch?.bumpDx !== undefined || patch?.bumpDy !== undefined) {
    nx += patch.bumpDx ?? 0;
    ny += patch.bumpDy ?? 0;
  }
  [nx, ny, nz] = normalize3(nx, ny, nz);

  const ndlKey = Math.max(
    0,
    nx * KEY_LIGHT[0] + ny * KEY_LIGHT[1] + nz * KEY_LIGHT[2],
  );
  const ndlFill = Math.max(
    0,
    nx * FILL_LIGHT[0] + ny * FILL_LIGHT[1] + nz * FILL_LIGHT[2],
  );
  const ndlRim = Math.max(
    0,
    nx * RIM_LIGHT[0] + ny * RIM_LIGHT[1] + nz * RIM_LIGHT[2],
  );

  // Rich non-muddy shadow-to-base color ramp
  const diffuseMix = clamp01(0.18 + ndlKey * 0.72 + ndlFill * 0.28);
  let r = deep[0] + (base[0] - deep[0]) * diffuseMix;
  let g = deep[1] + (base[1] - deep[1]) * diffuseMix;
  let b = deep[2] + (base[2] - deep[2]) * diffuseMix;

  // Warm key & cool bounce tinting
  const keyBoost = 0.82 + 0.36 * ndlKey;
  r *= keyBoost * (1 - 0.08 * ndlFill + 0.04 * WARM_KEY_TINT[0] * ndlKey);
  g *= keyBoost * (1 + 0.02 * ndlFill);
  b *= keyBoost * (1 + 0.1 * COOL_FILL_TINT[2] * ndlFill);

  // Ray Dream studio chrome horizon band for metallic parts
  if (metallic > 0) {
    const envBand = 0.5 + 0.5 * Math.sin(ny * 4.8 + nx * 1.6);
    const skyGlow = Math.pow(clamp01(0.55 - ny * 0.45), 1.8);
    const envColor = mixRgb(
      deep,
      [0.95, 0.98, 1.0],
      envBand * 0.65 + skyGlow * 0.35,
    );
    r =
      r * (1 - metallic * 0.75) +
      envColor[0] * (base[0] * 0.55 + 0.45) * metallic * 0.85;
    g =
      g * (1 - metallic * 0.75) +
      envColor[1] * (base[1] * 0.55 + 0.45) * metallic * 0.85;
    b =
      b * (1 - metallic * 0.75) +
      envColor[2] * (base[2] * 0.55 + 0.45) * metallic * 0.85;
  }

  // Blinn-Phong key + subtle lower-right bounce specular
  const ndhKey = Math.max(
    0,
    nx * KEY_HALF[0] + ny * KEY_HALF[1] + nz * KEY_HALF[2],
  );
  const specKey = Math.pow(ndhKey, shininess) * specStrength;

  const ndhRim = Math.max(
    0,
    nx * RIM_HALF[0] + ny * RIM_HALF[1] + nz * RIM_HALF[2],
  );
  const specRim =
    Math.pow(ndhRim, Math.max(12, shininess * 0.5)) * specStrength * 0.24;

  const specTint =
    metallic > 0
      ? mixRgb([1, 1, 1], base, metallic * 0.35)
      : ([1, 1, 1] as RgbFloat);
  r += (specKey * WARM_KEY_TINT[0] + specRim * COOL_FILL_TINT[0]) * specTint[0];
  g += (specKey * WARM_KEY_TINT[1] + specRim * COOL_FILL_TINT[1]) * specTint[1];
  b += (specKey * WARM_KEY_TINT[2] + specRim * COOL_FILL_TINT[2]) * specTint[2];

  // Fresnel / back-rim glow
  const fresnel = Math.pow(1 - clamp01(nz), material.rimPower ?? 2.6);
  const rimStrength = material.rimStrength ?? 0.38;
  const rimColor = material.rim ?? base;
  const rimAmt = fresnel * (0.35 + 0.65 * ndlRim) * rimStrength;
  r += rimColor[0] * rimAmt;
  g += rimColor[1] * rimAmt;
  b += rimColor[2] * rimAmt;

  if (emissive !== undefined) {
    r += emissive[0];
    g += emissive[1];
    b += emissive[2];
  }

  return [clamp01(r), clamp01(g), clamp01(b), clamp01(opacity)];
}

function buildRotationMatrix(
  rotX = 0,
  rotY = 0,
  rotZ = 0,
): readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
] {
  const cx = Math.cos(rotX);
  const sx = Math.sin(rotX);
  const cy = Math.cos(rotY);
  const sy = Math.sin(rotY);
  const cz = Math.cos(rotZ);
  const sz = Math.sin(rotZ);

  // R = Rz * Ry * Rx
  return [
    cy * cz,
    cz * sx * sy - cx * sz,
    cx * cz * sy + sx * sz,
    cy * sz,
    cx * cz + sx * sy * sz,
    cx * sy * sz - cz * sx,
    -sy,
    cy * sx,
    cx * cy,
  ];
}

function mulMatVec(
  m: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ],
  v: Vec3,
): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function mulMatTVec(
  m: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ],
  v: Vec3,
): Vec3 {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}

/** Render an analytically shaded 3D ellipsoid (with optional rotation & translucency). */
export function drawEllipsoid3D(
  canvas: StudioCanvas,
  opts: Ellipsoid3DOptions,
): void {
  const cz = opts.cz ?? 0;
  const maxR = Math.max(opts.rx, opts.ry, opts.rz);
  const minX = Math.max(0, Math.floor(opts.cx - maxR - 1));
  const maxX = Math.min(canvas.width - 1, Math.ceil(opts.cx + maxR + 1));
  const minY = Math.max(0, Math.floor(opts.cy - maxR - 1));
  const maxY = Math.min(canvas.height - 1, Math.ceil(opts.cy + maxR + 1));
  const rot = buildRotationMatrix(opts.rotX, opts.rotY, opts.rotZ);
  const m0 = rot[0],
    m1 = rot[1],
    m2 = rot[2];
  const m3 = rot[3],
    m4 = rot[4],
    m5 = rot[5];
  const m6 = rot[6],
    m7 = rot[7],
    m8 = rot[8];
  const dScaled0 = m2 / -opts.rx;
  const dScaled1 = m5 / -opts.ry;
  const dScaled2 = m8 / -opts.rz;
  const a = dScaled0 * dScaled0 + dScaled1 * dScaled1 + dScaled2 * dScaled2;
  const invRx = 1 / opts.rx;
  const invRy = 1 / opts.ry;
  const invRz = 1 / opts.rz;
  const maxRSq = (maxR + 0.5) * (maxR + 0.5);
  const translucent = opts.translucent ?? false;
  const mod = opts.surfaceModifier;

  for (let py = minY; py <= maxY; py += 1) {
    const wy = py + 0.5 - opts.cy;
    const wySq = wy * wy;
    for (let px = minX; px <= maxX; px += 1) {
      const wx = px + 0.5 - opts.cx;
      if (wx * wx + wySq > maxRSq) {
        continue;
      }
      const oScaled0 = (m0 * wx + m3 * wy) * invRx;
      const oScaled1 = (m1 * wx + m4 * wy) * invRy;
      const oScaled2 = (m2 * wx + m5 * wy) * invRz;
      const bHalf =
        oScaled0 * dScaled0 + oScaled1 * dScaled1 + oScaled2 * dScaled2;
      const c =
        oScaled0 * oScaled0 + oScaled1 * oScaled1 + oScaled2 * oScaled2 - 1;
      const disc = bHalf * bHalf - a * c;
      if (disc < 0) {
        continue;
      }

      const t = (-bHalf - Math.sqrt(disc)) / a;
      const zWorld = cz - t;
      const lx = oScaled0 + t * dScaled0;
      const ly = oScaled1 + t * dScaled1;
      const lz = oScaled2 + t * dScaled2;
      const nlx = lx * invRx;
      const nly = ly * invRy;
      const nlz = lz * invRz;
      const wnx = m0 * nlx + m1 * nly + m2 * nlz;
      const wny = m3 * nlx + m4 * nly + m5 * nlz;
      const wnz = m6 * nlx + m7 * nly + m8 * nlz;
      const nLen = Math.hypot(wnx, wny, wnz);
      const invN = nLen > 1e-8 ? 1 / nLen : 1;
      const nx = nLen > 1e-8 ? wnx * invN : 0;
      const ny = nLen > 1e-8 ? wny * invN : 0;
      const nz = nLen > 1e-8 ? wnz * invN : 1;

      const patch =
        mod !== undefined
          ? mod({
              x: lx,
              y: ly,
              z: lz,
              nx,
              ny,
              nz,
              u: Math.atan2(lx, lz) / (2 * Math.PI) + 0.5,
              v: Math.asin(clamp01(ly)) / Math.PI + 0.5,
            })
          : null;

      const [r, g, b, alpha] = shadeSurface3D(
        nx,
        ny,
        nz,
        lx,
        ly,
        lz,
        opts.material,
        patch,
      );
      writeDepthPixel(canvas, px, py, zWorld, r, g, b, alpha, translucent);
    }
  }
}

/** Render a tapered 3D capsule / cone-frustum segment between p0 and p1. */
export function drawCapsule3D(
  canvas: StudioCanvas,
  opts: Capsule3DOptions,
): void {
  const { p0, p1, r0, r1, material } = opts;
  const maxR = Math.max(r0, r1) + 1;
  const minX = Math.max(0, Math.floor(Math.min(p0[0], p1[0]) - maxR));
  const maxX = Math.min(
    canvas.width - 1,
    Math.ceil(Math.max(p0[0], p1[0]) + maxR),
  );
  const minY = Math.max(0, Math.floor(Math.min(p0[1], p1[1]) - maxR));
  const maxY = Math.min(
    canvas.height - 1,
    Math.ceil(Math.max(p0[1], p1[1]) + maxR),
  );

  const ax = p1[0] - p0[0];
  const ay = p1[1] - p0[1];
  const az = p1[2] - p0[2];
  const segLenSq = ax * ax + ay * ay + az * az;
  const segLen = Math.sqrt(segLenSq);

  for (let py = minY; py <= maxY; py += 1) {
    const wy = py + 0.5;
    for (let px = minX; px <= maxX; px += 1) {
      const wx = px + 0.5;
      // Fast 2D screen projection bound before Z-marching
      const u2d =
        ax * ax + ay * ay > 1e-4
          ? clamp01(
              ((wx - p0[0]) * ax + (wy - p0[1]) * ay) / (ax * ax + ay * ay),
            )
          : 0;
      const cx2d = p0[0] + ax * u2d;
      const cy2d = p0[1] + ay * u2d;
      const rApprox = Math.max(r0, r1) + 1.5;
      if ((wx - cx2d) ** 2 + (wy - cy2d) ** 2 > rApprox * rApprox) {
        continue;
      }

      // Ray-march front surface along -Z starting near projected segment Z
      const pz2d = p0[2] + az * u2d;
      let z = Math.min(Math.max(p0[2], p1[2]) + maxR, pz2d + rApprox * 2 + 1);
      const minZ = Math.max(
        Math.min(p0[2], p1[2]) - maxR,
        pz2d - rApprox * 2 - 1,
      );
      let hit = false;
      for (let step = 0; step < 26 && z >= minZ; step += 1) {
        const dx = wx - p0[0];
        const dy = wy - p0[1];
        const dz = z - p0[2];
        const h =
          segLenSq > 1e-6
            ? clamp01((dx * ax + dy * ay + dz * az) / segLenSq)
            : 0;
        const pxClosest = p0[0] + ax * h;
        const pyClosest = p0[1] + ay * h;
        const pzClosest = p0[2] + az * h;
        const dist = Math.hypot(wx - pxClosest, wy - pyClosest, z - pzClosest);
        const radiusAtH = r0 + (r1 - r0) * h;
        const sdf = dist - radiusAtH;
        if (sdf < 0.08) {
          hit = true;
          z -= sdf;
          break;
        }
        z -= Math.max(0.25, sdf * 0.9);
      }
      if (!hit) {
        continue;
      }

      const dx = wx - p0[0];
      const dy = wy - p0[1];
      const dz = z - p0[2];
      const h =
        segLenSq > 1e-6 ? clamp01((dx * ax + dy * ay + dz * az) / segLenSq) : 0;
      const qx = wx - (p0[0] + ax * h);
      const qy = wy - (p0[1] + ay * h);
      const qz = z - (p0[2] + az * h);
      const slope = segLen > 1e-4 ? (r0 - r1) / segLen : 0;
      const [ux, uy, uz] =
        segLen > 1e-4 ? [ax / segLen, ay / segLen, az / segLen] : [0, 0, 1];
      const [nx, ny, nz] = normalize3(
        qx + ux * slope * Math.hypot(qx, qy, qz),
        qy + uy * slope * Math.hypot(qx, qy, qz),
        qz + uz * slope * Math.hypot(qx, qy, qz),
      );
      const patch =
        opts.surfaceModifier?.({
          x: qx / Math.max(1, r0),
          y: qy / Math.max(1, r0),
          z: qz / Math.max(1, r0),
          nx,
          ny,
          nz,
          u: h,
          v: Math.atan2(qy, qx) / (2 * Math.PI) + 0.5,
        }) ?? null;

      const [r, g, b, alpha] = shadeSurface3D(
        nx,
        ny,
        nz,
        wx * 0.04,
        wy * 0.04,
        z * 0.04,
        material,
        patch,
      );
      writeDepthPixel(canvas, px, py, z, r, g, b, alpha, false);
    }
  }
}

/** Render a flat-capped 3D cylinder with UV mapping for bands and decals. */
export function drawCylinder3D(
  canvas: StudioCanvas,
  opts: Cylinder3DOptions,
): void {
  const { p0, p1, radius, material, capMaterial } = opts;
  const pad = radius + 2;
  const minX = Math.max(0, Math.floor(Math.min(p0[0], p1[0]) - pad));
  const maxX = Math.min(
    canvas.width - 1,
    Math.ceil(Math.max(p0[0], p1[0]) + pad),
  );
  const minY = Math.max(0, Math.floor(Math.min(p0[1], p1[1]) - pad));
  const maxY = Math.min(
    canvas.height - 1,
    Math.ceil(Math.max(p0[1], p1[1]) + pad),
  );

  const ax = p1[0] - p0[0];
  const ay = p1[1] - p0[1];
  const az = p1[2] - p0[2];
  const len = Math.hypot(ax, ay, az);
  const [ux, uy, uz] = len > 1e-6 ? [ax / len, ay / len, az / len] : [1, 0, 0];
  const halfLen = len * 0.5;
  const midX = (p0[0] + p1[0]) * 0.5;
  const midY = (p0[1] + p1[1]) * 0.5;
  const midZ = (p0[2] + p1[2]) * 0.5;

  // Orthonormal basis perpendicular to axis u
  const ref: Vec3 = Math.abs(uz) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  const [vx, vy, vz] = normalize3(
    uy * ref[2] - uz * ref[1],
    uz * ref[0] - ux * ref[2],
    ux * ref[1] - uy * ref[0],
  );
  const [wxAxis, wyAxis, wzAxis] = normalize3(
    uy * vz - uz * vy,
    uz * vx - ux * vz,
    ux * vy - uy * vx,
  );

  const seg2dSq = ax * ax + ay * ay;
  const rBoundSq = (radius + 2) * (radius + 2);

  for (let py = minY; py <= maxY; py += 1) {
    const pyf = py + 0.5;
    for (let px = minX; px <= maxX; px += 1) {
      const pxf = px + 0.5;
      const u2d =
        seg2dSq > 1e-4
          ? clamp01(((pxf - p0[0]) * ax + (pyf - p0[1]) * ay) / seg2dSq)
          : 0;
      const dx2d = pxf - (p0[0] + ax * u2d);
      const dy2d = pyf - (p0[1] + ay * u2d);
      if (dx2d * dx2d + dy2d * dy2d > rBoundSq) {
        continue;
      }
      const pz2d = p0[2] + az * u2d;
      let z = Math.min(midZ + halfLen + radius + 2, pz2d + radius * 2 + 2);
      const minZ = Math.max(midZ - halfLen - radius - 2, pz2d - radius * 2 - 2);
      let hit = false;

      for (let step = 0; step < 30 && z >= minZ; step += 1) {
        const dx = pxf - midX;
        const dy = pyf - midY;
        const dz = z - midZ;
        const alongStep = dx * ux + dy * uy + dz * uz;
        const rx = dx - alongStep * ux;
        const ry = dy - alongStep * uy;
        const rz = dz - alongStep * uz;
        const radStep = Math.hypot(rx, ry, rz);
        const dRad = radStep - radius;
        const dCap = Math.abs(alongStep) - halfLen;
        const sdf =
          Math.min(Math.max(dRad, dCap), 0) +
          Math.hypot(Math.max(dRad, 0), Math.max(dCap, 0));
        if (sdf < 0.08) {
          hit = true;
          z -= sdf;
          break;
        }
        z -= Math.max(0.25, sdf * 0.9);
      }
      if (!hit) {
        continue;
      }

      const dx = pxf - midX;
      const dy = pyf - midY;
      const dz = z - midZ;
      const along = dx * ux + dy * uy + dz * uz;
      const rx = dx - along * ux;
      const ry = dy - along * uy;
      const rz = dz - along * uz;
      const radDist = Math.hypot(rx, ry, rz);
      const isCap = Math.abs(along) > halfLen - 1.2 && radDist < radius - 0.6;
      const activeMat = isCap ? capMaterial : material;

      const [nx, ny, nz] = isCap
        ? along >= 0
          ? [ux, uy, uz]
          : [-ux, -uy, -uz]
        : normalize3(rx, ry, rz);

      const uCoord = along / len + 0.5;
      const projV = rx * vx + ry * vy + rz * vz;
      const projW = rx * wxAxis + ry * wyAxis + rz * wzAxis;
      const vCoord = Math.atan2(projW, projV) / (2 * Math.PI) + 0.5;

      const patch =
        !isCap && opts.surfaceModifier !== undefined
          ? opts.surfaceModifier({
              x: rx / radius,
              y: ry / radius,
              z: rz / radius,
              nx,
              ny,
              nz,
              u: uCoord,
              v: vCoord,
            })
          : null;

      const [r, g, b, alpha] = shadeSurface3D(
        nx,
        ny,
        nz,
        uCoord * 2,
        vCoord * 2,
        nz,
        activeMat,
        patch,
      );
      writeDepthPixel(canvas, px, py, z, r, g, b, alpha, false);
    }
  }
}

interface GemPlane {
  readonly n: Vec3;
  readonly d: number;
  readonly kind: "table" | "crown" | "girdle" | "pavilion";
  readonly facetIndex: number;
}

function buildGemPlanes(): readonly GemPlane[] {
  const planes: GemPlane[] = [
    { n: [0, -1, 0], d: 0.54, kind: "table", facetIndex: 0 },
  ];
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Crown bezel from table (r=0.58 at y=-0.54) to girdle (r=1.0 at y=-0.06)
    const crownN = normalize3(ca, -0.875, sa);
    const crownD =
      crownN[0] * ca * 1.0 + crownN[1] * -0.06 + crownN[2] * sa * 1.0;
    planes.push({ n: crownN, d: crownD, kind: "crown", facetIndex: i + 1 });

    // Crisp girdle band (r=1.0)
    planes.push({
      n: [ca, 0, sa],
      d: 1.0,
      kind: "girdle",
      facetIndex: i + 9,
    });

    // Bottom pavilion from girdle (r=1.0 at y=0.06) to culet point (r=0 at y=1.0)
    const pavN = normalize3(ca, 1.06, sa);
    const pavD = pavN[1] * 1.0;
    planes.push({ n: pavN, d: pavD, kind: "pavilion", facetIndex: i + 17 });
  }
  return planes;
}

const GEM_PLANES = buildGemPlanes();

/** Render a true faceted horizontal brilliant-cut 3D gem via convex half-space clipping. */
export function drawBrilliantGem3D(
  canvas: StudioCanvas,
  opts: BrilliantGem3DOptions,
): void {
  const cz = opts.cz ?? 0;
  const maxR = Math.max(opts.rx, opts.ry, opts.rz) + 2;
  const minX = Math.max(0, Math.floor(opts.cx - maxR));
  const maxX = Math.min(canvas.width - 1, Math.ceil(opts.cx + maxR));
  const minY = Math.max(0, Math.floor(opts.cy - maxR));
  const maxY = Math.min(canvas.height - 1, Math.ceil(opts.cy + maxR));

  const rot = buildRotationMatrix(opts.rotX ?? 0.34, opts.rotY, opts.rotZ);
  const dRaw = mulMatTVec(rot, [0, 0, -1]);
  const dLocal: Vec3 = [
    dRaw[0] / opts.rx,
    dRaw[1] / opts.ry,
    dRaw[2] / opts.rz,
  ];
  const flashSeed = opts.facetFlashSeed ?? 0;

  for (let py = minY; py <= maxY; py += 1) {
    const wy = py + 0.5 - opts.cy;
    for (let px = minX; px <= maxX; px += 1) {
      const wx = px + 0.5 - opts.cx;
      const oRaw = mulMatTVec(rot, [wx, wy, 0]);
      const oLocal: Vec3 = [
        oRaw[0] / opts.rx,
        oRaw[1] / opts.ry,
        oRaw[2] / opts.rz,
      ];

      let tMin = Number.NEGATIVE_INFINITY;
      let tMax = Number.POSITIVE_INFINITY;
      let hitPlane: GemPlane | null = null;
      let missed = false;

      for (const plane of GEM_PLANES) {
        const denom =
          plane.n[0] * dLocal[0] +
          plane.n[1] * dLocal[1] +
          plane.n[2] * dLocal[2];
        const num =
          plane.d -
          (plane.n[0] * oLocal[0] +
            plane.n[1] * oLocal[1] +
            plane.n[2] * oLocal[2]);

        if (Math.abs(denom) < 1e-6) {
          if (num < 0) {
            missed = true;
            break;
          }
          continue;
        }
        const t = num / denom;
        if (denom > 0) {
          if (t < tMax) {
            tMax = t;
          }
        } else if (t > tMin) {
          tMin = t;
          hitPlane = plane;
        }
        if (tMin > tMax) {
          missed = true;
          break;
        }
      }

      if (missed || hitPlane === null) {
        continue;
      }

      const zWorld = cz - tMin;
      const nScaled: Vec3 = [
        hitPlane.n[0] / opts.rx,
        hitPlane.n[1] / opts.ry,
        hitPlane.n[2] / opts.rz,
      ];
      const [nx, ny, nz] = normalize3(...mulMatVec(rot, nScaled));

      // Crisp internal jewel refraction & facet sparkle
      const facetHash = hash3(hitPlane.facetIndex, flashSeed, 7);
      const isCrown = hitPlane.kind === "crown" || hitPlane.kind === "table";
      const flash = facetHash > 0.72 ? (facetHash - 0.72) * 2.2 : 0;
      const facetMat: Material3D = {
        ...opts.material,
        base: isCrown
          ? mixRgb(opts.material.base, [0.85, 1.0, 0.92], 0.22 + flash * 0.4)
          : mixRgb(
              opts.material.deep,
              opts.material.base,
              0.45 + facetHash * 0.4,
            ),
        ...(flash > 0
          ? { emissive: [flash * 0.42, flash * 0.58, flash * 0.48] as RgbFloat }
          : opts.material.emissive !== undefined
            ? { emissive: opts.material.emissive }
            : {}),
      };

      const lx = oLocal[0] + tMin * dLocal[0];
      const ly = oLocal[1] + tMin * dLocal[1];
      const lz = oLocal[2] + tMin * dLocal[2];
      const [r, g, b, alpha] = shadeSurface3D(nx, ny, nz, lx, ly, lz, facetMat);
      writeDepthPixel(canvas, px, py, zWorld, r, g, b, alpha, false);
    }
  }
}

/** Render a smooth 3D beveled torus by ray-marching inside its tight bounding box. */
export function drawTorus3D(canvas: StudioCanvas, opts: Torus3DOptions): void {
  const cz = opts.cz ?? 0;
  const maxR = opts.majorRadius + opts.minorRadius + 2;
  const minX = Math.max(0, Math.floor(opts.cx - maxR));
  const maxX = Math.min(canvas.width - 1, Math.ceil(opts.cx + maxR));
  const minY = Math.max(0, Math.floor(opts.cy - maxR));
  const maxY = Math.min(canvas.height - 1, Math.ceil(opts.cy + maxR));
  const rot = buildRotationMatrix(opts.rotX, opts.rotY, opts.rotZ);
  const translucent = opts.translucent ?? false;
  const m0 = rot[0],
    m1 = rot[1],
    m2 = rot[2];
  const m3 = rot[3],
    m4 = rot[4],
    m5 = rot[5];
  const m6 = rot[6],
    m7 = rot[7],
    m8 = rot[8];
  const maxRSq = maxR * maxR;
  const majorR = opts.majorRadius;
  const minorR = opts.minorRadius;

  const evalSdf = (wx: number, wy: number, wz: number): number => {
    const px = m0 * wx + m3 * wy + m6 * wz;
    const py = m1 * wx + m4 * wy + m7 * wz;
    const pz = m2 * wx + m5 * wy + m8 * wz;
    const qx = Math.hypot(px, py) - majorR;
    return Math.hypot(qx, pz) - minorR;
  };

  for (let py = minY; py <= maxY; py += 1) {
    const wy = py + 0.5 - opts.cy;
    const wySq = wy * wy;
    for (let px = minX; px <= maxX; px += 1) {
      const wx = px + 0.5 - opts.cx;
      if (wx * wx + wySq > maxRSq) {
        continue;
      }
      let wz = Math.min(
        maxR,
        minorR +
          2 +
          Math.abs(wx) * Math.abs(m6) +
          Math.abs(wy) * Math.abs(m7) +
          Math.abs(m8) * minorR,
      );
      const minWz = -wz;
      let hit = false;
      for (let step = 0; step < 24 && wz >= minWz; step += 1) {
        const d = evalSdf(wx, wy, wz);
        if (d < 0.08) {
          wz -= d;
          hit = true;
          break;
        }
        wz -= Math.max(0.25, d * 0.9);
      }
      if (!hit) {
        continue;
      }

      const eps = 0.08;
      const [nx, ny, nz] = normalize3(
        evalSdf(wx + eps, wy, wz) - evalSdf(wx - eps, wy, wz),
        evalSdf(wx, wy + eps, wz) - evalSdf(wx, wy - eps, wz),
        evalSdf(wx, wy, wz + eps) - evalSdf(wx, wy, wz - eps),
      );

      const [r, g, b, alpha] = shadeSurface3D(
        nx,
        ny,
        nz,
        wx * 0.04,
        wy * 0.04,
        wz * 0.04,
        opts.material,
      );
      writeDepthPixel(canvas, px, py, cz + wz, r, g, b, alpha, translucent);
    }
  }
}

/** Render a smooth 3D chamfered reef/stone block with organic noise bump. */
export function drawBeveledBlock3D(
  canvas: StudioCanvas,
  opts: BeveledBlock3DOptions,
): void {
  const cz = opts.cz ?? 0;
  const depthThickness = opts.depthThickness ?? opts.bevel;
  const halfW = opts.width * 0.5;
  const halfH = opts.height * 0.5;
  const cx = opts.x + halfW;
  const cy = opts.y + halfH;
  const innerW = Math.max(1, halfW - opts.bevel);
  const innerH = Math.max(1, halfH - opts.bevel);

  const minX = Math.max(0, Math.floor(opts.x));
  const maxX = Math.min(canvas.width - 1, Math.ceil(opts.x + opts.width) - 1);
  const minY = Math.max(0, Math.floor(opts.y));
  const maxY = Math.min(canvas.height - 1, Math.ceil(opts.y + opts.height) - 1);

  for (let py = minY; py <= maxY; py += 1) {
    const pyf = py + 0.5 - cy;
    const ay = Math.abs(pyf) - innerH;
    for (let px = minX; px <= maxX; px += 1) {
      const pxf = px + 0.5 - cx;
      const ax = Math.abs(pxf) - innerW;
      const ox = Math.max(ax, 0);
      const oy = Math.max(ay, 0);
      const distOut = Math.hypot(ox, oy);
      if (distOut > opts.bevel) {
        continue;
      }

      let nx = 0;
      let ny = 0;
      let nz = 1;
      let zLocal = depthThickness;
      if (distOut > 0.001) {
        const t = distOut / opts.bevel;
        nz = Math.sqrt(Math.max(0.04, 1 - t * t));
        nx = (Math.sign(pxf) * (ox / distOut) * t) / 1;
        ny = (Math.sign(pyf) * (oy / distOut) * t) / 1;
        [nx, ny, nz] = normalize3(nx, ny, nz);
        zLocal = depthThickness * nz;
      }

      const [r, g, b, alpha] = shadeSurface3D(
        nx,
        ny,
        nz,
        pxf * 0.045,
        pyf * 0.045,
        zLocal * 0.045,
        opts.material,
      );
      writeDepthPixel(canvas, px, py, cz + zLocal, r, g, b, alpha, false);
    }
  }
}

/** Composite a soft radial 3D glow orb (sparks, explosions, energy cores). */
export function drawGlowOrb3D(
  canvas: StudioCanvas,
  cx: number,
  cy: number,
  radius: number,
  core: RgbFloat,
  mid: RgbFloat,
  outer: RgbFloat,
  alpha = 1,
): void {
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(canvas.width - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(canvas.height - 1, Math.ceil(cy + radius));

  for (let py = minY; py <= maxY; py += 1) {
    const dy = (py + 0.5 - cy) / radius;
    for (let px = minX; px <= maxX; px += 1) {
      const dx = (px + 0.5 - cx) / radius;
      const dist = Math.hypot(dx, dy);
      if (dist >= 1) {
        continue;
      }
      const color =
        dist < 0.38
          ? mixRgb(core, mid, dist / 0.38)
          : mixRgb(mid, outer, (dist - 0.38) / 0.62);
      const falloff = Math.pow(1 - dist, 1.35) * alpha;
      compositeTranslucentPixel(
        canvas,
        px,
        py,
        color[0],
        color[1],
        color[2],
        falloff,
      );
    }
  }
}

/**
 * Downsample a supersampled StudioCanvas into a crisp PixelBuffer using a
 * premultiplied-alpha box filter and optional 1996 256-color Bayer dithering.
 */
export function downsampleStudioCanvas(
  studio: StudioCanvas,
  targetWidth: number,
  targetHeight: number,
  ditherStrength = 4 / 255,
): PixelBuffer {
  const out = createPixelBuffer(targetWidth, targetHeight);
  const scaleX = Math.max(1, Math.round(studio.width / targetWidth));
  const scaleY = Math.max(1, Math.round(studio.height / targetHeight));
  const invSamples = 1 / (scaleX * scaleY);

  for (let ty = 0; ty < targetHeight; ty += 1) {
    const bayerRow = BAYER_4X4[ty % 4];
    const syStart = ty * scaleY;
    for (let tx = 0; tx < targetWidth; tx += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      const sxStart = tx * scaleX;
      for (let sy = 0; sy < scaleY; sy += 1) {
        const rowOffset = (syStart + sy) * studio.width;
        for (let sx = 0; sx < scaleX; sx += 1) {
          const idx = (rowOffset + sxStart + sx) * 4;
          sumR += studio.rgba[idx] ?? 0;
          sumG += studio.rgba[idx + 1] ?? 0;
          sumB += studio.rgba[idx + 2] ?? 0;
          sumA += studio.rgba[idx + 3] ?? 0;
        }
      }

      const avgA = clamp01(sumA * invSamples);
      if (avgA <= 1 / 510) {
        continue;
      }

      // Un-premultiply cleanly to prevent dark fringe halos on edges
      let r = clamp01((sumR * invSamples) / avgA);
      let g = clamp01((sumG * invSamples) / avgA);
      let b = clamp01((sumB * invSamples) / avgA);

      if (ditherStrength > 0 && avgA > 0.15) {
        const threshold = ((bayerRow?.[tx % 4] ?? 0) + 0.5) / 16 - 0.5;
        const delta = threshold * ditherStrength;
        r = clamp01(r + delta);
        g = clamp01(g + delta);
        b = clamp01(b + delta);
      }

      const outIdx = (ty * targetWidth + tx) * 4;
      out.data[outIdx] = Math.round(r * 255);
      out.data[outIdx + 1] = Math.round(g * 255);
      out.data[outIdx + 2] = Math.round(b * 255);
      out.data[outIdx + 3] = Math.round(avgA * 255);
    }
  }

  return out;
}
