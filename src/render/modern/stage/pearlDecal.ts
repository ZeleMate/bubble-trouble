import {
  CanvasTexture,
  DataTexture,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
} from "three";
import type { PearlLetter } from "../../../sim/index.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";

/** The colour of a pearl, for when there is no canvas to draw a letter on. */
const PLAIN_GOLD = [255, 224, 102, 255] as const;
const PLAIN_SIZE = 16;

/** The letter on a PEARL drifter, or plain gold where Canvas 2D is not available. */
export function createPearlDecalTexture(
  letter: PearlLetter,
  createCanvas: (() => HTMLCanvasElement) | undefined = typeof document ===
  "undefined"
    ? undefined
    : () => document.createElement("canvas"),
): Texture {
  const canvas = createCanvas?.();
  const texture =
    canvas !== undefined && drawLetter(canvas, letter)
      ? new CanvasTexture(canvas)
      : new DataTexture(
          Uint8Array.from(
            { length: PLAIN_SIZE * PLAIN_SIZE * 4 },
            (_, i) => PLAIN_GOLD[i % 4] ?? 0,
          ),
          PLAIN_SIZE,
          PLAIN_SIZE,
          RGBAFormat,
        );
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Returns false when the canvas cannot be drawn on. */
function drawLetter(canvas: HTMLCanvasElement, letter: PearlLetter): boolean {
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    return false;
  }
  ctx.clearRect(0, 0, 128, 128);
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.fillStyle = "#101730";
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = MODERN_ENTITY_COLORS.pearlGold;
  ctx.stroke();

  ctx.fillStyle = MODERN_ENTITY_COLORS.pearlGold;
  ctx.font = "bold 72px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, 64, 68);
  return true;
}
