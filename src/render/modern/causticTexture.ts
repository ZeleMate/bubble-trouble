import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  type Texture,
} from "three";
import { hashUnit } from "./meshSketch.js";

/** Brightness that a texel value of 1 stands for. The average brightness is 1. */
export const CAUSTIC_PEAK = 5;

const SIZE = 384;
/** Rays per side of the water surface, for each colour. */
const RAYS = 768;
const WAVES = 13;
/** Red, green and blue bend differently, which gives bright lines coloured edges. */
const FOCUS = [0.92, 1, 1.09] as const;

/**
 * Let sunlight fall through one tile of wavy water and count where the rays land, for each
 * colour channel. The result wraps around at every edge and averages 1.
 */
export function traceCaustics(size: number, rays: number): Float32Array {
  const waves = Array.from({ length: WAVES }, (_, i) => {
    // Whole waves per tile, so the pattern repeats without a seam.
    const turn = i * 2.39996 + hashUnit(i, 1, 401);
    const rate = 1.6 + (i / WAVES) * 5.2;
    const kx = Math.round(Math.cos(turn) * rate);
    const ky = Math.round(Math.sin(turn) * rate) || (kx === 0 ? 1 : 0);
    const strength = 1 / (kx * kx + ky * ky) ** 0.72;
    return { kx, ky, strength, phase: hashUnit(i, 2, 401) * Math.PI * 2 };
  });
  const tables = waves.map(({ kx, ky, phase }) => {
    const cosX = new Float32Array(rays);
    const sinX = new Float32Array(rays);
    const cosY = new Float32Array(rays);
    const sinY = new Float32Array(rays);
    for (let i = 0; i < rays; i += 1) {
      const t = ((i + 0.5) / rays) * Math.PI * 2;
      cosX[i] = Math.cos(kx * t + phase);
      sinX[i] = Math.sin(kx * t + phase);
      cosY[i] = Math.cos(ky * t);
      sinY[i] = Math.sin(ky * t);
    }
    return { cosX, sinX, cosY, sinY };
  });

  const light = new Float32Array(size * size * 3);
  const perRay = (size * size) / (rays * rays);
  const bend = 0.021;
  for (let y = 0; y < rays; y += 1) {
    for (let x = 0; x < rays; x += 1) {
      let slopeX = 0;
      let slopeY = 0;
      for (let i = 0; i < waves.length; i += 1) {
        const wave = waves[i];
        const table = tables[i];
        if (wave === undefined || table === undefined) continue;
        const slope =
          ((table.cosX[x] ?? 0) * (table.cosY[y] ?? 0) -
            (table.sinX[x] ?? 0) * (table.sinY[y] ?? 0)) *
          wave.strength;
        slopeX += slope * wave.kx;
        slopeY += slope * wave.ky;
      }
      for (const [channel, focus] of FOCUS.entries()) {
        const px = ((x + 0.5) / rays - slopeX * bend * focus) * size - 0.5;
        const py = ((y + 0.5) / rays - slopeY * bend * focus) * size - 0.5;
        const x0 = Math.floor(px);
        const y0 = Math.floor(py);
        const fx = px - x0;
        const fy = py - y0;
        const left = ((x0 % size) + size) % size;
        const right = (left + 1) % size;
        const top = (((y0 % size) + size) % size) * size;
        const bottom = (top + size) % (size * size);
        const add = (cell: number, share: number): void => {
          const at = cell * 3 + channel;
          light[at] = (light[at] ?? 0) + share * perRay;
        };
        add(top + left, (1 - fx) * (1 - fy));
        add(top + right, fx * (1 - fy));
        add(bottom + left, (1 - fx) * fy);
        add(bottom + right, fx * fy);
      }
    }
  }
  return light;
}

let bakedPixels: Uint8ClampedArray | null = null;

/** Tile of dancing underwater sunlight. The rays are traced once per page. */
export function createCausticTexture(): Texture {
  if (bakedPixels === null) {
    const light = traceCaustics(SIZE, RAYS);
    bakedPixels = new Uint8ClampedArray(SIZE * SIZE * 4);
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      for (let c = 0; c < 3; c += 1) {
        bakedPixels[i * 4 + c] = ((light[i * 3 + c] ?? 0) / CAUSTIC_PEAK) * 255;
      }
      bakedPixels[i * 4 + 3] = 255;
    }
  }
  const texture = new DataTexture(bakedPixels, SIZE, SIZE, RGBAFormat);
  texture.colorSpace = NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.name = "caustics";
  texture.needsUpdate = true;
  return texture;
}
