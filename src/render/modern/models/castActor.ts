import {
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import {
  createDriftUrchinModel,
  createInkSquidModel,
  createKrakenModel,
  createKrakenTentacleModel,
  createPinchCrabModel,
  createPipModel,
  createVoltJellyModel,
  type CastModel,
} from "../../cast/index.js";
import type { ModelId } from "../modelManifest.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import { createModernCastMaterialFactory } from "./castMaterials.js";
import { addGroup, addMesh } from "../modelParts.js";
import { disposeObject3DResources } from "../objectResources.js";

/** Models that come from the cast in `src/render/cast/`, which both renderers share. */
const SHARED_CAST_MODEL_IDS = [
  "pip",
  "drift_urchin",
  "pinch_crab",
  "ink_squid",
  "volt_jelly",
  "abyssal_kraken",
  "kraken_tentacle",
] as const;

export type SharedCastModelId = (typeof SHARED_CAST_MODEL_IDS)[number];

export function isSharedCastModelId(
  modelId: ModelId,
): modelId is SharedCastModelId {
  return SHARED_CAST_MODEL_IDS.some((id) => id === modelId);
}

interface SharedCastMountConfig {
  readonly scale: readonly [number, number, number];
  readonly yOffset: number;
  readonly telegraphRadius: number;
  readonly telegraphColor: string;
}

const SHARED_CAST_MOUNT_CONFIG: Readonly<
  Record<SharedCastModelId, SharedCastMountConfig>
> = Object.freeze({
  pip: {
    scale: [0.306, 0.306, 0.306],
    yOffset: 0.4,
    telegraphRadius: 0.38,
    telegraphColor: MODERN_ENTITY_COLORS.pipBody,
  },
  drift_urchin: {
    scale: [0.306, 0.306, 0.306],
    yOffset: 0.44,
    telegraphRadius: 0.4,
    telegraphColor: MODERN_ENTITY_COLORS.urchinBody,
  },
  pinch_crab: {
    scale: [0.34, 0.34, 0.34],
    yOffset: 0.28,
    telegraphRadius: 0.42,
    telegraphColor: MODERN_ENTITY_COLORS.telegraphWarn,
  },
  ink_squid: {
    scale: [0.35, 0.35, 0.35],
    yOffset: 0.44,
    telegraphRadius: 0.42,
    telegraphColor: MODERN_ENTITY_COLORS.inkTrap,
  },
  volt_jelly: {
    scale: [0.36, 0.36, 0.36],
    yOffset: 0.46,
    telegraphRadius: 0.42,
    telegraphColor: MODERN_ENTITY_COLORS.jellyBody,
  },
  abyssal_kraken: {
    scale: [1.02, 1.32, 1.02],
    yOffset: 0.9,
    telegraphRadius: 1.28,
    telegraphColor: MODERN_ENTITY_COLORS.krakenGlow,
  },
  kraken_tentacle: {
    scale: [0.42, 0.42, 0.42],
    yOffset: 0.2,
    telegraphRadius: 0.41,
    telegraphColor: MODERN_ENTITY_COLORS.tentacleDanger,
  },
});

interface BuiltSharedCastActor {
  readonly root: Group;
  readonly castModel: CastModel;
  dispose(): void;
}

/** A posable character that looks along `+Z` and stands on `y = 0`. */
export function buildSharedCastActor(
  modelId: SharedCastModelId,
): BuiltSharedCastActor {
  const root = new Group();
  root.name = modelId;
  const body = addGroup("body", root);
  const telegraph = addGroup("telegraph", root);

  const castModel = createCastModel(modelId);
  const cfg = SHARED_CAST_MOUNT_CONFIG[modelId];
  const holder = new Group();
  holder.name = `${modelId}_cast_holder`;
  // Shared cast models face +X at heading 0; rotate -PI/2 so forward maps to Modern +Z.
  holder.rotation.y = -Math.PI / 2;
  holder.scale.set(...cfg.scale);
  holder.position.set(0, cfg.yOffset, 0);
  holder.add(castModel.root);
  body.add(holder);

  castModel.root.traverse(tagCastMesh);
  addTelegraphHalo(telegraph, cfg.telegraphRadius, cfg.telegraphColor);

  return {
    root,
    castModel,
    dispose() {
      root.removeFromParent();
      castModel.dispose();
      disposeObject3DResources(telegraph);
    },
  };
}

function createCastModel(modelId: SharedCastModelId): CastModel {
  const materials = createModernCastMaterialFactory(modelId);
  switch (modelId) {
    case "pip":
      return createPipModel(materials);
    case "drift_urchin":
      return createDriftUrchinModel(materials, { instancedSpines: true });
    case "pinch_crab":
      return createPinchCrabModel(materials);
    case "ink_squid":
      return createInkSquidModel(materials);
    case "volt_jelly":
      return createVoltJellyModel(materials);
    case "abyssal_kraken":
      return createKrakenModel(materials, { modern: true });
    case "kraken_tentacle":
      return createKrakenTentacleModel(materials, { instanced: true });
  }
}

/** Marks on a material that the views look for on the mesh. */
const MATERIAL_TAGS = ["gossamerFin", "bronzeMap", "volcanicMap"] as const;

function tagCastMesh(part: Object3D): void {
  if (!(part instanceof Mesh)) {
    return;
  }
  const material = part.material as Material;
  const isLight =
    material instanceof MeshBasicMaterial ||
    material.transparent ||
    (material instanceof MeshStandardMaterial &&
      material.emissiveIntensity >= 1.1);
  part.castShadow = !isLight;
  part.receiveShadow = !isLight;
  if (material.userData.characterPart === "glint") {
    enlargeGlint(part);
  }
  for (const tag of MATERIAL_TAGS) {
    if (material.userData[tag] === true) {
      part.userData[tag] = true;
    }
  }
  if (part.name === "kraken_mantle") {
    part.userData.krakenMantle = true;
  }
  if (part.name === "squid_mantle") {
    part.userData.squidMantle = true;
  }
}

/** Times the size of the window light in an eye, which is a mere dot from above. */
const GLINT_SIZE = 1.35;
const FORWARD = new Vector3(1, 0, 0);

/** A larger window light has to lie flat on the round pupil, or its rim hangs in the water. */
function enlargeGlint(glint: Object3D): void {
  const pupil = glint.userData.pupil as
    { readonly x: number; readonly radius: number } | undefined;
  if (pupil === undefined) {
    return;
  }
  const centre = new Vector3(pupil.x, 0, 0);
  // Nearer the middle than the small one, so that the pupil's dark rim stays whole.
  const outward = glint.position
    .clone()
    .sub(centre)
    .normalize()
    .lerp(FORWARD, 0.25)
    .normalize();
  glint.position.copy(centre).addScaledVector(outward, pupil.radius);
  glint.quaternion.setFromUnitVectors(FORWARD, outward);
  glint.scale.y *= GLINT_SIZE;
  glint.scale.z *= GLINT_SIZE;
}

/** A ring on the floor that warns of an attack. Hidden until there is one. */
function addTelegraphHalo(
  telegraph: Group,
  radius: number,
  color: string,
): void {
  const light = new MeshStandardMaterial({
    color,
    roughness: 0.42,
    metalness: 0.08,
    emissive: color,
    emissiveIntensity: 1.4,
    transparent: true,
    opacity: 0.85,
  });
  addMesh(telegraph, new TorusGeometry(radius, 0.025, 4, 14), light, {
    name: "telegraph_ring",
    at: [0, 0.05, 0],
    turn: [Math.PI / 2, 0, 0],
    shadow: "none",
  });
  telegraph.visible = false;
}
