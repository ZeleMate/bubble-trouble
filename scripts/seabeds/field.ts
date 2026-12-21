/**
 * Maths on square fields that wrap around at both edges, so every result tiles
 * without a seam. Positions are in tile pixels (0 to 256); fields hold
 * `SUPERSAMPLE` samples per pixel.
 */
export const TILE = 256;
export const SUPERSAMPLE = 2;
export const SIZE = TILE * SUPERSAMPLE;

export type Field = Float32Array;

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function smoothstep(from: number, to: number, x: number): number {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
}

function wrap(value: number, period: number): number {
  return ((value % period) + period) % period;
}

/** Shortest signed distance between two positions on the wrapped tile. */
export function wrapDelta(delta: number): number {
  return wrap(delta + TILE / 2, TILE) - TILE / 2;
}

/** Small seeded generator, so each bake gives the same picture. */
export function createRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createField(sample: (x: number, y: number) => number): Field {
  const field = new Float32Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row += 1) {
    for (let column = 0; column < SIZE; column += 1) {
      field[row * SIZE + column] = sample(
        (column + 0.5) / SUPERSAMPLE,
        (row + 0.5) / SUPERSAMPLE,
      );
    }
  }
  return field;
}

type Noise = (x: number, y: number) => number;

/** Gradient noise from about -1 to 1 with `cells` whole cells across the tile. */
export function createNoise(cells: number, seed: number): Noise {
  const random = createRandom(seed * 7919 + cells);
  const gradients = Array.from({ length: cells * cells }, () => {
    const angle = random() * Math.PI * 2;
    return [Math.cos(angle), Math.sin(angle)] as const;
  });
  const corner = (cx: number, cy: number, dx: number, dy: number): number => {
    const [gx, gy] = gradients[wrap(cy, cells) * cells + wrap(cx, cells)] ?? [
      0, 0,
    ];
    return gx * dx + gy * dy;
  };
  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const gx = (x / TILE) * cells;
    const gy = (y / TILE) * cells;
    const cx = Math.floor(gx);
    const cy = Math.floor(gy);
    const fx = gx - cx;
    const fy = gy - cy;
    const u = fade(fx);
    const top =
      corner(cx, cy, fx, fy) * (1 - u) + corner(cx + 1, cy, fx - 1, fy) * u;
    const bottom =
      corner(cx, cy + 1, fx, fy - 1) * (1 - u) +
      corner(cx + 1, cy + 1, fx - 1, fy - 1) * u;
    return (top + (bottom - top) * fade(fy)) * 1.5;
  };
}

/** Several octaves of noise. `ridged` folds each one into sharp crests. */
export function createFractal(
  cells: number,
  octaves: number,
  seed: number,
  { gain = 0.5, ridged = false } = {},
): Noise {
  const layers = Array.from({ length: octaves }, (_, octave) => ({
    noise: createNoise(cells * 2 ** octave, seed + octave * 31),
    weight: gain ** octave,
  }));
  const total = layers.reduce((sum, { weight }) => sum + weight, 0);
  return (x, y) =>
    layers.reduce((sum, { noise, weight }) => {
      const value = noise(x, y);
      return sum + weight * (ridged ? 1 - 2 * Math.abs(value) : value);
    }, 0) / total;
}

export interface CellSample {
  /** Distance to the nearest cell centre, in cells. */
  readonly near: number;
  /** Distance to the border with the next cell: 0 on the border. */
  readonly border: number;
  /** Random value from 0 to 1 that belongs to the nearest cell. */
  readonly id: number;
  /** Offset from the nearest cell centre, in cells. */
  readonly dx: number;
  readonly dy: number;
}

/** Irregular cells, `cells` across the tile. */
export function createCells(
  cells: number,
  seed: number,
): (x: number, y: number) => CellSample {
  const random = createRandom(seed * 104729 + cells);
  const centres = Array.from({ length: cells * cells }, () => ({
    dx: 0.12 + random() * 0.76,
    dy: 0.12 + random() * 0.76,
    id: random(),
  }));
  return (x, y) => {
    const gx = (x / TILE) * cells;
    const gy = (y / TILE) * cells;
    const cx = Math.floor(gx);
    const cy = Math.floor(gy);
    let near = Infinity;
    let second = Infinity;
    let id = 0;
    let dx = 0;
    let dy = 0;
    for (let oy = -2; oy <= 2; oy += 1) {
      for (let ox = -2; ox <= 2; ox += 1) {
        const centre =
          centres[wrap(cy + oy, cells) * cells + wrap(cx + ox, cells)];
        if (centre === undefined) continue;
        const ex = gx - cx - ox - centre.dx;
        const ey = gy - cy - oy - centre.dy;
        const distance = Math.hypot(ex, ey);
        if (distance < near) {
          second = near;
          near = distance;
          id = centre.id;
          dx = ex;
          dy = ey;
        } else if (distance < second) {
          second = distance;
        }
      }
    }
    return { near, border: second - near, id, dx, dy };
  };
}

/** Soft blur with a radius in tile pixels: three wrapped box blurs. */
export function blur(source: Field, radius: number): Field {
  const reach = Math.max(1, Math.round(radius * SUPERSAMPLE));
  let field = source;
  for (let pass = 0; pass < 3; pass += 1) {
    field = boxBlur(boxBlur(field, reach, 1, SIZE), reach, SIZE, 1);
  }
  return field;
}

function boxBlur(
  source: Field,
  reach: number,
  step: number,
  lineStep: number,
): Field {
  const out = new Float32Array(source.length);
  const width = reach * 2 + 1;
  for (let line = 0; line < SIZE; line += 1) {
    const start = line * lineStep;
    const at = (i: number): number => source[start + wrap(i, SIZE) * step] ?? 0;
    let sum = 0;
    for (let i = -reach; i <= reach; i += 1) sum += at(i);
    for (let i = 0; i < SIZE; i += 1) {
      out[start + i * step] = sum / width;
      sum += at(i + reach + 1) - at(i - reach);
    }
  }
  return out;
}

/** Value at which `share` (0 to 1) of the samples are lower. */
export function quantile(values: ArrayLike<number>, share: number): number {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.round((sorted.length - 1) * share)] ?? 0;
}
