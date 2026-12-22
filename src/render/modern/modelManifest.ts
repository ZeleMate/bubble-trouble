import { z } from "zod";

export const MAX_GLB_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_MODEL_TEXTURE_DIM = 1024;

export const MAX_ACTOR_TRIANGLES = 2500;
/** Shared posable cast creatures (`pip`, enemies, and `kraken_tentacle`). */
export const MAX_CAST_TRIANGLES = 15_000;
export const MAX_KRAKEN_TRIANGLES = 40_000;
export const MAX_PROP_TRIANGLES = 500;
/** Bubbles are the walls of the maze, so their outline has to look round, also close by. */
export const MAX_BUBBLE_TRIANGLES = 2400;

export const STANDARD_BOUNDING_ENVELOPE = Object.freeze({
  x: 0.9,
  y: 1.1,
  z: 0.9,
});

/** Stone tiles meet their neighbours. */
export const TILE_BOUNDING_ENVELOPE = Object.freeze({ x: 1, y: 1.1, z: 1 });

export const KRAKEN_BOUNDING_ENVELOPE = Object.freeze({
  x: 2.8,
  y: 2.8,
  z: 2.8,
});

/** Canonical 23-ID Modern 3D model manifest. */
export const MODEL_IDS = [
  // Pooled actor Groups (8)
  "pip",
  "drift_urchin",
  "pinch_crab",
  "ink_squid",
  "volt_jelly",
  "abyssal_kraken",
  "kraken_tentacle",
  "ink_trap",
  // Instanced Bubble templates (7)
  "bubble_clear",
  "bubble_bounce_1",
  "bubble_bounce_2",
  "bubble_bounce_3",
  "dynamite_std",
  "dynamite_super",
  "jewel",
  // Pooled Drifter Groups (3)
  "drifter_pearl",
  "drifter_freeze",
  "drifter_invis",
  // Instanced environment (5)
  "tile_floor",
  "tile_wall_outer",
  "tile_wall_inner",
  "current_ribbon",
  "ammo_spawner",
] as const;

export type ModelId = (typeof MODEL_IDS)[number];

export type ModelCategory = "actor" | "bubble" | "drifter" | "environment";

export interface ModelBudgetSpec {
  readonly id: ModelId;
  readonly category: ModelCategory;
  readonly maxTriangles: number;
  readonly maxBounds: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
}

function makeBudget(
  id: ModelId,
  category: ModelCategory,
  maxTriangles: number,
  maxBounds: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  } = STANDARD_BOUNDING_ENVELOPE,
): ModelBudgetSpec {
  return Object.freeze({ id, category, maxTriangles, maxBounds });
}

/** Triangle and bounding envelope budgets for all 23 canonical ModelIds. */
export const MODEL_BUDGETS: Readonly<Record<ModelId, ModelBudgetSpec>> =
  Object.freeze({
    pip: makeBudget("pip", "actor", MAX_CAST_TRIANGLES),
    drift_urchin: makeBudget("drift_urchin", "actor", MAX_CAST_TRIANGLES),
    pinch_crab: makeBudget("pinch_crab", "actor", MAX_CAST_TRIANGLES),
    ink_squid: makeBudget("ink_squid", "actor", MAX_CAST_TRIANGLES),
    volt_jelly: makeBudget("volt_jelly", "actor", MAX_CAST_TRIANGLES),
    abyssal_kraken: makeBudget(
      "abyssal_kraken",
      "actor",
      MAX_KRAKEN_TRIANGLES,
      KRAKEN_BOUNDING_ENVELOPE,
    ),
    kraken_tentacle: makeBudget("kraken_tentacle", "actor", MAX_CAST_TRIANGLES),
    ink_trap: makeBudget("ink_trap", "actor", MAX_ACTOR_TRIANGLES),

    bubble_clear: makeBudget("bubble_clear", "bubble", MAX_BUBBLE_TRIANGLES),
    bubble_bounce_1: makeBudget(
      "bubble_bounce_1",
      "bubble",
      MAX_BUBBLE_TRIANGLES,
    ),
    bubble_bounce_2: makeBudget(
      "bubble_bounce_2",
      "bubble",
      MAX_BUBBLE_TRIANGLES,
    ),
    bubble_bounce_3: makeBudget(
      "bubble_bounce_3",
      "bubble",
      MAX_BUBBLE_TRIANGLES,
    ),
    dynamite_std: makeBudget("dynamite_std", "bubble", MAX_BUBBLE_TRIANGLES),
    dynamite_super: makeBudget(
      "dynamite_super",
      "bubble",
      MAX_BUBBLE_TRIANGLES,
    ),
    jewel: makeBudget("jewel", "bubble", MAX_PROP_TRIANGLES),

    drifter_pearl: makeBudget("drifter_pearl", "drifter", MAX_ACTOR_TRIANGLES),
    drifter_freeze: makeBudget(
      "drifter_freeze",
      "drifter",
      MAX_ACTOR_TRIANGLES,
    ),
    drifter_invis: makeBudget("drifter_invis", "drifter", MAX_ACTOR_TRIANGLES),

    tile_floor: makeBudget(
      "tile_floor",
      "environment",
      MAX_PROP_TRIANGLES,
      TILE_BOUNDING_ENVELOPE,
    ),
    tile_wall_outer: makeBudget(
      "tile_wall_outer",
      "environment",
      MAX_PROP_TRIANGLES,
      TILE_BOUNDING_ENVELOPE,
    ),
    tile_wall_inner: makeBudget(
      "tile_wall_inner",
      "environment",
      MAX_PROP_TRIANGLES,
      TILE_BOUNDING_ENVELOPE,
    ),
    current_ribbon: makeBudget(
      "current_ribbon",
      "environment",
      MAX_PROP_TRIANGLES,
    ),
    ammo_spawner: makeBudget("ammo_spawner", "environment", MAX_PROP_TRIANGLES),
  });

