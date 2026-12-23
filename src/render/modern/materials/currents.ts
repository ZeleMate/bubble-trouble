import { Color, DoubleSide } from "three";
import { abs, fract, sin, smoothstep, uniform, uv } from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import type { MaterialFamily, MaterialLook } from "./family.js";
import type { Water } from "./water.js";

export interface CurrentParts {
  readonly currentFlow: MeshBasicNodeMaterial;
}

/** Ribbons of light in the water with gliding chevrons, which show where a Current pushes. */
export function createCurrents(
  { palette }: MaterialLook,
  { flow }: Water,
): MaterialFamily<CurrentParts> {
  const flowColor = uniform(new Color(palette.currentColor));
  const currentFlow = new MeshBasicNodeMaterial({
    color: palette.currentColor,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  currentFlow.name = "CurrentFlowMaterial";
  const centeredX = abs(uv().x.sub(0.5)).mul(2.0);
  // One soft arrowhead per tile shows the direction. It stays dimmer than any threat.
  const chevronPhase = fract(uv().y.add(flow.mul(0.9)).sub(centeredX.mul(0.4)));
  const chevron = smoothstep(0.3, 0.46, chevronPhase).mul(
    smoothstep(0.62, 0.48, chevronPhase),
  );
  const flowLine = (
    offset: number,
    waveLength: number,
    speed: number,
  ): Node<"float"> =>
    smoothstep(
      0.05,
      0.0,
      abs(
        uv()
          .x.sub(0.5 + offset)
          .sub(sin(uv().y.mul(waveLength).sub(flow.mul(speed))).mul(0.05)),
      ),
    );
  const TAU = Math.PI * 2;
  const flowLines = flowLine(-0.24, TAU, 3.0).add(flowLine(0.24, TAU, 2.4));
  const edgeFade = smoothstep(1.0, 0.6, centeredX);
  currentFlow.colorNode = flowColor;
  currentFlow.opacityNode = chevron
    .mul(0.3)
    .add(flowLines.mul(0.15))
    .add(0.03)
    .mul(edgeFade);

  return {
    parts: { currentFlow },
    retune(look) {
      flowColor.value.set(look.palette.currentColor);
    },
    dispose() {
      currentFlow.dispose();
    },
  };
}
