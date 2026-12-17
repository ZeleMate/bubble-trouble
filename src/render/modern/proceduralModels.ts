import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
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
  createBishopLoftGeometry,
  normalizeAndMergeGeometries,
} from "./environmentGeometry.js";
import type { ModelAssetMetrics, ModelId } from "./modelManifest.js";
import { MODERN_ENTITY_COLORS } from "./palette3d.js";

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

function makeMeshNormalized(geometries: BufferGeometry[]): BufferGeometry {
  return normalizeAndMergeGeometries(geometries);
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

/**
 * Build a delicately arched, ray-ribbed gossamer veil fin membrane extending along `+Z` (`v: 0 -> 1`).
 */
export function createRayRibbedFinGeometry(
  length: number,
  width: number,
  arch: number,
  ribs: number,
  segments: number,
): BufferGeometry {
  const uSegs = Math.max(4, Math.floor(ribs * 2));
  const vSegs = Math.max(2, Math.floor(segments));
  const geo = new PlaneGeometry(width, length, uSegs, vSegs);
  const posAttr = geo.getAttribute("position");
  const uvAttr = geo.getAttribute("uv");

  if (posAttr instanceof BufferAttribute && uvAttr instanceof BufferAttribute) {
    for (let i = 0; i < posAttr.count; i += 1) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      const centeredU = (u - 0.5) * 2; // [-1, 1]
      const spanTaper = 0.25 + 0.75 * Math.pow(v, 0.65);
      const scallop = 1 - Math.abs(centeredU) * 0.22 * v;
      const ribRidge =
        Math.cos(centeredU * Math.PI * ribs) * 0.012 * (0.2 + 0.8 * v);
      const px = centeredU * (width * 0.5) * spanTaper;
      const pz = v * length * scallop;
      const py = Math.sin(v * Math.PI) * arch + ribRidge;
      posAttr.setXYZ(i, px, py, pz);
    }
    posAttr.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

/** Multi-layered reflective creature eyes with limbal socket, sclera, luminous iris, pupil & dual catchlights. */
function addLayeredEyesPair(
  eyes: Group,
  opts: {
    readonly z: number;
    readonly y: number;
    readonly spread: number;
    readonly radius?: number;
    readonly scleraColor?: string;
    readonly irisColor?: string;
    readonly socketColor?: string;
    readonly slitPupil?: boolean;
    readonly browAngle?: number;
  },
): void {
  const r = opts.radius ?? 0.068;
  const socketMat = stdMat(opts.socketColor ?? "#120F1D", {
    roughness: 0.45,
    metalness: 0.15,
  });
  const scleraMat = stdMat(
    opts.scleraColor ?? MODERN_ENTITY_COLORS.pipEyeWhite,
    {
      roughness: 0.12,
      metalness: 0.04,
    },
  );
  const irisColor = opts.irisColor ?? "#36B8FF";
  const irisMat = stdMat(irisColor, {
    roughness: 0.14,
    emissive: irisColor,
    emissiveIntensity: 0.72,
  });
  const pupilMat = stdMat(MODERN_ENTITY_COLORS.pipPupil, { roughness: 0.08 });
  const glintMat = stdMat("#FFFFFF", {
    emissive: "#FFFFFF",
    emissiveIntensity: 1.85,
  });

  const scleraGeo = new SphereGeometry(r, 7, 5);
  const irisGeo = new SphereGeometry(r * 0.62, 6, 4);
  const pupilGeo = new SphereGeometry(r * 0.36, 5, 4);
  const glintGeo = new OctahedronGeometry(r * 0.16, 0);
  const socketGeo = new SphereGeometry(r * 1.16, 7, 5);

  for (const sign of [-1, 1] as const) {
    const x = sign * opts.spread;
    addMesh(
      eyes,
      socketGeo,
      socketMat,
      [x, opts.y, opts.z - r * 0.12],
      [0, 0, 0],
      false,
      false,
    );
    addMesh(
      eyes,
      scleraGeo,
      scleraMat,
      [x, opts.y, opts.z],
      [0, 0, 0],
      false,
      false,
    );
    addMesh(
      eyes,
      irisGeo,
      irisMat,
      [x, opts.y, opts.z + r * 0.46],
      [0, 0, 0],
      false,
      false,
    );
    const pupil = addMesh(
      eyes,
      pupilGeo,
      pupilMat,
      [x, opts.y, opts.z + r * 0.76],
      [0, 0, 0],
      false,
      false,
    );
    if (opts.slitPupil === true) {
      pupil.scale.set(0.45, 1.35, 0.8);
    }
    addMesh(
      eyes,
      glintGeo,
      glintMat,
      [x + r * 0.22, opts.y + r * 0.24, opts.z + r * 0.96],
      [0, 0, 0],
      false,
      false,
    );
    addMesh(
      eyes,
      glintGeo,
      glintMat,
      [x - r * 0.16, opts.y - r * 0.14, opts.z + r * 0.94],
      [0, 0, 0],
      false,
      false,
    );
    if (opts.browAngle !== undefined) {
      const brow = addMesh(
        eyes,
        new BoxGeometry(r * 2.1, r * 0.44, r * 1.05),
        socketMat,
        [x, opts.y + r * 1.04, opts.z + r * 0.1],
        [0.18, 0, -sign * opts.browAngle],
        false,
        false,
      );
      brow.name = sign < 0 ? "eye_brow_left" : "eye_brow_right";
    }
  }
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

function buildPip(): Group {
  const root = new Group();
  root.name = "pip";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const eyes = makeSubGroup("eyes", root);
  const telegraph = makeSubGroup("telegraph", root);

  const goldMat = stdMat(MODERN_ENTITY_COLORS.pipBody, {
    roughness: 0.28,
    metalness: 0.06,
  });
  const bellyMat = stdMat("#FFF4D6", { roughness: 0.34, metalness: 0.02 });
  const bronzeMat = stdMat("#B68240", { roughness: 0.32, metalness: 0.86 });
  const compassDialMat = stdMat("#0F1D32", {
    roughness: 0.25,
    metalness: 0.3,
  });
  const needleMat = stdMat("#74F2FF", {
    emissive: "#74F2FF",
    emissiveIntensity: 1.4,
  });
  const finFallbackMat = stdMat("#FFB35C", {
    roughness: 0.28,
    emissive: "#FF8C42",
    emissiveIntensity: 0.38,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: DoubleSide,
  });

  // Streamlined reef pufferfish hull sculpted for close-up back & 3/4 viewing
  const hullGeo = createSculptedSphereGeometry(
    0.27,
    0.24,
    0.33,
    18,
    12,
    (x, y, z) => {
      const forward = Math.max(0, z / 0.33);
      const back = Math.max(0, -z / 0.33);
      const tailPinch = 1 - back * back * 0.62;
      const cheekSwell = 1 + Math.sin(forward * Math.PI) * 0.14;
      const ridge =
        y > 0.08 ? Math.exp(-x * x * 45) * 0.032 * (1 - back * 0.6) : 0;
      return [x * tailPinch * cheekSwell, y * (1 - back * 0.42) + ridge, z];
    },
  );
  const hullMesh = addMesh(body, hullGeo, goldMat, [0, 0.39, 0]);
  hullMesh.name = "pip_hull";

  const bellyGeo = new SphereGeometry(0.21, 10, 7);
  bellyGeo.scale(0.95, 0.52, 1.08);
  const belly = addMesh(
    body,
    bellyGeo,
    bellyMat,
    [0, 0.28, 0.04],
    [0, 0, 0],
    false,
    false,
  );
  belly.name = "pip_belly";

  // Weathered tarnished-brass explorer harness & dorsal compass buckle (hero back silhouette)
  const beltGeo = new TorusGeometry(0.265, 0.017, 4, 14);
  beltGeo.rotateX(Math.PI / 2);
  const belt = addMesh(body, beltGeo, bronzeMat, [0, 0.35, 0.02]);
  belt.name = "pip_harness_belt";
  belt.userData.bronzeMap = true;

  const strapCurve = new CatmullRomCurve3([
    new Vector3(-0.24, 0.36, 0.02),
    new Vector3(-0.15, 0.56, -0.06),
    new Vector3(0, 0.62, -0.09),
    new Vector3(0.15, 0.56, -0.06),
    new Vector3(0.24, 0.36, 0.02),
  ]);
  const strap = addMesh(
    body,
    createBishopLoftGeometry(strapCurve, 8, 4, () => 0.016),
    bronzeMat,
    [0, 0, 0],
  );
  strap.name = "pip_harness_strap";
  strap.userData.bronzeMap = true;

  // Antique dorsal compass buckle tilted cleanly toward the 3rd-person camera behind Pip
  const compassGroup = new Group();
  compassGroup.name = "pip_compass";
  compassGroup.position.set(0, 0.56, -0.17);
  compassGroup.rotation.set(-0.78, 0, 0);
  body.add(compassGroup);

  const compassBezel = addMesh(
    compassGroup,
    new TorusGeometry(0.088, 0.016, 4, 12),
    bronzeMat,
    [0, 0, 0],
    [0, 0, 0],
    false,
    false,
  );
  compassBezel.userData.bronzeMap = true;
  addMesh(
    compassGroup,
    new CylinderGeometry(0.078, 0.078, 0.016, 10),
    compassDialMat,
    [0, 0, -0.004],
    [Math.PI / 2, 0, 0],
    false,
    false,
  );
  const needle = addMesh(
    compassGroup,
    new OctahedronGeometry(0.048, 0),
    needleMat,
    [0, 0, 0.01],
    [0, 0, -0.35],
    false,
    false,
  );
  needle.scale.set(0.32, 1.15, 0.25);

  // Delicate backlit coral-gold gossamer veil fins inside limbs
  const tailFinGeo = createRayRibbedFinGeometry(0.22, 0.26, 0.02, 4, 4);
  tailFinGeo.rotateX(Math.PI / 2);
  tailFinGeo.rotateY(Math.PI);
  const tailFin = addMesh(
    limbs,
    tailFinGeo,
    finFallbackMat,
    [0, 0.39, -0.31],
    [0, 0, 0],
    false,
    false,
  );
  tailFin.name = "pip_tail_fin";
  tailFin.userData.gossamerFin = true;

  const pecGeo = createRayRibbedFinGeometry(0.18, 0.2, 0.03, 3, 3);
  pecGeo.rotateZ(-Math.PI * 0.42);
  pecGeo.rotateY(Math.PI * 0.32);
  const leftFin = addMesh(
    limbs,
    pecGeo,
    finFallbackMat,
    [-0.25, 0.36, 0.04],
    [0, 0, 0],
    false,
    false,
  );
  leftFin.name = "pip_fin_left";
  leftFin.userData.gossamerFin = true;

  const rightPecGeo = createRayRibbedFinGeometry(0.18, 0.2, 0.03, 3, 3);
  rightPecGeo.rotateZ(Math.PI * 0.42);
  rightPecGeo.rotateY(-Math.PI * 0.32);
  const rightFin = addMesh(
    limbs,
    rightPecGeo,
    finFallbackMat,
    [0.25, 0.36, 0.04],
    [0, 0, 0],
    false,
    false,
  );
  rightFin.name = "pip_fin_right";
  rightFin.userData.gossamerFin = true;

  const dorsalFinGeo = createRayRibbedFinGeometry(0.2, 0.14, 0.025, 3, 3);
  dorsalFinGeo.rotateY(Math.PI);
  dorsalFinGeo.rotateZ(Math.PI / 2);
  const dorsalFin = addMesh(
    limbs,
    dorsalFinGeo,
    finFallbackMat,
    [0, 0.62, 0.02],
    [0.2, 0, 0],
    false,
    false,
  );
  dorsalFin.name = "pip_dorsal_fin";
  dorsalFin.userData.gossamerFin = true;

  addLayeredEyesPair(eyes, {
    z: 0.24,
    y: 0.45,
    spread: 0.155,
    radius: 0.07,
    irisColor: "#38B6FF",
  });
  addTelegraphHalo(telegraph, 0.38, MODERN_ENTITY_COLORS.pipBody);
  return root;
}

function buildDriftUrchin(): Group {
  const root = new Group();
  root.name = "drift_urchin";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const eyes = makeSubGroup("eyes", root);
  const telegraph = makeSubGroup("telegraph", root);

  const shellMat = stdMat("#22182D", { roughness: 0.36, metalness: 0.22 });
  const spineFallbackMat = stdMat("#3C162F", {
    roughness: 0.34,
    emissive: "#B8294B",
    emissiveIntensity: 0.72,
  });

  // 5-fold obsidian-plated echinoderm hull
  const hullGeo = createSculptedSphereGeometry(
    0.255,
    0.23,
    0.255,
    15,
    10,
    (x, y, z, _u, _v, _theta, phi) => {
      const lobe = 1 + Math.cos(phi * 5) * 0.095;
      return [x * lobe, y, z * lobe];
    },
  );
  const hull = addMesh(body, hullGeo, shellMat, [0, 0.36, 0]);
  hull.name = "urchin_hull";

  // 28 Fibonacci-phyllotaxis curved tapered Bishop-lofted spines merged into one mesh
  const spineParts: BufferGeometry[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const spineCount = 28;
  for (let i = 0; i < spineCount; i += 1) {
    const t = (i + 0.5) / spineCount;
    const ny = 1 - t * 1.48; // cover upper & equatorial hemisphere
    const rHoriz = Math.sqrt(Math.max(0, 1 - ny * ny));
    const phi = i * goldenAngle;
    const dir = new Vector3(
      rHoriz * Math.cos(phi),
      ny,
      rHoriz * Math.sin(phi),
    ).normalize();
    const tangentCurve = new Vector3(-dir.z, 0.25, dir.x).normalize();
    const basePt = dir.clone().multiplyScalar(0.2);
    const midPt = dir
      .clone()
      .multiplyScalar(0.32)
      .addScaledVector(tangentCurve, 0.028);
    const tipPt = dir
      .clone()
      .multiplyScalar(0.415)
      .addScaledVector(tangentCurve, 0.055);
    const spine = createBishopLoftGeometry(
      new CatmullRomCurve3([basePt, midPt, tipPt]),
      3,
      4,
      (u) => 0.036 * (1 - u * 0.88),
    );
    spineParts.push(spine);
  }
  limbs.position.set(0, 0.36, 0);
  const spinesMesh = addMesh(
    limbs,
    makeMeshNormalized(spineParts),
    spineFallbackMat,
    [0, 0, 0],
  );
  spinesMesh.name = "urchin_spines";
  spinesMesh.userData.urchinSpine = true;

  addLayeredEyesPair(eyes, {
    z: 0.23,
    y: 0.4,
    spread: 0.11,
    radius: 0.06,
    irisColor: "#FFD23F",
    browAngle: 0.34,
  });
  addTelegraphHalo(telegraph, 0.4, MODERN_ENTITY_COLORS.urchinBody);
  return root;
}

function buildPinchCrab(): Group {
  const root = new Group();
  root.name = "pinch_crab";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const eyes = makeSubGroup("eyes", root);
  const telegraph = makeSubGroup("telegraph", root);

  const carapaceMat = new MeshPhysicalMaterial({
    color: "#CC442B",
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
  });
  const clawMat = stdMat("#A8391E", { roughness: 0.28, metalness: 0.18 });
  const bronzeMat = stdMat("#B68240", { roughness: 0.34, metalness: 0.84 });
  const barnacleMat = stdMat("#D6CCB8", { roughness: 0.65, metalness: 0.04 });

  // Scalloped crimson-porcelain carapace
  const carapaceGeo = createSculptedSphereGeometry(
    0.29,
    0.155,
    0.23,
    16,
    9,
    (x, y, z, _u, _v, _theta, phi) => {
      const frontScallop = z > 0.06 ? Math.sin(phi * 6) * 0.024 : 0;
      const flattenUnder = y < 0 ? 0.55 : 1;
      return [
        x * 1.06,
        y * flattenUnder + frontScallop * 0.3,
        z + frontScallop,
      ];
    },
  );
  const carapace = addMesh(body, carapaceGeo, carapaceMat, [0, 0.27, -0.02]);
  carapace.name = "crab_carapace";
  carapace.userData.coralNormalMap = true;

  // Pale barnacle clusters on carapace
  const barnacleParts: BufferGeometry[] = [];
  for (const [bx, by, bz, r] of [
    [-0.12, 0.4, -0.08, 0.036],
    [0.14, 0.39, -0.1, 0.03],
    [0.04, 0.42, -0.13, 0.026],
  ] as const) {
    const b = new CylinderGeometry(r * 0.55, r, 0.04, 5);
    b.translate(bx, by, bz);
    barnacleParts.push(b);
  }
  const barnacles = addMesh(
    body,
    makeMeshNormalized(barnacleParts),
    barnacleMat,
    [0, 0, 0],
    [0, 0, 0],
    false,
  );
  barnacles.name = "crab_barnacles";

  // Heavy asymmetrical articulated pincers (crusher left + cutter right)
  const buildPincerGroup = (name: string, isCrusher: boolean): Group => {
    const g = new Group();
    g.name = name;
    const sc = isCrusher ? 1.15 : 0.92;
    const cuff = addMesh(
      g,
      new CylinderGeometry(0.048 * sc, 0.04 * sc, 0.1, 6),
      bronzeMat,
      [0, 0, -0.04],
      [Math.PI / 2, 0, 0],
    );
    cuff.userData.bronzeMap = true;
    const upperCurve = new CatmullRomCurve3([
      new Vector3(0, 0.015, 0),
      new Vector3(isCrusher ? 0.04 : -0.03, 0.045, 0.1),
      new Vector3(0, 0.025, 0.2 * sc),
    ]);
    const lowerCurve = new CatmullRomCurve3([
      new Vector3(0, -0.015, 0),
      new Vector3(isCrusher ? 0.03 : -0.02, -0.038, 0.09),
      new Vector3(0, -0.01, 0.18 * sc),
    ]);
    addMesh(
      g,
      createBishopLoftGeometry(
        upperCurve,
        4,
        5,
        (u) => (0.062 - u * 0.048) * sc,
      ),
      clawMat,
    );
    addMesh(
      g,
      createBishopLoftGeometry(
        lowerCurve,
        4,
        5,
        (u) => (0.048 - u * 0.036) * sc,
      ),
      clawMat,
    );
    return g;
  };

  const leftClaw = buildPincerGroup("crab_claw_left", true);
  leftClaw.position.set(-0.27, 0.28, 0.18);
  leftClaw.rotation.set(0.05, 0.32, 0);
  limbs.add(leftClaw);

  const rightClaw = buildPincerGroup("crab_claw_right", false);
  rightClaw.position.set(0.27, 0.27, 0.18);
  rightClaw.rotation.set(0.05, -0.32, 0);
  limbs.add(rightClaw);

  // 6 multi-jointed Bishop-lofted walking legs merged into one mesh
  const legParts: BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    for (const [zOff, splayZ] of [
      [-0.14, -0.09],
      [-0.02, -0.02],
      [0.09, 0.06],
    ] as const) {
      legParts.push(
        createBishopLoftGeometry(
          new CatmullRomCurve3([
            new Vector3(side * 0.24, 0.22, zOff),
            new Vector3(side * 0.38, 0.25, zOff + splayZ * 0.5),
            new Vector3(side * 0.42, 0.03, zOff + splayZ),
          ]),
          4,
          4,
          (u) => 0.034 * (1 - u * 0.65),
        ),
      );
    }
  }
  const legs = addMesh(limbs, makeMeshNormalized(legParts), clawMat);
  legs.name = "crab_legs";

  // Stalked reflective eyes
  for (const side of [-1, 1] as const) {
    addMesh(
      eyes,
      new CylinderGeometry(0.018, 0.024, 0.11, 5),
      clawMat,
      [side * 0.11, 0.39, 0.18],
      [0.2, 0, -side * 0.2],
      false,
      false,
    );
  }
  addLayeredEyesPair(eyes, {
    z: 0.21,
    y: 0.45,
    spread: 0.125,
    radius: 0.054,
    irisColor: "#FFBE2E",
  });
  addTelegraphHalo(telegraph, 0.42, MODERN_ENTITY_COLORS.telegraphWarn);
  return root;
}

function buildInkSquid(): Group {
  const root = new Group();
  root.name = "ink_squid";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const tentacles = makeSubGroup("tentacles", root);
  const eyes = makeSubGroup("eyes", root);
  const telegraph = makeSubGroup("telegraph", root);

  const mantleMat = stdMat("#523494", {
    roughness: 0.26,
    metalness: 0.12,
    emissive: "#4DF3FF",
    emissiveIntensity: 0.55,
  });
  const collarMat = stdMat("#321C66", { roughness: 0.34, metalness: 0.12 });
  const tentacleMat = stdMat("#3B2178", { roughness: 0.3, metalness: 0.08 });
  const spearFinFallbackMat = stdMat("#6DF6FF", {
    roughness: 0.24,
    emissive: "#3FA9F5",
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: DoubleSide,
  });

  // Sleek tapered cephalopod mantle centered at y = 0.56 -> top 0.88
  const mantleGeo = createSculptedSphereGeometry(
    0.22,
    0.31,
    0.21,
    16,
    12,
    (x, y, z, _u, v) => {
      const tipTaper = 1 - Math.pow(Math.max(0, 1 - v * 2.1), 1.4) * 0.72;
      const headBulge = 1 + Math.sin(v * Math.PI) * 0.12;
      return [x * tipTaper * headBulge, y, z * tipTaper * headBulge];
    },
  );
  const mantle = addMesh(body, mantleGeo, mantleMat, [0, 0.57, -0.02]);
  mantle.name = "squid_mantle";
  mantle.userData.chromatophore = true;

  addMesh(
    body,
    new CylinderGeometry(0.18, 0.2, 0.1, 10),
    collarMat,
    [0, 0.31, 0],
  );

  // Translucent SSS spear fins on upper mantle
  const spearL = createRayRibbedFinGeometry(0.22, 0.16, 0.02, 3, 4);
  spearL.rotateZ(Math.PI * 0.48);
  spearL.rotateX(Math.PI * 0.65);
  const finL = addMesh(
    limbs,
    spearL,
    spearFinFallbackMat,
    [-0.14, 0.72, -0.06],
    [0, 0, 0.35],
    false,
    false,
  );
  finL.name = "squid_fin_left";
  finL.userData.gossamerFin = true;

  const spearR = createRayRibbedFinGeometry(0.22, 0.16, 0.02, 3, 4);
  spearR.rotateZ(-Math.PI * 0.48);
  spearR.rotateX(Math.PI * 0.65);
  const finR = addMesh(
    limbs,
    spearR,
    spearFinFallbackMat,
    [0.14, 0.72, -0.06],
    [0, 0, -0.35],
    false,
    false,
  );
  finR.name = "squid_fin_right";
  finR.userData.gossamerFin = true;

  // 6 sinuous Bishop-lofted tentacles merged into one mesh
  const tentParts: BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const bx = Math.cos(a) * 0.14;
    const bz = Math.sin(a) * 0.14;
    tentParts.push(
      createBishopLoftGeometry(
        new CatmullRomCurve3([
          new Vector3(bx, 0.28, bz),
          new Vector3(bx * 1.65, 0.16, bz * 1.65),
          new Vector3(bx * 2.15, 0.05, bz * 2.15),
        ]),
        5,
        4,
        (u) => 0.036 * (1 - u * 0.72),
      ),
    );
  }
  const tentMesh = addMesh(
    tentacles,
    makeMeshNormalized(tentParts),
    tentacleMat,
  );
  tentMesh.name = "squid_tentacles";

  addLayeredEyesPair(eyes, {
    z: 0.19,
    y: 0.37,
    spread: 0.105,
    radius: 0.064,
    irisColor: "#74F2FF",
  });
  addTelegraphHalo(telegraph, 0.42, MODERN_ENTITY_COLORS.inkTrap);
  return root;
}

function buildVoltJelly(): Group {
  const root = new Group();
  root.name = "volt_jelly";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const tentacles = makeSubGroup("tentacles", root);
  const eyes = makeSubGroup("eyes", root);
  const telegraph = makeSubGroup("telegraph", root);

  const bellMat = stdMat("#36D8FF", {
    roughness: 0.18,
    metalness: 0.08,
    emissive: "#1EA8E8",
    emissiveIntensity: 0.42,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    side: DoubleSide,
  });
  const nucleusMat = stdMat("#B574FF", {
    roughness: 0.2,
    emissive: "#74F2FF",
    emissiveIntensity: 1.05,
  });
  const strandMat = stdMat("#6DF6FF", {
    roughness: 0.24,
    emissive: "#4DF3FF",
    emissiveIntensity: 0.75,
  });

  // Scalloped translucent medusa bell dome
  const bellGeo = createSculptedSphereGeometry(
    0.34,
    0.24,
    0.34,
    16,
    8,
    (x, y, z, _u, v, _theta, phi) => {
      const flute = 1 + Math.cos(phi * 8) * 0.065 * v;
      const skirtWave = Math.sin(phi * 8) * 0.025 * Math.pow(v, 2);
      return [x * flute, y + skirtWave, z * flute];
    },
    0.64,
  );
  const bell = addMesh(
    body,
    bellGeo,
    bellMat,
    [0, 0.52, 0],
    [0, 0, 0],
    false,
    false,
  );
  bell.name = "jelly_bell";

  // 4-lobed inner bio-nucleus suspended clearly inside bell
  const lobeParts: BufferGeometry[] = [];
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const lobe = new SphereGeometry(0.095, 8, 6);
    lobe.translate(Math.cos(a) * 0.08, 0.52, Math.sin(a) * 0.08);
    lobeParts.push(lobe);
  }
  const nucleus = addMesh(
    body,
    makeMeshNormalized(lobeParts),
    nucleusMat,
    [0, 0, 0],
    [0, 0, 0],
    false,
    false,
  );
  nucleus.name = "jelly_nucleus";

  // 6 undulating plasma-silk tendrils
  const tendrilParts: BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const r = 0.16;
    tendrilParts.push(
      createBishopLoftGeometry(
        new CatmullRomCurve3([
          new Vector3(Math.cos(a) * r, 0.44, Math.sin(a) * r),
          new Vector3(
            Math.cos(a + 0.35) * (r + 0.05),
            0.24,
            Math.sin(a + 0.35) * (r + 0.05),
          ),
          new Vector3(Math.cos(a) * (r * 0.8), 0.05, Math.sin(a) * (r * 0.8)),
        ]),
        5,
        4,
        (u) => 0.026 * (1 - u * 0.68),
      ),
    );
  }
  const tendrils = addMesh(
    tentacles,
    makeMeshNormalized(tendrilParts),
    strandMat,
    [0, 0, 0],
    [0, 0, 0],
    false,
    false,
  );
  tendrils.name = "jelly_tendrils";
  // Keep subtle stabilizer halo inside limbs so limbs rotation adds phase
  addMesh(
    limbs,
    new TorusGeometry(0.18, 0.015, 4, 12),
    nucleusMat,
    [0, 0.46, 0],
    [Math.PI / 2, 0, 0],
    false,
    false,
  );

  addLayeredEyesPair(eyes, {
    z: 0.21,
    y: 0.52,
    spread: 0.095,
    radius: 0.048,
    irisColor: "#4DF3FF",
  });
  addTelegraphHalo(telegraph, 0.42, MODERN_ENTITY_COLORS.jellyBody);
  return root;
}

