import {
  Color,
  ConeGeometry,
  Group,
  Mesh,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import {
  NEUTRAL_CAST_POSE,
  createPhongCastMaterial,
  disposeCastObject,
  smoothstep,
  type CastMaterialFactory,
  type CastModel,
} from "./castModel.js";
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
/** Lava colours, dull to white-hot. Values above 1 stay bright in the shade. */
const EMBER_DULL = new Color("#8a1c10");
const EMBER_HOT = new Color("#ff7a1c").multiplyScalar(2.4);
const EMBER_CORE = new Color("#ffe070").multiplyScalar(2.6);
const HORN = "#d8c4a4";
const LID = "#3a2440";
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

/**
 * Build the Abyssal Kraken: a cracked basalt head with golden eyes under jagged
 * brows, and eight writhing arms. `glow` opens the ember fissures.
 */
export function createKrakenModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_abyssal_kraken";
  const body = new Group();
  const head = new Group();
  body.add(head);
  root.add(body);

  const mantle = createSoftBody(144, 88);
  const place = (x: number, y: number, z: number, out: Vector3): Vector3 => {
    const crown = Math.max(0, y);
    const crack = crackAt(x, y, z);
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
  mantle.reshape(place);
  const skin = new Mesh(
    mantle.geometry,
    material({
      role: "shell",
      color: "#4b3350",
      gloss: 0.4,
      vertexColors: true,
    }),
  );
  head.add(skin);

  const horn = material({ role: "spine", color: HORN, gloss: 0.7 });
  const rock = material({ role: "shell", color: "#5c3f5e", gloss: 0.6 });
  const spike = new ConeGeometry(1, 1, 7);
  const turn = new Quaternion();
  const addSpike = (
    parent: Group,
    at: Vector3,
    towards: Vector3,
    width: number,
    length: number,
  ): void => {
    const direction = towards.clone().normalize();
    const mesh = new Mesh(spike, horn);
    turn.setFromUnitVectors(UP, direction);
    mesh.quaternion.copy(turn);
    mesh.scale.set(width, length, width);
    mesh.position.copy(at).addScaledVector(direction, length * 0.35);
    parent.add(mesh);
  };
  // A crown of horns sweeps back over the head.
  for (const [x, y, z, length] of [
    [0.42, 0.9, 0, 0.3],
    [0.3, 0.82, 0.48, 0.36],
    [0.05, 0.66, 0.75, 0.32],
    [-0.1, 0.99, 0.02, 0.3],
  ] as const) {
    for (const side of z < 0.1 ? [1] : SIDES) {
      const at = place(x, y, z * side, new Vector3());
      addSpike(
        head,
        at,
        new Vector3(at.x - 0.25, at.y + 0.2, at.z * 1.5),
        0.085,
        length,
      );
    }
  }

  const eyes = SIDES.map((side) => {
    const eye = createEyeRig(0.235, LID, material, {
      color: "#ffe038",
      slit: true,
    });
    eye.root.position.set(EYE.x - 0.1, EYE.y, EYE.z * side);
    // Turned outwards a little, so both stay visible from the side.
    eye.root.rotation.y = -0.22 * side;
    const brow = new Group();
    const ridge = new Mesh(new SphereGeometry(1, 20, 12), rock);
    ridge.scale.set(0.17, 0.085, 0.3);
    brow.add(ridge);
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
    head.add(eye.root, brow);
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
  head.add(maw, fangs);

  const suckerMaterial = material({
    role: "skin",
    color: "#f0a8b0",
    gloss: 0.5,
  });
  const sucker = new SphereGeometry(1, 8, 6);
  const arms = ARMS.map((arm) => {
    const limb = createTentacle(
      {
        rootRadius: 0.2,
        tipRadius: 0.05,
        rootColor: "#5a3560",
        tipColor: "#c04a78",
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
    const suckers = Array.from({ length: 7 }, (_, i) => {
      const mesh = new Mesh(sucker, suckerMaterial);
      body.add(mesh);
      return { mesh, t: 0.3 + i * 0.1 };
    });
    body.add(limb.mesh, seam.mesh);
    return { ...arm, limb, seam, suckers };
  });

  const at = new Vector3();
  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const cycle = pose.phase * Math.PI * 2;
      const heat = pose.glow * (0.85 + 0.15 * Math.sin(cycle * 2));
      mantle.paint((x, y, z, out) => {
        const crack = crackAt(x, y, z);
        const grain = 0.5 + 0.5 * Math.sin(x * 17 + Math.sin(z * 13 + y * 9));
        out
          .copy(BASALT)
          .lerp(BASALT_LIGHT, 0.45 * grain * smoothstep(-0.1, 0.8, y))
          .lerp(BASALT_EDGE, 0.9 * outlineAt(x, y, z))
          .lerp(BASALT_DEEP, 0.85 * smoothstep(0.1, 0.7, crack));
        // Weak heat stays deep in the widest cracks; full heat floods them all.
        const reach = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(x * 4 + z * 5 + y));
        const lava = crack * smoothstep(1.05 - heat, 1.35 - heat, reach);
        out
          .lerp(EMBER_DULL, smoothstep(0.1, 0.4, lava))
          .lerp(EMBER_HOT, smoothstep(0.35, 0.75, lava))
          .lerp(EMBER_CORE, 0.7 * smoothstep(0.8, 1, lava) * pose.glow);
      });

      const breath = Math.sin(cycle) * 0.025 * pose.amplitude;
      head.scale.set(1.06 + breath, 1.06 - breath, 1.06 + breath);
      head.position.y = 0.1 + Math.sin(cycle) * 0.03 * pose.amplitude;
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
        const curve = (t: number, out: Vector3): void => {
          const sway = Math.sin(beat - t * 4.2) * 0.3 * t * pose.amplitude;
          const curl = smoothstep(0.55, 1, t);
          const bearing =
            angle + side * (0.25 * Math.sin(t * 3) + 0.9 * curl) + sway;
          const distance = 0.4 + reach * Math.sin(Math.min(1, t * 1.1) * 1.5);
          const rise =
            -0.24 -
            0.2 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) +
            (lift + 0.35 * pose.raise) * t ** 1.6 +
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
        arm.seam.bend((t, out) => {
          const s = 0.12 + t * 0.62;
          curve(s, out);
          out.y += girth(s) * 0.92;
        });
        arm.seam.mesh.visible = pose.glow > 0.45;
        for (const { mesh, t } of arm.suckers) {
          curve(t, at);
          const width = girth(t);
          // Along the lower front edge, where the viewer can see them.
          mesh.position.set(at.x + width * 0.62, at.y - width * 0.55, at.z);
          mesh.scale.setScalar(width * 0.42);
        }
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
