import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PearlLetter } from "../../sim/index.js";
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

function addEyesPair(
  eyes: Group,
  z: number,
  y: number,
  spread: number,
  radius = 0.075,
): void {
  const whiteMat = stdMat(MODERN_ENTITY_COLORS.pipEyeWhite, { roughness: 0.2 });
  const pupilMat = stdMat(MODERN_ENTITY_COLORS.pipPupil, { roughness: 0.15 });
  const eyeGeo = new SphereGeometry(radius, 8, 6);
  const pupilGeo = new SphereGeometry(radius * 0.55, 6, 5);
  for (const sign of [-1, 1] as const) {
    addMesh(eyes, eyeGeo, whiteMat, [sign * spread, y, z], [0, 0, 0], false);
    addMesh(
      eyes,
      pupilGeo,
      pupilMat,
      [sign * spread, y, z + radius * 0.65],
      [0, 0, 0],
      false,
    );
  }
}

function addTelegraphHalo(
  telegraph: Group,
  radius = 0.4,
  color?: string,
): void {
  const ring = addMesh(
    telegraph,
    new TorusGeometry(radius, 0.03, 6, 18),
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

  const goldMat = stdMat(MODERN_ENTITY_COLORS.pipBody, { roughness: 0.32 });
  const trimMat = stdMat(MODERN_ENTITY_COLORS.pipTrim, {
    roughness: 0.35,
    metalness: 0.55,
  });

  // Plump pufferfish sphere + brass belt trim + dorsal crest
  addMesh(body, new SphereGeometry(0.35, 14, 10), goldMat, [0, 0.38, 0]);
  addMesh(
    body,
    new TorusGeometry(0.34, 0.032, 6, 16),
    trimMat,
    [0, 0.34, 0],
    [Math.PI / 2, 0, 0],
  );
  addMesh(
    body,
    new ConeGeometry(0.09, 0.18, 6),
    trimMat,
    [0, 0.74, -0.04],
    [-0.25, 0, 0],
  );
  // Snout facing +Z
  addMesh(
    body,
    new SphereGeometry(0.1, 8, 6),
    trimMat,
    [0, 0.33, 0.29],
    [0, 0, 0],
  );

  // Side pectoral fins & rear tail fin inside limbs
  const finGeo = new ConeGeometry(0.09, 0.16, 6);
  addMesh(limbs, finGeo, goldMat, [-0.33, 0.36, 0.04], [0, 0, Math.PI * 0.48]);
  addMesh(limbs, finGeo, goldMat, [0.33, 0.36, 0.04], [0, 0, -Math.PI * 0.48]);
  addMesh(
    limbs,
    new ConeGeometry(0.12, 0.18, 6),
    trimMat,
    [0, 0.38, -0.33],
    [-Math.PI / 2, 0, 0],
  );

  addEyesPair(eyes, 0.29, 0.48, 0.14, 0.075);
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

  const shellMat = stdMat(MODERN_ENTITY_COLORS.urchinBody, { roughness: 0.4 });
  const spineMat = stdMat(MODERN_ENTITY_COLORS.urchinSpines, {
    roughness: 0.35,
  });

  addMesh(body, new IcosahedronGeometry(0.28, 1), shellMat, [0, 0.36, 0]);
  const spineGeo = new ConeGeometry(0.055, 0.22, 5);
  const dirs: readonly (readonly [number, number, number])[] = [
    [0, 1, 0],
    [1, 0.4, 0],
    [-1, 0.4, 0],
    [0, 0.4, 1],
    [0, 0.4, -1],
    [0.7, 0.6, 0.7],
    [-0.7, 0.6, 0.7],
    [0.7, 0.6, -0.7],
    [-0.7, 0.6, -0.7],
  ];
  for (const [dx, dy, dz] of dirs) {
    const len = Math.hypot(dx, dy, dz);
    const nx = dx / len;
    const ny = dy / len;
    const nz = dz / len;
    const pitch = Math.atan2(Math.hypot(nx, nz), ny);
    const yaw = Math.atan2(nx, nz);
    const r = 0.29;
    addMesh(
      limbs,
      spineGeo,
      spineMat,
      [nx * r, 0.36 + ny * r, nz * r],
      [Math.cos(yaw) * pitch * 0.5, yaw, -Math.sin(yaw) * pitch * 0.5],
    );
  }
  addEyesPair(eyes, 0.24, 0.39, 0.11, 0.065);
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

  const carapaceMat = stdMat(MODERN_ENTITY_COLORS.crabBody, {
    roughness: 0.38,
  });
  const clawMat = stdMat(MODERN_ENTITY_COLORS.crabClaws, { roughness: 0.3 });

  const carapace = addMesh(
    body,
    new SphereGeometry(0.3, 12, 8),
    carapaceMat,
    [0, 0.28, 0],
  );
  carapace.scale.set(1.15, 0.65, 0.95);

  const clawGeo = new BoxGeometry(0.14, 0.14, 0.22);
  addMesh(limbs, clawGeo, clawMat, [-0.28, 0.3, 0.24], [0, 0.3, 0]);
  addMesh(limbs, clawGeo, clawMat, [0.28, 0.3, 0.24], [0, -0.3, 0]);
  const legGeo = new CylinderGeometry(0.03, 0.02, 0.24, 5);
  for (const side of [-1, 1] as const) {
    for (const zOff of [-0.14, 0.04]) {
      addMesh(
        limbs,
        legGeo,
        clawMat,
        [side * 0.34, 0.14, zOff],
        [0, 0, side * 0.6],
      );
    }
  }
  addEyesPair(eyes, 0.22, 0.44, 0.12, 0.06);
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

  const bodyMat = stdMat(MODERN_ENTITY_COLORS.squidBody, { roughness: 0.3 });
  const deepMat = stdMat(MODERN_ENTITY_COLORS.squidMantle, { roughness: 0.35 });

  addMesh(body, new ConeGeometry(0.28, 0.56, 10), bodyMat, [0, 0.6, -0.02]);
  addMesh(body, new SphereGeometry(0.24, 10, 8), deepMat, [0, 0.34, 0.02]);
  const finGeo = new BoxGeometry(0.38, 0.08, 0.14);
  addMesh(limbs, finGeo, bodyMat, [0, 0.68, -0.04]);

  const tentGeo = new CylinderGeometry(0.04, 0.02, 0.26, 6);
  for (const [tx, tz] of [
    [-0.14, 0.14],
    [0.14, 0.14],
    [-0.12, -0.14],
    [0.12, -0.14],
  ] as const) {
    addMesh(tentacles, tentGeo, deepMat, [tx, 0.14, tz]);
  }
  addEyesPair(eyes, 0.22, 0.36, 0.11, 0.068);
  addTelegraphHalo(telegraph, 0.42, MODERN_ENTITY_COLORS.inkTrap);
  return root;
}

function buildVoltJelly(): Group {
  const root = new Group();
  root.name = "volt_jelly";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const eyes = makeSubGroup("eyes", root);
  const telegraph = makeSubGroup("telegraph", root);

  const domeMat = stdMat(MODERN_ENTITY_COLORS.jellyBody, {
    roughness: 0.22,
    emissive: MODERN_ENTITY_COLORS.jellyBody,
    emissiveIntensity: 0.8,
    transparent: true,
    opacity: 0.88,
  });
  const coreMat = stdMat(MODERN_ENTITY_COLORS.jellyCore, {
    roughness: 0.3,
    emissive: MODERN_ENTITY_COLORS.jellyBody,
    emissiveIntensity: 0.4,
  });

  const dome = addMesh(
    body,
    new SphereGeometry(0.32, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
    domeMat,
    [0, 0.44, 0],
  );
  dome.scale.set(1, 0.92, 1);
  addMesh(body, new SphereGeometry(0.18, 10, 8), coreMat, [0, 0.42, 0]);

  const strandGeo = new CylinderGeometry(0.03, 0.015, 0.34, 5);
  for (const [lx, lz] of [
    [-0.14, 0.1],
    [0.14, 0.1],
    [-0.1, -0.14],
    [0.1, -0.14],
  ] as const) {
    addMesh(limbs, strandGeo, domeMat, [lx, 0.2, lz]);
  }
  addEyesPair(eyes, 0.22, 0.5, 0.1, 0.055);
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

  const bodyMat = stdMat(MODERN_ENTITY_COLORS.krakenBody, { roughness: 0.35 });
  const armorMat = stdMat(MODERN_ENTITY_COLORS.krakenArmor, {
    roughness: 0.28,
    metalness: 0.45,
  });
  const glowMat = stdMat(MODERN_ENTITY_COLORS.krakenGlow, {
    emissive: MODERN_ENTITY_COLORS.krakenGlow,
    emissiveIntensity: 1.35,
  });

  // Domed mantle (fits safely inside 2.8 x 2.4 x 2.8!)
  const mantle = addMesh(
    body,
    new SphereGeometry(0.95, 16, 12),
    bodyMat,
    [0, 1.05, 0],
  );
  mantle.scale.set(1.05, 1.15, 1.05);
  addMesh(
    body,
    new CylinderGeometry(0.86, 1.08, 0.65, 12),
    bodyMat,
    [0, 0.34, 0],
  );

  // 3 segmented armor plates around crown (represent 3 HP / phase breaks)
  const plateGeo = new BoxGeometry(0.75, 0.46, 0.22);
  const plateAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3] as const;
  for (const [i, a] of plateAngles.entries()) {
    const plate = addMesh(
      armorPlates,
      plateGeo,
      armorMat,
      [Math.sin(a) * 0.96, 1.05, Math.cos(a) * 0.96],
      [0, a, 0],
    );
    plate.name = `armor_plate_${String(i + 1)}`;
  }

  // Glowing dorsal fissure crown
  addMesh(
    body,
    new TorusGeometry(0.56, 0.07, 6, 18),
    glowMat,
    [0, 1.85, 0],
    [Math.PI / 2, 0, 0],
  );

  // 6 sweeping base tentacles staying within [-1.35, 1.35] XZ
  const tentGeo = new ConeGeometry(0.2, 0.72, 8);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const r = 0.94;
    addMesh(
      tentacles,
      tentGeo,
      bodyMat,
      [Math.sin(a) * r, 0.34, Math.cos(a) * r],
      [Math.cos(a) * 0.52, 0, -Math.sin(a) * 0.52],
    );
  }

  addEyesPair(eyes, 0.92, 0.86, 0.36, 0.16);
  addTelegraphHalo(telegraph, 1.24, MODERN_ENTITY_COLORS.krakenGlow);
  return root;
}