function buildAbyssalKraken(): Group {
  const root = new Group();
  root.name = "abyssal_kraken";
  const body = makeSubGroup("body", root);
  const armorPlates = makeSubGroup("armor_plates", root);
  const tentacles = makeSubGroup("tentacles", root);
  const eyes = makeSubGroup("eyes", root);
  const telegraph = makeSubGroup("telegraph", root);

  const volcanicBodyMat = stdMat("#4A1E36", {
    roughness: 0.48,
    metalness: 0.14,
    emissive: "#FF5A1F",
    emissiveIntensity: 0.45,
  });
  const obsidianCrownMat = stdMat("#1D1322", {
    roughness: 0.36,
    metalness: 0.32,
  });
  const pauldronMat = stdMat("#321828", { roughness: 0.34, metalness: 0.45 });
  const bronzeTrimMat = stdMat("#C8923E", { roughness: 0.28, metalness: 0.88 });
  const crownGemMat = stdMat("#FFD23F", {
    emissive: "#FF9E22",
    emissiveIntensity: 1.85,
    flatShading: true,
  });
  const suckerGlowMat = stdMat("#FF7838", {
    emissive: "#FF5A1F",
    emissiveIntensity: 1.25,
    flatShading: true,
  });

  // Towering weathered volcanic-slate cranium & torso rising out of magma caldera (y <= 2.34)
  const mantleGeo = createSculptedSphereGeometry(
    0.86,
    0.96,
    0.84,
    20,
    14,
    (x, y, z, _u, _v, _theta, phi) => {
      const armorRib = 1 + Math.cos(phi * 6) * 0.045;
      const topNarrow = y > 0.25 ? 1 - ((y - 0.25) / 0.72) * 0.22 : 1;
      return [x * armorRib * topNarrow, y, z * armorRib * topNarrow];
    },
  );
  const mantle = addMesh(body, mantleGeo, volcanicBodyMat, [0, 1.04, -0.04]);
  mantle.name = "kraken_mantle";
  mantle.userData.volcanicMap = true;

  const baseSkirt = addMesh(
    body,
    new CylinderGeometry(0.76, 0.96, 0.54, 12),
    volcanicBodyMat,
    [0, 0.28, -0.04],
  );
  baseSkirt.name = "kraken_base_skirt";
  baseSkirt.userData.volcanicMap = true;

  // Jagged obsidian crown spires rising cleanly to y = 2.32
  const spireParts: BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const h = i % 2 === 0 ? 0.56 : 0.44;
    const s = new ConeGeometry(0.16, h, 5);
    s.rotateZ(-Math.cos(a) * 0.28);
    s.rotateX(Math.sin(a) * 0.28);
    s.translate(Math.cos(a) * 0.38, 1.98 + h * 0.26, Math.sin(a) * 0.38 - 0.04);
    spireParts.push(s);
  }
  const crownSpires = addMesh(
    body,
    makeMeshNormalized(spireParts),
    obsidianCrownMat,
  );
  crownSpires.name = "kraken_crown_spires";

  // Burning solar-amber crown gem
  const crownGem = addMesh(
    body,
    new OctahedronGeometry(0.16, 0),
    crownGemMat,
    [0, 2.02, 0.34],
    [0, Math.PI / 4, 0],
    false,
    false,
  );
  crownGem.scale.set(0.85, 1.35, 0.72);
  crownGem.name = "kraken_crown_gem";

  // Sculpted downward-hooked obsidian beak below eyes
  const beakUpper = addMesh(
    body,
    new ConeGeometry(0.19, 0.34, 6),
    obsidianCrownMat,
    [0, 0.62, 0.8],
    [Math.PI * 0.72, 0, 0],
  );
  beakUpper.name = "kraken_beak";

  // 3 gilded-obsidian cathedral shoulder pauldrons (`armor_plate_1..3`) matching 3 HP breaks
  const plateConfigs: readonly {
    readonly pos: readonly [number, number, number];
    readonly rot: readonly [number, number, number];
  }[] = [
    { pos: [-0.88, 1.18, 0.28], rot: [0.18, -0.58, 0.26] },
    { pos: [0.88, 1.18, 0.28], rot: [0.18, 0.58, -0.26] },
    { pos: [0, 1.24, -0.9], rot: [-0.24, Math.PI, 0] },
  ];
  for (let i = 0; i < plateConfigs.length; i += 1) {
    const cfg = plateConfigs[i];
    if (cfg === undefined) continue;
    const plateGroup = new Group();
    plateGroup.name = `armor_plate_${String(i + 1)}`;
    plateGroup.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    plateGroup.rotation.set(cfg.rot[0], cfg.rot[1], cfg.rot[2]);

    const shield = addMesh(
      plateGroup,
      new BoxGeometry(0.68, 0.48, 0.16),
      pauldronMat,
    );
    shield.userData.volcanicMap = true;
    const ridge = addMesh(
      plateGroup,
      new BoxGeometry(0.72, 0.12, 0.2),
      bronzeTrimMat,
      [0, 0.22, 0.02],
    );
    ridge.userData.bronzeMap = true;
    armorPlates.add(plateGroup);
  }

  // 8 sweeping lofted tentacles (front pair kept LOW y <= 0.56 so face & beak stay completely unobstructed)
  const tentParts: BufferGeometry[] = [];
  const suckerParts: BufferGeometry[] = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const isFront = Math.sin(a) > 0.35; // +Z side faces viewer
    const peakY = isFront ? 0.42 : 0.72;
    const tipY = isFront ? 0.54 : 1.02;
    const curve = new CatmullRomCurve3([
      new Vector3(Math.cos(a) * 0.76, 0.22, Math.sin(a) * 0.76),
      new Vector3(Math.cos(a) * 1.12, peakY, Math.sin(a) * 1.12),
      new Vector3(Math.cos(a + 0.18) * 1.24, tipY, Math.sin(a + 0.18) * 1.24),
    ]);
    tentParts.push(
      createBishopLoftGeometry(curve, 8, 5, (u) => 0.17 * (1 - u * 0.76)),
    );
    for (const sT of [0.35, 0.62, 0.85] as const) {
      const p = curve.getPointAt(sT);
      const pip = new OctahedronGeometry(0.055 * (1.2 - sT * 0.5), 0);
      pip.translate(p.x, p.y - 0.06, p.z);
      suckerParts.push(pip);
    }
  }
  const krakenTents = addMesh(
    tentacles,
    makeMeshNormalized(tentParts),
    volcanicBodyMat,
  );
  krakenTents.name = "kraken_tentacles";
  krakenTents.userData.volcanicMap = true;

  const suckers = addMesh(
    tentacles,
    makeMeshNormalized(suckerParts),
    suckerGlowMat,
    [0, 0, 0],
    [0, 0, 0],
    false,
    false,
  );
  suckers.name = "kraken_suckers";

  addLayeredEyesPair(eyes, {
    z: 0.76,
    y: 1.04,
    spread: 0.36,
    radius: 0.145,
    scleraColor: "#260B18",
    irisColor: "#FFB32C",
    socketColor: "#14070D",
    slitPupil: true,
    browAngle: 0.3,
  });
  addTelegraphHalo(telegraph, 1.24, MODERN_ENTITY_COLORS.krakenGlow);
  return root;
}

