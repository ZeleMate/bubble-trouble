import type { PixelBuffer } from "./spriteManifest.js";

/** Allocate an empty transparent RGBA PixelBuffer. */
export function createPixelBuffer(width: number, height: number): PixelBuffer {
  return {
    kind: "pixel_buffer",
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  };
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
