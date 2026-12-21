import { z } from "zod";
import type { LevelTheme } from "../../sim/index.js";

export const RETRO_TILE_SIZE = 40;
export const KRAKEN_SPRITE_SIZE = 120;

/** Canonical pixel-art sprite IDs across Classic, Showcase, tiles, and VFX. */
export const SPRITE_IDS = [
  // Pip (12)
  "pip_idle",
  "pip_idle_h",
  "pip_idle_up",
  "pip_swim_h",
  "pip_swim_up",
  "pip_swim_down",
  "pip_turn_up_h",
  "pip_turn_down_h",
  "pip_push_h",
  "pip_push_up",
  "pip_push_down",
  "pip_dying",
  // Enemies & Ink Trap (43)
  "urchin_move",
  "urchin_move_h",
  "urchin_move_up",
  "urchin_turn_up_h",
  "urchin_turn_down_h",
  "urchin_trapped",
  "urchin_incubating",
  "crab_move_h",
  "crab_move_v",
  "crab_move_up",
  "crab_turn_up_h",
  "crab_turn_down_h",
  "crab_telegraph",
  "crab_telegraph_h",
  "crab_telegraph_up",
  "crab_trapped",
  "crab_incubating",
  "squid_move",
  "squid_move_h",
  "squid_move_up",
  "squid_turn_up_h",
  "squid_turn_down_h",
  "squid_push_telegraph",
  "squid_push_telegraph_h",
  "squid_push_telegraph_up",
  "squid_spit_telegraph",
  "squid_spit_telegraph_h",
  "squid_spit_telegraph_up",
  "squid_trapped",
  "squid_incubating",
  "jelly_move",
  "jelly_move_h",
  "jelly_move_up",
  "jelly_turn_up_h",
  "jelly_turn_down_h",
  "jelly_telegraph",
  "jelly_telegraph_h",
  "jelly_telegraph_up",
  "jelly_trapped",
  "jelly_incubating",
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
  /** Frames drawn by the procedural fallback. Sheets may have more or fewer. */
  readonly frameCount: number;
  readonly width: number;
  readonly height: number;
}

const S40 = (frameCount: number): SpriteDefinition =>
  Object.freeze({
    frameCount,
    width: RETRO_TILE_SIZE,
    height: RETRO_TILE_SIZE,
  });

const S120 = (frameCount: number): SpriteDefinition =>
  Object.freeze({
    frameCount,
    width: KRAKEN_SPRITE_SIZE,
    height: KRAKEN_SPRITE_SIZE,
  });