function buildKrakenTentacle(): Group {
  const root = new Group();
  root.name = "kraken_tentacle";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const telegraph = makeSubGroup("telegraph", root);

  const tentMat = stdMat("#5E2244", {
    roughness: 0.42,
    metalness: 0.12,
    emissive: "#FF5A1F",
    emissiveIntensity: 0.32,
  });
  const dangerMat = stdMat(MODERN_ENTITY_COLORS.tentacleDanger, {
    emissive: MODERN_ENTITY_COLORS.tentacleDanger,
    emissiveIntensity: 1.35,
  });

  const slamCurve = new CatmullRomCurve3([
    new Vector3(0, 0.02, 0),
    new Vector3(0.08, 0.42, 0.06),
    new Vector3(-0.04, 0.78, -0.04),
    new Vector3(0.02, 1.02, 0.02),
  ]);
  const tentMesh = addMesh(
    body,
    createBishopLoftGeometry(slamCurve, 8, 6, (u) => 0.24 * (1 - u * 0.8)),
    tentMat,
  );
  tentMesh.name = "slam_tentacle";
  tentMesh.userData.volcanicMap = true;

  addMesh(
    limbs,
    new TorusGeometry(0.24, 0.042, 5, 12),
    dangerMat,
    [0, 0.14, 0],
    [Math.PI / 2, 0, 0],
    false,
    false,
  );
  addTelegraphHalo(telegraph, 0.41, MODERN_ENTITY_COLORS.tentacleDanger);
  return root;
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
    roughness: 0.03,
    metalness: 0.02,
    transparent: true,
    opacity: isClear ? 0.22 : 0.28,
    depthWrite: false,
  });
  const shellGeo = new SphereGeometry(isClear ? 0.44 : 0.435, 12, 8);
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

    const coreEmissive =
      pipCount === 1 ? "#5BC8FF" : pipCount === 2 ? "#D38CFF" : "#FFE066";
    const coreMat = stdMat("#FFFFFF", {
      roughness: 0.14,
      metalness: 0.12,
      emissive: coreEmissive,
      emissiveIntensity: 1.35,
      flatShading: true,
    });
    const core = addMesh(
      body,
      new OctahedronGeometry(0.14, 0),
      coreMat,
      [0, 0.44, 0],
      [0, 0, 0],
      false,
      false,
    );
    core.name = "astrolabe_core";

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
    }[] =
      pipCount === 1
        ? [
            {
              radius: 0.28,
              tube: 0.032,
              tubularSegments: 12,
              rot: [0.68, 0, 0.42],
            },
          ]
        : pipCount === 2
          ? [
              {
                radius: 0.24,
                tube: 0.028,
                tubularSegments: 11,
                rot: [0.68, 0.2, 0.42],
              },
              {
                radius: 0.31,
                tube: 0.028,
                tubularSegments: 11,
                rot: [-0.64, 0.85, -0.38],
              },
            ]
          : [
              {
                radius: 0.205,
                tube: 0.025,
                tubularSegments: 10,
                rot: [0.62, 0.15, 0.38],
              },
              {
                radius: 0.27,
                tube: 0.025,
                tubularSegments: 10,
                rot: [-0.58, 0.9, -0.34],
              },
              {
                radius: 0.33,
                tube: 0.025,
                tubularSegments: 10,
                rot: [0.18, -0.7, 1.05],
              },
            ];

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

  const chargeColor = isSuper
    ? MODERN_ENTITY_COLORS.dynamiteSuper
    : MODERN_ENTITY_COLORS.dynamiteStd;
  const hullRadius = isSuper ? 0.305 : 0.28;
  const centerY = 0.38;

  const ironMat = stdMat("#242B36", { roughness: 0.44, metalness: 0.74 });
  const brassMat = stdMat("#B88642", { roughness: 0.32, metalness: 0.86 });
  const hornMat = stdMat("#8F6A36", { roughness: 0.38, metalness: 0.82 });
  const ventMat = stdMat(chargeColor, {
    roughness: 0.22,
    emissive: chargeColor,
    emissiveIntensity: 1.55,
    flatShading: true,
  });
  const cordMat = stdMat("#6E5438", { roughness: 0.78, metalness: 0.05 });
  const sparkMat = stdMat(MODERN_ENTITY_COLORS.dynamiteSpark, {
    emissive: MODERN_ENTITY_COLORS.dynamiteSpark,
    emissiveIntensity: 2.2,
    flatShading: true,
  });

  const hull = addMesh(body, new SphereGeometry(hullRadius, 10, 7), ironMat, [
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
      0.09,
      10,
      1,
      true,
    ),
    brassMat,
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
    hornMat,
    [0, 0, 0],
  );
  for (const g of hornGeos) g.dispose();
  horns.name = "mine_horns";
  horns.userData.bronzeMap = true;

  const collar = addMesh(
    body,
    new CylinderGeometry(0.055, 0.075, 0.065, 6),
    brassMat,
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

  const jewelMat = stdMat("#14C896", {
    roughness: 0.12,
    metalness: 0.22,
    emissive: "#0D8F68",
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

  // Chamfered beveled carved dais flagstone (0.90 × 0.08 × 0.90, top flush at y = 0)
  const lower = new BoxGeometry(0.9, 0.05, 0.9);
  lower.translate(0, -0.055, 0);
  const upper = new BoxGeometry(0.84, 0.03, 0.84);
  upper.translate(0, -0.015, 0);
  const merged = mergeGeometries([lower, upper], false);
  lower.dispose();
  upper.dispose();

  addMesh(body, merged, floorMat, [0, 0, 0], [0, 0, 0], false, true);
  return root;
}

function buildTileWall(
  id: "tile_wall_outer" | "tile_wall_inner",
  height: number,
  footprint: number,
): Group {
  const root = new Group();
  root.name = id;
  const body = makeSubGroup("body", root);
  const wallMat = stdMat("#1E5B61", { roughness: 0.82 });

  if (id === "tile_wall_outer") {
    // Low-profile stepped carved curb coping (y <= 0.24, zero low-angle camera clipping)
    const lowerCurb = new BoxGeometry(footprint, height * 0.58, footprint);
    lowerCurb.translate(0, height * 0.29, 0);
    const upperCurb = new BoxGeometry(
      footprint * 0.88,
      height * 0.42,
      footprint * 0.88,
    );
    upperCurb.translate(0, height * 0.79, 0);
    const merged = mergeGeometries([lowerCurb, upperCurb], false);
    lowerCurb.dispose();
    upperCurb.dispose();
    addMesh(body, merged, wallMat, [0, 0, 0]);
    return root;
  }

  // Sculpted stratified reef/obsidian interior outcrop (3 stepped organic strata tiers)
  const tier1 = new CylinderGeometry(
    footprint * 0.46,
    footprint * 0.5,
    height * 0.38,
    7,
  );
  tier1.translate(0, height * 0.19, 0);
  const tier2 = new CylinderGeometry(
    footprint * 0.38,
    footprint * 0.45,
    height * 0.36,
    7,
  );
  tier2.rotateY(0.45);
  tier2.translate(0.02, height * 0.54, -0.02);
  const tier3 = new CylinderGeometry(
    footprint * 0.24,
    footprint * 0.36,
    height * 0.3,
    6,
  );
  tier3.rotateY(-0.32);
  tier3.translate(-0.02, height * 0.85, 0.02);

  const merged = mergeGeometries([tier1, tier2, tier3], false);
  tier1.dispose();
  tier2.dispose();
  tier3.dispose();
  addMesh(body, merged, wallMat, [0, 0, 0]);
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
  switch (modelId) {
    case "pip":
      return buildPip();
    case "drift_urchin":
      return buildDriftUrchin();
    case "pinch_crab":
      return buildPinchCrab();
    case "ink_squid":
      return buildInkSquid();
    case "volt_jelly":
      return buildVoltJelly();
    case "abyssal_kraken":
      return buildAbyssalKraken();
    case "kraken_tentacle":
      return buildKrakenTentacle();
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
      return buildTileWall("tile_wall_outer", 0.24, 0.9);
    case "tile_wall_inner":
      return buildTileWall("tile_wall_inner", 0.68, 0.86);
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
    if (geom !== undefined && !seenGeometries.has(geom)) {
      seenGeometries.add(geom);
      const indexAttr = geom.getIndex();
      if (indexAttr !== null) {
        triangles += Math.floor(indexAttr.count / 3);
      } else {
        const posAttr = geom.attributes.position;
        if (posAttr !== undefined) {
          triangles += Math.floor(posAttr.count / 3);
        }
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

  const box = new Box3().setFromObject(root);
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

/** Dispose every BufferGeometry, Material, and Texture owned by a Three.js Object3D subtree. */
export function disposeObject3DResources(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();

  root.traverse((obj) => {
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
