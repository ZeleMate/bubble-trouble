import { createImage, type RgbaImage } from "../sprites/pixels.js";
import {
  SIZE,
  SUPERSAMPLE,
  TILE,
  blur,
  clamp01,
  createRandom,
  quantile,
  smoothstep,
  wrapDelta,
  type Field,
} from "./field.js";

export type Rgb = readonly [number, number, number];

/** Colours of one material from shadow to highlight, sorted by brightness. */
export type Ramp = readonly Rgb[];

/** A height field with a material per sample. Heights are in tile pixels. */
export interface Relief {
  readonly height: Field;
  /** Index into `SeabedScene.ramps`. */
  readonly material: Uint8Array;
  /** Brightness factor of the surface itself, before light. */
  readonly tint: Field;
}

export interface SeabedScene {
  readonly relief: Relief;
  readonly ramps: readonly Ramp[];
  /** Extra light on lit surfaces, from 0 to about 1. */
  readonly caustics: Field;
  /** Light the surface gives off, from 0 to 1, in `glowColor`. */
  readonly glow?: Field;
  readonly glowColor?: Rgb;
  /** Luminance of the darkest 10%, the middle and the brightest 10%. */
  readonly tones: readonly [number, number, number];
  /** Luminance of the 80% point, if the brightest parts should stay small. */
  readonly shoulder?: number;
  /** Strength of the fine surface grain. */
  readonly grain: number;
}

const LIGHT = normalize([-0.55, -0.62, 0.62]);
const HALF = normalize([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);
const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Levels per channel before the palette is cut to `MAX_COLORS`. */
const COLOR_STEPS = 28;
const MAX_COLORS = 256;

function normalize([x, y, z]: Rgb): Rgb {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function hex(color: string): Rgb {
  const value = Number.parseInt(color.slice(1), 16);
  return [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  ];
}

/**
 * Stamp an object onto the relief around (cx, cy), wrapping at the edges.
 * `shape` returns the object's height at an offset, or null outside it; the
 * object shows only where it is higher than what is there.
 */
export function stamp(
  relief: Relief,
  cx: number,
  cy: number,
  reach: number,
  material: number,
  shape: (
    dx: number,
    dy: number,
  ) => { readonly height: number; readonly tint?: number } | null,
): void {
  const from = (centre: number): number =>
    Math.floor((centre - reach) * SUPERSAMPLE);
  const span = Math.ceil(reach * 2 * SUPERSAMPLE) + 1;
  for (let j = from(cy); j <= from(cy) + span; j += 1) {
    for (let i = from(cx); i <= from(cx) + span; i += 1) {
      const result = shape(
        (i + 0.5) / SUPERSAMPLE - cx,
        (j + 0.5) / SUPERSAMPLE - cy,
      );
      const at = (j & (SIZE - 1)) * SIZE + (i & (SIZE - 1));
      if (result !== null && result.height > (relief.height[at] ?? 0)) {
        relief.height[at] = result.height;
        relief.material[at] = material;
        relief.tint[at] = result.tint ?? 1;
      }
    }
  }
}

/** Height of the relief at a tile position. */
export function heightAt(relief: Relief, x: number, y: number): number {
  const i = Math.floor(x * SUPERSAMPLE) & (SIZE - 1);
  const j = Math.floor(y * SUPERSAMPLE) & (SIZE - 1);
  return relief.height[j * SIZE + i] ?? 0;
}

/** Scatter points that keep a distance from each other across the edges. */
export function scatter(
  count: number,
  spacing: number,
  seed: number,
): { readonly x: number; readonly y: number }[] {
  const random = createRandom(seed);
  const points: { x: number; y: number }[] = [];
  for (let tries = 0; tries < count * 400 && points.length < count; tries++) {
    const x = random() * TILE;
    const y = random() * TILE;
    if (
      points.every(
        (p) => Math.hypot(wrapDelta(p.x - x), wrapDelta(p.y - y)) >= spacing,
      )
    ) {
      points.push({ x, y });
    }
  }
  return points;
}

/** How much of the key light reaches each sample, with soft shadow edges. */
function castShadows(height: Field): Field {
  const out = new Float32Array(height.length);
  const flat = Math.hypot(LIGHT[0], LIGHT[1]);
  const dx = LIGHT[0] / flat;
  const dy = LIGHT[1] / flat;
  const slope = LIGHT[2] / flat;
  const steps = 26 * SUPERSAMPLE;
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const own = height[y * SIZE + x] ?? 0;
      let blocked = 0;
      for (let step = 2; step <= steps; step += 2) {
        const sx = Math.round(x + dx * step) & (SIZE - 1);
        const sy = Math.round(y + dy * step) & (SIZE - 1);
        const distance = step / SUPERSAMPLE;
        const above = (height[sy * SIZE + sx] ?? 0) - own - distance * slope;
        blocked = Math.max(blocked, above / (0.8 + distance * 0.22));
      }
      out[y * SIZE + x] = 1 - clamp01(blocked);
    }
  }
  return out;
}

