import { AdditiveBlending } from "three";
import {
  abs,
  diffuseColor,
  float,
  instanceIndex,
  mix,
  normalWorld,
  normalize,
  positionGeometry,
  positionLocal,
  pow,
  sin,
  smoothstep,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import {
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
} from "three/webgpu";
import { disposeAll, type MaterialFamily } from "./family.js";
import { facing } from "./shading.js";
import type { Water } from "./water.js";

export interface WildlifeParts {
  readonly mantaGlide: MeshStandardNodeMaterial;
  readonly fishSwim: MeshStandardNodeMaterial;
  readonly planktonGlow: MeshBasicNodeMaterial;
}

/** What swims and drifts far away from the Arena. */
export function createWildlife({ flow }: Water): MaterialFamily<WildlifeParts> {
  // Distant animals move their own bodies: rays beat their wings, fish sway their tails.
  const wing = abs(uv().x.sub(0.5)).mul(2.0);
  const mantaGlide = buildAnimalMat(
    "MantaGlideMaterial",
    vec3(
      0,
      // The tip follows the shoulder, so the beat travels outwards.
      sin(
        flow.mul(1.5).add(instanceIndex.toFloat().mul(2.1)).sub(wing.mul(1.1)),
      )
        .mul(wing.mul(wing))
        .mul(0.42),
      0,
    ),
  );
  // `positionLocal` already holds the instance's place in the world, so the distance to the
  // tail comes from the model itself. Fish circle the Arena, which makes outwards sideways.
  const towardsTail = positionGeometry.z.sub(0.3).negate().max(0);
  const outwards = normalize(vec2(positionLocal.x, positionLocal.z));
  const tailSway = sin(
    flow
      .mul(7.5)
      .add(instanceIndex.toFloat().mul(1.9))
      .sub(towardsTail.mul(6.0)),
  )
    .mul(towardsTail.mul(towardsTail))
    .mul(0.13);
  const fishSwim = buildAnimalMat(
    "FishSwimMaterial",
    vec3(outwards.x.mul(tailSway), 0, outwards.y.mul(tailSway)),
  );

  // Drifting specks: round and soft, without a hard edge.
  const planktonGlow = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  planktonGlow.name = "PlanktonGlowMaterial";
  planktonGlow.opacityNode = pow(facing, 2.2).mul(0.55);

  const parts = { mantaGlide, fishSwim, planktonGlow };
  return {
    parts,
    dispose() {
      disposeAll(Object.values(parts));
    },
  };
}

function buildAnimalMat(
  name: string,
  offset: Node<"vec3">,
): MeshStandardNodeMaterial {
  const mat = new MeshStandardNodeMaterial({
    color: "#ffffff",
    roughness: 0.6,
    metalness: 0.05,
  });
  mat.name = name;
  mat.positionNode = positionLocal.add(offset);
  // Pale below and darker above, as open-water animals are.
  const back = smoothstep(-0.45, 0.6, normalWorld.y);
  mat.colorNode = vec3(mix(float(1.35), float(0.62), back));
  mat.emissiveNode = diffuseColor.rgb.mul(0.12);
  return mat;
}
