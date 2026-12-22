import {
  ConeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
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
import { createEyeRig, fibonacciDirections } from "./castParts.js";

const CORE = "#c01468";
const SPINE = "#f0309a";
const SPINE_DARK = "#8a1fb8";
const LID = "#7a0a52";
const SPINE_COUNT = 76;
const SPINE_LENGTH = 0.8;
const UP = new Vector3(0, 1, 0);

export interface DriftUrchinModelOptions {
  /** Batch the 76 spines into two InstancedMeshes for low draw-call live 3D rendering. */
  readonly instancedSpines?: boolean;
}

/** Build the Drift Urchin: glossy core, rippling spines and cross eyes on a clear face patch. */
export function createDriftUrchinModel(
  material: CastMaterialFactory = createPhongCastMaterial,
  options: DriftUrchinModelOptions = {},
): CastModel {
  const root = new Group();
  root.name = "cast_drift_urchin";
  const body = new Group();
  root.add(body);
  const coreMesh = new Mesh(
    new SphereGeometry(0.74, 32, 24),
    material({ role: "skin", color: CORE, gloss: 0.7 }),
  );
  coreMesh.name = "urchin_hull";
  body.add(coreMesh);

  const spineGeometry = new ConeGeometry(0.15, SPINE_LENGTH, 8);
  const bright = material({ role: "spine", color: SPINE, gloss: 0.7 });
  const dark = material({ role: "spine", color: SPINE_DARK, gloss: 0.7 });
  const spineGroup = new Group();
  spineGroup.name = "urchin_spines";
  body.add(spineGroup);

  const useInstanced = options.instancedSpines === true;
  const directions = fibonacciDirections(SPINE_COUNT);
  const darkCount = directions.filter((_, i) => i % 3 === 0).length;
  const brightCount = SPINE_COUNT - darkCount;
  const darkInst = useInstanced
    ? new InstancedMesh(spineGeometry, dark, darkCount)
    : null;
  const brightInst = useInstanced
    ? new InstancedMesh(spineGeometry, bright, brightCount)
    : null;
  if (darkInst !== null && brightInst !== null) {
    darkInst.name = "urchin_spines_dark";
    brightInst.name = "urchin_spines_bright";
    spineGroup.add(darkInst, brightInst);
  }

  let darkIdx = 0;
  let brightIdx = 0;
  const spines = directions.map(([x, y, z], i) => {
    const isDark = i % 3 === 0;
    const mesh = useInstanced
      ? null
      : new Mesh(spineGeometry, isDark ? dark : bright);
    if (mesh !== null) {
      spineGroup.add(mesh);
    }
    const instIndex = isDark ? darkIdx++ : brightIdx++;
    // Short stubs across the face keep the eyes clear.
    return {
      mesh,
      isDark,
      instIndex,
      x,
      y,
      z,
      reach: x > 0.2 && y > -0.45 ? 0.22 : 1,
    };
  });

  const rightEye = createEyeRig(0.4, LID, material);
  const leftEye = createEyeRig(0.4, LID, material);
  rightEye.root.position.set(0.6, 0.34, 0.38);
  leftEye.root.position.set(0.6, 0.34, -0.38);
  rightEye.root.rotation.y = -0.25;
  leftEye.root.rotation.y = 0.25;
  body.add(rightEye.root, leftEye.root);

  const direction = new Vector3();
  const pos = new Vector3();
  const quat = new Quaternion();
  const scl = new Vector3(1, 1, 1);
  const mat4 = new Matrix4();
  let lastSpinePhase = Number.NaN;
  let lastSpineAmp = Number.NaN;

  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const { amplitude, squash, scale } = pose;
      const cycle = pose.phase * Math.PI * 2;
      if (pose.phase !== lastSpinePhase || amplitude !== lastSpineAmp) {
        lastSpinePhase = pose.phase;
        lastSpineAmp = amplitude;
        for (const { mesh, isDark, instIndex, x, y, z, reach } of spines) {
          const ripple = Math.sin(cycle + y * 2.6 + Math.atan2(z, x) * 2);
          const length = (0.92 + 0.24 * ripple * amplitude) * reach;
          direction
            .set(
              x + Math.sin(cycle + z * 3) * 0.16 * amplitude,
              y + Math.cos(cycle + x * 3) * 0.13 * amplitude,
              z,
            )
            .normalize();
          if (mesh !== null) {
            mesh.scale.y = length;
            mesh.quaternion.setFromUnitVectors(UP, direction);
            mesh.position.copy(direction).multiplyScalar(0.56 + 0.36 * length);
          } else {
            const target = isDark ? darkInst : brightInst;
            if (target !== null) {
              pos.copy(direction).multiplyScalar(0.56 + 0.36 * length);
              quat.setFromUnitVectors(UP, direction);
              scl.set(1, length, 1);
              mat4.compose(pos, quat, scl);
              target.setMatrixAt(instIndex, mat4);
            }
          }
        }
        if (darkInst !== null && brightInst !== null) {
          darkInst.instanceMatrix.needsUpdate = true;
          brightInst.instanceMatrix.needsUpdate = true;
        }
      }
      rightEye.set(pose, 1);
      leftEye.set(pose, -1);
      body.rotation.set(pose.roll, 0, Math.sin(cycle) * 0.12 * amplitude);
      const girth = scale * (1 - squash * 0.65);
      body.scale.set(scale * (1 + squash), girth, girth);
      body.position.set(
        pose.lunge,
        Math.abs(Math.sin(cycle)) * 0.12 * amplitude,
        0,
      );
      root.rotation.y = pose.heading;
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}
