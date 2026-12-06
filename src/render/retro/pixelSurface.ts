import type { RgbaColor } from "./palette.js";
import type { PixelBuffer } from "./spriteManifest.js";

const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** Allocate an empty transparent RGBA PixelBuffer. */
export function createPixelBuffer(width: number, height: number): PixelBuffer {
  return {
    kind: "pixel_buffer",
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  };
}

/** Read an RGBA pixel tuple at (x, y); out-of-bounds returns transparent black. */
export function getPixel(buf: PixelBuffer, x: number, y: number): RgbaColor {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || ix >= buf.width || iy < 0 || iy >= buf.height) {
    return [0, 0, 0, 0];
  }
  const idx = (iy * buf.width + ix) * 4;
  return [
    buf.data[idx] ?? 0,
    buf.data[idx + 1] ?? 0,
    buf.data[idx + 2] ?? 0,
    buf.data[idx + 3] ?? 0,
  ];
}

/** Paint a pixel at integer (x, y) using standard source-over alpha compositing. */
export function setPixel(
  buf: PixelBuffer,
  x: number,
  y: number,
  rgba: RgbaColor,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || ix >= buf.width || iy < 0 || iy >= buf.height) {
    return;
  }

  const [sr, sg, sb, sa] = rgba;
  if (sa <= 0) {
    return;
  }

  const idx = (iy * buf.width + ix) * 4;
  if (sa >= 255) {
    buf.data[idx] = sr;
    buf.data[idx + 1] = sg;
    buf.data[idx + 2] = sb;
    buf.data[idx + 3] = 255;
    return;
  }

  const dr = buf.data[idx] ?? 0;
  const dg = buf.data[idx + 1] ?? 0;
  const db = buf.data[idx + 2] ?? 0;
  const da = buf.data[idx + 3] ?? 0;

  const srcA = sa / 255;
  const dstA = da / 255;
  const outA = srcA + dstA * (1 - srcA);

  buf.data[idx] = Math.round((sr * srcA + dr * dstA * (1 - srcA)) / outA);
  buf.data[idx + 1] = Math.round((sg * srcA + dg * dstA * (1 - srcA)) / outA);
  buf.data[idx + 2] = Math.round((sb * srcA + db * dstA * (1 - srcA)) / outA);
  buf.data[idx + 3] = Math.round(outA * 255);
}

/** Fill a pixel-aligned rectangle. */
export function fillRect(
  buf: PixelBuffer,
  x: number,
  y: number,
  w: number,
  h: number,
  rgba: RgbaColor,
): void {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.floor(x + w);
  const y1 = Math.floor(y + h);
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      setPixel(buf, px, py, rgba);
    }
  }
}

/** Fill an axis-aligned ellipse centered at (cx, cy). */
export function fillEllipse(
  buf: PixelBuffer,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rgba: RgbaColor,
): void {
  if (rx <= 0 || ry <= 0) {
    return;
  }
  const minX = Math.floor(cx - rx);
  const maxX = Math.ceil(cx + rx);
  const minY = Math.floor(cy - ry);
  const maxY = Math.ceil(cy + ry);
  for (let py = minY; py <= maxY; py += 1) {
    for (let px = minX; px <= maxX; px += 1) {
      const dx = (px - cx) / rx;
      const dy = (py - cy) / ry;
      if (dx * dx + dy * dy <= 1) {
        setPixel(buf, px, py, rgba);
      }
    }
  }
}

/** Stroke an axis-aligned elliptical ring centered at (cx, cy). */
export function strokeEllipse(
  buf: PixelBuffer,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  thickness: number,
  rgba: RgbaColor,
): void {
  if (rx <= 0 || ry <= 0 || thickness <= 0) {
    return;
  }
  const innerRx = Math.max(0.1, rx - thickness);
  const innerRy = Math.max(0.1, ry - thickness);
  const minX = Math.floor(cx - rx);
  const maxX = Math.ceil(cx + rx);
  const minY = Math.floor(cy - ry);
  const maxY = Math.ceil(cy + ry);
  for (let py = minY; py <= maxY; py += 1) {
    for (let px = minX; px <= maxX; px += 1) {
      const outer = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2;
      const inner = ((px - cx) / innerRx) ** 2 + ((py - cy) / innerRy) ** 2;
      if (outer <= 1 && inner >= 1) {
        setPixel(buf, px, py, rgba);
      }
    }
  }
}

