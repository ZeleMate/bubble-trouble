import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PearlLetter } from "../../sim/index.js";
import {
  createDriftUrchinModel,
  createInkSquidModel,
  createKrakenModel,
  createKrakenTentacleModel,
  createPinchCrabModel,
  createPipModel,
  createVoltJellyModel,
  type CastMaterialFactory,
  type CastModel,
  type CastSurface,
} from "../cast/index.js";
import type { ModelAssetMetrics, ModelId } from "./modelManifest.js";
import {
  DYNAMITE_HULLS,
  MODERN_ENTITY_COLORS,
  PEARL_GLOW,
} from "./palette3d.js";
import {
  createFloorSlabGeometry,
  createInnerWallGeometry,
  createKerbGeometry,
} from "./ruinGeometry.js";

/** Named procedural/override sub-groups driven per frame by ModernRenderer. */
export interface ModelSubGroups {
  readonly body: Group | null;
  readonly limbs: Group | null;
  readonly telegraph: Group | null;
  readonly armorPlates: Group | null;
  readonly eyes: Group | null;
  readonly tentacles: Group | null;
}

const TEXTURE_PROP_NAMES = [
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "emissiveMap",
  "aoMap",
  "alphaMap",
] as const;

function stdMat(
  color: string,
  opts: {
    readonly roughness?: number;
    readonly metalness?: number;
    readonly emissive?: string;
    readonly emissiveIntensity?: number;
    readonly transparent?: boolean;
    readonly opacity?: number;
    readonly depthWrite?: boolean;
    readonly flatShading?: boolean;
    readonly side?: typeof DoubleSide;
  } = {},
): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.08,
    ...(opts.emissive !== undefined ? { emissive: opts.emissive } : {}),
    ...(opts.emissiveIntensity !== undefined
      ? { emissiveIntensity: opts.emissiveIntensity }
      : {}),
    ...(opts.transparent !== undefined
      ? { transparent: opts.transparent }
      : {}),
    ...(opts.opacity !== undefined ? { opacity: opts.opacity } : {}),
    ...(opts.depthWrite !== undefined ? { depthWrite: opts.depthWrite } : {}),
    ...(opts.flatShading !== undefined
      ? { flatShading: opts.flatShading }
      : {}),
    ...(opts.side !== undefined ? { side: opts.side } : {}),
  });
}

function makeSubGroup(name: string, parent: Group): Group {
  const g = new Group();
  g.name = name;
  parent.add(g);
  return g;
}

