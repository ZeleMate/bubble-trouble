import {
  Box3,
  Group,
  SkinnedMesh,
  Vector3,
  type AnimationClip,
  type Object3D,
} from "three";
import {
  inspectGlbBuffer,
  parseModelManifest,
  validateModelMetrics,
  type ModelId,
  type ModelOverrideEntry,
} from "../modelManifest.js";
import {
  disposeObject3DResources,
  measureObject3DMetrics,
} from "../objectResources.js";

export interface ParsedGlbAsset {
  readonly scene: Object3D;
  readonly animations: readonly AnimationClip[];
}

/** A checked .glb file that takes the place of a built-in model. */
export interface ModelOverride {
  readonly root: Group;
  readonly hasSkinnedMesh: boolean;
  readonly clips: readonly AnimationClip[];
}

export interface GlbSource {
  readonly fetchFn: (input: string) => Promise<Response>;
  readonly parseGlbFn: (buffer: ArrayBuffer) => Promise<ParsedGlbAsset>;
}

/**
 * Load the models that the manifest names. One that is missing, unsafe or over its budget is left
 * out with a warning, so that a bad file never stops the game.
 */
export async function loadGlbOverrides(
  manifestUrl: string,
  source: GlbSource,
  isCancelled: () => boolean,
): Promise<{
  readonly overrides: ReadonlyMap<ModelId, ModelOverride>;
  readonly warnings: readonly string[];
}> {
  const overrides = new Map<ModelId, ModelOverride>();
  const manifest = await fetchManifest(manifestUrl, source);
  if ("problem" in manifest) {
    const warning = `${manifest.problem}; using procedural 3D models.`;
    return { overrides, warnings: [warning] };
  }
  const { validModels, warnings: rejected } = parseModelManifest(manifest.json);
  const warnings = [...rejected];
  for (const [id, entry] of Object.entries(validModels)) {
    if (isCancelled()) {
      break;
    }
    const modelId = id as ModelId;
    try {
      const loaded = await loadOverride(modelId, entry, source);
      if ("problem" in loaded) {
        warnings.push(loaded.problem);
      } else {
        overrides.set(modelId, loaded);
      }
    } catch (err) {
      warnings.push(
        `Failed loading .glb override for "${modelId}" (${reasonOf(err, "parse error")}); falling back.`,
      );
    }
  }
  return { overrides, warnings };
}

interface Problem {
  readonly problem: string;
}

function reasonOf(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

async function fetchManifest(
  url: string,
  { fetchFn }: GlbSource,
): Promise<{ readonly json: unknown } | Problem> {
  try {
    const response = await fetchFn(url);
    return response.ok
      ? { json: await response.json() }
      : {
          problem: `Model manifest "${url}" returned HTTP ${String(response.status)}`,
        };
  } catch (err) {
    return {
      problem: `Failed to load model manifest "${url}" (${reasonOf(err, "unknown error")})`,
    };
  }
}

async function loadOverride(
  modelId: ModelId,
  { src, scale, yOffset }: ModelOverrideEntry,
  { fetchFn, parseGlbFn }: GlbSource,
): Promise<ModelOverride | Problem> {
  const response = await fetchFn(src);
  if (!response.ok) {
    return {
      problem: `Model "${modelId}" override "${src}" returned HTTP ${String(response.status)}; falling back.`,
    };
  }
  const buffer = await response.arrayBuffer();
  const header = inspectGlbBuffer(buffer);
  if (!header.ok) {
    return {
      problem: `Model "${modelId}" rejected: ${header.reason ?? "invalid .glb"}; falling back.`,
    };
  }
  const { scene, animations } = await parseGlbFn(buffer);
  const root = standOnFloor(scene, scale, yOffset);
  root.name = modelId;
  const check = validateModelMetrics(modelId, measureObject3DMetrics(root));
  if (!check.ok) {
    disposeObject3DResources(root);
    return {
      problem: `${check.reason ?? "Model over budget"} Falling back.`,
    };
  }
  return {
    root,
    hasSkinnedMesh: containsSkinnedMesh(root),
    clips: [...animations],
  };
}

/** Put the middle of the model over the origin and its lowest point on the floor. */
function standOnFloor(scene: Object3D, scale = 1, yOffset = 0): Group {
  const wrapper = new Group();
  wrapper.add(scene);
  if (scale !== 1) {
    scene.scale.multiplyScalar(scale);
  }
  wrapper.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene);
  if (!box.isEmpty()) {
    const center = box.getCenter(new Vector3());
    scene.position.x -= center.x;
    scene.position.z -= center.z;
    scene.position.y += -box.min.y + yOffset;
  }
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

function containsSkinnedMesh(root: Object3D): boolean {
  let found = false;
  root.traverse((part) => {
    found ||= part instanceof SkinnedMesh;
  });
  return found;
}
