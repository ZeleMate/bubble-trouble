import { voronoi2d } from "three/addons/tsl/math/voronoiNoise.js";
import {
  clamp,
  length,
  mix,
  positionWorld,
  pow,
  smoothstep,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { MaterialFamily } from "./family.js";
import type { Water } from "./water.js";

export interface CalderaParts {
  readonly magmaCaldera: MeshBasicNodeMaterial;
}

/** Molten rock in the pit in the middle of an Arena. */
export function createCaldera({
  flow,
  detail,
}: Water): MaterialFamily<CalderaParts> {
  const magmaCaldera = new MeshBasicNodeMaterial({
    color: "#ffffff",
  });
  magmaCaldera.name = "MagmaCalderaRiftMaterial";
  const magmaTime = flow.mul(0.55);
  const magmaUv1 = vec2(positionWorld.x, positionWorld.z).mul(1.35);
  const magmaNoise1 = voronoi2d(magmaUv1, magmaTime);
  const magmaNoise =
    detail === undefined
      ? magmaNoise1
      : mix(
          magmaNoise1,
          magmaNoise1
            .mul(0.68)
            .add(
              voronoi2d(
                vec2(positionWorld.x, positionWorld.z).mul(2.7),
                magmaTime.mul(-0.65),
              ).mul(0.45),
            ),
          detail,
        );
  const magmaCentered = uv().sub(vec2(0.5, 0.5)).mul(2.0);
  const magmaRad = length(magmaCentered);
  const magmaRadFade = smoothstep(1.18, 0.25, magmaRad);
  const crackHeat = pow(clamp(magmaNoise.mul(1.45), 0.0, 1.0), 1.65).mul(
    magmaRadFade.mul(0.55).add(0.45),
  );
  const rimRingHeat = smoothstep(1.04, 0.78, magmaRad)
    .mul(smoothstep(0.42, 0.78, magmaRad))
    .mul(0.68);
  const totalHeat = clamp(crackHeat.add(rimRingHeat), 0.0, 1.0);
  const calderaColor = mix(
    vec3(0.09, 0.03, 0.05),
    vec3(1.2, 0.26, 0.04),
    smoothstep(0.12, 0.48, totalHeat),
  );
  magmaCaldera.colorNode = mix(
    calderaColor,
    vec3(1.75, 1.15, 0.36),
    smoothstep(0.46, 0.85, totalHeat),
  ).mul(magmaRadFade.mul(0.5).add(0.85));

  return {
    parts: { magmaCaldera },
    dispose() {
      magmaCaldera.dispose();
    },
  };
}