/** Draw an integer Bresenham line between (x0, y0) and (x1, y1). */
export function drawLine(
  buf: PixelBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: RgbaColor,
): void {
  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(y0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(y1)
  ) {
    return;
  }

  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);

  const dx = Math.abs(ix1 - ix0);
  const sx = ix0 < ix1 ? 1 : -1;
  const dy = -Math.abs(iy1 - iy0);
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx + dy;

  for (;;) {
    setPixel(buf, ix0, iy0, rgba);
    if (ix0 === ix1 && iy0 === iy1) {
      break;
    }
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      ix0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

/** Stamp an ASCII pixel grid with configurable integer pixel scale. */
export function drawPattern(
  buf: PixelBuffer,
  originX: number,
  originY: number,
  scale: number,
  rows: readonly string[],
  palette: Readonly<Record<string, RgbaColor>>,
): void {
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r] ?? "";
    for (let c = 0; c < row.length; c += 1) {
      const ch = row[c] ?? ".";
      const color = palette[ch];
      if (color !== undefined) {
        fillRect(
          buf,
          originX + c * scale,
          originY + r * scale,
          scale,
          scale,
          color,
        );
      }
    }
  }
}

/** Fill a rectangular region using a 4x4 ordered Bayer dither matrix. */
export function applyBayerDither(
  buf: PixelBuffer,
  x: number,
  y: number,
  w: number,
  h: number,
  primaryRgba: RgbaColor,
  altRgba: RgbaColor,
  ratio = 0.35,
): void {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.floor(x + w);
  const y1 = Math.floor(y + h);
  const clampedRatio = Math.max(0, Math.min(1, ratio));

  for (let py = y0; py < y1; py += 1) {
    const bayerRow = BAYER_4X4[((py % 4) + 4) % 4];
    for (let px = x0; px < x1; px += 1) {
      const bayerVal = bayerRow?.[((px % 4) + 4) % 4] ?? 0;
      const threshold = (bayerVal + 0.5) / 16;
      setPixel(buf, px, py, clampedRatio > threshold ? altRgba : primaryRgba);
    }
  }
}

/**
 * Add a 1 px dark outline around every opaque pixel and a 2 px bottom-right
 * drop shadow in remaining transparent pixels.
 */
export function applyOutlineAndShadow(
  buf: PixelBuffer,
  outlineRgba: RgbaColor,
  shadowRgba: RgbaColor,
): void {
  const { width, height, data } = buf;
  const opaque = new Uint8Array(width * height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3] ?? 0;
      if (alpha > 0) {
        opaque[y * width + x] = 1;
      }
    }
  }

  const outlined = new Uint8Array(width * height);
  const neighbors: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      if (opaque[idx] === 1) {
        continue;
      }
      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (
          nx >= 0 &&
          nx < width &&
          ny >= 0 &&
          ny < height &&
          opaque[ny * width + nx] === 1
        ) {
          setPixel(buf, x, y, outlineRgba);
          outlined[idx] = 1;
          break;
        }
      }
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      if (opaque[idx] === 1 || outlined[idx] === 1) {
        continue;
      }
      const hasShadowSource =
        (y >= 1 &&
          (opaque[(y - 1) * width + x] === 1 ||
            outlined[(y - 1) * width + x] === 1)) ||
        (y >= 2 &&
          (opaque[(y - 2) * width + x] === 1 ||
            outlined[(y - 2) * width + x] === 1)) ||
        (x >= 1 &&
          y >= 2 &&
          (opaque[(y - 2) * width + (x - 1)] === 1 ||
            outlined[(y - 2) * width + (x - 1)] === 1));
      if (hasShadowSource) {
        setPixel(buf, x, y, shadowRgba);
      }
    }
  }
}

/** Copy src PixelBuffer directly into dest at (destX, destY). */
export function blitBuffer(
  dest: PixelBuffer,
  destX: number,
  destY: number,
  src: PixelBuffer,
): void {
  for (let sy = 0; sy < src.height; sy += 1) {
    const dy = destY + sy;
    if (dy < 0 || dy >= dest.height) {
      continue;
    }
    for (let sx = 0; sx < src.width; sx += 1) {
      const dx = destX + sx;
      if (dx < 0 || dx >= dest.width) {
        continue;
      }
      const sIdx = (sy * src.width + sx) * 4;
      const dIdx = (dy * dest.width + dx) * 4;
      dest.data[dIdx] = src.data[sIdx] ?? 0;
      dest.data[dIdx + 1] = src.data[sIdx + 1] ?? 0;
      dest.data[dIdx + 2] = src.data[sIdx + 2] ?? 0;
      dest.data[dIdx + 3] = src.data[sIdx + 3] ?? 0;
    }
  }
}