function addMesh(
  parent: Object3D,
  geometry: BufferGeometry,
  material: Material,
  pos: readonly [number, number, number] = [0, 0, 0],
  rot: readonly [number, number, number] = [0, 0, 0],
  castShadow = true,
  receiveShadow = true,
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * Construct a parametric sculpted sphere with explicitly welded UV-seam normals
 * (`j = 0` and `j = widthSegs`) so closed organic hulls have zero dark longitudinal seams.
 */
export function createSculptedSphereGeometry(
  rx: number,
  ry: number,
  rz: number,
  widthSegs: number,
  heightSegs: number,
  deformFn?: (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    theta: number,
    phi: number,
  ) => readonly [number, number, number],
  maxPhiRatio = 1,
): BufferGeometry {
  const wSegs = Math.max(6, Math.floor(widthSegs));
  const hSegs = Math.max(4, Math.floor(heightSegs));
  const stride = wSegs + 1;
  const ringCount = hSegs + 1;
  const positions = new Float32Array(ringCount * stride * 3);
  const uvs = new Float32Array(ringCount * stride * 2);
  const indices: number[] = [];

  for (let i = 0; i <= hSegs; i += 1) {
    const v = i / hSegs;
    const theta = v * Math.PI * maxPhiRatio;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let j = 0; j <= wSegs; j += 1) {
      const seamWrap = j === wSegs;
      const u = seamWrap ? 1 : j / wSegs;
      const phi = seamWrap ? 0 : u * Math.PI * 2;
      const bx = rx * sinT * Math.cos(phi);
      const by = ry * cosT;
      const bz = rz * sinT * Math.sin(phi);
      const [dx, dy, dz] =
        deformFn !== undefined
          ? deformFn(bx, by, bz, u, v, theta, phi)
          : [bx, by, bz];

      const idx = i * stride + j;
      positions[idx * 3] = dx;
      positions[idx * 3 + 1] = dy;
      positions[idx * 3 + 2] = dz;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let i = 0; i < hSegs; i += 1) {
    for (let j = 0; j < wSegs; j += 1) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld seam normals so u = 0 and u = 1 vertices match across the wrap boundary.
  const normAttr = geo.getAttribute("normal");
  if (normAttr instanceof BufferAttribute) {
    for (let i = 0; i <= hSegs; i += 1) {
      const first = i * stride;
      const last = i * stride + wSegs;
      const nx = normAttr.getX(first) + normAttr.getX(last);
      const ny = normAttr.getY(first) + normAttr.getY(last);
      const nz = normAttr.getZ(first) + normAttr.getZ(last);
      const len = Math.hypot(nx, ny, nz) || 1;
      normAttr.setXYZ(first, nx / len, ny / len, nz / len);
      normAttr.setXYZ(last, nx / len, ny / len, nz / len);
    }
    normAttr.needsUpdate = true;
  }
  return geo;
}

function addTelegraphHalo(
  telegraph: Group,
  radius = 0.4,
  color?: string,
): void {
  const ring = addMesh(
    telegraph,
    new TorusGeometry(radius, 0.025, 4, 14),
    stdMat(color ?? MODERN_ENTITY_COLORS.telegraphWarn, {
      emissive: color ?? MODERN_ENTITY_COLORS.telegraphWarn,
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.85,
    }),
    [0, 0.05, 0],
    [Math.PI / 2, 0, 0],
    false,
    false,
  );
  ring.name = "telegraph_ring";
  telegraph.visible = false;
}

/** Creature & boss ModelIds built live from the shared posable models in `src/render/cast/`. */
export const SHARED_CAST_MODEL_IDS = [
  "pip",
  "drift_urchin",
  "pinch_crab",
  "ink_squid",
  "volt_jelly",
  "abyssal_kraken",
  "kraken_tentacle",
] as const;

export type SharedCastModelId = (typeof SHARED_CAST_MODEL_IDS)[number];

const SHARED_CAST_MODEL_SET: ReadonlySet<string> = new Set<string>(
  SHARED_CAST_MODEL_IDS,
);

/** Type guard for creature/boss models backed by the shared posable cast. */
export function isSharedCastModelId(
  modelId: ModelId,
): modelId is SharedCastModelId {
  return SHARED_CAST_MODEL_SET.has(modelId);
}

const CHARACTER_MODEL_IDS: ReadonlySet<ModelId> = new Set<ModelId>([
  "pip",
  "drift_urchin",
  "pinch_crab",
  "ink_squid",
  "volt_jelly",
]);

/** What a surface of Pip or an Enemy is, for the light that it brings along. */
export type CharacterPart = "body" | "eye" | "glint";

/** Fins and glowing parts have a light of their own already. */
const CHARACTER_PARTS: Readonly<
  Partial<Record<CastSurface["role"], CharacterPart>>
> = {
  skin: "body",
  shell: "body",
  spine: "body",
  bubble: "body",
  eye: "eye",
  glint: "glint",
};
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

/**
 * Turn a renderer-neutral `CastSurface` into a Modern PBR material tailored for WebGPU/WebGL2
 * lighting, backlit translucent fins, clearcoat shells, and selective HDR bloom.
 */
export function createModernCastMaterialFactory(
  modelId: SharedCastModelId,
): CastMaterialFactory {
  const create = createPlainCastMaterialFactory(modelId);
  if (!CHARACTER_MODEL_IDS.has(modelId)) {
    return create;
  }
  return (surface) => {
    const material = create(surface);
    material.userData.characterPart = CHARACTER_PARTS[surface.role];
    return material;
  };
}

function createPlainCastMaterialFactory(
  modelId: SharedCastModelId,
): CastMaterialFactory {
  return (surface: CastSurface): Material => {
    const opacity = surface.opacity ?? 1;
    const isTranslucent = opacity < 1;
    const baseColor = surface.vertexColors === true ? "#ffffff" : surface.color;
    const vertexColors = surface.vertexColors === true;

    if (surface.role === "glint") {
      return new MeshBasicMaterial({
        color: baseColor,
        vertexColors,
        ...(isTranslucent ? { transparent: true, opacity } : {}),
      });
    }

    if (surface.role === "glow") {
      const mat = new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: 0.2,
        metalness: 0.04,
        emissive: surface.vertexColors === true ? "#ff7a1c" : surface.color,
        emissiveIntensity: modelId === "abyssal_kraken" ? 1.65 : 1.35,
        ...(isTranslucent
          ? { transparent: true, opacity, depthWrite: false }
          : {}),
      });
      return mat;
    }

    if (surface.role === "fin") {
      const mat = new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: 0.26,
        metalness: 0.04,
        emissive: surface.color,
        emissiveIntensity: 0.32,
        transparent: true,
        opacity: 0.84,
        depthWrite: false,
        side: DoubleSide,
      });
      mat.userData.gossamerFin = true;
      return mat;
    }

    if (surface.role === "eye") {
      const isMoltenEye =
        modelId === "abyssal_kraken" &&
        (surface.color === "#ffbe28" || surface.color === "#ffe038");
      return new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: 0.1,
        metalness: 0.06,
        ...(isMoltenEye
          ? { emissive: "#ff9e18", emissiveIntensity: 1.25 }
          : {}),
      });
    }

    if (surface.role === "shell") {
      if (modelId === "pinch_crab") {
        return new MeshPhysicalMaterial({
          color: baseColor,
          vertexColors,
          roughness: 0.24,
          metalness: 0.12,
          clearcoat: 0.72,
          clearcoatRoughness: 0.16,
        });
      }
      const isGoldTrim =
        modelId === "abyssal_kraken" &&
        surface.color.toLowerCase() === "#d49a3a";
      const mat = new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: isGoldTrim ? 0.28 : 0.38,
        metalness: isGoldTrim ? 0.88 : 0.24,
      });
      if (isGoldTrim) {
        mat.userData.bronzeMap = true;
      } else if (modelId === "abyssal_kraken" && !vertexColors) {
        mat.userData.volcanicMap = true;
      }
      if (modelId === "abyssal_kraken" && !isGoldTrim) {
        mat.userData.krakenHide = true;
      }
      return mat;
    }

    if (surface.role === "spine") {
      const isUrchin = modelId === "drift_urchin";
      const mat = new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: isUrchin ? 0.24 : 0.3,
        metalness: isUrchin ? 0.14 : 0.24,
        ...(isUrchin ? { emissive: "#7c1248", emissiveIntensity: 0.34 } : {}),
      });
      mat.userData.krakenHide = modelId === "abyssal_kraken";
      return mat;
    }

    // Default: "skin" or "bubble"
    const mat = new MeshStandardMaterial({
      color: baseColor,
      vertexColors,
      roughness: Math.max(0.14, 0.56 - surface.gloss * 0.38),
      metalness: 0.06,
      ...(isTranslucent
        ? {
            transparent: true,
            opacity,
            depthWrite: false,
            side: DoubleSide,
            emissive: surface.color,
            emissiveIntensity: 0.35,
          }
        : modelId === "pip"
          ? { emissive: "#5e2900", emissiveIntensity: 0.16 }
          : modelId === "ink_squid"
            ? { emissive: "#38d8ff", emissiveIntensity: 0.18 }
            : {}),
    });
    mat.userData.krakenHide =
      (modelId === "abyssal_kraken" || modelId === "kraken_tentacle") &&
      !isTranslucent;
    return mat;
  };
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

