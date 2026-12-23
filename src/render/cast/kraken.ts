import {
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import {
  NEUTRAL_CAST_POSE,
  createPhongCastMaterial,
  disposeCastObject,
  type CastMaterialFactory,
  type CastModel,
} from "./castModel.js";
import { smoothstep } from "../scalar.js";
import {
  createEyeRig,
  createSoftBody,
  createTentacle,
  fibonacciDirections,
  placeBody,
} from "./castParts.js";

const BASALT = new Color("#4b3350");
const BASALT_LIGHT = new Color("#8a5f80");
const BASALT_DEEP = new Color("#1c1026");
/** Light that catches the outline, so the dark head stands clear of the dark seabed. */
const BASALT_EDGE = new Color("#e6b4f0").multiplyScalar(1.5);

/** Deep crimson-obsidian volcanic slate tones for live 3D Modern rendering. */
const MODERN_OBSIDIAN = new Color("#22111b");
const MODERN_CRIMSON_SLATE = new Color("#441a2a");
const MODERN_CHARRED = new Color("#0f070d");
const MODERN_RIM = new Color("#7c3346");

/** Lava colours, dull to white-hot. Values above 1 stay bright in the shade. */
const EMBER_DULL = new Color("#8a1c10");
const EMBER_HOT = new Color("#ff7a1c").multiplyScalar(2.4);
const EMBER_CORE = new Color("#ffe070").multiplyScalar(2.6);
const HORN = "#d8c4a4";
const MODERN_HORN = "#2a1826";
const MODERN_GOLD = "#d49a3a";
const LID = "#3a2440";
const MODERN_LID = "#22101a";
const SIDES = [1, -1] as const;
const EYE = new Vector3(0.7, 0.16, 0.35);
const UP = new Vector3(0, 1, 0);

/** Uneven armour plates: the seed directions of a cell pattern on the head. */
const PLATES = fibonacciDirections(30).map(([x, y, z], i) =>
  new Vector3(
    x + Math.sin(i * 12.9) * 0.16,
    y + Math.sin(i * 78.2) * 0.16,
    z + Math.sin(i * 37.7) * 0.16,
  ).normalize(),
);

/** How deep a point lies in a crack between plates, from 0 to 1. */
function crackAt(x: number, y: number, z: number): number {
  let nearest = Infinity;
  let second = Infinity;
  for (const plate of PLATES) {
    const distance = Math.hypot(plate.x - x, plate.y - y, plate.z - z);
    if (distance < nearest) {
      second = nearest;
      nearest = distance;
    } else if (distance < second) {
      second = distance;
    }
  }
  return 1 - smoothstep(0.02, 0.17, second - nearest);
}

/**
 * How close a point of the head is to its outline, from 0 to 1, as seen by the
 * raised camera in front. Strongest along the top.
 */
function outlineAt(x: number, y: number, z: number): number {
  // Normal of the rounded head, compared with the direction to the camera.
  const nx = x / 0.74;
  const ny = y / 0.92;
  const nz = z / 0.76;
  const facing = (nx * 0.88 + ny * 0.48) / Math.hypot(nx, ny, nz);
  return smoothstep(0.62, 0.22, facing) * smoothstep(-0.2, 0.5, y);
}

/** Root angle, reach and height of each arm; 0 points forward. */
const ARMS = [
  { angle: 0.34, reach: 0.72, lift: 0.1 },
  { angle: 0.95, reach: 0.95, lift: 0.3 },
  { angle: 1.62, reach: 0.9, lift: 0.62 },
  { angle: 2.45, reach: 0.95, lift: 0.95 },
].flatMap((arm, i) =>
  SIDES.map((side) => ({ ...arm, angle: arm.angle * side, side, index: i })),
);

export interface KrakenModelOptions {
  /**
   * Enable gilded-obsidian cathedral shoulder pauldrons, solar-amber crown gem,
   * angular obsidian brow plates, and instanced ember-lit suckers for Modern 3D.
   * Defaults to false so baked Retro sprites remain identical.
   */
  readonly modern?: boolean;
}

/**
 * Build the Abyssal Kraken: a cracked basalt head with golden eyes under jagged
 * brows, and eight writhing arms. `glow` opens the ember fissures.
 */
export function createKrakenModel(
  material: CastMaterialFactory = createPhongCastMaterial,
  options: KrakenModelOptions = {},
): CastModel {
  const isModern = options.modern === true;
  const root = new Group();
  root.name = "cast_abyssal_kraken";
  const body = new Group();
  const head = new Group();
  body.add(head);
  root.add(body);

  const mantle = createSoftBody(144, 88);
  const posAttr = mantle.geometry.getAttribute("position");
  const vertCount = posAttr.count;
  // Precompute static Voronoi cracks, grain, outline, and reach once per vertex.
  const cracks = new Float32Array(vertCount);
  const grains = new Float32Array(vertCount);
  const outlines = new Float32Array(vertCount);
  const reaches = new Float32Array(vertCount);
  const ys = new Float32Array(vertCount);
  for (let i = 0; i < vertCount; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    cracks[i] = crackAt(x, y, z);
    grains[i] = 0.5 + 0.5 * Math.sin(x * 17 + Math.sin(z * 13 + y * 9));
    outlines[i] = outlineAt(x, y, z);
    reaches[i] = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(x * 4 + z * 5 + y));
    ys[i] = y;
  }

  let reshapeIdx = 0;
  const place = (x: number, y: number, z: number, out: Vector3): Vector3 => {
    const crown = Math.max(0, y);
    const crack =
      reshapeIdx < vertCount ? (cracks[reshapeIdx] ?? 0) : crackAt(x, y, z);
    // Sockets pull the face in, so the brows throw a real shadow.
    const socket = Math.exp(
      -((Math.abs(z) - 0.42) ** 2 + (y - 0.12) ** 2) / 0.05,
    );
    const relief = 1 - 0.06 * crack - (x > 0 ? 0.12 * socket : 0);
    return out.set(
      (x * 0.74 - crown * crown * 0.22) * relief,
      (y > 0 ? y * 0.92 : y * 0.46) * relief,
      z * 0.76 * (1 - 0.2 * crown * crown) * relief,
    );
  };
  mantle.reshape((x, y, z, out) => {
    place(x, y, z, out);
    reshapeIdx += 1;
  });
  const skin = new Mesh(
    mantle.geometry,
    material({
      role: "shell",
      color: isModern ? "#22111b" : "#4b3350",
      gloss: isModern ? 0.55 : 0.4,
      vertexColors: true,
    }),
  );
  skin.name = "kraken_mantle";
  head.add(skin);

  if (isModern) {
    // Volcanic-obsidian pedestal skirt rooting the deity cleanly down into the magma caldera.
    const skirtMat = material({
      role: "shell",
      color: "#1b0e17",
      gloss: 0.45,
    });
    const skirt = new Mesh(
      new CylinderGeometry(0.56, 0.74, 0.58, 12),
      skirtMat,
    );
    skirt.name = "kraken_base_skirt";
    skirt.position.set(-0.04, -0.42, 0);
    body.add(skirt);
  }

  const horn = material({
    role: "spine",
    color: isModern ? MODERN_HORN : HORN,
    gloss: 0.7,
  });
  const rock = material({
    role: "shell",
    color: isModern ? "#1f101a" : "#5c3f5e",
    gloss: 0.65,
  });
  const goldTrim = isModern
    ? material({ role: "shell", color: MODERN_GOLD, gloss: 0.92 })
    : null;
  const spike = new ConeGeometry(1, 1, 7);
  const turn = new Quaternion();
  const addSpike = (
    parent: Group,
    at: Vector3,
    towards: Vector3,
    width: number,
    length: number,
    mat = horn,
  ): void => {
    const direction = towards.clone().normalize();
    const mesh = new Mesh(spike, mat);
    turn.setFromUnitVectors(UP, direction);
    mesh.quaternion.copy(turn);
    mesh.scale.set(width, length, width);
    mesh.position.copy(at).addScaledVector(direction, length * 0.35);
    parent.add(mesh);
  };
  // A crown of horns sweeps back over the head.
  for (const [x, y, z, length] of [
    [0.42, 0.9, 0, isModern ? 0.4 : 0.3],
    [0.3, 0.82, 0.48, isModern ? 0.46 : 0.36],
    [0.05, 0.66, 0.75, isModern ? 0.38 : 0.32],
    [-0.1, 0.99, 0.02, isModern ? 0.44 : 0.3],
  ] as const) {
    for (const side of z < 0.1 ? [1] : SIDES) {
      const at = place(x, y, z * side, new Vector3());
      addSpike(
        head,
        at,
        new Vector3(at.x - 0.25, at.y + 0.28, at.z * 1.5),
        isModern ? 0.095 : 0.085,
        length,
      );
    }
  }

  let crownGem: Mesh | null = null;
  const armorPlates = new Group();
  armorPlates.name = "armor_plates";
  if (isModern && goldTrim !== null) {
    // Jagged obsidian crown crest housing a glowing solar-amber core gem.
    const gemSetting = new Mesh(
      new CylinderGeometry(0.11, 0.14, 0.1, 6),
      goldTrim,
    );
    gemSetting.position.set(0.32, 0.84, 0);
    gemSetting.rotation.z = -0.35;
    head.add(gemSetting);

    crownGem = new Mesh(
      new OctahedronGeometry(0.14, 0),
      material({ role: "glow", color: "#ffc93c", gloss: 1 }),
    );
    crownGem.name = "kraken_crown_gem";
    crownGem.scale.set(0.75, 1.45, 0.78);
    crownGem.position.set(0.36, 0.96, 0);
    head.add(crownGem);

    // 3 gilded-obsidian cathedral shoulder pauldron plates (`armor_plate_1..3`).
    const plateSlabGeo = new DodecahedronGeometry(1, 0);
    const plateCrestGeo = new ConeGeometry(0.12, 0.42, 5);
    const plateRimGeo = new CylinderGeometry(0.24, 0.3, 0.07, 6);
    const plateCrackGeo = new OctahedronGeometry(0.12, 0);
    const plateCrackMat = material({
      role: "glow",
      color: "#ff6a18",
      gloss: 0.9,
    });
    const plateConfigs: readonly {
      readonly pos: readonly [number, number, number];
      readonly rot: readonly [number, number, number];
    }[] = [
      { pos: [0.06, 0.34, 0.78], rot: [0.32, 0.25, -0.18] },
      { pos: [0.06, 0.34, -0.78], rot: [-0.32, -0.25, -0.18] },
      { pos: [-0.66, 0.56, 0], rot: [0, 0, 0.42] },
    ];
    for (let i = 0; i < plateConfigs.length; i += 1) {
      const cfg = plateConfigs[i];
      if (cfg === undefined) continue;
      const plate = new Group();
      plate.name = `armor_plate_${String(i + 1)}`;
      plate.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      plate.rotation.set(cfg.rot[0], cfg.rot[1], cfg.rot[2]);

      const slab = new Mesh(plateSlabGeo, rock);
      slab.scale.set(0.36, 0.3, 0.14);
      plate.add(slab);

      const trim = new Mesh(plateRimGeo, goldTrim);
      trim.position.set(0, 0.22, 0);
      trim.scale.set(1.25, 1, 0.55);
      plate.add(trim);

      const fin = new Mesh(plateCrestGeo, rock);
      fin.position.set(-0.04, 0.34, 0);
      fin.rotation.z = 0.22;
      plate.add(fin);

      const crack = new Mesh(plateCrackGeo, plateCrackMat);
      crack.name = `armor_plate_crack_${String(i + 1)}`;
      crack.scale.set(0.95, 1.4, 0.55);
      crack.position.set(0.06, 0.02, 0.08);
      plate.add(crack);

      armorPlates.add(plate);
    }
    head.add(armorPlates);
  }

  const eyesGroup = new Group();
  eyesGroup.name = "eyes";
  head.add(eyesGroup);
  const browPlateGeo = isModern ? new DodecahedronGeometry(1, 0) : null;
  const eyes = SIDES.map((side) => {
    const eye = createEyeRig(0.235, isModern ? MODERN_LID : LID, material, {
      color: isModern ? "#ffbe28" : "#ffe038",
      slit: true,
    });
    eye.root.position.set(EYE.x - 0.1, EYE.y, EYE.z * side);
    // Turned outwards a little, so both stay visible from the side.
    eye.root.rotation.y = -0.22 * side;
    const brow = new Group();
    if (isModern && browPlateGeo !== null && goldTrim !== null) {
      // Sculpted angular obsidian armored brow plate + gilded edge ridge.
      const outerPlate = new Mesh(browPlateGeo, rock);
      outerPlate.scale.set(0.22, 0.095, 0.34);
      brow.add(outerPlate);
      const browGold = new Mesh(browPlateGeo, goldTrim);
      browGold.scale.set(0.18, 0.04, 0.29);
      browGold.position.set(0.05, 0.055, 0);
      brow.add(browGold);
    } else {
      const ridge = new Mesh(new SphereGeometry(1, 20, 12), rock);
      ridge.scale.set(0.17, 0.085, 0.3);
      brow.add(ridge);
    }
    for (const [z, length] of [
      [-0.16, 0.15],
      [0.02, 0.2],
      [0.2, 0.26],
    ] as const) {
      addSpike(
        brow,
        new Vector3(0.04, 0.05, z * side),
        new Vector3(0.45, 1, 0.5 * side),
        0.055,
        length,
      );
    }
    brow.position.set(EYE.x - 0.03, EYE.y + 0.21, EYE.z * side);
    eyesGroup.add(eye.root, brow);
    return { side, eye, brow };
  });

  const maw = new Mesh(
    new SphereGeometry(1, 20, 12),
    material({ role: "glow", color: "#ff6a18", gloss: 0.2 }),
  );
  maw.position.set(0.6, -0.2, 0);
  const fangs = new Group();
  for (const side of SIDES) {
    addSpike(
      fangs,
      new Vector3(0.7, -0.1, 0.1 * side),
      new Vector3(0.2, -1, -0.1 * side),
      0.05,
      0.2,
    );
    addSpike(
      fangs,
      new Vector3(0.66, -0.12, 0.22 * side),
      new Vector3(0.1, -1, -0.15 * side),
      0.04,
      0.13,
    );
  }
  if (isModern) {
    // Downward-hooked obsidian beak framing the glowing maw.
    addSpike(
      fangs,
      new Vector3(0.74, -0.06, 0),
      new Vector3(0.35, -1, 0),
      0.095,
      0.26,
      rock,
    );
  }
  head.add(maw, fangs);

  const tentaclesGroup = new Group();
  tentaclesGroup.name = "tentacles";
  body.add(tentaclesGroup);

  const suckerMaterial = material({
    role: isModern ? "glow" : "skin",
    color: isModern ? "#ff882c" : "#f0a8b0",
    gloss: isModern ? 0.9 : 0.5,
  });
  const sucker = new SphereGeometry(1, 8, 6);
  const SUCKERS_PER_ARM = 7;
  const suckerInst = isModern
    ? new InstancedMesh(sucker, suckerMaterial, ARMS.length * SUCKERS_PER_ARM)
    : null;
  if (suckerInst !== null) {
    suckerInst.name = "kraken_suckers";
    suckerInst.frustumCulled = false;
    tentaclesGroup.add(suckerInst);
  }

  let suckerIdx = 0;
  const arms = ARMS.map((arm) => {
    const limb = createTentacle(
      {
        rootRadius: 0.2,
        tipRadius: 0.05,
        rootColor: isModern ? "#26111e" : "#5a3560",
        tipColor: isModern ? "#681d34" : "#c04a78",
        segments: 22,
        sides: 10,
        gloss: 0.75,
      },
      material,
    );
    const seam = createTentacle(
      {
        rootRadius: 0.035,
        tipRadius: 0.012,
        rootColor: "#ffb040",
        tipColor: "#ff5a10",
        segments: 22,
        sides: 5,
      },
      (surface) => material({ ...surface, role: "glow", color: "#ff8a24" }),
    );
    const suckers = Array.from({ length: SUCKERS_PER_ARM }, (_, i) => {
      const mesh = isModern ? null : new Mesh(sucker, suckerMaterial);
      if (mesh !== null) {
        tentaclesGroup.add(mesh);
      }
      return { mesh, instIndex: suckerIdx++, t: 0.3 + i * 0.1 };
    });
    tentaclesGroup.add(limb.mesh, seam.mesh);
    return { ...arm, limb, seam, suckers };
  });

  const at = new Vector3();
  const suckerQuat = new Quaternion();
  const suckerScale = new Vector3();
  const suckerMatrix = new Matrix4();
  let lastHeat = Number.NaN;
  let lastGlow = Number.NaN;

  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const cycle = pose.phase * Math.PI * 2;
      const heat = pose.glow * (0.85 + 0.15 * Math.sin(cycle * 2));
      if (
        Number.isNaN(lastHeat) ||
        Math.abs(heat - lastHeat) > 0.008 ||
        Math.abs(pose.glow - lastGlow) > 0.008
      ) {
        lastHeat = heat;
        lastGlow = pose.glow;
        let idx = 0;
        mantle.paint((_x, _y, _z, out) => {
          const crack = cracks[idx] ?? 0;
          const grain = grains[idx] ?? 0;
          const outline = outlines[idx] ?? 0;
          const reach = reaches[idx] ?? 0;
          const y = ys[idx] ?? 0;
          idx += 1;
          if (isModern) {
            out
              .copy(MODERN_OBSIDIAN)
              .lerp(
                MODERN_CRIMSON_SLATE,
                0.55 * grain * smoothstep(-0.1, 0.8, y),
              )
              .lerp(MODERN_RIM, 0.55 * outline)
              .lerp(MODERN_CHARRED, 0.85 * smoothstep(0.1, 0.7, crack));
          } else {
            out
              .copy(BASALT)
              .lerp(BASALT_LIGHT, 0.45 * grain * smoothstep(-0.1, 0.8, y))
              .lerp(BASALT_EDGE, 0.9 * outline)
              .lerp(BASALT_DEEP, 0.85 * smoothstep(0.1, 0.7, crack));
          }
          // Weak heat stays deep in the widest cracks; full heat floods them all.
          const lava = isModern
            ? crack * smoothstep(0.84 - heat, 1.18 - heat, reach)
            : crack * smoothstep(1.05 - heat, 1.35 - heat, reach);
          out
            .lerp(EMBER_DULL, smoothstep(0.1, 0.4, lava))
            .lerp(EMBER_HOT, smoothstep(0.35, 0.75, lava))
            .lerp(EMBER_CORE, 0.7 * smoothstep(0.8, 1, lava) * pose.glow);
        });
      }

      const breath = Math.sin(cycle) * 0.025 * pose.amplitude;
      head.scale.set(1.06 + breath, 1.06 - breath, 1.06 + breath);
      head.position.y = 0.1 + Math.sin(cycle) * 0.03 * pose.amplitude;
      if (crownGem !== null) {
        crownGem.rotation.y = cycle * 0.5;
      }
      for (const { side, eye, brow } of eyes) {
        eye.set(pose, side);
        // The inner ends drop into a scowl.
        brow.rotation.x = side * (-0.42 + pose.lidTilt * 0.4);
        brow.position.y = EYE.y + 0.2 + (pose.lid - 0.62) * 0.1;
      }
      maw.scale.set(0.12, 0.03 + pose.mouth * 0.13, 0.24);

      for (const arm of arms) {
        const { angle, side, reach, index, lift } = arm;
        const beat = cycle + index * 1.7 + (side > 0 ? 0 : 2.1);
        const frontLift = isModern && index === 0 ? 0.02 : lift;
        const armReach = isModern ? reach * 0.94 : reach;
        const curve = (t: number, out: Vector3): void => {
          const sway = Math.sin(beat - t * 4.2) * 0.3 * t * pose.amplitude;
          const curl = smoothstep(0.55, 1, t);
          const bearing =
            angle + side * (0.25 * Math.sin(t * 3) + 0.9 * curl) + sway;
          const distance =
            0.4 + armReach * Math.sin(Math.min(1, t * 1.1) * 1.5);
          const rise =
            -0.24 -
            0.2 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) +
            (frontLift + 0.35 * pose.raise) * t ** 1.6 +
            0.22 * curl +
            Math.cos(beat - t * 3.4) * 0.08 * t * pose.amplitude;
          out.set(
            Math.cos(bearing) * distance * (1 - 0.18 * curl),
            rise,
            Math.sin(bearing) * distance * (1 - 0.18 * curl),
          );
        };
        arm.limb.bend(curve);
        const girth = (t: number): number => 0.2 - 0.15 * t;
        const showSeam = pose.glow > (isModern ? 0.2 : 0.45);
        arm.seam.mesh.visible = showSeam;
        if (showSeam) {
          arm.seam.bend((t, out) => {
            const s = 0.12 + t * 0.62;
            curve(s, out);
            out.y += girth(s) * 0.92;
          });
        }
        for (const { mesh, instIndex, t } of arm.suckers) {
          curve(t, at);
          const width = girth(t);
          // Along the lower front edge, where the viewer can see them.
          const sx = at.x + width * 0.62;
          const sy = at.y - width * 0.55;
          const sz = at.z;
          const sc = width * 0.42;
          if (mesh !== null) {
            mesh.position.set(sx, sy, sz);
            mesh.scale.setScalar(sc);
          } else if (suckerInst !== null) {
            at.set(sx, sy, sz);
            suckerScale.setScalar(sc);
            suckerMatrix.compose(at, suckerQuat, suckerScale);
            suckerInst.setMatrixAt(instIndex, suckerMatrix);
          }
        }
      }
      if (suckerInst !== null) {
        suckerInst.instanceMatrix.needsUpdate = true;
      }
      placeBody(root, body, pose, { y: -0.14 });
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}