/** Canonical dimensions and frame counts for every SpriteId. */
export const SPRITE_DEFINITIONS: Readonly<Record<SpriteId, SpriteDefinition>> =
  Object.freeze({
    pip_idle: S40(2),
    pip_idle_h: S40(4),
    pip_idle_up: S40(4),
    pip_swim_h: S40(4),
    pip_swim_up: S40(4),
    pip_swim_down: S40(4),
    pip_turn_up_h: S40(4),
    pip_turn_down_h: S40(2),
    pip_push_h: S40(2),
    pip_push_up: S40(2),
    pip_push_down: S40(2),
    pip_dying: S40(4),

    urchin_move: S40(4),
    urchin_move_h: S40(4),
    urchin_move_up: S40(4),
    urchin_turn_up_h: S40(4),
    urchin_turn_down_h: S40(4),
    urchin_trapped: S40(2),
    urchin_incubating: S40(3),
    crab_move_h: S40(4),
    crab_move_v: S40(4),
    crab_move_up: S40(4),
    crab_turn_up_h: S40(4),
    crab_turn_down_h: S40(4),
    crab_telegraph: S40(2),
    crab_telegraph_h: S40(2),
    crab_telegraph_up: S40(2),
    crab_trapped: S40(2),
    crab_incubating: S40(3),
    squid_move: S40(4),
    squid_move_h: S40(4),
    squid_move_up: S40(4),
    squid_turn_up_h: S40(4),
    squid_turn_down_h: S40(4),
    squid_push_telegraph: S40(2),
    squid_push_telegraph_h: S40(2),
    squid_push_telegraph_up: S40(2),
    squid_spit_telegraph: S40(2),
    squid_spit_telegraph_h: S40(2),
    squid_spit_telegraph_up: S40(2),
    squid_trapped: S40(2),
    squid_incubating: S40(3),
    jelly_move: S40(4),
    jelly_move_h: S40(4),
    jelly_move_up: S40(4),
    jelly_turn_up_h: S40(4),
    jelly_turn_down_h: S40(4),
    jelly_telegraph: S40(2),
    jelly_telegraph_h: S40(2),
    jelly_telegraph_up: S40(2),
    jelly_trapped: S40(2),
    jelly_incubating: S40(3),
    enemy_incubating: S40(3),
    ink_trap: S40(2),

    bubble_clear: S40(1),
    bubble_bounce_1: S40(1),
    bubble_bounce_2: S40(1),
    bubble_bounce_3: S40(1),
    dynamite_std_idle: S40(1),
    dynamite_std_fuse: S40(4),
    dynamite_super_idle: S40(1),
    dynamite_super_fuse: S40(4),
    jewel: S40(4),

    drifter_pearl_p: S40(2),
    drifter_pearl_e: S40(2),
    drifter_pearl_a: S40(2),
    drifter_pearl_r: S40(2),
    drifter_pearl_l: S40(2),
    drifter_freeze: S40(2),
    drifter_invis: S40(2),

    tile_floor_act1_shallows: S40(2),
    tile_wall_outer_act1_shallows: S40(1),
    tile_wall_inner_act1_shallows: S40(1),
    tile_floor_act2_coral: S40(2),
    tile_wall_outer_act2_coral: S40(1),
    tile_wall_inner_act2_coral: S40(1),
    tile_floor_act3_kelp: S40(2),
    tile_wall_outer_act3_kelp: S40(1),
    tile_wall_inner_act3_kelp: S40(1),
    tile_floor_act4_abyss: S40(2),
    tile_wall_outer_act4_abyss: S40(1),
    tile_wall_inner_act4_abyss: S40(1),
    tile_floor_showcase_biolum: S40(2),
    tile_wall_outer_showcase_biolum: S40(1),
    tile_wall_inner_showcase_biolum: S40(1),
    tile_floor_showcase_volcanic: S40(2),
    tile_wall_outer_showcase_volcanic: S40(1),
    tile_wall_inner_showcase_volcanic: S40(1),

    current_n: S40(4),
    current_e: S40(4),
    current_s: S40(4),
    current_w: S40(4),
    ammo_spawner: S40(2),
    kraken_phase1: S120(4),
    kraken_phase2: S120(4),
    kraken_phase3: S120(4),
    kraken_shield: S120(2),
    kraken_tentacle_telegraph: S40(2),
    kraken_tentacle_slam: S40(3),
    vfx_pop: S40(4),
    vfx_blast_core: S40(4),
    vfx_blast_arm: S40(4),
    vfx_jewel_fusion: S40(4),
    vfx_push_glint: S40(2),
  });

/** Most frames one animated sprite may have in a sheet. */
export const MAX_SHEET_FRAMES = 32;

/**
 * Views that only the baked sheets draw. Without a sheet, the procedural atlas
 * shows the nearest view it has; both entries have the same frame count.
 */
export const PROCEDURAL_STAND_INS: Readonly<
  Partial<Record<SpriteId, SpriteId>>
