import { z } from "zod";
import type { LevelTheme } from "../../sim/index.js";

export const RETRO_TILE_SIZE = 32;
export const KRAKEN_SPRITE_SIZE = 96;

/** Canonical pixel-art sprite IDs across Classic, Showcase, tiles, and VFX. */
export const SPRITE_IDS = [
  // Pip (8)
  "pip_idle",
  "pip_swim_h",
  "pip_swim_up",
  "pip_swim_down",
  "pip_push_h",
  "pip_push_up",
  "pip_push_down",
  "pip_dying",
  // Enemies & Ink Trap (15)
  "urchin_move",
  "urchin_trapped",
  "crab_move_h",
  "crab_move_v",
  "crab_telegraph",
  "crab_trapped",
  "squid_move",
  "squid_push_telegraph",
  "squid_spit_telegraph",
  "squid_trapped",
  "jelly_move",
  "jelly_telegraph",
  "jelly_trapped",
  "enemy_incubating",
  "ink_trap",
  // Bubbles (9)
  "bubble_clear",
  "bubble_bounce_1",
  "bubble_bounce_2",
  "bubble_bounce_3",
  "dynamite_std_idle",
  "dynamite_std_fuse",
  "dynamite_super_idle",
  "dynamite_super_fuse",
  "jewel",
  // Drifters (7)
  "drifter_pearl_p",
  "drifter_pearl_e",
  "drifter_pearl_a",
  "drifter_pearl_r",
  "drifter_pearl_l",
  "drifter_freeze",
  "drifter_invis",
  // Tiles across all 6 themes (18)
  "tile_floor_act1_shallows",
  "tile_wall_outer_act1_shallows",
  "tile_wall_inner_act1_shallows",
  "tile_floor_act2_coral",
  "tile_wall_outer_act2_coral",
  "tile_wall_inner_act2_coral",
  "tile_floor_act3_kelp",
  "tile_wall_outer_act3_kelp",
  "tile_wall_inner_act3_kelp",
  "tile_floor_act4_abyss",
  "tile_wall_outer_act4_abyss",
  "tile_wall_inner_act4_abyss",
  "tile_floor_showcase_biolum",
  "tile_wall_outer_showcase_biolum",
  "tile_wall_inner_showcase_biolum",
  "tile_floor_showcase_volcanic",
  "tile_wall_outer_showcase_volcanic",
  "tile_wall_inner_showcase_volcanic",
  // Showcase & VFX (16)
  "current_n",
  "current_e",
  "current_s",
  "current_w",
  "ammo_spawner",
  "kraken_phase1",
  "kraken_phase2",
  "kraken_phase3",
  "kraken_shield",
  "kraken_tentacle_telegraph",
  "kraken_tentacle_slam",
  "vfx_pop",
  "vfx_blast_core",
  "vfx_blast_arm",
  "vfx_jewel_fusion",
  "vfx_push_glint",
] as const;

export type SpriteId = (typeof SPRITE_IDS)[number];

/** Metadata describing frame count and pixel dimensions for a SpriteId. */
export interface SpriteDefinition {
  readonly frameCount: number;
  readonly width: number;
  readonly height: number;
}

const S32 = (frameCount: number): SpriteDefinition =>
  Object.freeze({
    frameCount,
    width: RETRO_TILE_SIZE,
    height: RETRO_TILE_SIZE,
  });

const S96 = (frameCount: number): SpriteDefinition =>
  Object.freeze({
    frameCount,
    width: KRAKEN_SPRITE_SIZE,
    height: KRAKEN_SPRITE_SIZE,
  });

