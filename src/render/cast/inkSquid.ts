import { Color, Group, Mesh, SphereGeometry } from "three";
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
  createFinGeometry,
  createSoftBody,
  createTentacle,
  fibonacciDirections,
  placeBody,
} from "./castParts.js";

const SKIN = new Color("#6a3cf0");
const SKIN_TOP = new Color("#3a1ab4");
const FACE = new Color("#b48cff");
const SPOT = new Color("#e6c8ff");
const CHARGE_LOW = new Color("#23f0ff");
const CHARGE_HIGH = new Color("#ffd23a");
const LID = "#3f1fb8";
const ARM_ROOT = "#7a48f8";
const ARM_TIP = "#ff9ae0";
const ARM_COUNT = 8;

/** Build the Ink Squid: a tall lacquered mantle over eight rolling tentacles. */
export function createInkSquidModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_ink_squid";
  const body = new Group();
  root.add(body);

  const mantle = createSoftBody(48, 36);
  const spots = fibonacciDirections(34);
  const posAttr = mantle.geometry.getAttribute("position");
  const spotWeights = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    spotWeights[i] =
      y < 0.05
        ? 0
        : spots.reduce(
            (most, [sx, sy, sz]) =>
              Math.max(most, smoothstep(0.972, 0.99, x * sx + y * sy + z * sz)),
            0,
          );
  }
  const mantleMesh = new Mesh(
    mantle.geometry,
    material({
      role: "skin",
      color: "#6a3cf0",
      gloss: 1,
      vertexColors: true,
    }),
  );
  mantleMesh.name = "squid_mantle";
  body.add(mantleMesh);

  const eyes = ([1, -1] as const).map((side) => {
    const rig = createEyeRig(0.4, LID, material);
    rig.root.rotation.y = -0.34 * side;
    body.add(rig.root);
    return { side, rig };
  });

  const finGeometry = createFinGeometry({
    ribs: 3,
    length: 0.62,
    spread: 1.5,
    rootColor: "#5228d8",
    tipColor: ARM_TIP,
    scallop: 0.14,
  });
  const finMaterial = material({
    role: "fin",
    color: ARM_TIP,
    gloss: 0.4,
    vertexColors: true,
  });
  const fins = ([1, -1] as const).map((side) => {
    const hinge = new Group();
    const finMesh = new Mesh(finGeometry, finMaterial);
    finMesh.name = side === 1 ? "squid_fin_right" : "squid_fin_left";
    hinge.add(finMesh);
    body.add(hinge);
    return { side, hinge };
  });

  const tentaclesGroup = new Group();
  tentaclesGroup.name = "squid_tentacles";
  body.add(tentaclesGroup);
  const arms = Array.from({ length: ARM_COUNT }, (_, i) => {
    const angle = ((i + 0.5) / ARM_COUNT) * Math.PI * 2;
    const arm = createTentacle(
      {
        rootRadius: 0.15,
        tipRadius: 0.06,
        rootColor: ARM_ROOT,
        tipColor: ARM_TIP,
      },
      material,
    );
    tentaclesGroup.add(arm.mesh);
    return { arm, x: Math.cos(angle), z: Math.sin(angle), offset: i * 2.2 };
  });

  // Charging ink: a bright drop in a cyan halo at the funnel.
  const halo = new Mesh(
    new SphereGeometry(0.3, 18, 12),
    material({ role: "glow", color: "#23f0ff", gloss: 1 }),
  );
  const charge = new Mesh(
    new SphereGeometry(0.2, 16, 10),
    material({ role: "glow", color: "#fff2a0", gloss: 1 }),
  );
  body.add(halo, charge);

  let lastMantlePhase = Number.NaN;
  let lastMantleAmp = Number.NaN;
  let lastMantlePuff = Number.NaN;
  let lastMantleGlow = Number.NaN;

  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const { amplitude, glow, puff, raise } = pose;
      const cycle = pose.phase * Math.PI * 2;
      // Each stroke squeezes the mantle thin and tall, then lets it fill again.
      const squeeze = Math.sin(cycle) * amplitude;
      const girth = 0.68 * (1 - squeeze * 0.09 + puff * 0.2);
      const height = 1 + squeeze * 0.1 - puff * 0.08;

      if (
        pose.phase !== lastMantlePhase ||
        amplitude !== lastMantleAmp ||
        puff !== lastMantlePuff
      ) {
        lastMantlePhase = pose.phase;
        lastMantleAmp = amplitude;
        lastMantlePuff = puff;
        mantle.reshape((x, y, z, out) => {
          const tip = smoothstep(0.15, 1, y);
          const taper = girth * (1 - 0.42 * tip);
          const tall = y > 0 ? y * 1.02 * height : y * 0.56;
          out.set(
            x * taper -
              0.34 * tip +
              Math.sin(cycle - 1.2) * 0.08 * tip * amplitude,
            tall + 0.12,
            z * taper * 1.04,
          );
        });
      }
      if (glow !== lastMantleGlow) {
        lastMantleGlow = glow;
        let idx = 0;
        mantle.paint((x, y, _z, out) => {
          const spot = spotWeights[idx++] ?? 0;
          out
            .copy(SKIN)
            .lerp(SKIN_TOP, smoothstep(0.25, 1, y))
            .lerp(
              FACE,
              smoothstep(0.3, 0.95, x) * smoothstep(0.5, -0.2, y) * 0.8,
            )
            .lerp(SPOT, spot * 0.75);
          // The charge climbs the body from cyan at the funnel to gold spots.
          out.lerp(CHARGE_LOW, glow * 0.6 * smoothstep(0.7, -0.6, y));
          out.lerp(CHARGE_HIGH, glow * spot);
          out.multiplyScalar(1 + glow * 0.35);
        });
      }

      for (const { side, rig } of eyes) {
        rig.root.position.set(
          0.5 + puff * 0.1,
          0.08,
          side * (0.42 + puff * 0.05),
        );
        rig.set(pose, side);
      }
      for (const { side, hinge } of fins) {
        hinge.position.set(-0.26, 0.72 * height + 0.12, side * 0.24);
        hinge.rotation.set(
          0,
          side * (1.25 + Math.sin(cycle + 0.8) * 0.45 * amplitude),
          -0.35,
        );
      }

      for (const { arm, x, z, offset } of arms) {
        const front = smoothstep(0.2, 0.9, x) * raise;
        const reach = 1 + squeeze * 0.12;
        arm.bend((t, out) => {
          const wave = Math.sin(cycle + offset * 0.5 - t * 4.2) * t * amplitude;
          const spread = 0.34 + t * (0.46 - squeeze * 0.14);
          out.set(
            x * spread - t * t * 0.28 + wave * 0.16,
            -0.26 - Math.sin(t * 1.35) * 0.82 * reach + wave * 0.1,
            z * spread * 1.1 +
              Math.cos(cycle + offset - t * 4) * t * 0.14 * amplitude,
          );
          // Curl the tip up and outwards, which reads as a tentacle at any size.
          out.y += 0.24 * t * t * t;
          if (front > 0) {
            out.x += front * (0.45 * t + 0.1);
            out.y += front * t * (0.75 + 0.75 * t);
            out.z *= 1 + front * 1.5 * t;
          }
        });
      }

      const flicker = 1 + 0.18 * Math.sin(cycle * 2);
      halo.scale.setScalar(Math.max(0.001, glow * flicker));
      charge.scale.setScalar(Math.max(0.001, glow * (2 - flicker)));
      halo.position.set(0.74, -0.42, 0);
      charge.position.set(0.94, -0.4, 0);

      placeBody(root, body, pose, {
        x: 0.02,
        y: 0.02 + squeeze * 0.06,
        roll: Math.sin(cycle + 1) * 0.05 * amplitude,
        pitch: Math.sin(cycle - 0.5) * 0.06 * amplitude,
      });
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}
