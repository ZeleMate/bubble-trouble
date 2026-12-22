import {
  BufferAttribute,
  Color,
  Group,
  Mesh,
  SphereGeometry,
  TorusGeometry,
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
  createFinGeometry,
  createWeldedSphere,
  fibonacciDirections,
} from "./castParts.js";

const SKIN = "#ffae08";
const SKIN_BACK = "#f27a06";
const BELLY = "#fff0b0";
const LID = "#f08a0a";
const LIP = "#ee5a1c";
const FIN_ROOT = "#ff8420";
const FIN_TIP = "#f03a10";
const BUMP_COUNT = 64;
const BUMP_HEIGHT = 0.055;
/** Moves the body so the whole silhouette, tail and crest included, is centred on the origin. */
const CENTER_X = 0.17;
const CENTER_Y = -0.08;

/** Build Pip, the golden pufferfish hero: bumpy body, ribbed fins and heavy-lidded eyes. */
export function createPipModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_pip";
  const body = new Group();
  root.add(body);

  const hull = createWeldedSphere(72, 48);
  const position = hull.getAttribute("position") as BufferAttribute;
  // Unit-sphere directions of every vertex; each pose deforms these afresh.
  const unit = Float32Array.from(position.array);
  const colors = new Float32Array(unit.length);
  // Bumps never move over the skin, so their height is worked out once.
  const bumps = new Float32Array(position.count);
  const bumpDirections = fibonacciDirections(BUMP_COUNT);
  const skin = new Color(SKIN);
  const back = new Color(SKIN_BACK);
  const belly = new Color(BELLY);
  for (let i = 0; i < position.count; i += 1) {
    const x = unit[i * 3] ?? 0;
    const y = unit[i * 3 + 1] ?? 0;
    const z = unit[i * 3 + 2] ?? 0;
    belly
      .clone()
      .lerp(skin, smoothstep(-0.62, -0.08, y))
      .lerp(back, smoothstep(0.5, 1, y) * 0.75)
      .toArray(colors, i * 3);
    if (y > -0.5 && x < 0.55) {
      for (const [bx, by, bz] of bumpDirections) {
        bumps[i] =
          (bumps[i] ?? 0) +
          BUMP_HEIGHT * smoothstep(0.985, 1, x * bx + y * by + z * bz);
      }
    }
  }
  hull.setAttribute("color", new BufferAttribute(colors, 3));
  const hullMesh = new Mesh(
    hull,
    material({ role: "skin", color: SKIN, gloss: 0.45, vertexColors: true }),
  );
  hullMesh.name = "pip_hull";
  body.add(hullMesh);

  const rightEye = createEyeRig(0.4, LID, material);
  const leftEye = createEyeRig(0.4, LID, material);
  rightEye.root.position.set(0.54, 0.5, 0.49);
  leftEye.root.position.set(0.54, 0.5, -0.49);
  rightEye.root.rotation.y = -0.36;
  leftEye.root.rotation.y = 0.36;

  const mouth = new Group();
  const lips = new Mesh(
    new TorusGeometry(0.17, 0.075, 10, 24),
    material({ role: "skin", color: LIP, gloss: 0.5 }),
  );
  lips.rotation.y = Math.PI / 2;
  const throat = new Mesh(
    new SphereGeometry(0.15, 12, 8),
    material({ role: "skin", color: "#4a1010", gloss: 0 }),
  );
  throat.scale.x = 0.3;
  mouth.add(lips, throat);

  const fin = (
    ribs: number,
    length: number,
    spread: number,
    scallop = 0.12,
  ): Mesh =>
    new Mesh(
      createFinGeometry({
        ribs,
        length,
        spread,
        scallop,
        rootColor: FIN_ROOT,
        tipColor: FIN_TIP,
      }),
      material({
        role: "fin",
        color: FIN_ROOT,
        gloss: 0.2,
        vertexColors: true,
      }),
    );
  const tail = fin(5, 0.74, 2.2);
  tail.name = "pip_tail_fin";
  const crest = new Group();
  const crestFin = fin(5, 0.66, 1.7, 0.26);
  crestFin.name = "pip_dorsal_fin";
  crestFin.rotation.z = -Math.PI / 2 - 0.25;
  crest.add(crestFin);
  const rightFin = fin(4, 0.58, 1.7);
  rightFin.name = "pip_fin_right";
  const leftFin = fin(4, 0.58, 1.7);
  leftFin.name = "pip_fin_left";
  const analFin = fin(3, 0.34, 1);
  analFin.name = "pip_anal_fin";
  analFin.rotation.z = 0.95;
  body.add(
    rightEye.root,
    leftEye.root,
    mouth,
    tail,
    crest,
    rightFin,
    leftFin,
    analFin,
  );

  let lastHullPhase = Number.NaN;
  let lastHullAmp = Number.NaN;
  let lastHullPuff = Number.NaN;

  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const { amplitude, puff, squash, scale } = pose;
      const cycle = pose.phase * Math.PI * 2;
      // The wave travels from head to tail and grows towards the tail.
      const bend = (x: number): number =>
        Math.sin(cycle - (1 - x) * 1.3) *
        0.2 *
        amplitude *
        smoothstep(0.5, -1, x);

      if (
        pose.phase !== lastHullPhase ||
        amplitude !== lastHullAmp ||
        puff !== lastHullPuff
      ) {
        lastHullPhase = pose.phase;
        lastHullAmp = amplitude;
        lastHullPuff = puff;
        for (let i = 0; i < position.count; i += 1) {
          const x = unit[i * 3] ?? 0;
          const y = unit[i * 3 + 1] ?? 0;
          const z = unit[i * 3 + 2] ?? 0;
          const cheek =
            puff *
            0.24 *
            Math.exp(
              -5 *
                ((x - 0.55) ** 2 + (y + 0.12) ** 2 + (Math.abs(z) - 0.62) ** 2),
            );
          const radius = 1 + (bumps[i] ?? 0) + cheek + puff * 0.06;
          const taper = radius * (1 - 0.36 * smoothstep(0, -1, x));
          position.setXYZ(
            i,
            x * 1.06 * radius,
            y * 0.96 * taper,
            z * 0.98 * taper + bend(x),
          );
        }
        position.needsUpdate = true;
        hull.computeVertexNormals();
      }

      rightEye.set(pose, 1);
      leftEye.set(pose, -1);
      mouth.position.set(1.03 + puff * 0.06, -0.16, 0);
      mouth.scale.set(1, 0.45 + pose.mouth * 0.95, 1.15 - pose.mouth * 0.35);
      tail.position.set(-0.92, 0, bend(-1));
      tail.rotation.y = Math.sin(cycle - 2.5) * 0.62 * amplitude;
      crest.position.set(-0.1, 0.8, bend(-0.1));
      crest.rotation.set(
        Math.sin(cycle - 1.1) * 0.34 * amplitude,
        0,
        Math.sin(cycle - 0.4) * 0.07 * amplitude + squash * 0.3,
      );
      const stroke = Math.sin(cycle) * 0.5 * amplitude;
      rightFin.position.set(0.12, -0.12, 0.86 + puff * 0.1);
      leftFin.position.set(0.12, -0.12, -0.86 - puff * 0.1);
      rightFin.rotation.set(0.25, 0.6 + stroke, 0.2);
      leftFin.rotation.set(-0.25, -0.6 - stroke, 0.2);
      analFin.position.set(-0.55, -0.62, bend(-0.55));

      body.rotation.set(
        Math.sin(cycle - 0.6) * 0.08 * amplitude + pose.roll,
        Math.sin(cycle + 0.7) * 0.1 * amplitude,
        0,
      );
      const girth = scale * (1 - squash * 0.65);
      body.scale.set(scale * (1 + squash), girth, girth);
      body.position.set(CENTER_X * scale + pose.lunge, CENTER_Y * scale, 0);
      root.rotation.y = pose.heading;
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}
