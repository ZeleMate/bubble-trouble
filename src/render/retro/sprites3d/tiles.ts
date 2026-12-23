import type { LevelTheme } from "../../../sim/index.js";
import { THEME_PALETTES } from "../palette.js";
import { createPixelBuffer } from "../pixelSurface.js";
import {
  hexToRgbFloat,
  mixRgb,
  drawBeveledBlock3D,
  drawEllipsoid3D,
  drawSoftShadow,
  type StudioCanvas,
} from "../ray3d.js";
import {
  DEFAULT_SEABED_DITHER_STRENGTH,
  SEABED_TILE_SIZE,
  bakeSeabedTile,
  getSeabedTile,
} from "../seabedBackgrounds.js";
import { RETRO_TILE_SIZE, type PixelBuffer } from "../spriteManifest.js";

/** The seabed shows through the floor of the Arena, so a floor tile is a piece of it. */
export function paintFloorTile(
  theme: LevelTheme,
  frame: number,
  ditherStrength: number,
): PixelBuffer {
  const seabed =
    ditherStrength === DEFAULT_SEABED_DITHER_STRENGTH
      ? getSeabedTile(theme)
      : bakeSeabedTile(theme, { ditherStrength });
  const offsetX = frame === 0 ? 0 : 128;
  const offsetY = frame === 0 ? 0 : 128;
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  for (let y = 0; y < RETRO_TILE_SIZE; y += 1) {
    const sy = (offsetY + y) & (SEABED_TILE_SIZE - 1);
    for (let x = 0; x < RETRO_TILE_SIZE; x += 1) {
      const sx = (offsetX + x) & (SEABED_TILE_SIZE - 1);
      const srcIdx = (sy * SEABED_TILE_SIZE + sx) * 4;
      const dstIdx = (y * RETRO_TILE_SIZE + x) * 4;
      buf.data[dstIdx] = seabed.data[srcIdx] ?? 0;
      buf.data[dstIdx + 1] = seabed.data[srcIdx + 1] ?? 0;
      buf.data[dstIdx + 2] = seabed.data[srcIdx + 2] ?? 0;
      buf.data[dstIdx + 3] = seabed.data[srcIdx + 3] ?? 255;
    }
  }
  return buf;
}

/** An outer wall is a flat slab. An inner wall is a rounded block with a shadow. */
export function paintWallTile(
  studio: StudioCanvas,
  theme: LevelTheme,
  kind: "outer" | "inner",
): void {
  const palette = THEME_PALETTES[theme];
  const base = hexToRgbFloat(palette.wallBase);
  const hi = hexToRgbFloat(palette.wallHighlight);
  const shadow = hexToRgbFloat(palette.wallShadow);

  if (kind === "outer") {
    drawBeveledBlock3D(studio, {
      x: 2,
      y: 2,
      width: studio.width - 4,
      height: studio.height - 4,
      bevel: 18,
      depthThickness: 18,
      material: {
        base: mixRgb(base, hi, 0.25),
        deep: shadow,
        rim: hi,
        rimStrength: 0.4,
        specular: 0.4,
        shininess: 38,
        bumpScale: 0.06,
        bumpFreq: 1.9,
      },
    });
    return;
  }

  drawSoftShadow(studio, 84, 86, 72, 72, 0.34);
  drawBeveledBlock3D(studio, {
    x: 8,
    y: 8,
    width: studio.width - 18,
    height: studio.height - 18,
    bevel: 24,
    depthThickness: 22,
    material: {
      base: mixRgb(base, hi, 0.2),
      deep: shadow,
      rim: hi,
      rimStrength: 0.45,
      specular: 0.52,
      shininess: 54,
      bumpScale: 0.07,
      bumpFreq: 1.8,
    },
  });
  drawEllipsoid3D(studio, {
    cx: 80,
    cy: 78,
    cz: 22,
    rx: 32,
    ry: 24,
    rz: 14,
    material: {
      base: hi,
      deep: base,
      specular: 0.7,
      shininess: 72,
      bumpScale: 0.04,
    },
  });
}