/** Brightness of every sample before the colours and final tones. */
function light({ relief, caustics }: SeabedScene): Field {
  const { height, tint } = relief;
  const shadow = castShadows(height);
  const near = blur(height, 2.5);
  const far = blur(height, 9);
  const out = new Float32Array(height.length);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const i = y * SIZE + x;
      const h = height[i] ?? 0;
      const sample = (ox: number, oy: number): number =>
        height[((y + oy) & (SIZE - 1)) * SIZE + ((x + ox) & (SIZE - 1))] ?? 0;
      const [nx, ny, nz] = normalize([
        ((sample(-1, 0) - sample(1, 0)) * SUPERSAMPLE) / 2,
        ((sample(0, -1) - sample(0, 1)) * SUPERSAMPLE) / 2,
        1,
      ]);
      const facing = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
      const key = Math.max(0, facing) * (shadow[i] ?? 1);
      const shine =
        Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]) ** 28 *
        (shadow[i] ?? 1);
      const hidden =
        Math.max(0, (near[i] ?? 0) - h) * 0.16 +
        Math.max(0, (far[i] ?? 0) - h) * 0.055;
      const open = 1 / (1 + hidden * 1.6);
      const fill = 0.2 + 0.12 * (0.5 - 0.5 * ny);
      out[i] =
        (fill + 0.78 * key) * open * (tint[i] ?? 1) +
        (0.1 * shine + 1.2 * (caustics[i] ?? 0) * (0.25 + 0.75 * key)) * open;
    }
  }
  return out;
}

/** Smooth rising curve through the given points (monotone cubic). */
export function toneCurve(
  points: readonly (readonly [number, number])[],
): (x: number) => number {
  const slopes = points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i] ?? [0, 0];
    return (y - py) / Math.max(1e-6, x - px);
  });
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1];
    const after = slopes[i];
    if (before === undefined || after === undefined) {
      return before ?? after ?? 0;
    }
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return (x) => {
    const last = points.length - 1;
    let i = 0;
    while (i < last - 1 && x > (points[i + 1]?.[0] ?? 0)) i += 1;
    const [x0, y0] = points[i] ?? [0, 0];
    const [x1, y1] = points[i + 1] ?? [1, 1];
    const width = Math.max(1e-6, x1 - x0);
    const t = clamp01((x - x0) / width);
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * y0 +
      (t3 - 2 * t2 + t) * width * (tangents[i] ?? 0) +
      (3 * t2 - 2 * t3) * y1 +
      (t3 - t2) * width * (tangents[i + 1] ?? 0)
    );
  };
}

/** Colour of a ramp at an exact luminance. */
export function rampColor(ramp: Ramp, target: number): Rgb {
  let lower: Rgb = [0, 0, 0];
  let low = 0;
  for (const upper of ramp) {
    const high = luminance(...upper);
    if (target <= high) {
      const t = (target - low) / Math.max(1e-6, high - low);
      return [
        lower[0] + (upper[0] - lower[0]) * t,
        lower[1] + (upper[1] - lower[1]) * t,
        lower[2] + (upper[2] - lower[2]) * t,
      ];
    }
    lower = upper;
    low = high;
  }
  return lower;
}

