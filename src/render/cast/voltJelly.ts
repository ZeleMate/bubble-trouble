import { Color, Group, Mesh, SphereGeometry, type Vector3 } from "three";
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
  placeBody,
} from "./castParts.js";

const BELL_TOP = new Color("#8cf0ff");
const BELL = new Color("#0cb0ff");
const BELL_RIM = new Color("#8a3cff");
const CHARGED = new Color("#a0fcff");
const LID = "#1c62d0";
const LOBES = 8;
const FEELER_COUNT = 9;
const BOLT_COUNT = 6;

/** Build the Volt Jelly: a pumping glass bell with a lit core, trailing feelers and sparks. */
export function createVoltJellyModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_volt_jelly";
  const body = new Group();
  root.add(body);

  // An opaque inner bell keeps the see-through outer one from fading into the floor.
  const inner = createSoftBody(40, 24);
  inner.paint((_x, y, _z, out) => {
    out.set("#1a2fb8").lerp(new Color("#5a18c8"), smoothstep(0.4, -0.3, y));
  });
  const bell = createSoftBody(64, 32);
  const innerMesh = new Mesh(
    inner.geometry,
    material({
      role: "skin",
      color: "#1a2fb8",
      gloss: 0.3,
      vertexColors: true,
    }),
  );
  innerMesh.name = "jelly_inner_bell";
  const bellMesh = new Mesh(
    bell.geometry,
    material({
      role: "skin",
      color: "#0cb0ff",
      gloss: 1,
      vertexColors: true,
      opacity: 0.72,
    }),
  );
  bellMesh.name = "jelly_bell";
  body.add(innerMesh, bellMesh);
  // Four lit loops show through the top of the bell.
  const nucleusGroup = new Group();
  nucleusGroup.name = "jelly_nucleus";
  body.add(nucleusGroup);
  const coreGeometry = new SphereGeometry(0.17, 14, 10);
  const coreMaterial = material({ role: "glow", color: "#ff9cf0", gloss: 1 });
  const cores = [0, 1, 2, 3].map((i) => {
    const mesh = new Mesh(coreGeometry, coreMaterial);
    nucleusGroup.add(mesh);
    return { mesh, angle: (i + 0.5) * (Math.PI / 2) };
  });

  const eyes = ([1, -1] as const).map((side) => {
    const rig = createEyeRig(0.37, LID, material);
    rig.root.rotation.y = -0.34 * side;
    body.add(rig.root);
    return { side, rig };
  });

  const feelersGroup = new Group();
  feelersGroup.name = "jelly_tentacles";
  body.add(feelersGroup);
  const feelers = Array.from({ length: FEELER_COUNT }, (_, i) => {
    const angle = (i / FEELER_COUNT) * Math.PI * 2;
    const thick = i % 3 === 0;
    const feeler = createTentacle(
      {
        rootRadius: thick ? 0.13 : 0.085,
        tipRadius: thick ? 0.06 : 0.05,
        rootColor: thick ? "#7a50ff" : "#3fb4ff",
        tipColor: thick ? "#ffa0f0" : "#b8f8ff",
        sides: 6,
      },
      material,
    );
    feelersGroup.add(feeler.mesh);
    return {
      feeler,
      x: Math.cos(angle),
      z: Math.sin(angle),
      offset: i * 1.7,
      thick,
    };
  });

  const boltMaterial = material({ role: "glow", color: "#fff27a", gloss: 1 });
  const bolts = Array.from({ length: BOLT_COUNT }, (_, i) => {
    const bolt = createTentacle(
      {
        rootRadius: 0.12,
        tipRadius: 0.08,
        rootColor: "#fff27a",
        tipColor: "#ffffff",
        segments: 5,
        sides: 4,
      },
      () => boltMaterial,
    );
    body.add(bolt.mesh);
    return { bolt, angle: (i / BOLT_COUNT) * Math.PI * 2, atRest: false };
  });

  let lastBellPhase = Number.NaN;
  let lastBellAmp = Number.NaN;
  let lastBellPuff = Number.NaN;
  let lastBellGlow = Number.NaN;

  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const { amplitude, glow, puff, raise } = pose;
      const cycle = pose.phase * Math.PI * 2;
      // A quick squeeze and a slow refill, like a real jellyfish.
      const squeeze =
        (0.5 + 0.5 * Math.sin(cycle + 0.5 * Math.sin(cycle))) * amplitude;
      const width = 0.98 - squeeze * 0.24 + puff * 0.1;
      const height = 0.74 + squeeze * 0.2 + puff * 0.06;

      if (
        pose.phase !== lastBellPhase ||
        amplitude !== lastBellAmp ||
        puff !== lastBellPuff
      ) {
        lastBellPhase = pose.phase;
        lastBellAmp = amplitude;
        lastBellPuff = puff;
        const shape =
          (size: number) =>
          (x: number, y: number, z: number, out: Vector3): void => {
            const angle = Math.atan2(z, x);
            const lobe = Math.abs(Math.cos((angle * LOBES) / 2));
            const skirt = smoothstep(0.25, -0.35, y);
            // Below the rim the surface folds back up inside the bell.
            const drop = y > -0.35 ? y : -0.7 - y;
            const flare =
              1 + skirt * (0.14 - squeeze * 0.3) + skirt * lobe * 0.08;
            out.set(
              x * width * flare * size,
              drop * height * size - skirt * lobe * 0.12 + 0.28,
              z * width * flare * size,
            );
          };
        bell.reshape(shape(1));
        inner.reshape(shape(0.9));
      }
      if (glow !== lastBellGlow) {
        lastBellGlow = glow;
        bell.paint((x, y, z, out) => {
          const lobe = Math.abs(Math.cos((Math.atan2(z, x) * LOBES) / 2));
          out
            .copy(BELL)
            .lerp(BELL_TOP, smoothstep(0.5, 1, y) * 0.7)
            .lerp(BELL_RIM, smoothstep(0.25, -0.3, y))
            .lerp(BELL_TOP, smoothstep(0.9, 1, lobe) * 0.35)
            .lerp(CHARGED, glow * 0.6)
            .multiplyScalar(1 + glow * 0.6);
        });
      }

      for (const { mesh, angle } of cores) {
        mesh.position.set(
          Math.cos(angle) * 0.3 * width,
          0.28 + height * 0.72,
          Math.sin(angle) * 0.3 * width,
        );
        mesh.scale.setScalar(0.8 + 0.25 * squeeze + glow * 0.5);
      }
      for (const { side, rig } of eyes) {
        rig.root.position.set(width * 0.68, 0.3, side * (0.28 + width * 0.14));
        rig.set(pose, side);
      }

      for (const { feeler, x, z, offset, thick } of feelers) {
        const ring = (thick ? 0.36 : 0.68) * width;
        const length = (thick ? 1.1 : 0.96) * (1 + squeeze * 0.14);
        feeler.bend((t, out) => {
          const wave = Math.sin(cycle - t * 4.6 + offset) * t;
          out.set(
            x * ring * (1 - 0.25 * t * (1 - squeeze)) -
              t * t * 0.24 +
              wave * 0.17 * amplitude,
            0.02 - t * length + raise * t * t * 0.7,
            z * ring + Math.cos(cycle - t * 4 + offset) * t * 0.15 * amplitude,
          );
          out.x *= 1 + raise * t * 0.7;
          out.z *= 1 + raise * t * 0.7;
        });
      }

      bolts.forEach((entry, i) => {
        const { bolt, angle } = entry;
        // The bolts jump to a new place and length twice per cycle.
        const lit = glow > 0.05;
        bolt.mesh.visible = lit;
        if (!lit && entry.atRest) {
          return;
        }
        entry.atRest = !lit;
        const step = lit ? Math.floor(pose.phase * 8 + i) % 8 : 0;
        const at = angle + step * 1.3;
        const length = glow * (0.42 + 0.12 * ((step * 3 + i) % 3));
        bolt.bend((t, out) => {
          const zigzag = (Math.round(t * 5) % 2 === 0 ? 1 : -1) * 0.13 * glow;
          const reach = width * 0.86 + t * length;
          out.set(
            Math.cos(at) * reach - Math.sin(at) * zigzag,
            0.36 + t * length * 0.5 + zigzag,
            Math.sin(at) * reach + Math.cos(at) * zigzag,
          );
        });
      });

      placeBody(root, body, pose, {
        y: 0.08 + (squeeze - 0.5 * amplitude) * 0.16,
        roll: Math.sin(cycle) * 0.05 * amplitude,
        pitch: -0.08 + Math.sin(cycle + 1) * 0.05 * amplitude,
      });
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}