export interface BuiltSharedCastActor {
  readonly root: Group;
  readonly castModel: CastModel;
  dispose(): void;
}

/**
 * Instantiate one live posable Modern 3D creature/boss backed by the shared cast in `src/render/cast/`.
 * Oriented with forward along `+Z` (matching Modern's `yawForCardinalDir`) and grounded cleanly on `y = 0`.
 */
export function buildSharedCastActor(
  modelId: SharedCastModelId,
): BuiltSharedCastActor {
  const root = new Group();
  root.name = modelId;
  const body = makeSubGroup("body", root);
  const telegraph = makeSubGroup("telegraph", root);

  const factory = createModernCastMaterialFactory(modelId);
  let castModel: CastModel;
  switch (modelId) {
    case "pip":
      castModel = createPipModel(factory);
      break;
    case "drift_urchin":
      castModel = createDriftUrchinModel(factory, { instancedSpines: true });
      break;
    case "pinch_crab":
      castModel = createPinchCrabModel(factory);
      break;
    case "ink_squid":
      castModel = createInkSquidModel(factory);
      break;
    case "volt_jelly":
      castModel = createVoltJellyModel(factory);
      break;
    case "abyssal_kraken":
      castModel = createKrakenModel(factory, { modern: true });
      break;
    case "kraken_tentacle":
      castModel = createKrakenTentacleModel(factory, { instanced: true });
      break;
  }

  const cfg = SHARED_CAST_MOUNT_CONFIG[modelId];
  const holder = new Group();
  holder.name = `${modelId}_cast_holder`;
  // Shared cast models face +X at heading 0; rotate -PI/2 so forward maps to Modern +Z.
  holder.rotation.y = -Math.PI / 2;
  holder.scale.set(cfg.scale[0], cfg.scale[1], cfg.scale[2]);
  holder.position.set(0, cfg.yOffset, 0);
  holder.add(castModel.root);
  body.add(holder);

  // Configure shadow flags and Modern material upgrade tags cleanly on cast meshes.
  castModel.root.traverse((obj) => {
    if (!(obj instanceof Mesh)) {
      return;
    }
    const mat = obj.material as Material | Material[];
    const primary = Array.isArray(mat) ? mat[0] : mat;
    const isTransparentOrGlow =
      primary instanceof MeshBasicMaterial ||
      primary?.transparent === true ||
      (primary instanceof MeshStandardMaterial &&
        primary.emissiveIntensity >= 1.1);
    obj.castShadow = !isTransparentOrGlow;
    obj.receiveShadow = !isTransparentOrGlow;
    if (primary?.userData.characterPart === "glint") {
      enlargeGlint(obj);
    }
    if (primary?.userData.gossamerFin === true) {
      obj.userData.gossamerFin = true;
    }
    if (primary?.userData.bronzeMap === true) {
      obj.userData.bronzeMap = true;
    }
    if (primary?.userData.volcanicMap === true) {
      obj.userData.volcanicMap = true;
    }
    if (obj.name === "kraken_mantle") {
      obj.userData.krakenMantle = true;
    }
    if (obj.name === "squid_mantle") {
      obj.userData.squidMantle = true;
    }
  });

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

function buildInkTrap(): Group {
  const root = new Group();
  root.name = "ink_trap";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);

  const orbMat = stdMat(MODERN_ENTITY_COLORS.inkTrapCore, {
    roughness: 0.25,
    emissive: MODERN_ENTITY_COLORS.inkTrap,
    emissiveIntensity: 1.1,
  });
  const ringMat = stdMat(MODERN_ENTITY_COLORS.inkTrap, {
    emissive: MODERN_ENTITY_COLORS.inkTrap,
    emissiveIntensity: 1.3,
  });

  addMesh(body, new SphereGeometry(0.22, 10, 8), orbMat, [0, 0.24, 0]);
  addMesh(
    limbs,
    new TorusGeometry(0.3, 0.035, 6, 14),
    ringMat,
    [0, 0.24, 0],
    [Math.PI / 3, 0.3, 0],
    false,
  );
  return root;
}