function buildKrakenTentacle(): Group {
  const root = new Group();
  root.name = "kraken_tentacle";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const telegraph = makeSubGroup("telegraph", root);

  const tentMat = stdMat(MODERN_ENTITY_COLORS.tentacleBody, {
    roughness: 0.34,
  });
  const dangerMat = stdMat(MODERN_ENTITY_COLORS.tentacleDanger, {
    emissive: MODERN_ENTITY_COLORS.tentacleDanger,
    emissiveIntensity: 1.2,
  });

  addMesh(body, new ConeGeometry(0.26, 0.96, 10), tentMat, [0, 0.48, 0]);
  addMesh(
    limbs,
    new TorusGeometry(0.2, 0.04, 6, 12),
    dangerMat,
    [0, 0.24, 0],
    [Math.PI / 2, 0, 0],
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

  const shellMat = stdMat(color, {
    roughness: 0.12,
    metalness: 0.05,
    transparent: true,
    opacity: 0.72,
  });
  const isClear = id === "bubble_clear";
  const shell = addMesh(
    body,
    new SphereGeometry(0.39, 14, 10),
    shellMat,
    [0, 0.42, 0],
    [0, 0, 0],
    !isClear,
    !isClear,
  );
  shell.name = "bubble_shell";

  if (pipCount > 0) {
    const pipMat = stdMat("#FFFFFF", {
      emissive: color,
      emissiveIntensity: 1.1,
    });
    const pipGeo = new OctahedronGeometry(0.065, 0);
    for (let i = 0; i < pipCount; i += 1) {
      const angle = (i / pipCount) * Math.PI * 2;
      const bead = addMesh(
        limbs,
        pipGeo,
        pipMat,
        [Math.sin(angle) * 0.14, 0.42, Math.cos(angle) * 0.14],
        [0, 0, 0],
        false,
      );
      bead.name = `bounce_pip_${String(i + 1)}`;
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
  const chargeMat = stdMat(chargeColor, { roughness: 0.34 });
  const capMat = stdMat(MODERN_ENTITY_COLORS.dynamiteCap, {
    roughness: 0.3,
    metalness: 0.65,
  });
  const sparkMat = stdMat(MODERN_ENTITY_COLORS.dynamiteSpark, {
    emissive: MODERN_ENTITY_COLORS.dynamiteSpark,
    emissiveIntensity: 1.8,
  });

  addMesh(
    body,
    new CylinderGeometry(
      isSuper ? 0.32 : 0.27,
      isSuper ? 0.32 : 0.27,
      isSuper ? 0.56 : 0.48,
      10,
    ),
    chargeMat,
    [0, isSuper ? 0.36 : 0.32, 0],
  );
  addMesh(body, new CylinderGeometry(0.3, 0.3, 0.08, 10), capMat, [
    0,
    isSuper ? 0.64 : 0.56,
    0,
  ]);
  addMesh(
    limbs,
    new OctahedronGeometry(isSuper ? 0.11 : 0.08, 0),
    sparkMat,
    [0, isSuper ? 0.8 : 0.7, 0],
    [0, 0, 0],
    false,
  );
  if (isSuper) {
    const finGeo = new BoxGeometry(0.76, 0.22, 0.08);
    addMesh(limbs, finGeo, capMat, [0, 0.34, 0]);
    addMesh(limbs, finGeo, capMat, [0, 0.34, 0], [0, Math.PI / 2, 0]);
  }
  addTelegraphHalo(telegraph, 0.42, MODERN_ENTITY_COLORS.telegraphDanger);
  return root;
}

function buildJewel(): Group {
  const root = new Group();
  root.name = "jewel";
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);

  const jewelMat = stdMat(MODERN_ENTITY_COLORS.jewel, {
    roughness: 0.12,
    metalness: 0.2,
    emissive: MODERN_ENTITY_COLORS.jewel,
    emissiveIntensity: 0.85,
    flatShading: true,
  });
  const coreMat = stdMat(MODERN_ENTITY_COLORS.jewelCore, {
    emissive: MODERN_ENTITY_COLORS.jewel,
    emissiveIntensity: 1.4,
  });

  const crystal = addMesh(
    body,
    new OctahedronGeometry(0.36, 0),
    jewelMat,
    [0, 0.44, 0],
  );
  crystal.scale.set(0.95, 1.18, 0.95);
  addMesh(
    limbs,
    new OctahedronGeometry(0.16, 0),
    coreMat,
    [0, 0.44, 0],
    [0, Math.PI / 4, 0],
    false,
  );
  return root;
}

function buildDrifter(
  id: "drifter_pearl" | "drifter_freeze" | "drifter_invis",
): Group {
  const root = new Group();
  root.name = id;
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);

  const orbColor =
    id === "drifter_pearl"
      ? MODERN_ENTITY_COLORS.pearlGold
      : id === "drifter_freeze"
        ? MODERN_ENTITY_COLORS.freezeCyan
        : MODERN_ENTITY_COLORS.invisViolet;

  const orbMat = stdMat(orbColor, {
    roughness: 0.18,
    emissive: orbColor,
    emissiveIntensity: 0.7,
    transparent: true,
    opacity: 0.78,
  });
  addMesh(body, new SphereGeometry(0.32, 12, 10), orbMat, [0, 0.42, 0]);

  if (id === "drifter_pearl") {
    const decalMat = stdMat("#FFFFFF", {
      roughness: 0.25,
      emissive: MODERN_ENTITY_COLORS.pearlGold,
      emissiveIntensity: 0.45,
      transparent: true,
      side: DoubleSide,
    });
    const decal = addMesh(
      limbs,
      new PlaneGeometry(0.4, 0.4),
      decalMat,
      [0, 0.42, 0],
      [0, 0, 0],
      false,
      false,
    );
    decal.name = "pearl_decal";
  } else if (id === "drifter_freeze") {
    const iceMat = stdMat("#FFFFFF", {
      emissive: MODERN_ENTITY_COLORS.freezeCyan,
      emissiveIntensity: 1.35,
      flatShading: true,
    });
    addMesh(
      limbs,
      new OctahedronGeometry(0.18, 0),
      iceMat,
      [0, 0.42, 0],
      [0, 0, 0],
      false,
    );
  } else {
    const ringMat = stdMat(MODERN_ENTITY_COLORS.invisViolet, {
      emissive: MODERN_ENTITY_COLORS.invisViolet,
      emissiveIntensity: 1.25,
    });
    addMesh(
      limbs,
      new TorusGeometry(0.18, 0.04, 6, 12),
      ringMat,
      [0, 0.42, 0],
      [Math.PI / 4, 0, 0],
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
