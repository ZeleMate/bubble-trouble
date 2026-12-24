import type { RgbaColor } from "../../src/render/retro/palette.js";
import type { PixelBuffer } from "../../src/render/retro/spriteManifest.js";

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