function buildBubbleTemplate(
  id:
    "bubble_clear" | "bubble_bounce_1" | "bubble_bounce_2" | "bubble_bounce_3",
  color: string,
  pipCount: number,
): Group {
  const root = new Group();
  root.name = id;
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);

  const isClear = id === "bubble_clear";
  const shellMat = stdMat(color, {
    roughness: 0.32,
    metalness: 0,
  });
  // The rings orbit outside the solid shell, so a Bounce Bubble's shell is smaller.
  const shellGeo = new SphereGeometry(isClear ? 0.44 : 0.4, 36, 24);
  const shell = addMesh(
    body,
    shellGeo,
    shellMat,
    [0, 0.44, 0],
    [0, 0, 0],
    false,
    false,
  );
  shell.name = "bubble_shell";

  if (pipCount > 0) {
    limbs.position.set(0, 0.44, 0);

    const ringColor =
      pipCount === 1 ? "#B8D6EE" : pipCount === 2 ? "#D4B4EC" : "#D8A444";
    const ringEmissive =
      pipCount === 1 ? "#2D78B8" : pipCount === 2 ? "#6F32A8" : "#9E6A18";
    const ringMat = stdMat(ringColor, {
      roughness: 0.26,
      metalness: 0.86,
      emissive: ringEmissive,
      emissiveIntensity: 0.32,
      flatShading: true,
    });

    const ringSpecs: readonly {
      readonly radius: number;
      readonly tube: number;
      readonly tubularSegments: number;
      readonly rot: readonly [number, number, number];
    }[] = (
      [
        [0.68, 0, 0.42],
        [-0.64, 0.85, -0.38],
        [0.18, -0.7, 1.05],
      ] as const
    )
      .slice(0, pipCount)
      .map((rot) => ({
        radius: 0.418,
        tube: 0.026,
        tubularSegments: 20,
        rot,
      }));

    for (let i = 0; i < ringSpecs.length; i += 1) {
      const spec = ringSpecs[i];
      if (spec === undefined) continue;
      const ring = addMesh(
        limbs,
        new TorusGeometry(spec.radius, spec.tube, 4, spec.tubularSegments),
        ringMat,
        [0, 0, 0],
        spec.rot,
        false,
        false,
      );
      ring.name = `bounce_pip_${String(i + 1)}`;
      ring.userData.bronzeMap = true;
    }
  }
  return root;
}

