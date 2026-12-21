import type { LevelTheme } from "../../sim/index.js";
import { ProceduralSpriteAtlas } from "./proceduralAtlas.js";
import {
  RETRO_TILE_SIZE,
  normalizeFrameIndex,
  parseSpriteManifest,
  type ParsedSpriteManifest,
  type SpriteAtlas,
  type SpriteFrame,
  type SpriteId,
  type SpriteOverrideEntry,
  type SpriteSource,
} from "./spriteManifest.js";

export const DEFAULT_SPRITE_MANIFEST_URL = "/assets/sprites/manifest.json";
/** Longest the game waits for its sheets before it starts without the missing ones. */
export const SHEET_LOAD_TIMEOUT_MS = 8_000;

/** Loader hooks allowing deterministic testing without network or DOM globals. */
export interface LoadSheetAtlasOptions {
  readonly manifestUrl?: string;
  readonly fallback?: SpriteAtlas;
  readonly fetchFn?: (input: string) => Promise<Response>;
  readonly loadImageFn?: (src: string) => Promise<SpriteSource>;
  readonly onWarning?: (message: string) => void;
  /** Time limit for the manifest and all sheets together. */
  readonly timeoutMs?: number;
}

/** Result returned by SheetSpriteAtlas.fromManifest(). */
export interface SheetSpriteAtlasBuildResult {
  readonly atlas: SheetSpriteAtlas;
  readonly overriddenCount: number;
  readonly warnings: readonly string[];
}

/** Result returned by loadSheetSpriteAtlas(), including diagnostics. */
export interface SheetAtlasLoadResult {
  readonly atlas: SpriteAtlas;
  readonly overriddenCount: number;
  readonly warnings: readonly string[];
}

function defaultLoadImage(src: string): Promise<SpriteSource> {
  if (typeof Image === "undefined") {
    return Promise.reject(new Error("Image constructor unavailable."));
  }
  return new Promise<SpriteSource>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error(`Failed to load sprite sheet "${src}".`));
    };
    img.src = src;
  });
}

/**
 * SpriteAtlas backed by Zod-validated sprite sheet overrides with graceful
 * per-SpriteId fallback to a ProceduralSpriteAtlas.
 */
export class SheetSpriteAtlas implements SpriteAtlas {
  readonly tileSize = RETRO_TILE_SIZE;
  private readonly fallback: SpriteAtlas;
  private readonly overrides: ReadonlyMap<
    SpriteId,
    { readonly source: SpriteSource; readonly entry: SpriteOverrideEntry }
  >;
  private readonly seabeds: ReadonlyMap<LevelTheme, SpriteSource>;

  constructor(
    overrides: ReadonlyMap<
      SpriteId,
      { readonly source: SpriteSource; readonly entry: SpriteOverrideEntry }
    >,
    fallback: SpriteAtlas = new ProceduralSpriteAtlas(),
    seabeds: ReadonlyMap<LevelTheme, SpriteSource> = new Map(),
  ) {
    this.overrides = overrides;
    this.fallback = fallback;
    this.seabeds = seabeds;
  }

  /** Build a SheetSpriteAtlas synchronously from an untrusted manifest object and loaded sheets. */
  static fromManifest(
    rawManifest: unknown,
    loadedSheets: Readonly<Record<string, SpriteSource>>,
    fallback: SpriteAtlas = new ProceduralSpriteAtlas(),
  ): SheetSpriteAtlasBuildResult {
    return SheetSpriteAtlas.fromParsed(
      parseSpriteManifest(rawManifest),
      loadedSheets,
      fallback,
    );
  }

