import type { CardinalDir, RunState } from "../../sim/index.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../sim/index.js";
import { RETRO_TILE_SIZE } from "./spriteManifest.js";

export const OUTER_WALL_THICKNESS_TILES = 0;
export const LOGICAL_GRID_COLS = ARENA_WIDTH + OUTER_WALL_THICKNESS_TILES * 2;
export const LOGICAL_GRID_ROWS = ARENA_HEIGHT + OUTER_WALL_THICKNESS_TILES * 2;
export const RETRO_PLAYFIELD_WIDTH = LOGICAL_GRID_COLS * RETRO_TILE_SIZE;
export const RETRO_PLAYFIELD_HEIGHT = LOGICAL_GRID_ROWS * RETRO_TILE_SIZE;
export const RETRO_HUD_HEIGHT = 40;
export const HUD_DIVIDER_Y = RETRO_PLAYFIELD_HEIGHT;
export const LOGICAL_CANVAS_WIDTH = RETRO_PLAYFIELD_WIDTH;
export const LOGICAL_CANVAS_HEIGHT = RETRO_PLAYFIELD_HEIGHT + RETRO_HUD_HEIGHT;

export const MAX_INTEGER_SCALE = 3;
const TELEPORT_SNAP_THRESHOLD_TILES = 1.5;

/** Pixel-snapped top-left destination coordinates on the logical canvas. */
export interface LogicalPixelPoint {
  readonly x: number;
  readonly y: number;
}

/** Computed CSS display dimensions for the retro canvas container. */
export interface CanvasDisplaySize {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

/** Clamp interpolation factor alpha into [0, 1]. */
export function clampAlpha(alpha: number): number {
  if (!Number.isFinite(alpha) || alpha <= 0) {
    return 0;
  }
  if (alpha >= 1) {
    return 1;
  }
  return alpha;
}

/** Check whether two RunStates represent continuous intra-level motion eligible for interpolation. */
export function canInterpolateStates(
  prevState: Readonly<RunState>,
  currState: Readonly<RunState>,
): boolean {
  if (prevState.levelId !== currState.levelId) {
    return false;
  }
  if (prevState.phase === "player_dying" && currState.phase === "playing") {
    return false;
  }
  return currState.tick >= prevState.tick;
}

/**
 * Interpolate an entity's interior tile coordinate and snap to whole logical pixels
 * on the borderless 640×440 playfield (OUTER_WALL_THICKNESS_TILES = 0).
 */
export function snapTilePositionToLogicalPixels(
  prevX: number | undefined,
  prevY: number | undefined,
  currX: number,
  currY: number,
  alpha: number,
  interpolate: boolean,
): LogicalPixelPoint {
  const clampedAlpha = clampAlpha(alpha);
  let tileX = currX;
  let tileY = currY;

  if (
    interpolate &&
    prevX !== undefined &&
    prevY !== undefined &&
    Math.abs(currX - prevX) + Math.abs(currY - prevY) <=
      TELEPORT_SNAP_THRESHOLD_TILES
  ) {
    tileX = prevX + (currX - prevX) * clampedAlpha;
    tileY = prevY + (currY - prevY) * clampedAlpha;
  }

  return {
    x: Math.round((tileX + OUTER_WALL_THICKNESS_TILES) * RETRO_TILE_SIZE),
    y: Math.round((tileY + OUTER_WALL_THICKNESS_TILES) * RETRO_TILE_SIZE),
  };
}

/** Convert an integer interior cell ((0,0)->{0,0}, (15,10)->{600,400}) to logical pixel top-left. */
export function interiorCellToLogicalPixels(
  cellX: number,
  cellY: number,
): LogicalPixelPoint {
  return {
    x: (cellX + OUTER_WALL_THICKNESS_TILES) * RETRO_TILE_SIZE,
    y: (cellY + OUTER_WALL_THICKNESS_TILES) * RETRO_TILE_SIZE,
  };
}

/** Compute an integer-pixel-snapped nudge offset in CardinalDir. */
export function dirOffsetPixels(
  dir: CardinalDir,
  magnitudePx: number,
): LogicalPixelPoint {
  const px = Math.round(magnitudePx);
  switch (dir) {
    case "up":
      return { x: 0, y: -px };
    case "down":
      return { x: 0, y: px };
    case "left":
      return { x: -px, y: 0 };
    case "right":
      return { x: px, y: 0 };
  }
}

/**
 * Compute CSS display width and height for integer (1x/2x/3x) or aspect-fit scaling
 * inside a container of dimensions (containerWidth, containerHeight).
 */
export function computeCanvasDisplaySize(
  containerWidth: number,
  containerHeight: number,
  scaling: "integer" | "fit",
): CanvasDisplaySize {
  const validWidth =
    Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 0;
  const validHeight =
    Number.isFinite(containerHeight) && containerHeight > 0
      ? containerHeight
      : 0;

  if (validWidth === 0 || validHeight === 0) {
    return {
      width: LOGICAL_CANVAS_WIDTH,
      height: LOGICAL_CANVAS_HEIGHT,
      scale: 1,
    };
  }

  const rawScale = Math.min(
    validWidth / LOGICAL_CANVAS_WIDTH,
    validHeight / LOGICAL_CANVAS_HEIGHT,
  );

  if (scaling === "fit") {
    return {
      width: Math.max(1, Math.floor(LOGICAL_CANVAS_WIDTH * rawScale)),
      height: Math.max(1, Math.floor(LOGICAL_CANVAS_HEIGHT * rawScale)),
      scale: rawScale,
    };
  }

  const intScale = Math.max(
    1,
    Math.min(MAX_INTEGER_SCALE, Math.floor(rawScale)),
  );
  return {
    width: LOGICAL_CANVAS_WIDTH * intScale,
    height: LOGICAL_CANVAS_HEIGHT * intScale,
    scale: intScale,
  };
}
