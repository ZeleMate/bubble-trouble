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
  type CastMaterialFactory,
  type CastModel,
} from "./castModel.js";
import { smoothstep } from "../scalar.js";
import {
  computeVertexNormalsFast,
  createEyeRig,
  createFinGeometry,
  createWeldedSphere,
} from "./castParts.js";

const SKIN = "#ffb60a";
const SKIN_BACK = "#ff7d06";
const SADDLE = "#ee5204";
const BELLY = "#fff2bc";
const LID = "#fb6f08";
const LIP = "#f4521a";
const FIN_ROOT = "#ff8a1c";
const FIN_TIP = "#ee2f0a";
/** Half the angle between the two sides of the fantail. */
const TAIL_SPLIT = 0.98;
/** Moves the body so the whole silhouette, tail and crest included, is centred on the origin. */
const CENTER_X = 0.19;
const CENTER_Y = -0.12;

/** Soft darker bands over the back: middle along the body, half width, and strength. */
const SADDLES = [
  [0, 0.24, 0.8],
  [-0.56, 0.2, 0.85],
] as const;

/** How strongly a saddle colours the skin at a place on the unit sphere. */
function saddleAt(x: number, y: number, z: number): number {
  // The bands lean back as they run down the sides, and end above the belly.
  const along = x + Math.abs(z) * 0.16;
  const reach = smoothstep(-0.12, 0.42, y);
  return SADDLES.reduce((most, [middle, width, strength]) => {
    const off = Math.abs(along - middle);
    return Math.max(
      most,
      strength * reach * (1 - smoothstep(width * 0.3, width, off)),
    );
  }, 0);
}

/** Build Pip, the golden fantail hero: smooth round body, split tail and heavy-lidded eyes. */
export function createPipModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_pip";
  const body = new Group();
  root.add(body);

  const hull = createWeldedSphere(80, 52);
  const position = hull.getAttribute("position") as BufferAttribute;
  // Unit-sphere directions of every vertex; each pose deforms these afresh.
  const unit = Float32Array.from(position.array);
  const colors = new Float32Array(unit.length);
  const skin = new Color(SKIN);
  const back = new Color(SKIN_BACK);
  const saddle = new Color(SADDLE);
  const belly = new Color(BELLY);
  for (let i = 0; i < position.count; i += 1) {
    const x = unit[i * 3] ?? 0;
    const y = unit[i * 3 + 1] ?? 0;
    const z = unit[i * 3 + 2] ?? 0;
    belly
      .clone()
      .lerp(skin, smoothstep(-0.6, -0.12, y))
      .lerp(back, smoothstep(0.3, 0.95, y) * 0.85)
      .lerp(saddle, saddleAt(x, y, z))
      .toArray(colors, i * 3);
  }
  hull.setAttribute("color", new BufferAttribute(colors, 3));
  const hullMesh = new Mesh(
    hull,
    material({ role: "skin", color: SKIN, gloss: 0.7, vertexColors: true }),
  );
  hullMesh.name = "pip_hull";
  body.add(hullMesh);

  const rightEye = createEyeRig(0.46, LID, material);
  const leftEye = createEyeRig(0.46, LID, material);
  rightEye.root.position.set(0.46, 0.62, 0.46);
  leftEye.root.position.set(0.46, 0.62, -0.46);
  rightEye.root.rotation.y = -0.36;
  leftEye.root.rotation.y = 0.36;

  const mouth = new Group();
  const lips = new Mesh(
    new TorusGeometry(0.19, 0.095, 12, 24),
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
  // A fantail opens to both sides, so it also shows from behind and above.
  const tail = new Group();
  tail.name = "pip_tail";
  for (const side of [1, -1] as const) {
    const lobe = fin(6, 0.9, 1.75, 0.2);
    lobe.name = side === 1 ? "pip_tail_fin_right" : "pip_tail_fin_left";
    const hinge = new Group();
    hinge.rotation.x = side * TAIL_SPLIT;
    lobe.rotation.z = -0.5;
    hinge.add(lobe);
    tail.add(hinge);
  }
  const crest = new Group();
  const crestFin = fin(5, 0.74, 1.75, 0.3);
  crestFin.name = "pip_dorsal_fin";
  crestFin.rotation.z = -Math.PI / 2 - 0.25;
  crest.add(crestFin);
  const rightFin = fin(4, 0.66, 1.7);
  rightFin.name = "pip_fin_right";
  const leftFin = fin(4, 0.66, 1.7);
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
        const posArr = position.array as Float32Array;
        for (let i = 0; i < position.count; i += 1) {
          const i3 = i * 3;
          const x = unit[i3] ?? 0;
          const y = unit[i3 + 1] ?? 0;
          const z = unit[i3 + 2] ?? 0;
          const cheek =
            puff *
            0.24 *
            Math.exp(
              -5 *
                ((x - 0.55) ** 2 + (y + 0.12) ** 2 + (Math.abs(z) - 0.62) ** 2),
            );
          const radius = 1 + cheek + puff * 0.06;
          const taper = radius * (1 - 0.36 * smoothstep(0, -1, x));
          posArr[i3] = x * 1.06 * radius;
          posArr[i3 + 1] = y * 0.96 * taper;
          posArr[i3 + 2] = z * 0.98 * taper + bend(x);
        }
        position.needsUpdate = true;
        computeVertexNormalsFast(hull);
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
