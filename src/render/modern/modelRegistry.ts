import {
  Box3,
  Group,
  SkinnedMesh,
  Vector3,
  type AnimationClip,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import type { CastModel } from "../cast/index.js";
import {
  inspectGlbBuffer,
  parseModelManifest,
  validateModelMetrics,
  type ModelId,
} from "./modelManifest.js";
import {
  buildProceduralModelTemplate,
  buildSharedCastActor,
  disposeObject3DResources,
  findModelSubGroups,
  isSharedCastModelId,
  measureObject3DMetrics,
  type ModelSubGroups,
} from "./proceduralModels.js";

export const DEFAULT_MODEL_MANIFEST_URL = "/assets/models/manifest.json";
/** Mounting waits for the overrides, so a stalled request must not block the Arena. */
export const MODEL_FETCH_TIMEOUT_MS = 5_000;

export interface ParsedGlbAsset {
  readonly scene: Object3D;
  readonly animations: readonly AnimationClip[];
}

export interface ModelInstance {
  readonly modelId: ModelId;
  readonly root: Group;
  readonly isOverride: boolean;
  readonly clips: readonly AnimationClip[];
  readonly subGroups: ModelSubGroups;
  /** Shared posable cast controller when backed by `src/render/cast/` (undefined for .glb overrides or static props). */
  readonly castModel?: CastModel;
  dispose(): void;
}

export interface ModelLoadResult {
  readonly overriddenCount: number;
  readonly warnings: readonly string[];
}

/** Seam hiding procedural 3D sculpts vs optional Zod-validated .glb overrides. */
export interface ModelRegistry {
  load(manifestUrl?: string): Promise<ModelLoadResult>;
  createInstance(modelId: ModelId): ModelInstance;
  dispose(): void;
}

export interface GlbModelRegistryOptions {
  readonly fetchFn?: (input: string) => Promise<Response>;
  readonly parseGlbFn?: (buffer: ArrayBuffer) => Promise<ParsedGlbAsset>;
  readonly onWarning?: (message: string) => void;
}

async function defaultParseGlb(buffer: ArrayBuffer): Promise<ParsedGlbAsset> {
  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(buffer, "");
  return {
    scene: gltf.scene,
    animations: gltf.animations,
  };
}

interface CachedTemplate {
  readonly root: Group;
  readonly isOverride: boolean;
  readonly hasSkinnedMesh: boolean;
  readonly clips: readonly AnimationClip[];
}

function containsSkinnedMesh(root: Object3D): boolean {
  let found = false;
  root.traverse((obj) => {
    if (obj instanceof SkinnedMesh) {
      found = true;
    }
  });
  return found;
}

function normalizeOverridePivot(
  scene: Object3D,
  scale = 1,
  yOffset = 0,
): Group {
  const wrapper = new Group();
  wrapper.add(scene);
  if (scale !== 1) {
    scene.scale.multiplyScalar(scale);
  }
  wrapper.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene);
  if (!box.isEmpty()) {
    const center = new Vector3();
    box.getCenter(center);
    scene.position.x -= center.x;
    scene.position.z -= center.z;
    scene.position.y += -box.min.y + yOffset;
  }
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

/**
 * Default ModelRegistry backed by 23 procedural sculptural templates and
 * optional plain uncompressed .glb overrides via /assets/models/manifest.json.
 */
export class GlbModelRegistry implements ModelRegistry {
  private readonly fetchFn: ((input: string) => Promise<Response>) | undefined;
  private readonly parseGlbFn: (buffer: ArrayBuffer) => Promise<ParsedGlbAsset>;
  private readonly onWarning: ((message: string) => void) | undefined;

  private readonly proceduralCache = new Map<ModelId, CachedTemplate>();
  private readonly overrideCache = new Map<ModelId, CachedTemplate>();
  private disposed = false;

  constructor(options: GlbModelRegistryOptions = {}) {
    this.fetchFn =
      options.fetchFn ??
      (typeof fetch === "function"
        ? (url: string) =>
            fetch(url, { signal: AbortSignal.timeout(MODEL_FETCH_TIMEOUT_MS) })
        : undefined);
    this.parseGlbFn = options.parseGlbFn ?? defaultParseGlb;
    this.onWarning = options.onWarning;
  }

  private warn(message: string): void {
    this.onWarning?.(message);
  }

  async load(
    manifestUrl = DEFAULT_MODEL_MANIFEST_URL,
  ): Promise<ModelLoadResult> {
    if (this.disposed) {
      return { overriddenCount: 0, warnings: [] };
    }
    this.clearOverrides();

    if (this.fetchFn === undefined) {
      const msg = "fetch unavailable; using procedural 3D models.";
      this.warn(msg);
      return { overriddenCount: 0, warnings: [msg] };
    }

    let rawJson: unknown;
    try {
      const response = await this.fetchFn(manifestUrl);
      if (!response.ok) {
        const msg = `Model manifest "${manifestUrl}" returned HTTP ${String(response.status)}; using procedural 3D models.`;
        this.warn(msg);
        return { overriddenCount: 0, warnings: [msg] };
      }
      rawJson = (await response.json()) as unknown;
    } catch (err) {
      const detail = err instanceof Error ? err.message : "unknown error";
      const msg = `Failed to load model manifest "${manifestUrl}" (${detail}); using procedural 3D models.`;
      this.warn(msg);
      return { overriddenCount: 0, warnings: [msg] };
    }

    const parsed = parseModelManifest(rawJson);
    const warnings = [...parsed.warnings];

    const isDisposed = (): boolean => this.disposed;
    for (const [modelId, entry] of Object.entries(parsed.validModels) as [
      ModelId,
      (
        | {
            readonly src: string;
            readonly scale?: number;
            readonly yOffset?: number;
          }
        | undefined
      ),
    ][]) {
      if (entry === undefined || isDisposed()) {
        continue;
      }
      try {
        const glbResp = await this.fetchFn(entry.src);
        if (!glbResp.ok) {
          warnings.push(
            `Model "${modelId}" override "${entry.src}" returned HTTP ${String(glbResp.status)}; falling back.`,
          );
          continue;
        }
        const buffer = await glbResp.arrayBuffer();
        const headerCheck = inspectGlbBuffer(buffer);
        if (!headerCheck.ok) {
          warnings.push(
            `Model "${modelId}" rejected: ${headerCheck.reason ?? "invalid .glb"}; falling back.`,
          );
          continue;
        }

        const asset = await this.parseGlbFn(buffer);
        if (isDisposed()) {
          disposeObject3DResources(asset.scene);
          break;
        }
        const normalized = normalizeOverridePivot(
          asset.scene,
          entry.scale,
          entry.yOffset,
        );
        normalized.name = modelId;

        const metrics = measureObject3DMetrics(normalized);
        const metricCheck = validateModelMetrics(modelId, metrics);
        if (!metricCheck.ok) {
          disposeObject3DResources(normalized);
          warnings.push(
            `${metricCheck.reason ?? "Model over budget"} Falling back.`,
          );
          continue;
        }

        this.overrideCache.set(modelId, {
          root: normalized,
          isOverride: true,
          hasSkinnedMesh: containsSkinnedMesh(normalized),
          clips: [...asset.animations],
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : "parse error";
        warnings.push(
          `Failed loading .glb override for "${modelId}" (${detail}); falling back.`,
        );
      }
    }

    for (const w of warnings) {
      this.warn(w);
    }

    return {
      overriddenCount: this.overrideCache.size,
      warnings,
    };
  }

  hasOverride(modelId: ModelId): boolean {
    return this.overrideCache.has(modelId);
  }

  createInstance(modelId: ModelId): ModelInstance {
    let template = this.overrideCache.get(modelId);
    if (template === undefined && isSharedCastModelId(modelId)) {
      const actor = buildSharedCastActor(modelId);
      return {
        modelId,
        root: actor.root,
        isOverride: false,
        clips: [],
        subGroups: findModelSubGroups(actor.root),
        castModel: actor.castModel,
        dispose: () => {
          actor.dispose();
        },
      };
    }
    if (template === undefined) {
      template = this.proceduralCache.get(modelId);
      if (template === undefined) {
        template = {
          root: buildProceduralModelTemplate(modelId),
          isOverride: false,
          hasSkinnedMesh: false,
          clips: [],
        };
        if (!this.disposed) {
          this.proceduralCache.set(modelId, template);
        }
      }
    }

    let cloned: Group;
    if (template.hasSkinnedMesh) {
      const wrapper = new Group();
      wrapper.name = modelId;
      wrapper.add(SkeletonUtils.clone(template.root));
      cloned = wrapper;
    } else {
      cloned = template.root.clone(true);
    }
    return {
      modelId,
      root: cloned,
      isOverride: template.isOverride,
      clips: template.clips,
      subGroups: findModelSubGroups(cloned),
      dispose: () => {
        cloned.removeFromParent();
      },
    };
  }

  private clearOverrides(): void {
    for (const entry of this.overrideCache.values()) {
      disposeObject3DResources(entry.root);
    }
    this.overrideCache.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.clearOverrides();
    for (const entry of this.proceduralCache.values()) {
      disposeObject3DResources(entry.root);
    }
    this.proceduralCache.clear();
  }
}