function buildDynamite(
  id: "dynamite_std" | "dynamite_super",
  isSuper: boolean,
): Group {
  const root = new Group();
  root.name = id;
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const telegraph = makeSubGroup("telegraph", root);

  const hullRadius = isSuper ? 0.35 : 0.33;
  const centerY = 0.38;

  const hullColor = DYNAMITE_HULLS[id];
  const hullMat = stdMat(hullColor, {
    roughness: 0.34,
    metalness: 0,
    emissive: hullColor,
    emissiveIntensity: PEARL_GLOW * 2,
  });
  const ironMat = stdMat("#242B36", { roughness: 0.44, metalness: 0.74 });
  const ventMat = stdMat(MODERN_ENTITY_COLORS.dynamiteSpark, {
    roughness: 0.22,
    emissive: MODERN_ENTITY_COLORS.dynamiteSpark,
    emissiveIntensity: 1.55,
    flatShading: true,
  });
  const cordMat = stdMat("#6E5438", { roughness: 0.78, metalness: 0.05 });
  const sparkMat = stdMat(MODERN_ENTITY_COLORS.dynamiteSpark, {
    emissive: MODERN_ENTITY_COLORS.dynamiteSpark,
    emissiveIntensity: 2.2,
    flatShading: true,
  });

  const hull = addMesh(body, new SphereGeometry(hullRadius, 16, 10), hullMat, [
    0,
    centerY,
    0,
  ]);
  hull.name = "mine_hull";

  const band = addMesh(
    body,
    new CylinderGeometry(
      hullRadius + 0.018,
      hullRadius + 0.018,
      0.055,
      16,
      1,
      true,
    ),
    ironMat,
    [0, centerY, 0],
  );
  band.name = "mine_brass_band";
  band.userData.bronzeMap = true;

  // 4 glowing equatorial pressure vents merged into one mesh
  const ventGeos: BufferGeometry[] = [];
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    const vg = new OctahedronGeometry(0.064, 0);
    vg.scale(0.95, 0.78, 0.95);
    vg.translate(
      Math.cos(a) * (hullRadius - 0.006),
      centerY,
      Math.sin(a) * (hullRadius - 0.006),
    );
    ventGeos.push(vg);
  }
  const vents = addMesh(
    body,
    mergeGeometries(ventGeos, false),
    ventMat,
    [0, 0, 0],
    [0, 0, 0],
    false,
    false,
  );
  for (const g of ventGeos) g.dispose();
  vents.name = "mine_ember_vents";

  // 6 bolted contact horns (4 equatorial diagonals + 2 upper shoulders)
  const hornGeos: BufferGeometry[] = [];
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const hg = new ConeGeometry(0.038, 0.1, 5);
    hg.rotateZ(-Math.PI / 2);
    hg.rotateY(-a);
    hg.translate(
      Math.cos(a) * (hullRadius + 0.035),
      centerY,
      Math.sin(a) * (hullRadius + 0.035),
    );
    hornGeos.push(hg);
  }
  for (const sign of [-1, 1] as const) {
    const hg = new ConeGeometry(0.036, 0.095, 5);
    hg.rotateZ(-sign * (Math.PI / 4));
    hg.translate(
      sign * (hullRadius * 0.72 + 0.03),
      centerY + hullRadius * 0.68 + 0.03,
      0,
    );
    hornGeos.push(hg);
  }
  const horns = addMesh(
    body,
    mergeGeometries(hornGeos, false),
    ironMat,
    [0, 0, 0],
  );
  for (const g of hornGeos) g.dispose();
  horns.name = "mine_horns";
  horns.userData.bronzeMap = true;

  const collar = addMesh(
    body,
    new CylinderGeometry(0.055, 0.075, 0.065, 6),
    ironMat,
    [0, centerY + hullRadius - 0.008, 0],
  );
  collar.name = "mine_fuse_collar";
  collar.userData.bronzeMap = true;

  const cord = addMesh(
    body,
    new CylinderGeometry(0.016, 0.02, 0.12, 5),
    cordMat,
    [0.016, centerY + hullRadius + 0.068, 0],
    [0, 0, -0.24],
    false,
  );
  cord.name = "mine_fuse_cord";

  const spark = addMesh(
    limbs,
    new OctahedronGeometry(isSuper ? 0.092 : 0.075, 0),
    sparkMat,
    [0.032, centerY + hullRadius + 0.135, 0],
    [0, 0, 0],
    false,
    false,
  );
  spark.name = "mine_spark";

  if (isSuper) {
    const superRing = addMesh(
      limbs,
      new TorusGeometry(0.385, 0.03, 4, 10),
      stdMat("#C99345", {
        roughness: 0.28,
        metalness: 0.88,
        flatShading: true,
      }),
      [0, centerY, 0],
      [Math.PI / 2, 0, 0],
    );
    superRing.name = "mine_super_ring";
    superRing.userData.bronzeMap = true;
  }

  const telegraphRing = addMesh(
    telegraph,
    new TorusGeometry(0.41, 0.026, 4, 12),
    stdMat(MODERN_ENTITY_COLORS.telegraphDanger, {
      emissive: MODERN_ENTITY_COLORS.telegraphDanger,
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.85,
    }),
    [0, 0.05, 0],
    [Math.PI / 2, 0, 0],
    false,
    false,
  );
  telegraphRing.name = "telegraph_ring";
  telegraph.visible = false;
  return root;
}

function buildJewel(): Group {
  const root = new Group();
  root.name = "jewel";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);

  const jewelMat = stdMat("#4DF2CC", {
    roughness: 0.12,
    metalness: 0.22,
    emissive: "#1FBF94",
    emissiveIntensity: 0.28,
    flatShading: true,
  });
  const auraMat = stdMat("#7FFFE8", {
    roughness: 0.12,
    emissive: MODERN_ENTITY_COLORS.jewel,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
  });
  const coreMat = stdMat(MODERN_ENTITY_COLORS.jewelCore, {
    emissive: MODERN_ENTITY_COLORS.jewel,
    emissiveIntensity: 1.35,
    flatShading: true,
  });
  const filigreeMat = stdMat("#E5B454", {
    roughness: 0.24,
    metalness: 0.88,
    emissive: "#8A5E18",
    emissiveIntensity: 0.32,
    flatShading: true,
  });

  const cutProfile = [
    new Vector2(0, 0.08),
    new Vector2(0.25, 0.36),
    new Vector2(0.31, 0.45),
    new Vector2(0.31, 0.49),
    new Vector2(0.24, 0.62),
    new Vector2(0.15, 0.72),
    new Vector2(0, 0.72),
  ];
  const crystal = addMesh(
    body,
    new LatheGeometry(cutProfile, 8),
    jewelMat,
    [0, 0, 0],
  );
  crystal.name = "jewel_crystal";

  const aura = addMesh(
    body,
    new OctahedronGeometry(0.41, 0),
    auraMat,
    [0, 0.44, 0],
    [0, 0, 0],
    false,
    false,
  );
  aura.name = "jewel_aura";

  limbs.position.set(0, 0.44, 0);
  const core = addMesh(
    limbs,
    new OctahedronGeometry(0.12, 0),
    coreMat,
    [0, 0, 0],
    [0, Math.PI / 4, 0],
    false,
    false,
  );
  core.name = "jewel_core";

  const filigreeGeo = new TorusGeometry(0.38, 0.022, 4, 14);
  filigreeGeo.rotateX(0.88);
  filigreeGeo.rotateZ(0.56);
  const filigree = addMesh(
    limbs,
    filigreeGeo,
    filigreeMat,
    [0, 0, 0],
    [0, 0, 0],
    false,
    false,
  );
  filigree.name = "jewel_filigree";
  filigree.userData.bronzeMap = true;
  return root;
}