  /** Build a SheetSpriteAtlas from a pre-validated ParsedSpriteManifest. */
  static fromParsed(
    parsed: ParsedSpriteManifest,
    loadedSheets: Readonly<Record<string, SpriteSource>>,
    fallback: SpriteAtlas = new ProceduralSpriteAtlas(),
  ): SheetSpriteAtlasBuildResult {
    const warnings = [...parsed.warnings];
    const resolved = new Map<
      SpriteId,
      { readonly source: SpriteSource; readonly entry: SpriteOverrideEntry }
    >();

    for (const [spriteId, entry] of Object.entries(parsed.validSprites) as [
      SpriteId,
      SpriteOverrideEntry | undefined,
    ][]) {
      if (entry === undefined) {
        continue;
      }
      const source = Object.hasOwn(loadedSheets, entry.sheet)
        ? loadedSheets[entry.sheet]
        : undefined;
      if (source === undefined) {
        warnings.push(
          `Sheet "${entry.sheet}" failed to load for "${spriteId}"; falling back.`,
        );
        continue;
      }
      resolved.set(spriteId, { source, entry });
    }

    const resolvedSeabeds = new Map<LevelTheme, SpriteSource>();
    for (const [theme, sheetId] of Object.entries(parsed.validSeabeds) as [
      LevelTheme,
      string | undefined,
    ][]) {
      if (sheetId === undefined) {
        continue;
      }
      const source = Object.hasOwn(loadedSheets, sheetId)
        ? loadedSheets[sheetId]
        : undefined;
      if (source === undefined) {
        warnings.push(
          `Seabed sheet "${sheetId}" failed to load for "${theme}"; falling back.`,
        );
        continue;
      }
      resolvedSeabeds.set(theme, source);
    }

    return {
      atlas: new SheetSpriteAtlas(resolved, fallback, resolvedSeabeds),
      overriddenCount: resolved.size + resolvedSeabeds.size,
      warnings,
    };
  }

  hasOverride(spriteId: SpriteId): boolean {
    return this.overrides.has(spriteId);
  }

  getSeabedTile(theme: LevelTheme): SpriteSource | null {
    return this.seabeds.get(theme) ?? null;
  }

  getFrameCount(spriteId: SpriteId): number {
    return (
      this.overrides.get(spriteId)?.entry.frames.length ??
      this.fallback.getFrameCount(spriteId)
    );
  }

  getFrame(spriteId: SpriteId, frameIndex: number): SpriteFrame {
    const override = this.overrides.get(spriteId);
    if (override === undefined) {
      return this.fallback.getFrame(spriteId, frameIndex);
    }

    const idx = normalizeFrameIndex(frameIndex, override.entry.frames.length);
    const rect = override.entry.frames[idx];
    if (rect === undefined) {
      return this.fallback.getFrame(spriteId, frameIndex);
    }
    return {
      source: override.source,
      sx: rect.sx,
      sy: rect.sy,
      sw: rect.sw,
      sh: rect.sh,
    };
  }
}

/**
 * Fetch and Zod-validate an optional /assets/sprites/manifest.json override.
 * Never throws; missing/invalid manifests or failed sheet images fall back cleanly
 * per-SpriteId to ProceduralSpriteAtlas. A request that stalls counts as failed
 * once the time limit passes, so it cannot keep the game from starting.
 */
export async function loadSheetSpriteAtlas(
  options?: LoadSheetAtlasOptions,
): Promise<SheetAtlasLoadResult> {
  return withTimeLimit(options?.timeoutMs, (limit) =>
    loadBeforeTimeout(options, limit),
  );
}

/** One seabed picture and its size, as the manifest gives it. */
export interface SeabedTile {
  readonly source: SpriteSource;
  readonly width: number;
  readonly height: number;
}

/**
 * Load only the seabed that the manifest names for a theme, for screens that need
 * no other sheet. Never throws: without a usable picture it warns and gives null.
 */
export async function loadSeabedTile(
  theme: LevelTheme,
  options?: Omit<LoadSheetAtlasOptions, "fallback">,
): Promise<SeabedTile | null> {
  return withTimeLimit(options?.timeoutMs, async (limit) => {
    const fail = (message: string): null => {
      options?.onWarning?.(`${message}; using the procedural seabed.`);
      return null;
    };
    const manifest = await fetchManifest(options, limit);
    if (!manifest.ok) {
      return fail(manifest.reason);
    }
    const { sheets, validSeabeds } = parseSpriteManifest(manifest.json);
    const sheet = sheets[validSeabeds[theme] ?? ""];
    if (sheet === undefined) {
      return fail(`The sprite manifest has no seabed for "${theme}"`);
    }
    try {
      const source = await limit(
        (options?.loadImageFn ?? defaultLoadImage)(sheet.src),
      );
      return { source, width: sheet.width, height: sheet.height };
    } catch (err) {
      return fail(
        `Failed to load the seabed for "${theme}": ${describeError(err)}`,
      );
    }
  });
}