const MODEL_ID_SET: ReadonlySet<string> = new Set<string>(MODEL_IDS);

/** Type guard for canonical 3D ModelId. */
export function isModelId(value: string): value is ModelId {
  return MODEL_ID_SET.has(value);
}

/** Validate safe relative .glb path (no '..', schemes, protocol-relative '//', or backslashes). */
export function isSafeRelativeModelPath(src: string): boolean {
  if (src.length === 0 || src.startsWith("//") || src.includes("..")) {
    return false;
  }
  if (src.includes("\\") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(src)) {
    return false;
  }
  if (!/^\/?[a-zA-Z0-9._/-]+$/.test(src)) {
    return false;
  }
  return src.toLowerCase().endsWith(".glb");
}

export const ModelOverrideEntrySchema = z
  .object({
    src: z.string().min(1).refine(isSafeRelativeModelPath, {
      error:
        "Model src must be a safe relative .glb path without schemes or '..'",
    }),
    scale: z.number().positive().max(10).optional(),
    yOffset: z.number().min(-2).max(2).optional(),
  })
  .strict();

export const ModelManifestHeaderSchema = z
  .object({
    schemaVersion: z.literal(1),
    models: z.record(z.string(), z.unknown()),
  })
  .strict();

export type ModelOverrideEntry = z.infer<typeof ModelOverrideEntrySchema>;

/** Result of parsing an optional /assets/models/manifest.json with per-ModelId validation. */
export interface ParsedModelManifest {
  readonly ok: boolean;
  readonly validModels: Readonly<Partial<Record<ModelId, ModelOverrideEntry>>>;
  readonly warnings: readonly string[];
}

/**
 * Parse and Zod-validate an untrusted 3D model override manifest JSON object.
 * Never throws; invalid entries degrade per-ModelId with explicit warnings.
 */
export function parseModelManifest(input: unknown): ParsedModelManifest {
  const topParsed = ModelManifestHeaderSchema.safeParse(input);
  if (!topParsed.success) {
    const warnings = topParsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `Invalid model manifest at ${path}: ${issue.message}`;
    });
    return { ok: false, validModels: {}, warnings };
  }

  const validModels: Partial<Record<ModelId, ModelOverrideEntry>> = {};
  const warnings: string[] = [];

  for (const [key, rawEntry] of Object.entries(topParsed.data.models)) {
    if (!isModelId(key)) {
      warnings.push(`Unknown model ID "${key}" ignored.`);
      continue;
    }

    const parsedEntry = ModelOverrideEntrySchema.safeParse(rawEntry);
    if (!parsedEntry.success) {
      warnings.push(
        `Invalid override for "${key}": ${parsedEntry.error.issues[0]?.message ?? "invalid schema"}`,
      );
      continue;
    }

    validModels[key] = parsedEntry.data;
  }

  return { ok: true, validModels, warnings };
}

const GLB_MAGIC = 0x46546c67; // "glTF" little-endian
const GLB_VERSION = 2;
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a; // "JSON" little-endian

const DISALLOWED_GLB_EXTENSIONS = [
  "KHR_draco_mesh_compression",
  "KHR_texture_basisu",
  "EXT_meshopt_compression",
] as const;

export interface GlbInspectionResult {
  readonly ok: boolean;
  readonly reason?: string;
}

/**
 * Inspect a raw .glb binary buffer before parsing:
 * enforces <= 2 MB, valid glTF 2.0 binary header, and zero Draco/KTX2/Meshopt extensions.
 */