function buildDrifter(
  id: "drifter_pearl" | "drifter_freeze" | "drifter_invis",
): Group {
  const root = new Group();
  root.name = id;
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  limbs.position.set(0, 0.44, 0);

  const orbColor =
    id === "drifter_pearl"
      ? MODERN_ENTITY_COLORS.pearlGold
      : id === "drifter_freeze"
        ? MODERN_ENTITY_COLORS.freezeCyan
        : MODERN_ENTITY_COLORS.invisViolet;

  const capsuleRadius =
    id === "drifter_pearl" ? 0.35 : id === "drifter_freeze" ? 0.34 : 0.33;
  const orbMat = stdMat(orbColor, {
    roughness: 0.08,
    metalness: 0.12,
    emissive: orbColor,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: id === "drifter_invis" ? 0.28 : 0.34,
    depthWrite: false,
  });
  addMesh(
    body,
    new SphereGeometry(capsuleRadius, 14, 10),
    orbMat,
    [0, 0.44, 0],
    [0, 0, 0],
    false,
    false,
  );

  if (id === "drifter_pearl") {
    const bezel = addMesh(
      limbs,
      new TorusGeometry(0.24, 0.032, 6, 18),
      stdMat(MODERN_ENTITY_COLORS.pearlGold, {
        roughness: 0.22,
        metalness: 0.84,
        emissive: "#C89828",
        emissiveIntensity: 0.45,
      }),
      [0, 0, 0],
      [0, 0, 0],
      false,
      false,
    );
    bezel.name = "pearl_bezel";
    bezel.userData.bronzeMap = true;

    const haloGeo = new TorusGeometry(0.36, 0.016, 4, 16);
    haloGeo.rotateX(0.65);
    haloGeo.rotateZ(0.45);
    const halo = addMesh(
      limbs,
      haloGeo,
      stdMat("#FFF0A8", {
        roughness: 0.2,
        emissive: MODERN_ENTITY_COLORS.pearlGold,
        emissiveIntensity: 0.65,
      }),
      [0, 0, 0],
      [0, 0, 0],
      false,
      false,
    );
    halo.name = "pearl_halo";

    const decalMat = stdMat("#FFFFFF", {
      roughness: 0.25,
      emissive: MODERN_ENTITY_COLORS.pearlGold,
      emissiveIntensity: 0.45,
      transparent: true,
      side: DoubleSide,
    });
    const decal = addMesh(
      limbs,
      new PlaneGeometry(0.38, 0.38),
      decalMat,
      [0, 0, 0],
      [0, 0, 0],
      false,
      false,
    );
    decal.name = "pearl_decal";
  } else if (id === "drifter_freeze") {
    const iceMat = stdMat("#DDFBFF", {
      roughness: 0.14,
      metalness: 0.15,
      emissive: MODERN_ENTITY_COLORS.freezeCyan,
      emissiveIntensity: 1.35,
      flatShading: true,
    });
    const core = addMesh(
      limbs,
      new OctahedronGeometry(0.16, 0),
      iceMat,
      [0, 0, 0],
      [0, 0, 0],
      false,
      false,
    );
    core.scale.set(0.9, 1.65, 0.9);
    core.name = "freeze_core";

    for (let i = 0; i < 3; i += 1) {
      const needle = addMesh(
        limbs,
        new CylinderGeometry(0.028, 0.028, 0.38, 5),
        iceMat,
        [0, 0, 0],
        [Math.PI / 2, 0, (i * Math.PI) / 3],
        false,
        false,
      );
      needle.name = `freeze_needle_${String(i + 1)}`;
    }
    addMesh(
      limbs,
      new TorusGeometry(0.23, 0.022, 4, 12),
      iceMat,
      [0, 0, 0],
      [0.42, 0, 0.3],
      false,
      false,
    );
  } else {
    const coreMat = stdMat("#F0D9FF", {
      roughness: 0.16,
      emissive: MODERN_ENTITY_COLORS.invisViolet,
      emissiveIntensity: 1.55,
      flatShading: true,
    });
    const ringMat = stdMat(MODERN_ENTITY_COLORS.invisViolet, {
      roughness: 0.22,
      metalness: 0.45,
      emissive: MODERN_ENTITY_COLORS.invisViolet,
      emissiveIntensity: 1.1,
    });
    addMesh(
      limbs,
      new OctahedronGeometry(0.13, 0),
      coreMat,
      [0, 0, 0],
      [0, Math.PI / 4, 0],
      false,
      false,
    );
    addMesh(
      limbs,
      new TorusGeometry(0.24, 0.026, 5, 16),
      ringMat,
      [0, 0, 0],
      [Math.PI / 3, 0, 0.4],
      false,
      false,
    );
    addMesh(
      limbs,
      new TorusGeometry(0.3, 0.02, 4, 14),
      ringMat,
      [0, 0, 0],
      [-Math.PI / 4, 0.5, -0.35],
      false,
      false,
    );
  }
  return root;
}

function buildTileFloor(): Group {
  const root = new Group();
  root.name = "tile_floor";
  const body = makeSubGroup("body", root);
  const floorMat = stdMat("#132A38", { roughness: 0.28 });

  addMesh(
    body,
    createFloorSlabGeometry(),
    floorMat,
    [0, 0, 0],
    [0, 0, 0],
    false,
    true,
  );
  return root;
}

