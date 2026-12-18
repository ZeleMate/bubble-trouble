import type { RgbaColor } from "./palette.js";
import { blitBuffer, createPixelBuffer } from "./pixelSurface.js";
import {
  PROCEDURAL_STAND_INS,
  RETRO_TILE_SIZE,
  SPRITE_DEFINITIONS,
  SPRITE_IDS,
  normalizeFrameIndex,
  type PixelBuffer,
  type SpriteAtlas,
  type SpriteFrame,
  type SpriteId,
} from "./spriteManifest.js";
import { bakeSpriteFrame3D } from "./sprites3d.js";

interface PackedSlot {
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
}

interface BakedAtlasData {
  readonly sheetBuffer: PixelBuffer;
  readonly slots: ReadonlyMap<SpriteId, readonly PackedSlot[]>;
}

/** Optional configuration for ProceduralSpriteAtlas baking. */
export interface ProceduralAtlasOptions {
  readonly ditherStrength?: number;
}

const DEFAULT_DITHER_STRENGTH = 4 / 255;
let cachedDefaultAtlas: BakedAtlasData | null = null;

function bakeAllSprites(ditherStrength: number): BakedAtlasData {
  const sheetWidth = 600;
  const rawFrames: {
    readonly spriteId: SpriteId;
    readonly frameIdx: number;
    readonly buf: PixelBuffer;
  }[] = [];

  for (const spriteId of SPRITE_IDS) {
    if (PROCEDURAL_STAND_INS[spriteId] !== undefined) {
      continue;
    }
    const def = SPRITE_DEFINITIONS[spriteId];
    for (let f = 0; f < def.frameCount; f += 1) {
      rawFrames.push({
        spriteId,
        frameIdx: f,
        buf: bakeSpriteFrame3D(spriteId, f, ditherStrength),
      });
    }
  }

  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;
  const placements = new Map<SpriteId, PackedSlot[]>();

  for (const item of rawFrames) {
    if (cursorX + item.buf.width > sheetWidth) {
      cursorX = 0;
      cursorY += rowHeight;
      rowHeight = 0;
    }
    const slot: PackedSlot = {
      sx: cursorX,
      sy: cursorY,
      sw: item.buf.width,
      sh: item.buf.height,
    };
    const existing = placements.get(item.spriteId) ?? [];
    existing.push(slot);
    placements.set(item.spriteId, existing);

    cursorX += item.buf.width;
    rowHeight = Math.max(rowHeight, item.buf.height);
  }

  const sheetHeight = Math.max(RETRO_TILE_SIZE, cursorY + rowHeight);
  const sheetBuffer = createPixelBuffer(sheetWidth, sheetHeight);

  for (const item of rawFrames) {
    const slot = placements.get(item.spriteId)?.[item.frameIdx];
    if (slot !== undefined) {
      blitBuffer(sheetBuffer, slot.sx, slot.sy, item.buf);
    }
  }

  return { sheetBuffer, slots: placements };
}

/**
 * Boot-baked 1996 Ray Dream / Bryce 3D supersampled sprite atlas across all canonical SpriteIds.
 * Runs deterministically in pure Node or Browser without external image assets.
 */
export class ProceduralSpriteAtlas implements SpriteAtlas {
  readonly tileSize = RETRO_TILE_SIZE;
  readonly sheetBuffer: PixelBuffer;
  private readonly slots: ReadonlyMap<SpriteId, readonly PackedSlot[]>;

  constructor(options?: ProceduralAtlasOptions) {
    const ditherStrength = options?.ditherStrength ?? DEFAULT_DITHER_STRENGTH;
    let baked: BakedAtlasData;
    if (ditherStrength === DEFAULT_DITHER_STRENGTH) {
      cachedDefaultAtlas ??= bakeAllSprites(ditherStrength);
      baked = {
        sheetBuffer: {
          ...cachedDefaultAtlas.sheetBuffer,
          data: new Uint8ClampedArray(cachedDefaultAtlas.sheetBuffer.data),
        },
        slots: cachedDefaultAtlas.slots,
      };
    } else {
      baked = bakeAllSprites(ditherStrength);
    }
    this.sheetBuffer = baked.sheetBuffer;
    this.slots = baked.slots;
  }

  getFrameCount(spriteId: SpriteId): number {
    return SPRITE_DEFINITIONS[spriteId].frameCount;
  }

  getFrame(spriteId: SpriteId, frameIndex: number): SpriteFrame {
    const frames = this.slots.get(PROCEDURAL_STAND_INS[spriteId] ?? spriteId);
    const count = this.getFrameCount(spriteId);
    const normalized = normalizeFrameIndex(frameIndex, count);
    const slot = frames?.[normalized];
    const def = SPRITE_DEFINITIONS[spriteId];
    if (slot === undefined) {
      return {
        source: this.sheetBuffer,
        sx: 0,
        sy: 0,
        sw: def.width,
        sh: def.height,
      };
    }
    return {
      source: this.sheetBuffer,
      sx: slot.sx,
      sy: slot.sy,
      sw: slot.sw,
      sh: slot.sh,
    };
  }
}

export type RgbaColorTuple = RgbaColor;