/** Canonical dimensions and frame counts for every SpriteId. */
export const SPRITE_DEFINITIONS: Readonly<Record<SpriteId, SpriteDefinition>> =
  Object.freeze({
    pip_idle: S32(2),
    pip_swim_h: S32(4),
    pip_swim_up: S32(4),
    pip_swim_down: S32(4),
    pip_push_h: S32(2),
    pip_push_up: S32(2),
    pip_push_down: S32(2),
    pip_dying: S32(4),

    urchin_move: S32(4),
    urchin_trapped: S32(2),
    crab_move_h: S32(4),
    crab_move_v: S32(4),
    crab_telegraph: S32(2),
    crab_trapped: S32(2),
    squid_move: S32(4),
    squid_push_telegraph: S32(2),
    squid_spit_telegraph: S32(2),
    squid_trapped: S32(2),
    jelly_move: S32(4),
    jelly_telegraph: S32(2),
    jelly_trapped: S32(2),
    enemy_incubating: S32(3),
    ink_trap: S32(2),

    bubble_clear: S32(1),
    bubble_bounce_1: S32(1),
    bubble_bounce_2: S32(1),
    bubble_bounce_3: S32(1),
    dynamite_std_idle: S32(1),
    dynamite_std_fuse: S32(4),
    dynamite_super_idle: S32(1),
    dynamite_super_fuse: S32(4),
    jewel: S32(4),

    drifter_pearl_p: S32(2),
    drifter_pearl_e: S32(2),
    drifter_pearl_a: S32(2),
    drifter_pearl_r: S32(2),
    drifter_pearl_l: S32(2),
    drifter_freeze: S32(2),
    drifter_invis: S32(2),

    tile_floor_act1_shallows: S32(2),
    tile_wall_outer_act1_shallows: S32(1),
    tile_wall_inner_act1_shallows: S32(1),
    tile_floor_act2_coral: S32(2),
    tile_wall_outer_act2_coral: S32(1),
    tile_wall_inner_act2_coral: S32(1),
    tile_floor_act3_kelp: S32(2),
    tile_wall_outer_act3_kelp: S32(1),
    tile_wall_inner_act3_kelp: S32(1),
    tile_floor_act4_abyss: S32(2),
    tile_wall_outer_act4_abyss: S32(1),
    tile_wall_inner_act4_abyss: S32(1),
    tile_floor_showcase_biolum: S32(2),
    tile_wall_outer_showcase_biolum: S32(1),
    tile_wall_inner_showcase_biolum: S32(1),
    tile_floor_showcase_volcanic: S32(2),
    tile_wall_outer_showcase_volcanic: S32(1),
    tile_wall_inner_showcase_volcanic: S32(1),

    current_n: S32(4),
    current_e: S32(4),
    current_s: S32(4),
    current_w: S32(4),
    ammo_spawner: S32(2),
    kraken_phase1: S96(4),
    kraken_phase2: S96(4),
    kraken_phase3: S96(4),
    kraken_shield: S96(2),
    kraken_tentacle_telegraph: S32(2),
    kraken_tentacle_slam: S32(3),
    vfx_pop: S32(4),
    vfx_blast_core: S32(4),
    vfx_blast_arm: S32(4),
    vfx_jewel_fusion: S32(4),
    vfx_push_glint: S32(2),
  });

const SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(SPRITE_IDS);

/** Check whether an arbitrary string is a valid canonical SpriteId. */
export function isSpriteId(value: string): value is SpriteId {
  return SPRITE_ID_SET.has(value);
}

/** Return the theme-qualified floor or wall SpriteId. */
export function getThemeTileSpriteId(
  theme: LevelTheme,
  kind: "floor" | "wall_outer" | "wall_inner",
): SpriteId {
  return `tile_${kind}_${theme}`;
}