/** Races a request against the time limit shared by one whole load. */
type TimeLimit = <T>(load: Promise<T>) => Promise<T>;

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : "unknown error";
}

async function withTimeLimit<T>(
  timeoutMs: number = SHEET_LOAD_TIMEOUT_MS,
  run: (limit: TimeLimit) => Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`timed out after ${String(timeoutMs)} ms`));
    }, timeoutMs);
  });
  // Nothing may be waiting when the limit passes, and that is fine.
  timeout.catch(() => undefined);
  try {
    return await run((load) => Promise.race([load, timeout]));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchManifest(
  options: LoadSheetAtlasOptions | undefined,
  limit: TimeLimit,
): Promise<
  | { readonly ok: true; readonly json: unknown }
  | { readonly ok: false; readonly reason: string }
> {
  const manifestUrl = options?.manifestUrl ?? DEFAULT_SPRITE_MANIFEST_URL;
  const fetchFn =
    options?.fetchFn ??
    (typeof fetch === "function" ? (url: string) => fetch(url) : undefined);
  if (fetchFn === undefined) {
    return { ok: false, reason: "fetch unavailable" };
  }
  try {
    const response = await limit(fetchFn(manifestUrl));
    if (!response.ok) {
      return {
        ok: false,
        reason: `Sprite manifest "${manifestUrl}" returned HTTP ${String(response.status)}`,
      };
    }
    return { ok: true, json: (await limit(response.json())) as unknown };
  } catch (err) {
    return {
      ok: false,
      reason: `Failed to load sprite manifest "${manifestUrl}" (${describeError(err)})`,
    };
  }
}

async function loadBeforeTimeout(
  options: LoadSheetAtlasOptions | undefined,
  limit: TimeLimit,
): Promise<SheetAtlasLoadResult> {
  const fallback = options?.fallback ?? new ProceduralSpriteAtlas();
  const loadImageFn = options?.loadImageFn ?? defaultLoadImage;
  const warn = (message: string): void => {
    options?.onWarning?.(message);
  };

  const manifest = await fetchManifest(options, limit);
  if (!manifest.ok) {
    const msg = `${manifest.reason}; using ProceduralSpriteAtlas.`;
    warn(msg);
    return { atlas: fallback, overriddenCount: 0, warnings: [msg] };
  }

  const parsed = parseSpriteManifest(manifest.json);
  const warnings = [...parsed.warnings];
  const referencedSheets = new Set<string>();
  for (const entry of Object.values(parsed.validSprites)) {
    referencedSheets.add(entry.sheet);
  }
  for (const sheetId of Object.values(parsed.validSeabeds)) {
    referencedSheets.add(sheetId);
  }

  const loadedSheets: Record<string, SpriteSource> = {};
  for (const sheetId of referencedSheets) {
    const sheetMeta = Object.hasOwn(parsed.sheets, sheetId)
      ? parsed.sheets[sheetId]
      : undefined;
    if (sheetMeta === undefined) {
      continue;
    }
    try {
      loadedSheets[sheetId] = await limit(loadImageFn(sheetMeta.src));
    } catch (err) {
      warnings.push(`Failed to load sheet "${sheetId}": ${describeError(err)}`);
    }
  }

  const result = SheetSpriteAtlas.fromParsed(parsed, loadedSheets, fallback);
  const allWarnings = [...new Set([...warnings, ...result.warnings])];
  for (const w of allWarnings) {
    warn(w);
  }
  return {
    atlas: result.atlas,
    overriddenCount: result.overriddenCount,
    warnings: allWarnings,
  };
}
