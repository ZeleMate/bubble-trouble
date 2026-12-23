import { AdditiveBlending, Color, DoubleSide } from "three";
import {
  abs,
  attribute,
  clamp,
  float,
  fract,
  length,
  max,
  mix,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { disposeAll, type MaterialFamily } from "./family.js";
import type { Water } from "./water.js";

/** A plain way, one that comes back from the wall, and one that ends in a Jewel fusion. */
export type AimTint = "plain" | "bounce" | "fusion";

const AIM_TINTS: Readonly<Record<AimTint, readonly [number, number, number]>> =
  {
    plain: [0.42, 0.95, 1],
    bounce: [1, 0.88, 0.48],
    fusion: [0.3, 1, 0.6],
  };

export interface FloorSignParts {
  /** The way that a pushed Bubble will take, along a ribbon from `AimRibbon`. */
  readonly aimThread: MeshBasicNodeMaterial;
  /** The tile where it will stop. */
  readonly aimTargetRipple: MeshBasicNodeMaterial;
  /** A tile that is about to become dangerous. */
  readonly telegraphFissure: MeshBasicNodeMaterial;
  /** The colour of the way that a pushed Bubble will take. */
  setAimTint(tint: AimTint): void;
}

/** Light on the floor that tells the player what will happen there. */
export function createFloorSigns({
  flow,
}: Water): MaterialFamily<FloorSignParts> {
  const aimTint = uniform(new Color(...AIM_TINTS.plain));
  const aimThread = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  aimThread.name = "AimThreadSilkMaterial";
  const threadCore = pow(
    clamp(float(1.0).sub(abs(uv().x.sub(0.5)).mul(2.0)), 0.0, 1.0),
    2.4,
  );
  // Tiles from the start, tiles to the end, and brightness, as `AimRibbon` writes them.
  const threadReach = attribute("aimReach", "vec3");
  const threadLenFade = smoothstep(0.0, 0.45, threadReach.x)
    .mul(smoothstep(0.0, 0.5, threadReach.y))
    .mul(abs(threadReach.z));
  const threadFlow = sin(threadReach.x.mul(4.2).sub(flow.mul(6.5)))
    .mul(0.25)
    .add(0.75);
  // Short dashes on the way back from the wall.
  const threadDash = mix(
    smoothstep(-0.35, 0.25, sin(threadReach.x.mul(14).sub(flow.mul(6.5)))),
    float(1),
    step(0, threadReach.z),
  );
  aimThread.colorNode = aimTint.mul(threadFlow.mul(1.35));
  aimThread.opacityNode = threadCore
    .mul(threadLenFade)
    .mul(threadDash)
    .mul(threadFlow)
    .mul(0.72);

  const aimTargetRipple = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  aimTargetRipple.name = "AimTargetRippleMaterial";
  const rippleRad = length(uv().sub(vec2(0.5, 0.5)).mul(2.0));
  const ripplePulsePhase = fract(rippleRad.mul(1.6).sub(flow.mul(0.9)));
  const rippleInnerWave = smoothstep(0.15, 0.45, ripplePulsePhase).mul(
    smoothstep(0.85, 0.5, ripplePulsePhase),
  );
  const rippleOuterRing = smoothstep(0.68, 0.82, rippleRad).mul(
    smoothstep(1.0, 0.86, rippleRad),
  );
  const rippleMask = smoothstep(1.0, 0.82, rippleRad).mul(
    smoothstep(0.12, 0.35, rippleRad),
  );
  aimTargetRipple.colorNode = aimTint.mul(1.25);
  aimTargetRipple.opacityNode = rippleOuterRing
    .mul(0.65)
    .add(rippleInnerWave.mul(rippleMask).mul(0.38));

  // Cracks in the floor under a threat, in the colour of the instance.
  const telegraphFissure = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  telegraphFissure.name = "TelegraphFissureMaterial";
  const tfCentered = uv().sub(vec2(0.5, 0.5)).mul(2.0);
  const tfBoxDist = max(abs(tfCentered.x), abs(tfCentered.y));
  const tfBorder = smoothstep(0.72, 0.86, tfBoxDist).mul(
    smoothstep(1.0, 0.9, tfBoxDist),
  );
  const tfCrackA = smoothstep(0.16, 0.03, abs(tfCentered.x.sub(tfCentered.y)));
  const tfCrackB = smoothstep(0.16, 0.03, abs(tfCentered.x.add(tfCentered.y)));
  const tfCracks = max(tfCrackA, tfCrackB).mul(
    smoothstep(0.95, 0.2, tfBoxDist),
  );
  const tfInnerGlow = smoothstep(0.95, 0.1, length(tfCentered)).mul(0.24);
  telegraphFissure.opacityNode = tfBorder
    .mul(0.72)
    .add(tfCracks.mul(0.64))
    .add(tfInnerGlow)
    .clamp(0.0, 0.92);

  return {
    parts: {
      aimThread,
      aimTargetRipple,
      telegraphFissure,
      setAimTint(tint) {
        aimTint.value.setRGB(...AIM_TINTS[tint]);
      },
    },
    dispose() {
      disposeAll([aimThread, aimTargetRipple, telegraphFissure]);
    },
  };
}