/** Pure RGBA pixel buffer used by headless ProceduralSpriteAtlas and offscreen uploads. */
export interface PixelBuffer {
  readonly kind: "pixel_buffer";
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** Drawable source returned by SpriteAtlas.getFrame(). */
export type SpriteSource = CanvasImageSource | PixelBuffer;

/** Type guard distinguishing a pure PixelBuffer from a DOM CanvasImageSource. */
export function isPixelBuffer(source: SpriteSource): source is PixelBuffer {
  return (
    "kind" in source &&
    (source as { readonly kind?: unknown }).kind === "pixel_buffer"
  );
}

/** Rectangular slice inside a sprite sheet or baked atlas buffer. */
export interface SpriteFrame {
  readonly source: SpriteSource;
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
}

/** Seam separating RetroRenderer from procedural vs. sheet-backed sprite sources. */
export interface SpriteAtlas {
  readonly tileSize: number;
  getFrame(spriteId: SpriteId, frameIndex: number): SpriteFrame;
  getFrameCount(spriteId: SpriteId): number;
}

/** Wrap a frame index cleanly into [0, frameCount). */
export function normalizeFrameIndex(
  frameIndex: number,
  frameCount: number,
): number {
  if (frameCount <= 1 || !Number.isFinite(frameIndex)) {
    return 0;
  }
  const idx = Math.floor(frameIndex);
  return ((idx % frameCount) + frameCount) % frameCount;
}

function isSafeRelativeAssetPath(src: string): boolean {
  if (src.length === 0 || src.startsWith("//") || src.includes("..")) {
    return false;
  }
  if (src.includes("\\") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(src)) {
    return false;
  }
  return /^\/?[a-zA-Z0-9._/-]+$/.test(src);
}

export const SheetSourceSchema = z
  .object({
    src: z.string().min(1).refine(isSafeRelativeAssetPath, {
      message:
        "Sheet src must be a safe relative asset path without schemes or '..'",
    }),
    width: z.number().int().positive().max(4096),
    height: z.number().int().positive().max(4096),
  })
  .strict();

export const SpriteFrameRectSchema = z
  .object({
    sx: z.number().int().nonnegative(),
    sy: z.number().int().nonnegative(),
    sw: z.number().int().positive(),
    sh: z.number().int().positive(),
  })
  .strict();

export const SpriteOverrideEntrySchema = z
  .object({
    sheet: z.string().min(1),
    frames: z.array(SpriteFrameRectSchema).min(1),
  })
  .strict();

export const SpriteManifestHeaderSchema = z
  .object({
    schemaVersion: z.literal(1),
    tileSize: z.literal(RETRO_TILE_SIZE),
    sheets: z.record(z.string().min(1), SheetSourceSchema),
    sprites: z.record(z.string(), z.unknown()),
  })
  .strict();

export type SheetSourceMetadata = z.infer<typeof SheetSourceSchema>;
export type SpriteFrameRect = z.infer<typeof SpriteFrameRectSchema>;
export type SpriteOverrideEntry = z.infer<typeof SpriteOverrideEntrySchema>;

/** Result of parsing an optional /assets/sprites/manifest.json with per-sprite validation. */
export interface ParsedSpriteManifest {
  readonly ok: boolean;
  readonly sheets: Readonly<Record<string, SheetSourceMetadata>>;
  readonly validSprites: Readonly<
    Partial<Record<SpriteId, SpriteOverrideEntry>>
  >;
  readonly warnings: readonly string[];
}

/**
 * Parse and validate an untrusted sprite manifest JSON object.
 * Never throws; invalid top-level manifests degrade to empty overrides and
 * invalid per-sprite entries degrade individually with explicit warnings.
 */
export function parseSpriteManifest(input: unknown): ParsedSpriteManifest {
  const topParsed = SpriteManifestHeaderSchema.safeParse(input);
  if (!topParsed.success) {
    const warnings = topParsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `Invalid sprite manifest at ${path}: ${issue.message}`;
    });
    return {
      ok: false,
      sheets: {},
      validSprites: {},
      warnings,
    };
  }

  const { sheets, sprites } = topParsed.data;
  const validSprites: Partial<Record<SpriteId, SpriteOverrideEntry>> = {};
  const warnings: string[] = [];

  for (const [key, rawEntry] of Object.entries(sprites)) {
    if (!isSpriteId(key)) {
      warnings.push(`Unknown sprite ID "${key}" ignored.`);
      continue;
    }

    const entryParsed = SpriteOverrideEntrySchema.safeParse(rawEntry);
    if (!entryParsed.success) {
      warnings.push(
        `Invalid override for "${key}": ${entryParsed.error.issues[0]?.message ?? "invalid schema"}`,
      );
      continue;
    }

    const entry = entryParsed.data;
    const sheetMeta = Object.hasOwn(sheets, entry.sheet)
      ? sheets[entry.sheet]
      : undefined;
    if (sheetMeta === undefined) {
      warnings.push(
        `Sprite "${key}" references unknown sheet "${entry.sheet}"; falling back.`,
      );
      continue;
    }

    const def = SPRITE_DEFINITIONS[key];
    if (entry.frames.length !== def.frameCount) {
      warnings.push(
        `Sprite "${key}" expected ${String(def.frameCount)} frames, got ${String(entry.frames.length)}; falling back.`,
      );
      continue;
    }

    const invalidFrame = entry.frames.find(
      (f) =>
        f.sw !== def.width ||
        f.sh !== def.height ||
        f.sx + f.sw > sheetMeta.width ||
        f.sy + f.sh > sheetMeta.height,
    );
    if (invalidFrame !== undefined) {
      warnings.push(
        `Sprite "${key}" has frame rect out of sheet bounds or mismatched size (${String(def.width)}x${String(def.height)}); falling back.`,
      );
      continue;
    }

    validSprites[key] = entry;
  }

  return {
    ok: true,
    sheets,
    validSprites,
    warnings,
  };
}