function buildTileWall(id: "tile_wall_outer" | "tile_wall_inner"): Group {
  const root = new Group();
  root.name = id;
  const body = makeSubGroup("body", root);
  const wallMat = stdMat("#1E5B61", { roughness: 0.82 });
  const geometry =
    id === "tile_wall_outer" ? createKerbGeometry() : createInnerWallGeometry();
  addMesh(body, geometry, wallMat, [0, 0, 0]);
  return root;
}

function buildCurrentRibbon(): Group {
  const root = new Group();
  root.name = "current_ribbon";
  const body = makeSubGroup("body", root);
  const mat = stdMat("#74F2FF", {
    emissive: "#38F2D6",
    emissiveIntensity: 1.1,
    transparent: true,
    opacity: 0.85,
  });
  // Arrow chevron lying flat in XZ pointing forward along +Z
  const geo = new PlaneGeometry(0.84, 0.84);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.02, 0);
  const plane = addMesh(body, geo, mat, [0, 0, 0], [0, 0, 0], false, false);
  plane.name = "current_plane";
  return root;
}

function buildAmmoSpawner(): Group {
  const root = new Group();
  root.name = "ammo_spawner";
  const body = makeSubGroup("body", root);
  const mat = stdMat("#38F2D6", {
    emissive: "#38F2D6",
    emissiveIntensity: 1.2,
    roughness: 0.3,
  });
  const geo = new TorusGeometry(0.34, 0.06, 6, 16);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.05, 0);
  addMesh(body, geo, mat, [0, 0, 0], [0, 0, 0], false, true);
  return root;
}

/** Build the default sculptural procedural 3D template Group for any of the 23 canonical ModelIds. */
export function buildProceduralModelTemplate(modelId: ModelId): Group {
  if (isSharedCastModelId(modelId)) {
    return buildSharedCastActor(modelId).root;
  }
  switch (modelId) {
    case "ink_trap":
      return buildInkTrap();
    case "bubble_clear":
      return buildBubbleTemplate(
        "bubble_clear",
        MODERN_ENTITY_COLORS.bubbleClear,
        0,
      );
    case "bubble_bounce_1":
      return buildBubbleTemplate(
        "bubble_bounce_1",
        MODERN_ENTITY_COLORS.bubbleBounce1,
        1,
      );
    case "bubble_bounce_2":
      return buildBubbleTemplate(
        "bubble_bounce_2",
        MODERN_ENTITY_COLORS.bubbleBounce2,
        2,
      );
    case "bubble_bounce_3":
      return buildBubbleTemplate(
        "bubble_bounce_3",
        MODERN_ENTITY_COLORS.bubbleBounce3,
        3,
      );
    case "dynamite_std":
      return buildDynamite("dynamite_std", false);
    case "dynamite_super":
      return buildDynamite("dynamite_super", true);
    case "jewel":
      return buildJewel();
    case "drifter_pearl":
    case "drifter_freeze":
    case "drifter_invis":
      return buildDrifter(modelId);
    case "tile_floor":
      return buildTileFloor();
    case "tile_wall_outer":
      return buildTileWall("tile_wall_outer");
    case "tile_wall_inner":
      return buildTileWall("tile_wall_inner");
    case "current_ribbon":
      return buildCurrentRibbon();
    case "ammo_spawner":
      return buildAmmoSpawner();
  }
}

/** Discover named sub-groups (`body`, `limbs`, `telegraph`, `armor_plates`, `eyes`, `tentacles`). */
export function findModelSubGroups(root: Object3D): ModelSubGroups {
  const findGroup = (name: string): Group | null => {
    const obj = root.getObjectByName(name);
    return obj instanceof Group ? obj : null;
  };
  return {
    body: findGroup("body"),
    limbs: findGroup("limbs"),
    telegraph: findGroup("telegraph"),
    armorPlates: findGroup("armor_plates"),
    eyes: findGroup("eyes"),
    tentacles: findGroup("tentacles"),
  };
}

/**
 * Flatten a model into one geometry for instancing, with every node transform baked in.
 * A .glb override carries its scale and pivot in those nodes and may consist of several meshes.
 * Returns null when the model has no mesh.
 */
export function bakeModelGeometry(root: Object3D): BufferGeometry | null {
  root.updateMatrixWorld(true);
  const parts: BufferGeometry[] = [];
  root.traverse((obj) => {
    if (obj instanceof Mesh) {
      parts.push(
        (obj.geometry as BufferGeometry).clone().applyMatrix4(obj.matrixWorld),
      );
    }
  });
  const [first] = parts;
  if (first === undefined || parts.length === 1) {
    return first ?? null;
  }

  // Merging needs the same attributes on every part; the shared materials use only these.
  const unified = parts.map((part) => {
    const flat = part.index === null ? part : part.toNonIndexed();
    const { position, normal, uv } = flat.attributes;
    const vertexCount = position?.count ?? 0;
    const out = new BufferGeometry();
    const copy = (
      attribute: typeof position,
      itemSize: number,
    ): Float32BufferAttribute => {
      const values: number[] = [];
      for (let i = 0; i < vertexCount; i += 1) {
        for (let c = 0; c < itemSize; c += 1) {
          values.push(attribute?.getComponent(i, c) ?? 0);
        }
      }
      return new Float32BufferAttribute(values, itemSize);
    };
    out.setAttribute("position", copy(position, 3));
    out.setAttribute("uv", copy(uv, 2));
    if (normal === undefined) {
      out.computeVertexNormals();
    } else {
      out.setAttribute("normal", copy(normal, 3));
    }
    return out;
  });
  return mergeGeometries(unified, false);
}

