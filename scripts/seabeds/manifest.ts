import type { z } from "zod";
import type { LevelTheme } from "../../src/sim/index.js";
import {
  RETRO_TILE_SIZE,
  SpriteManifestHeaderSchema,
} from "../../src/render/retro/spriteManifest.js";
import { TILE } from "./field.js";

/** Add or replace the given seabeds in a sprite manifest and keep the rest. */
export function registerSeabeds(
  existing: unknown,
  seabeds: readonly { readonly theme: LevelTheme; readonly name: string }[],
): z.infer<typeof SpriteManifestHeaderSchema> {
  const base = SpriteManifestHeaderSchema.parse(
    existing ?? {
      schemaVersion: 1,
      tileSize: RETRO_TILE_SIZE,
      sheets: {},
      sprites: {},
    },
  );
  const sheets = { ...base.sheets };
  const themes = { ...base.seabeds };
  for (const { theme, name } of seabeds) {
    const sheetId = `seabed_${name}`;
    sheets[sheetId] = {
      src: `/assets/sprites/seabed-${name}.png`,
      width: TILE,
      height: TILE,
    };
    themes[theme] = sheetId;
  }
  // Same key order as `mergeManifest()`, so the two scripts leave small diffs.
  return {
    schemaVersion: base.schemaVersion,
    tileSize: base.tileSize,
    sheets,
    sprites: base.sprites,
    seabeds: themes,
  };
}