> = Object.freeze({
  pip_idle_h: "pip_swim_h",
  pip_idle_up: "pip_swim_up",
  pip_turn_up_h: "pip_swim_up",
  pip_turn_down_h: "pip_idle",
  urchin_move_h: "urchin_move",
  urchin_move_up: "urchin_move",
  urchin_turn_up_h: "urchin_move",
  urchin_turn_down_h: "urchin_move",
  urchin_incubating: "enemy_incubating",
  crab_move_up: "crab_move_v",
  crab_turn_up_h: "crab_move_h",
  crab_turn_down_h: "crab_move_h",
  crab_telegraph_h: "crab_telegraph",
  crab_telegraph_up: "crab_telegraph",
  crab_incubating: "enemy_incubating",
  squid_move_h: "squid_move",
  squid_move_up: "squid_move",
  squid_turn_up_h: "squid_move",
  squid_turn_down_h: "squid_move",
  squid_push_telegraph_h: "squid_push_telegraph",
  squid_push_telegraph_up: "squid_push_telegraph",
  squid_spit_telegraph_h: "squid_spit_telegraph",
  squid_spit_telegraph_up: "squid_spit_telegraph",
  squid_incubating: "enemy_incubating",
  jelly_move_h: "jelly_move",
  jelly_move_up: "jelly_move",
  jelly_turn_up_h: "jelly_move",
  jelly_turn_down_h: "jelly_move",
  jelly_telegraph_h: "jelly_telegraph",
  jelly_telegraph_up: "jelly_telegraph",
  jelly_incubating: "enemy_incubating",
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
  /** Whether a loaded sheet, not the procedural fallback, draws this sprite. */
  hasOverride?(spriteId: SpriteId): boolean;
  /** Loaded seabed for a theme, or null to use the procedural one. */
  getSeabedTile?(theme: LevelTheme): SpriteSource | null;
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
      error:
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
    seabeds: z.record(z.string(), z.string().min(1)).optional(),
    sprites: z.record(z.string(), z.unknown()),
  })
  .strict();

export type SheetSourceMetadata = z.infer<typeof SheetSourceSchema>;
export type SpriteFrameRect = z.infer<typeof SpriteFrameRectSchema>;
export type SpriteOverrideEntry = z.infer<typeof SpriteOverrideEntrySchema>;

const VALID_LEVEL_THEMES = new Set<string>([
  "act1_shallows",
  "act2_coral",
  "act3_kelp",
  "act4_abyss",
  "showcase_biolum",
  "showcase_volcanic",
]);

function isLevelThemeKey(value: string): value is LevelTheme {
  return VALID_LEVEL_THEMES.has(value);
}

/** Result of parsing an optional /assets/sprites/manifest.json with per-sprite validation. */
export interface ParsedSpriteManifest {
  readonly ok: boolean;
  readonly sheets: Readonly<Record<string, SheetSourceMetadata>>;
  readonly validSprites: Readonly<
    Partial<Record<SpriteId, SpriteOverrideEntry>>
  >;
  readonly validSeabeds: Readonly<Partial<Record<LevelTheme, string>>>;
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
      validSeabeds: {},
      warnings,
    };
  }

  const { sheets, seabeds, sprites } = topParsed.data;
  const validSprites: Partial<Record<SpriteId, SpriteOverrideEntry>> = {};
  const validSeabeds: Partial<Record<LevelTheme, string>> = {};
  const warnings: string[] = [];

  if (seabeds !== undefined) {
    for (const [themeKey, sheetId] of Object.entries(seabeds)) {
      if (!isLevelThemeKey(themeKey)) {
        warnings.push(`Unknown seabed theme "${themeKey}" ignored.`);
        continue;
      }
      if (!Object.hasOwn(sheets, sheetId)) {
        warnings.push(
          `Seabed "${themeKey}" references unknown sheet "${sheetId}"; falling back.`,
        );
        continue;
      }
      validSeabeds[themeKey] = sheetId;
    }
  }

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
    // Animated sprites may use as many frames as their art needs; stills have one.
    const maxFrames = def.frameCount === 1 ? 1 : MAX_SHEET_FRAMES;
    if (entry.frames.length > maxFrames) {
      warnings.push(
        `Sprite "${key}" allows at most ${String(maxFrames)} frames, got ${String(entry.frames.length)}; falling back.`,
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
    validSeabeds,
    warnings,
  };
}
