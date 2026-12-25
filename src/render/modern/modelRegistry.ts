import { Group, type AnimationClip } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import type { CastModel } from "../cast/index.js";
import type { ModelId } from "./modelManifest.js";
import { buildSharedCastActor } from "./models/castActor.js";
import {
  loadGlbOverrides,
  type GlbSource,
  type ModelOverride,
  type ParsedGlbAsset,
} from "./models/glbOverrides.js";
import { findModelSubGroups, type ModelSubGroups } from "./modelParts.js";
import { disposeObject3DResources } from "./objectResources.js";
import { buildPropModel, type PropModelId } from "./models/propModels.js";
import { isSharedCastModelId } from "./models/sharedCast.js";

export const DEFAULT_MODEL_MANIFEST_URL = "/assets/models/manifest.json";
/** Mounting waits for the overrides, so a stalled request must not block the Arena. */
const MODEL_FETCH_TIMEOUT_MS = 5_000;

export interface ModelInstance {
  readonly modelId: ModelId;
  readonly root: Group;
  readonly isOverride: boolean;
  readonly clips: readonly AnimationClip[];
  readonly subGroups: ModelSubGroups;
  /** Poses the character. Undefined for .glb overrides and for things that are not alive. */
  readonly castModel?: CastModel;
  dispose(): void;
}

export interface ModelLoadResult {
  readonly overriddenCount: number;
  readonly warnings: readonly string[];
}

/** Where all models of the Modern renderer come from: our own sculpts, or .glb files instead. */
export interface ModelRegistry {
  /** Look for .glb files. Without this call, or without any files, all models are our own. */
  load(manifestUrl?: string): Promise<ModelLoadResult>;
  createInstance(modelId: ModelId): ModelInstance;
  dispose(): void;
}

export interface GlbModelRegistryOptions {
  readonly fetchFn?: GlbSource["fetchFn"];
  readonly parseGlbFn?: GlbSource["parseGlbFn"];
  readonly onWarning?: (message: string) => void;
}

async function parseGlb(buffer: ArrayBuffer): Promise<ParsedGlbAsset> {
  const { scene, animations } = await new GLTFLoader().parseAsync(buffer, "");
  return { scene, animations };
}

export class GlbModelRegistry implements ModelRegistry {
  private readonly fetchFn: GlbSource["fetchFn"] | undefined;
  private readonly parseGlbFn: GlbSource["parseGlbFn"];
  private readonly onWarning: ((message: string) => void) | undefined;

  /** Instances of a prop share its geometry and materials. */
  private readonly props = new Map<PropModelId, Group>();
  private overrides: ReadonlyMap<ModelId, ModelOverride> = new Map();
  private disposed = false;
  private loads = 0;

  constructor(options: GlbModelRegistryOptions = {}) {
    this.fetchFn =
      options.fetchFn ??
      (typeof fetch === "function"
        ? (url: string) =>
            fetch(url, { signal: AbortSignal.timeout(MODEL_FETCH_TIMEOUT_MS) })
        : undefined);
    this.parseGlbFn = options.parseGlbFn ?? parseGlb;
    this.onWarning = options.onWarning;
  }

  async load(
    manifestUrl = DEFAULT_MODEL_MANIFEST_URL,
  ): Promise<ModelLoadResult> {
    if (this.disposed) {
      return { overriddenCount: 0, warnings: [] };
    }
    const { fetchFn, parseGlbFn } = this;
    this.clearOverrides();
    this.loads += 1;
    const load = this.loads;
    // Another call or the end of this registry makes what is still on its way useless.
    const isOutdated = (): boolean => this.disposed || load !== this.loads;
    const { overrides, warnings } =
      fetchFn === undefined
        ? {
            overrides: new Map<ModelId, ModelOverride>(),
            warnings: ["fetch unavailable; using procedural 3D models."],
          }
        : await loadGlbOverrides(
            manifestUrl,
            { fetchFn, parseGlbFn },
            isOutdated,
          );
    if (isOutdated()) {
      freeOverrides(overrides);
    } else {
      this.overrides = overrides;
    }
    for (const warning of warnings) {
      this.onWarning?.(warning);
    }
    return { overriddenCount: this.overrides.size, warnings };
  }

  hasOverride(modelId: ModelId): boolean {
    return this.overrides.has(modelId);
  }

  createInstance(modelId: ModelId): ModelInstance {
    const override = this.overrides.get(modelId);
    if (override !== undefined) {
      return copyOf(modelId, cloneOverride(modelId, override), override);
    }
    if (isSharedCastModelId(modelId)) {
      const actor = buildSharedCastActor(modelId);
      return {
        modelId,
        isOverride: false,
        clips: [],
        subGroups: findModelSubGroups(actor.root),
        ...actor,
      };
    }
    return copyOf(modelId, this.propOf(modelId).clone(true));
  }

  private propOf(modelId: PropModelId): Group {
    const known = this.props.get(modelId);
    if (known !== undefined) {
      return known;
    }
    const prop = buildPropModel(modelId);
    if (!this.disposed) {
      this.props.set(modelId, prop);
    }
    return prop;
  }

  private clearOverrides(): void {
    freeOverrides(this.overrides);
    this.overrides = new Map();
  }

  dispose(): void {
    this.disposed = true;
    this.clearOverrides();
    for (const prop of this.props.values()) {
      disposeObject3DResources(prop);
    }
    this.props.clear();
  }
}

function freeOverrides(overrides: ReadonlyMap<ModelId, ModelOverride>): void {
  for (const { root } of overrides.values()) {
    disposeObject3DResources(root);
  }
}

/** An instance that shares its geometry and materials with others, so it must not free them. */
function copyOf(
  modelId: ModelId,
  root: Group,
  override?: ModelOverride,
): ModelInstance {
  return {
    modelId,
    root,
    isOverride: override !== undefined,
    clips: override?.clips ?? [],
    subGroups: findModelSubGroups(root),
    dispose() {
      root.removeFromParent();
    },
  };
}

/** A plain copy of a skinned mesh would still follow the bones of the first one. */
function cloneOverride(
  modelId: ModelId,
  { root, hasSkinnedMesh }: ModelOverride,
): Group {
  if (!hasSkinnedMesh) {
    return root.clone(true);
  }
  const wrapper = new Group();
  wrapper.name = modelId;
  wrapper.add(SkeletonUtils.clone(root));
  return wrapper;
}