/** Measure total triangle count, world-space bounding box size, and max texture dimension of a 3D object. */
export function measureObject3DMetrics(root: Object3D): ModelAssetMetrics {
  let triangles = 0;
  let maxTextureDim = 0;
  const seenGeometries = new Set<BufferGeometry>();
  const seenTextures = new Set<Texture>();

  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) {
      return;
    }
    const geom = obj.geometry as BufferGeometry | undefined;
    if (geom !== undefined) {
      const indexAttr = geom.getIndex();
      let geomTris = 0;
      if (indexAttr !== null) {
        geomTris = Math.floor(indexAttr.count / 3);
      } else {
        const posAttr = geom.attributes.position;
        if (posAttr !== undefined) {
          geomTris = Math.floor(posAttr.count / 3);
        }
      }
      if (obj instanceof InstancedMesh) {
        triangles += geomTris * obj.count;
      } else if (!seenGeometries.has(geom)) {
        seenGeometries.add(geom);
        triangles += geomTris;
      }
    }

    const materials = Array.isArray(obj.material)
      ? (obj.material as Material[])
      : [obj.material as Material];
    for (const mat of materials) {
      const record = mat as unknown as Record<string, unknown>;
      for (const prop of TEXTURE_PROP_NAMES) {
        const tex = record[prop];
        if (
          typeof tex === "object" &&
          tex !== null &&
          "isTexture" in tex &&
          !seenTextures.has(tex as Texture)
        ) {
          const typedTex = tex as Texture;
          seenTextures.add(typedTex);
          const img = typedTex.image as
            { readonly width?: unknown; readonly height?: unknown } | undefined;
          const w = typeof img?.width === "number" ? img.width : 0;
          const h = typeof img?.height === "number" ? img.height : 0;
          maxTextureDim = Math.max(maxTextureDim, w, h);
        }
      }
    }
  });

  const box = new Box3().setFromObject(root, true);
  const size = new Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
  }

  return {
    triangles,
    bounds: { x: size.x, y: size.y, z: size.z },
    maxTextureDim,
  };
}

/** Dispose every InstancedMesh, BufferGeometry, Material, and Texture owned by a Three.js Object3D subtree. */
export function disposeObject3DResources(root: Object3D): void {
  const instancedMeshes = new Set<{ dispose(): void }>();
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();

  root.traverse((obj) => {
    if (obj instanceof InstancedMesh) {
      instancedMeshes.add(obj);
    }
    if (!(obj instanceof Mesh)) {
      return;
    }
    const geom = obj.geometry as BufferGeometry | undefined;
    if (geom !== undefined) {
      geometries.add(geom);
    }
    const mats = Array.isArray(obj.material)
      ? (obj.material as Material[])
      : [obj.material as Material];
    for (const mat of mats) {
      materials.add(mat);
      const record = mat as unknown as Record<string, unknown>;
      for (const prop of TEXTURE_PROP_NAMES) {
        const tex = record[prop];
        if (typeof tex === "object" && tex !== null && "isTexture" in tex) {
          textures.add(tex as Texture);
        }
      }
    }
  });

  for (const inst of instancedMeshes) {
    inst.dispose();
  }
  for (const tex of textures) {
    tex.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }
  for (const geom of geometries) {
    geom.dispose();
  }
}

/**
 * Generate a crisp dynamic CanvasTexture decal for PEARL drifters (P-E-A-R-L),
 * falling back cleanly to a DataTexture when Canvas 2D is unavailable.
 */
export function createPearlDecalTexture(
  letter: PearlLetter,
  createCanvas?: () => HTMLCanvasElement,
): Texture {
  const makeCanvas =
    createCanvas ??
    (typeof document !== "undefined"
      ? () => document.createElement("canvas")
      : undefined);

  if (makeCanvas !== undefined) {
    const canvas = makeCanvas();
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx !== null) {
      ctx.clearRect(0, 0, 128, 128);
      ctx.beginPath();
      ctx.arc(64, 64, 52, 0, Math.PI * 2);
      ctx.fillStyle = "#101730";
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = MODERN_ENTITY_COLORS.pearlGold;
      ctx.stroke();

      ctx.fillStyle = MODERN_ENTITY_COLORS.pearlGold;
      ctx.font = "bold 72px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(letter, 64, 68);

      const tex = new CanvasTexture(canvas);
      tex.colorSpace = SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    }
  }

  const data = new Uint8Array(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i += 1) {
    data[i * 4] = 255;
    data[i * 4 + 1] = 224;
    data[i * 4 + 2] = 102;
    data[i * 4 + 3] = 255;
  }
  const fallback = new DataTexture(data, 16, 16, RGBAFormat);
  fallback.colorSpace = SRGBColorSpace;
  fallback.needsUpdate = true;
  return fallback;
}
