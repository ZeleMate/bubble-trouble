import {
  attribute,
  dot,
  mix,
  mx_noise_float,
  normalView,
  positionViewDirection,
  positionWorld,
  smoothstep,
  varying,
  vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";

/**
 * An explosion under water: billows of hot gas with soft edges, which run together into one
 * cloud. It glows from white over gold to amber, and what has cooled is thin silver vapour.
 */
export function createFireballMaterial(
  time: Node<"float">,
): MeshBasicNodeMaterial {
  // Every node material can glow, but the types of this one leave that out.
  const mat: MeshBasicNodeMaterial & { emissiveNode?: Node<"vec3"> } =
    new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  mat.name = "FireballMaterial";
  const puff = attribute<"vec3">("puff", "vec3");
  const heat = varying(puff.x);
  const erosion = varying(puff.y);
  const flow = positionWorld
    .mul(1.9)
    .add(vec3(varying(puff.z).mul(0.05), time.mul(-2.4), 0));
  const roll = mx_noise_float(flow);
  // The first noise bends the second, which draws it out into curls.
  const curls = mx_noise_float(flow.mul(2.2).add(roll.mul(2.2)));
  // Looking through the middle of a billow there is more gas than at its edge.
  const depth = dot(normalView, positionViewDirection).abs().clamp(0, 1);
  const glow = heat
    .mul(0.95)
    .add(roll.mul(0.55))
    .add(curls.mul(0.5))
    .add(depth.mul(0.45))
    .sub(0.42);
  const flame = mix(
    mix(
      vec3(0.5, 0.03, 0.006),
      vec3(1.0, 0.24, 0.018),
      smoothstep(0.05, 0.42, glow),
    ),
    mix(
      vec3(1.0, 0.6, 0.09),
      vec3(1.0, 0.94, 0.72),
      smoothstep(0.8, 1.15, glow),
    ),
    smoothstep(0.42, 0.8, glow),
  ).mul(smoothstep(1.0, 1.8, heat).mul(1.1).add(1.0));
  const vapour = mix(
    vec3(0.24, 0.44, 0.5),
    vec3(0.72, 0.92, 0.96),
    roll.mul(0.6).add(curls.mul(0.4)).add(depth.mul(0.55)).clamp(0, 1),
  );
  const burning = smoothstep(0.05, 0.4, heat);
  mat.colorNode = vapour.mul(burning.oneMinus());
  mat.emissiveNode = flame.mul(burning);
  const density = smoothstep(
    0.1,
    0.7,
    depth.add(roll.mul(0.35)).add(curls.mul(0.25)).sub(erosion.mul(0.5)),
  );
  mat.opacityNode = density
    .mul(smoothstep(0.02, 0.5, depth))
    .mul(smoothstep(0, 0.34, positionWorld.y))
    .mul(erosion.oneMinus());
  return mat;
}
