import { z } from "zod";
import { RETRO_TILE_SIZE } from "../../src/render/retro/spriteManifest.js";
import type { CastSprite, SheetName } from "./castFrames.js";
import { blit, createImage, type RgbaImage } from "./pixels.js";

export interface BakedSprite {
  readonly sprite: CastSprite;
  readonly frames: readonly RgbaImage[];
}

export interface PackedSheet {
  readonly sheetId: string;
  readonly fileName: string;
  readonly image: RgbaImage;
  /** One manifest entry per sprite ID. */
  readonly sprites: Readonly<Record<string, SpriteEntry>>;
}

interface SpriteEntry {
  readonly sheet: string;
  readonly frames: readonly {
    readonly sx: number;
    readonly sy: number;
    readonly sw: number;
    readonly sh: number;
  }[];
}

/** Pack the sprites of one sheet with one sprite per row. */
export function packSheet(
  name: SheetName,
  baked: readonly BakedSprite[],
): PackedSheet {
  const rows = baked.filter(({ sprite }) => sprite.sheet === name);
  const columns = Math.max(0, ...rows.map(({ frames }) => frames.length));
  const size = RETRO_TILE_SIZE * (rows[0]?.sprite.tiles ?? 1);
  const image = createImage(columns * size, rows.length * size);
  const sheetId = `cast_${name}`;
  const sprites: Record<string, SpriteEntry> = {};
  rows.forEach(({ sprite, frames }, row) => {
    if (sprite.tiles * RETRO_TILE_SIZE !== size) {
      throw new Error(`${sprite.id} does not fit the grid of sheet ${name}.`);
    }
    frames.forEach((frame, column) => {
      if (frame.data.every((value) => value === 0)) {
        throw new Error(`Frame ${String(column)} of ${sprite.id} is empty.`);
      }
      blit(image, frame, column * size, row * size);
    });
    sprites[sprite.id] = {
      sheet: sheetId,
      frames: frames.map((_, column) => ({
        sx: column * size,
        sy: row * size,
        sw: size,
        sh: size,
      })),
    };
  });
  return {
    sheetId,
    fileName: `cast-${name.replaceAll("_", "-")}.png`,
    image,
    sprites,
  };
}

// Loose on purpose: entries this script does not own are carried over untouched.
const ExistingManifestSchema = z.looseObject({
  schemaVersion: z.literal(1),
  tileSize: z.literal(RETRO_TILE_SIZE),
  sheets: z.record(z.string(), z.unknown()),
  sprites: z.record(z.string(), z.looseObject({ sheet: z.string() })),
});

/**
 * Put the packed sheets into a sprite manifest. Earlier entries from the same
 * sheets are replaced; everything else in the manifest stays as it was.
 */
export function mergeManifest(
  existing: unknown,
  packed: readonly PackedSheet[],
): Record<string, unknown> {
  const base = ExistingManifestSchema.parse(
    existing ?? {
      schemaVersion: 1,
      tileSize: RETRO_TILE_SIZE,
      sheets: {},
      sprites: {},
    },
  );
  const owned = new Set(packed.map(({ sheetId }) => sheetId));
  const keptSprites = Object.entries(base.sprites).filter(
    ([, entry]) => !owned.has(entry.sheet),
  );
  return {
    ...base,
    sheets: {
      ...base.sheets,
      ...Object.fromEntries(
        packed.map(({ sheetId, fileName, image }) => [
          sheetId,
          {
            src: `/assets/sprites/${fileName}`,
            width: image.width,
            height: image.height,
          },
        ]),
      ),
    },
    sprites: {
      ...Object.fromEntries(keptSprites),
      ...Object.assign({}, ...packed.map(({ sprites }) => sprites)),
    },
  };
}

/** Enlarged overview of every sheet on a dark floor colour, for review. */
export function createContactSheet(
  packed: readonly PackedSheet[],
  zoom = 2,
): RgbaImage {
  const width = Math.max(1, ...packed.map(({ image }) => image.width)) * zoom;
  const height =
    Math.max(
      1,
      packed.reduce((sum, { image }) => sum + image.height, 0),
    ) * zoom;
  const sheet = createImage(width, height);
  for (let i = 0; i < sheet.data.length; i += 4) {
    sheet.data.set([10, 51, 64, 255], i);
  }
  let y = 0;
  for (const { image } of packed) {
    blit(sheet, image, 0, y, zoom);
    y += image.height * zoom;
  }
  return sheet;
}