export function inspectGlbBuffer(buffer: ArrayBuffer): GlbInspectionResult {
  if (buffer.byteLength > MAX_GLB_BYTES) {
    return {
      ok: false,
      reason: `GLB exceeds ${String(MAX_GLB_BYTES)} byte limit (${String(buffer.byteLength)} bytes).`,
    };
  }
  if (buffer.byteLength < 20) {
    return { ok: false, reason: "GLB buffer too small to hold header." };
  }

  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const declaredLen = view.getUint32(8, true);

  if (magic !== GLB_MAGIC || version !== GLB_VERSION) {
    return {
      ok: false,
      reason: "Invalid GLB magic or glTF version (need v2).",
    };
  }
  if (declaredLen > buffer.byteLength || declaredLen < 20) {
    return { ok: false, reason: "Corrupt GLB byte length header." };
  }

  const chunkLength = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  if (chunkType !== GLB_JSON_CHUNK_TYPE || 20 + chunkLength > declaredLen) {
    return { ok: false, reason: "Missing or truncated GLB JSON chunk." };
  }

  let jsonObj: unknown;
  try {
    const jsonBytes = new Uint8Array(buffer, 20, chunkLength);
    const jsonText = new TextDecoder("utf-8").decode(jsonBytes);
    jsonObj = JSON.parse(jsonText) as unknown;
  } catch {
    return { ok: false, reason: "Failed to decode GLB JSON chunk." };
  }

  if (typeof jsonObj !== "object" || jsonObj === null) {
    return { ok: false, reason: "GLB JSON root must be an object." };
  }

  const root = jsonObj as {
    readonly extensionsUsed?: unknown;
    readonly extensionsRequired?: unknown;
    readonly buffers?: unknown;
    readonly images?: unknown;
  };
  const used: unknown[] = Array.isArray(root.extensionsUsed)
    ? root.extensionsUsed
    : [];
  const required: unknown[] = Array.isArray(root.extensionsRequired)
    ? root.extensionsRequired
    : [];
  const combined = [...used, ...required].filter(
    (x): x is string => typeof x === "string",
  );

  for (const ext of DISALLOWED_GLB_EXTENSIONS) {
    if (combined.includes(ext)) {
      return {
        ok: false,
        reason: `Disallowed GLB compression extension "${ext}" (plain uncompressed .glb required).`,
      };
    }
  }

  const embeddedImageDataRe =
    /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i;
  const embeddedBufferDataRe =
    /^data:application\/(?:octet-stream|gltf-buffer);base64,[A-Za-z0-9+/=]+$/i;

  const inspectResourceUris = (
    list: unknown,
    kind: "buffers" | "images",
    allowedDataRe: RegExp,
  ): GlbInspectionResult | null => {
    if (!Array.isArray(list)) {
      return null;
    }
    for (const item of list) {
      if (typeof item !== "object" || item === null || !("uri" in item)) {
        continue;
      }
      const uriVal = (item as { readonly uri?: unknown }).uri;
      if (typeof uriVal !== "string" || !allowedDataRe.test(uriVal)) {
        return {
          ok: false,
          reason: `Disallowed external or unsafe URI in GLB ${kind} (embedded binary bufferView required).`,
        };
      }
    }
    return null;
  };

  const bufferUriIssue = inspectResourceUris(
    root.buffers,
    "buffers",
    embeddedBufferDataRe,
  );
  if (bufferUriIssue !== null) {
    return bufferUriIssue;
  }

  const imageUriIssue = inspectResourceUris(
    root.images,
    "images",
    embeddedImageDataRe,
  );
  if (imageUriIssue !== null) {
    return imageUriIssue;
  }

  return { ok: true };
}

export interface ModelAssetMetrics {
  readonly triangles: number;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly maxTextureDim: number;
}

const BOUNDS_EPS = 1e-3;

/** Validate triangle count, bounding envelope, and texture dimensions against ModelBudgetSpec. */
export function validateModelMetrics(
  modelId: ModelId,
  metrics: ModelAssetMetrics,
): GlbInspectionResult {
  const budget = MODEL_BUDGETS[modelId];
  if (
    !Number.isFinite(metrics.triangles) ||
    metrics.triangles < 0 ||
    metrics.triangles > budget.maxTriangles
  ) {
    return {
      ok: false,
      reason: `Model "${modelId}" exceeds triangle budget (${String(metrics.triangles)} > ${String(budget.maxTriangles)}).`,
    };
  }

  if (
    !Number.isFinite(metrics.maxTextureDim) ||
    metrics.maxTextureDim > MAX_MODEL_TEXTURE_DIM
  ) {
    return {
      ok: false,
      reason: `Model "${modelId}" texture dimension ${String(metrics.maxTextureDim)} exceeds ${String(MAX_MODEL_TEXTURE_DIM)}px.`,
    };
  }

  const { bounds } = metrics;
  if (
    !Number.isFinite(bounds.x) ||
    !Number.isFinite(bounds.y) ||
    !Number.isFinite(bounds.z) ||
    bounds.x > budget.maxBounds.x + BOUNDS_EPS ||
    bounds.y > budget.maxBounds.y + BOUNDS_EPS ||
    bounds.z > budget.maxBounds.z + BOUNDS_EPS
  ) {
    return {
      ok: false,
      reason: `Model "${modelId}" bounds (${bounds.x.toFixed(2)}x${bounds.y.toFixed(2)}x${bounds.z.toFixed(2)}) exceed ${String(budget.maxBounds.x)}x${String(budget.maxBounds.y)}x${String(budget.maxBounds.z)}.`,
    };
  }

  return { ok: true };
}
