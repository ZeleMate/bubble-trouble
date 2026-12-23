import {
  Color,
  CylinderGeometry,
  Group,
  Mesh,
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
  placeBody,
  spanLimb,
} from "./castParts.js";

const SHELL = new Color("#d3121f");
const SHELL_DEEP = new Color("#6d0718");
const SHELL_RIDGE = new Color("#ff8a78");
const BELLY = new Color("#ffc9a0");
// A gold rim keeps the red shell apart from the scarlet Act 2 floor.
const SHELL_EDGE = new Color("#ffb830");
const CLAW = "#f0281e";
const CLAW_TIP = "#fff0d8";
const LEG = "#b80f22";
const LID = "#a00c1c";
const RIBS = 9;
const SIDES = [1, -1] as const;

/** Build the Pinch Crab: ribbed metallic shell, stalked eyes, six legs and snapping claws. */
export function createPinchCrabModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_pinch_crab";
  const body = new Group();
  root.add(body);

  const shell = createSoftBody(72, 36);
  const rib = (x: number, z: number): number =>
    Math.abs(Math.cos((Math.atan2(z, x) * RIBS) / 2));
  shell.reshape((x, y, z, out) => {
    const edge = Math.hypot(x, z);
    const scallop = 1 + 0.09 * (rib(x, z) - 0.5) * edge;
    out.set(
      x * 0.74 * scallop,
      (y > 0 ? y * 0.7 : y * 0.46) + 0.05 * rib(x, z) * edge * (1 - edge),
      z * 0.9 * scallop,
    );
  });
  shell.paint((x, y, z, out) => {
    const edge = Math.hypot(x, z);
    out
      .copy(BELLY)
      .lerp(SHELL, smoothstep(-0.5, -0.12, y))
      .lerp(SHELL_DEEP, 0.75 * (1 - rib(x, z)) * smoothstep(0.35, 0.8, edge))
      .lerp(SHELL_RIDGE, 0.5 * smoothstep(0.78, 1, rib(x, z)) * edge)
      .lerp(
        SHELL_EDGE,
        0.9 * smoothstep(0.8, 0.97, edge) * smoothstep(-0.3, 0, y),
      );
  });
  const shellMesh = new Mesh(
    shell.geometry,
    material({
      role: "shell",
      color: "#d3121f",
      gloss: 0.9,
      vertexColors: true,
    }),
  );
  shellMesh.name = "crab_carapace";
  body.add(shellMesh);

  const mouth = new Mesh(
    new SphereGeometry(0.16, 14, 8),
    material({ role: "skin", color: "#3a0610", gloss: 0.1 }),
  );
  body.add(mouth);

  const legMaterial = material({ role: "shell", color: LEG, gloss: 0.8 });
  const limbGeometry = new CylinderGeometry(0.1, 0.08, 1, 8);
  const footGeometry = new CylinderGeometry(0.075, 0.025, 1, 8);
  const limb = (geometry = limbGeometry): Mesh => {
    const mesh = new Mesh(geometry, legMaterial);
    body.add(mesh);
    return mesh;
  };

  const eyes = SIDES.map((side) => {
    const rig = createEyeRig(0.36, LID, material);
    rig.root.rotation.y = -0.3 * side;
    body.add(rig.root);
    return { side, rig, stalk: limb() };
  });

  const legsGroup = new Group();
  legsGroup.name = "crab_legs";
  body.add(legsGroup);
  const legLimb = (geometry = limbGeometry): Mesh => {
    const mesh = new Mesh(geometry, legMaterial);
    legsGroup.add(mesh);
    return mesh;
  };

  const legs = SIDES.flatMap((side) =>
    [0.34, 0, -0.34].map((x, i) => ({
      side,
      x,
      // Neighbouring legs, and legs across the body, move in turn.
      offset: (i + (side === 1 ? 0 : 1)) * Math.PI,
      thigh: legLimb(),
      shin: legLimb(footGeometry),
    })),
  );

  const palmGeometry = new SphereGeometry(0.32, 18, 12);
  const clawMaterial = material({ role: "shell", color: CLAW, gloss: 0.9 });
  const claws = SIDES.map((side) => {
    const claw = new Group();
    claw.name = side === 1 ? "crab_claw_right" : "crab_claw_left";
    // Turns the pincers about the arm, so they open sideways when raised.
    const twist = new Group();
    claw.add(twist);
    const palm = new Mesh(palmGeometry, clawMaterial);
    palm.scale.set(1.1, 0.95, 0.8);
    twist.add(palm);
    const pincer = (up: 1 | -1): Group => {
      const hinge = new Group();
      hinge.position.set(0.12, 0.08 * up, 0);
      const finger = createTentacle(
        {
          rootRadius: 0.2,
          tipRadius: 0.06,
          rootColor: CLAW,
          tipColor: CLAW_TIP,
          segments: 8,
          gloss: 0.9,
        },
        material,
      );
      finger.bend((t, out) => {
        out.set(
          t * 0.62,
          up * (0.26 * Math.sin(t * Math.PI) + 0.06 * (1 - t)),
          0,
        );
      });
      hinge.add(finger.mesh);
      twist.add(hinge);
      return hinge;
    };
    const upper = pincer(1);
    const lower = pincer(-1);
    body.add(claw);
    return { side, claw, twist, upper, lower, arm: limb() };
  });

  const from = new Vector3();
  const to = new Vector3();
  const knee = new Vector3();
  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const { amplitude, raise } = pose;
      const cycle = pose.phase * Math.PI * 2;

      for (const { side, rig, stalk } of eyes) {
        const bob = Math.sin(cycle + side * 0.9) * 0.05 * amplitude;
        const lean = pose.gazeX * -0.16;
        to.set(0.46, 0.78 + bob + raise * 0.05, side * 0.37 + lean);
        rig.root.position.copy(to);
        rig.set(pose, side);
        spanLimb(stalk, from.set(0.3, 0.2, side * 0.3), to);
      }
      mouth.position.set(0.66, -0.03, 0);
      mouth.scale.set(0.5, 0.25 + pose.mouth * 0.7, 1.1 - pose.mouth * 0.3);

      for (const { side, x, offset, thigh, shin } of legs) {
        const step = cycle + offset;
        const swing = Math.sin(step) * 0.2 * amplitude;
        const lift = Math.max(0, Math.cos(step)) * 0.26 * amplitude;
        knee.set(x * 1.45 + swing * 0.5, 0.06 + lift, side * 1.02);
        spanLimb(thigh, from.set(x, -0.1, side * 0.66), knee);
        spanLimb(
          shin,
          knee,
          to.set(x * 1.8 + swing, -0.58 + lift, side * 1.16),
        );
      }

      for (const { side, claw, twist, upper, lower, arm } of claws) {
        // The claws pump in turn while the crab walks.
        const pump = Math.sin(cycle + (side === 1 ? 0 : Math.PI)) * amplitude;
        claw.position.set(
          0.66 + pump * 0.1 - raise * 0.3,
          -0.16 + pump * 0.08 + raise * 0.98,
          side * (0.84 + raise * 0.1),
        );
        claw.rotation.set(side * raise * 0.35, side * 0.1, 0.25 + raise * 1.25);
        twist.rotation.x = side * (0.5 + raise * 0.75);
        const open = 0.05 + pose.mouth * 0.3;
        upper.rotation.z = open;
        lower.rotation.z = -open;
        spanLimb(arm, from.set(0.4, -0.05, side * 0.62), claw.position);
      }

      placeBody(root, body, pose, {
        x: -0.1,
        y: -0.14 + Math.abs(Math.sin(cycle)) * 0.07 * amplitude,
        roll: Math.sin(cycle) * 0.07 * amplitude,
      });
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}
