/**
 * Paints the resting Bubbles. They are drawn in code instead of posed in 3D,
 * because a pearl's look is all in its surface: a pale mottled skin, almost no
 * shading and a thin navy rim, so the maze is the brightest thing on screen.
 */
import { pearlCloud } from "../../src/render/cast/index.js";
import { RETRO_TILE_SIZE } from "../../src/render/retro/spriteManifest.js";
import type { PackedSheet } from "./castSheets.js";
import { blit, createImage, type RgbaImage } from "./pixels.js";

type Rgb = readonly [number, number, number];

interface BubblePaint {
  readonly spriteId: string;
  /** Colours from the shaded edge to the lit side. */
  readonly ramp: readonly [Rgb, Rgb, Rgb, Rgb];
  readonly rim: Rgb;
  /** Strength of the cloudy pattern in the skin. */
  readonly mottle: number;
  /** Strength of the shading from the lit side to the far one. */
  readonly depth: number;
  /** Brightness of the window reflection. */
  readonly shine: number;
}

/** Shared by the painter and its tests: the order of the frames on the sheet. */
export const BUBBLE_PAINTS: readonly BubblePaint[] = [
  {
    spriteId: "bubble_clear",
    ramp: [
      [136, 134, 214],
      [190, 190, 246],
      [222, 222, 255],
      [255, 255, 255],
    ],
    rim: [30, 28, 104],
    mottle: 0.85,
    depth: 0.5,
    shine: 0.55,
  },
  {
    spriteId: "bubble_bounce_1",
    ramp: [
      [4, 10, 96],
      [10, 40, 206],
      [32, 84, 255],
      [132, 190, 255],
    ],
    rim: [2, 6, 58],
    mottle: 0.12,
    depth: 1,
    shine: 0.95,
  },
  {
    spriteId: "bubble_bounce_2",
    ramp: [
      [96, 6, 112],
      [196, 32, 206],
      [242, 92, 246],
      [255, 190, 255],
    ],
    rim: [58, 2, 72],
    mottle: 0.12,
    depth: 1,
    shine: 0.95,
  },
  {
    spriteId: "bubble_bounce_3",
    ramp: [
      [128, 52, 0],
      [226, 130, 4],
      [255, 192, 28],
      [255, 242, 164],
    ],
    rim: [74, 28, 0],
    mottle: 0.12,
    depth: 1,
    shine: 0.95,
  },
];

const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const RADIUS = RETRO_TILE_SIZE / 2 - 0.4;
/** Samples per pixel along each side. */
const SAMPLES = 4;
const LIGHT = normalize([-0.5, -0.62, 0.6]);
/** Levels between two neighbouring ramp colours. */
const RAMP_STEPS = 4;

function normalize([x, y, z]: Rgb): Rgb {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Brightness of the skin at a place on the disc, from 0 to 1. */
function shadeAt(paint: BubblePaint, nx: number, ny: number): number {
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  const facing = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
  // Light that comes back out of the far side, as in glass.
  const bounce = clamp01(-facing) * 0.4 * (1 - nz);
  const body = 0.62 + (facing * 0.5 + bounce - 0.24) * paint.depth;
  const edge = (1 - nz) ** 3 * 0.3 * paint.depth;
  return body - edge - pearlCloud(nx, -ny, nz) * 0.3 * paint.mottle;
}

/** The bright window reflected near the top left. */
function shineAt(nx: number, ny: number): number {
  const along = (nx + 0.36) * 0.79 - (ny + 0.46) * 0.61;
  const across = (nx + 0.36) * 0.61 + (ny + 0.46) * 0.79;
  return clamp01(1.5 - Math.hypot(along / 0.24, across / 0.15) * 1.2);
}

function rampAt(paint: BubblePaint, shade: number, dither: number): Rgb {
  const last = paint.ramp.length - 1;
  const steps = last * RAMP_STEPS;
  const at = Math.round(clamp01(shade) * steps + dither) / RAMP_STEPS;
  const from = Math.max(0, Math.min(last - 1, Math.floor(at)));
  const low = paint.ramp[from] ?? paint.rim;
  const high = paint.ramp[from + 1] ?? low;
  const t = clamp01(at - from);
  return [
    low[0] + (high[0] - low[0]) * t,
    low[1] + (high[1] - low[1]) * t,
    low[2] + (high[2] - low[2]) * t,
  ];
}

export function paintBubble(paint: BubblePaint): RgbaImage {
  const size = RETRO_TILE_SIZE;
  const image = createImage(size, size);
  const middle = size / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let covered = 0;
      let shade = 0;
      let shine = 0;
      for (let s = 0; s < SAMPLES * SAMPLES; s += 1) {
        const nx = (x + ((s % SAMPLES) + 0.5) / SAMPLES - middle) / RADIUS;
        const ny =
          (y + (Math.floor(s / SAMPLES) + 0.5) / SAMPLES - middle) / RADIUS;
        if (Math.hypot(nx, ny) > 1) continue;
        covered += 1;
        shade += shadeAt(paint, nx, ny);
        shine += shineAt(nx, ny);
      }
      const coverage = covered / (SAMPLES * SAMPLES);
      if (coverage < 0.45) continue;
      // The rim is one pixel wide wherever the ball meets the floor.
      const out = Math.hypot(x + 0.5 - middle, y + 0.5 - middle);
      const isRim = out > RADIUS - 1;
      const dither = (BAYER_4X4[(y % 4) * 4 + (x % 4)] ?? 0) / 16 - 0.47;
      const color = isRim
        ? paint.rim
        : rampAt(paint, shade / covered, dither * 0.9);
      const glare = isRim ? 0 : (shine / covered) * paint.shine;
      const to = (y * size + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const base = color[c] ?? 0;
        image.data[to + c] = Math.round(base + (255 - base) * glare);
      }
      image.data[to + 3] = 255;
    }
  }
  return image;
}

/** All Bubbles side by side, ready for the sprite manifest. */
export function packBubbles(): PackedSheet {
  const size = RETRO_TILE_SIZE;
  const image = createImage(size * BUBBLE_PAINTS.length, size);
  const sheetId = "bubbles";
  const sprites: Record<string, PackedSheet["sprites"][string]> = {};
  BUBBLE_PAINTS.forEach((paint, column) => {
    blit(image, paintBubble(paint), column * size, 0);
    sprites[paint.spriteId] = {
      sheet: sheetId,
      frames: [{ sx: column * size, sy: 0, sw: size, sh: size }],
    };
  });
  return { sheetId, fileName: "bubbles.png", image, sprites };
}
