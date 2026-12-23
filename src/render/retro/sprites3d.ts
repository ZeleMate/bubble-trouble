import type { LevelTheme } from "../../sim/index.js";
import {
  createStudioCanvas,
  downsampleStudioCanvas,
  type StudioCanvas,
} from "./ray3d.js";
import {
  KRAKEN_SPRITE_SIZE,
  SPRITE_DEFINITIONS,
  type PixelBuffer,
  type SpriteId,
} from "./spriteManifest.js";
import { paintBubble } from "./sprites3d/bubbles.js";
import { paintDrifter } from "./sprites3d/drifters.js";
import { paintEffect } from "./sprites3d/effects.js";
import { paintEnemy } from "./sprites3d/enemies.js";
import { paintKraken } from "./sprites3d/kraken.js";
import { paintPip } from "./sprites3d/pip.js";
import { paintFloorTile, paintWallTile } from "./sprites3d/tiles.js";

/**
 * Models a sprite on a canvas larger than the sprite, so that scaling it down smooths its edges.
 * Tile sprites are modelled at four times their size, Kraken sprites at twice.
 */
type SpritePainter = (
  studio: StudioCanvas,
  spriteId: SpriteId,
  frame: number,
) => void;

/** Who paints a sprite, by how its name starts. `paintEffect` paints all others. */
const PAINTERS: readonly (readonly [prefix: string, SpritePainter])[] = [
  ["tile_wall_", paintWall],
  ["pip_", paintPip],
  ["urchin_", paintEnemy],
  ["crab_", paintEnemy],
  ["squid_", paintEnemy],
  ["jelly_", paintEnemy],
  ["enemy_incubating", paintEnemy],
  ["ink_trap", paintEnemy],
  ["bubble_", paintBubble],
  ["dynamite_", paintBubble],
  ["jewel", paintBubble],
  ["drifter_", paintDrifter],
  ["kraken_phase", paintKraken],
  ["kraken_shield", paintKraken],
];

const FLOOR_PREFIX = "tile_floor_";

/** Bake one canonical SpriteId + frame using the 1996 3D supersampled pipeline. */
export function bakeSpriteFrame3D(
  spriteId: SpriteId,
  frame: number,
  ditherStrength = 4 / 255,
): PixelBuffer {
  if (spriteId.startsWith(FLOOR_PREFIX)) {
    const theme = spriteId.slice(FLOOR_PREFIX.length) as LevelTheme;
    return paintFloorTile(theme, frame, ditherStrength);
  }

  const { width, height } = SPRITE_DEFINITIONS[spriteId];
  const scale = width === KRAKEN_SPRITE_SIZE ? 2 : 4;
  const studio = createStudioCanvas(width * scale, height * scale);
  const paint =
    PAINTERS.find(([prefix]) => spriteId.startsWith(prefix))?.[1] ??
    paintEffect;
  paint(studio, spriteId, frame);
  return downsampleStudioCanvas(studio, width, height, ditherStrength);
}

function paintWall(studio: StudioCanvas, spriteId: SpriteId): void {
  const [, , kind, ...theme] = spriteId.split("_");
  paintWallTile(
    studio,
    theme.join("_") as LevelTheme,
    kind === "outer" ? "outer" : "inner",
  );
}
