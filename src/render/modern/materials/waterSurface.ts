import { AdditiveBlending, Color, DoubleSide, FrontSide } from "three";
import {
  clamp,
  float,
  length,
  mix,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { CameraRay } from "./cameraRay.js";
import {
  disposeAll,
  type MaterialFamily,
  type MaterialLook,
} from "./family.js";
import type { Water } from "./water.js";

export interface WaterSurfaceParts {
  readonly snellsWindowCanopy: MeshBasicNodeMaterial;
  readonly godRayCurtain: MeshBasicNodeMaterial;
}

/** The surface as it shows from below, and the shafts of light that come through it. */
export function createWaterSurface(
  { palette }: MaterialLook,
  { flow, surfaceColor, causticsAt }: Water,
  ray: CameraRay,
): MaterialFamily<WaterSurfaceParts> {
  const surfaceKind = uniform(surfaceKindOf(palette));
  const rayColor = uniform(new Color(palette.godRayColor));

  // Snell's window in the water surface: a bright disc with a rippling edge, under which
  // the biome's own spores or plumes glow. FrontSide faces down, so cameras above the
  // surface don't see it.
  const snellsWindowCanopy = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: FrontSide,
    // The fog would hide the whole surface at this distance.
    fog: false,
  });
  snellsWindowCanopy.name = "SnellsWindowCanopyMaterial";
  const canopyCentered = uv().sub(vec2(0.5, 0.5)).mul(2.0);
  // Waves seen from below: the same net of light that falls on the reef.
  const surfaceNet = causticsAt(
    canopyCentered
      .mul(1.25)
      .add(
        vec2(
          sin(canopyCentered.y.mul(9).add(flow.mul(0.6))),
          sin(canopyCentered.x.mul(8).sub(flow.mul(0.5))),
        ).mul(0.03),
      )
      .add(vec2(flow.mul(0.008), flow.mul(0.005))),
  ).g.clamp(0, 3);
  const canopyRad = length(canopyCentered).add(
    surfaceNet
      .sub(1)
      .mul(0.05)
      .add(sin(canopyCentered.x.mul(7).add(flow.mul(0.7))).mul(0.035)),
  );
  const windowDisc = smoothstep(1.0, 0.25, canopyRad);
  const isClearSurface = smoothstep(0.5, 0.0, surfaceKind);
  snellsWindowCanopy.colorNode = surfaceColor.mul(
    surfaceNet.mul(0.5).add(windowDisc.mul(0.75)).add(0.25),
  );
  snellsWindowCanopy.opacityNode = pow(windowDisc, 1.35)
    .mul(mix(float(0.55), float(0.92), isClearSurface))
    .mul(surfaceNet.mul(0.22).add(0.62))
    .clamp(0.0, 0.95);

  // Shafts of sunlight that end in a pool of light on the seabed.
  const godRayCurtain = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    // Fog would add its own colour to the light.
    fog: false,
  });
  godRayCurtain.name = "GodRayCurtainMaterial";
  // Narrow at the window, wide at the seabed.
  const rayAcross = uv()
    .x.sub(0.5)
    .abs()
    .mul(2.0)
    .div(mix(float(1.0), float(0.42), uv().y));
  const raySoftEdge = pow(clamp(rayAcross.oneMinus(), 0.0, 1.0), 1.6);
  const rayVert = smoothstep(0.0, 0.16, uv().y).mul(
    smoothstep(1.0, 0.6, uv().y),
  );
  const rayCamFade = smoothstep(
    5.0,
    13.0,
    length(positionWorld.sub(ray.cameraPosition)),
  );
  // Bands of light and shade slide through each shaft as waves pass overhead.
  const rayClock = flow.mul(0.012);
  const rayBands = causticsAt(
    vec2(
      uv().x.mul(0.36).add(positionWorld.x.mul(0.004)).add(rayClock),
      rayClock.mul(0.7).add(uv().y.mul(0.012)),
    ),
  )
    .g.clamp(0, 2.2)
    .mul(0.7)
    .add(0.22);
  godRayCurtain.colorNode = rayColor;
  godRayCurtain.opacityNode = raySoftEdge
    .mul(rayVert)
    .mul(rayBands)
    .mul(rayCamFade)
    .mul(0.3);

  const parts = { snellsWindowCanopy, godRayCurtain };
  return {
    parts,
    retune(look) {
      surfaceKind.value = surfaceKindOf(look.palette);
      rayColor.value.set(look.palette.godRayColor);
    },
    dispose() {
      disposeAll(Object.values(parts));
    },
  };
}

/** 0 for clear water. Spores and plumes hide more of the sky. */
function surfaceKindOf({ canopyKind }: MaterialLook["palette"]): number {
  if (canopyKind === "biolum_spores") return 1;
  return canopyKind === "hydrothermal_plumes" ? 2 : 0;
}
