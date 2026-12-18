/** RGBA pixels, 8 bits per channel, top row first. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Pixels covered less than this become fully transparent. */
const MIN_COVERAGE = 0.45;
/** Pixels covered less than this, but kept, form the dark rim. */
const RIM_COVERAGE = 0.98;
const RIM_SHADE = 0.62;
const COLOR_STEPS = 23;
const DITHER_AMOUNT = 0.045;

export function createImage(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

/**
 * Shrink one oversized render to a 1996-style sprite: hard edges, a thin dark
 * rim so it stays crisp on busy floors, and light ordered dithering.
 * Input colours must be premultiplied by alpha, as WebGL leaves them.
 */
export function reduceFrame(source: RgbaImage, size: number): RgbaImage {
  const block = source.width / size;
  if (!Number.isInteger(block) || source.height !== source.width) {
    throw new Error(
      `Expected a square render that is a multiple of ${String(size)} px, got ${String(source.width)}x${String(source.height)}.`,
    );
  }
  if (source.data.length !== source.width * source.height * 4) {
    throw new Error(
      `Expected ${String(source.width * source.height * 4)} bytes of pixels, got ${String(source.data.length)}.`,
    );
  }
  const out = createImage(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sum = [0, 0, 0, 0];
      for (let by = 0; by < block; by += 1) {
        for (let bx = 0; bx < block; bx += 1) {
          const at = ((y * block + by) * source.width + x * block + bx) * 4;
          for (let c = 0; c < 4; c += 1) {
            sum[c] = (sum[c] ?? 0) + (source.data[at + c] ?? 0);
          }
        }
      }
      const alphaSum = sum[3] ?? 0;
      const coverage = alphaSum / (block * block * 255);
      if (coverage < MIN_COVERAGE) {
        continue;
      }
      const shade = coverage < RIM_COVERAGE ? RIM_SHADE : 1;
      const dither =
        ((BAYER_4X4[(y % 4) * 4 + (x % 4)] ?? 0) / 16 - 0.5) * DITHER_AMOUNT;
      const to = (y * size + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const value = ((sum[c] ?? 0) / alphaSum) * shade + dither;
        const stepped = Math.round(value * COLOR_STEPS) / COLOR_STEPS;
        out.data[to + c] = Math.round(Math.min(1, Math.max(0, stepped)) * 255);
      }
      out.data[to + 3] = 255;
    }
  }
  return out;
}

/** Copy `source` into `target` with its top-left corner at (x, y), repeating each pixel `zoom` times. */
export function blit(
  target: RgbaImage,
  source: RgbaImage,
  x: number,
  y: number,
  zoom = 1,
): void {
  for (let sy = 0; sy < source.height * zoom; sy += 1) {
    for (let sx = 0; sx < source.width * zoom; sx += 1) {
      const from =
        (Math.floor(sy / zoom) * source.width + Math.floor(sx / zoom)) * 4;
      if (source.data[from + 3] === 0) {
        continue;
      }
      target.data.set(
        source.data.subarray(from, from + 4),
        ((y + sy) * target.width + x + sx) * 4,
      );
    }
  }
}

/** Cut a rectangle out of an image. */
export function crop(
  source: RgbaImage,
  x: number,
  y: number,
  width: number,
  height: number,
): RgbaImage {
  const out = createImage(width, height);
  for (let row = 0; row < height; row += 1) {
    const from = ((y + row) * source.width + x) * 4;
    out.data.set(source.data.subarray(from, from + width * 4), row * width * 4);
  }
  return out;
}