/** Light a scene, shrink it to one tile and reduce its colours. */
export function renderSeabed(scene: SeabedScene): RgbaImage {
  const { relief, ramps, glow, glowColor = [0, 0, 0] } = scene;
  // A touch of blur keeps the floor softer than the sprites on it.
  const lit = blur(light(scene), 0.5);
  const [dark, middle, bright] = scene.tones;
  const random = createRandom(97);
  const top = quantile(lit, 0.998);
  const curve = toneCurve([
    [0, 0],
    [quantile(lit, 0.02), dark * 0.45],
    [quantile(lit, 0.1), dark],
    [quantile(lit, 0.5), middle],
    ...(scene.shoulder === undefined
      ? []
      : [[quantile(lit, 0.8), scene.shoulder] as const]),
    [quantile(lit, 0.9), bright],
    [top, bright + (bright - middle) * 0.75],
  ]);
  const image = createImage(TILE, TILE);
  const samples = SUPERSAMPLE * SUPERSAMPLE;
  for (let y = 0; y < TILE; y += 1) {
    for (let x = 0; x < TILE; x += 1) {
      const sum = [0, 0, 0];
      const grain = 1 + (random() - 0.5) * scene.grain;
      for (let s = 0; s < samples; s += 1) {
        const i =
          (y * SUPERSAMPLE + Math.floor(s / SUPERSAMPLE)) * SIZE +
          x * SUPERSAMPLE +
          (s % SUPERSAMPLE);
        const ramp = ramps[relief.material[i] ?? 0] ?? [];
        const color = rampColor(
          ramp,
          curve(Math.min(top, (lit[i] ?? 0) * grain)),
        );
        const shine = glow?.[i] ?? 0;
        for (let c = 0; c < 3; c += 1) {
          const base = color[c] ?? 0;
          sum[c] = (sum[c] ?? 0) + base + ((glowColor[c] ?? 0) - base) * shine;
        }
      }
      const dither = (BAYER_4X4[(y % 4) * 4 + (x % 4)] ?? 0) / 16 - 0.47;
      const to = (y * TILE + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const value = (sum[c] ?? 0) / samples;
        image.data[to + c] = Math.round(
          clamp01(Math.round(value * COLOR_STEPS + dither) / COLOR_STEPS) * 255,
        );
      }
      image.data[to + 3] = 255;
    }
  }
  limitColors(image, MAX_COLORS);
  return image;
}

/** Keep the most common colours and move every other pixel to the closest. */
export function limitColors(image: RgbaImage, limit: number): void {
  const { data } = image;
  const keyAt = (i: number): number =>
    ((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0);
  const counts = new Map<number, number>();
  for (let i = 0; i < data.length; i += 4) {
    counts.set(keyAt(i), (counts.get(keyAt(i)) ?? 0) + 1);
  }
  const colors = [...counts]
    .sort(([a, countA], [b, countB]) => countB - countA || a - b)
    .map(([key]) => key);
  const kept = colors.slice(0, limit);
  const channels = (key: number): Rgb => [
    key >> 16,
    (key >> 8) & 255,
    key & 255,
  ];
  const closest = new Map<number, Rgb>();
  for (const color of colors.slice(limit)) {
    const [r, g, b] = channels(color);
    let best = Infinity;
    for (const candidate of kept) {
      const [kr, kg, kb] = channels(candidate);
      const distance = (r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2;
      if (distance < best) {
        best = distance;
        closest.set(color, [kr, kg, kb]);
      }
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    const replacement = closest.get(keyAt(i));
    if (replacement !== undefined) data.set(replacement, i);
  }
}

/**
 * Sunlight focused by the waves: thin, broken lines that brighten and fade.
 * `lines` is the distance to the nearest line, `patches` runs from -1 to 1.
 */
export function causticLight(
  lines: number,
  patches: number,
  width: number,
): number {
  const line = Math.exp(-((lines / width) ** 2));
  const halo = Math.exp(-((lines / (width * 4)) ** 2)) * 0.22;
  return (line + halo) * smoothstep(-0.35, 0.35, patches);
}
