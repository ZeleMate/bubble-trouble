import type { PixelBuffer } from "./spriteManifest.js";

/** Turns drawn pixel buffers into canvases, once each, so that they can be blitted. */
export class BufferCanvases {
  private readonly canvases = new WeakMap<
    PixelBuffer,
    HTMLCanvasElement | null
  >();

  constructor(private readonly createCanvas: () => HTMLCanvasElement) {}

  /** The canvas of a buffer, or null where the 2D context cannot take pixels. */
  resolve(buffer: PixelBuffer): HTMLCanvasElement | null {
    let canvas = this.canvases.get(buffer);
    if (canvas === undefined) {
      canvas = this.paint(buffer);
      this.canvases.set(buffer, canvas);
    }
    return canvas;
  }

  private paint({
    width,
    height,
    data,
  }: PixelBuffer): HTMLCanvasElement | null {
    const canvas = this.createCanvas();
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    // Test doubles of the 2D context may leave out the ImageData functions.
    if (
      ctx === null ||
      typeof ctx.createImageData !== "function" ||
      typeof ctx.putImageData !== "function"
    ) {
      return null;
    }
    const image = ctx.createImageData(width, height);
    image.data.set(data);
    ctx.putImageData(image, 0, 0);
    return canvas;
  }
}
