import { Color, FrontSide } from "three";
import {
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  dot,
  max,
  mix,
  normalGeometry,
  normalView,
  normalWorld,
  normalize,
  positionViewDirection,
  positionWorld,
  pow,
  reflectVector,
  sin,
  smoothstep,
  vec3,
} from "three/tsl";
import {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
} from "three/webgpu";
import {
  BUBBLE_PEARLS,
  MODERN_ENTITY_COLORS,
  PEARL_GLOW,
  pearlVeils,
  type QualityPresetConfig,
} from "../palette3d.js";
import { GLOW_COLS, GLOW_ROWS } from "../arenaGlow.js";
import { createArenaPicture, type ArenaPicture } from "./arenaPicture.js";
import type { CameraRay } from "./cameraRay.js";
import {
  disposeAll,
  type MaterialFamily,
  type MaterialLook,
} from "./family.js";
import { brightness, facing, tintNode } from "./shading.js";
import type { Water } from "./water.js";

/** How far a neighbour's light can colour a pearl. */
const PEARL_BOUNCE = 0.65;

export interface PearlParts {
  getBubbleTierMaterial(remainingBounces: number): MeshPhysicalNodeMaterial;
  readonly trappedShell: MeshStandardNodeMaterial;
  readonly incubatingShell: MeshStandardNodeMaterial;
  /** Show new coloured light on clear Bubbles, as `ArenaGlow` paints it. */
  setPearlGlow(texels: Uint8Array): void;
}

/**
 * Bubbles: a solid, milky core with a coloured rim. They are the walls of the maze, so they have
 * to stand out from the floor in every camera. One that holds an Enemy is clear glass.
 */
export function createPearls(
  { preset }: MaterialLook,
  water: Water,
  ray: CameraRay,
): MaterialFamily<PearlParts> {
  const { flow, sunRadiance, sunDirection, characterFill, surfaceColor } =
    water;
  const windowReflection = reflectWindow(flow);
  const { deepVeil, shallowVeil } = createVeils(flow);
  const pearlGlow = createArenaPicture("pearl-glow", GLOW_COLS, GLOW_ROWS, 0);
  const pearlRim = smoothstep(0.3, 0.88, facing.oneMinus());

  // Nacre: soft bands of colour that wind around the pearl and shift with the view. They
  // follow the surface, so a rolling Bubble is seen to roll.
  const onPearl = normalGeometry;
  const swirl = sin(
    onPearl.y
      .mul(4.2)
      .add(sin(onPearl.x.mul(3.4).add(0.8)).mul(1.5))
      .add(sin(onPearl.z.mul(4.1).add(onPearl.x.mul(1.9))).mul(1.2)),
  );
  const filmPhase = facing.mul(0.85).add(swirl.mul(0.24));
  const TURN = Math.PI * 2;
  const film = vec3(
    cos(filmPhase.mul(TURN)),
    cos(filmPhase.sub(0.33).mul(TURN)),
    cos(filmPhase.sub(0.67).mul(TURN)),
  );
  const milk = swirl.mul(0.5).add(0.5);

  // Sunlight that enters on one side gathers on the other.
  const gathered = pow(
    clamp(dot(normalWorld, sunDirection).negate().mul(0.75).add(0.5), 0, 1),
    2,
  ).mul(smoothstep(0.1, 0.6, facing));

  const buildPearlMat = (
    pearl: (typeof BUBBLE_PEARLS)[keyof typeof BUBBLE_PEARLS],
    filmStrength: number,
    catchesLight = false,
  ): MeshPhysicalNodeMaterial => {
    const core = new Color(pearl.core);
    const rim = new Color(pearl.rim);
    const mat = new MeshPhysicalNodeMaterial({
      color: pearl.core,
      side: FrontSide,
      roughness: 0.3,
      metalness: 0,
      clearcoatRoughness: 0.04,
    });
    applyPearlMode(mat, preset.bubbleMaterialMode);
    mat.name = `BubblePearlMaterial_${pearl.core}`;
    const nacre = tintNode(core)
      .mul(milk.mul(0.2).add(0.88))
      .mul(film.mul(filmStrength).add(1));
    const veils = pearlVeils(pearl.core);
    // The veils tint without darkening, since a pearl has to stay brighter than the floor.
    const opal = mix(
      mix(tintNode(veils.aqua), tintNode(veils.rose), deepVeil),
      mix(tintNode(veils.lavender), tintNode(veils.peach), deepVeil),
      shallowVeil,
    );
    const inside = nacre.mul(mix(vec3(1, 1, 1), opal, pearl.veil));
    const shell = mix(inside, tintNode(rim), pearlRim);
    const surface = catchesLight ? catchLight(shell, pearlGlow) : shell;
    mat.colorNode = surface;
    // Light passing through the milk keeps the shaded side from going dark.
    // A Bounce Bubble is told apart by its colour, so it keeps that in every biome.
    mat.emissiveNode = surface
      .mul(catchesLight ? PEARL_GLOW : characterFill.add(PEARL_GLOW - 0.1))
      .add(film.mul(0.5).add(0.5).mul(pearlRim.mul(filmStrength)))
      .add(inside.mul(sunRadiance).mul(gathered.mul(0.09)))
      .add(surfaceColor.mul(windowReflection.mul(0.4)));
    mat.opacityNode = ray.fade;
    return mat;
  };

  const bubbleTiers = {
    // Only the white ones: the colour of the others tells them apart.
    0: buildPearlMat(BUBBLE_PEARLS[0], 0.13, true),
    1: buildPearlMat(BUBBLE_PEARLS[1], 0.1),
    2: buildPearlMat(BUBBLE_PEARLS[2], 0.1),
    3: buildPearlMat(BUBBLE_PEARLS[3], 0.07),
  } as const;

  const { trappedShell, incubatingShell } = createShells(windowReflection, ray);

  let mode = preset.bubbleMaterialMode;
  return {
    parts: {
      getBubbleTierMaterial(remainingBounces) {
        if (remainingBounces >= 3) return bubbleTiers[3];
        if (remainingBounces === 2) return bubbleTiers[2];
        if (remainingBounces === 1) return bubbleTiers[1];
        return bubbleTiers[0];
      },
      trappedShell,
      incubatingShell,
      setPearlGlow(texels) {
        pearlGlow.paint(texels);
      },
    },
    retune(look) {
      if (look.preset.bubbleMaterialMode !== mode) {
        mode = look.preset.bubbleMaterialMode;
        for (const mat of Object.values(bubbleTiers)) {
          applyPearlMode(mat, mode);
        }
      }
    },
    dispose() {
      disposeAll([
        ...Object.values(bubbleTiers),
        trappedShell,
        incubatingShell,
        pearlGlow,
      ]);
    },
  };
}

/**
 * From below, the surface shows as a bright disc about 48.6 degrees off vertical: Snell's
 * window. Its reflection is the highlight on every Bubble, so the window is in view even when
 * the camera looks down.
 */
function reflectWindow(flow: Node<"float">): Node<"float"> {
  const windowRipple = sin(
    positionWorld.x.mul(9.0).add(positionWorld.z.mul(7.0)).add(flow.mul(1.6)),
  ).mul(0.035);
  return smoothstep(0.7, 0.84, reflectVector.y.add(windowRipple));
}

/**
 * Two soft veils of opal colour at different depths inside the pearl. How the normal changes from
 * pixel to pixel ties the view to the pearl's own surface, whichever way it has rolled, so what
 * lies under the shell can slide behind it as the camera or the Bubble moves.
 */
function createVeils(
  flow: Node<"float">,
): Readonly<Record<"deepVeil" | "shallowVeil", Node<"float">>> {
  const onPearl = normalGeometry;
  const normalStepX = dFdx(normalView);
  const normalStepY = dFdy(normalView);
  const stepPlane = cross(normalStepX, normalStepY);
  const stepArea = max(dot(stepPlane, stepPlane), 1e-20);
  const sideways = positionViewDirection.sub(
    normalView.mul(dot(normalView, positionViewDirection)),
  );
  const viewOnPearl = dFdx(onPearl)
    .mul(dot(cross(sideways, normalStepY), stepPlane).div(stepArea))
    .add(
      dFdy(onPearl).mul(
        dot(cross(normalStepX, sideways), stepPlane).div(stepArea),
      ),
    );
  /** The point that the eye meets `depth` of a radius under the shell. */
  const underShell = (depth: number): Node<"vec3"> =>
    normalize(onPearl.sub(viewOnPearl.mul(depth)));
  const drift = flow.mul(0.25);
  const veil = (depth: number, phase: number): Node<"float"> => {
    const at = underShell(depth);
    return sin(
      at.x
        .mul(2.9)
        .add(sin(at.y.mul(2.6).add(drift).add(phase)).mul(1.3))
        .add(
          sin(
            at.z
              .mul(3.1)
              .sub(drift)
              .add(phase * 1.7),
          ).mul(1.3),
        ),
    )
      .mul(0.5)
      .add(0.5);
  };
  return { deepVeil: veil(0.75, 0), shallowVeil: veil(0.4, 2.1) };
}

/**
 * A pearl is too bright for more light to show, so what it catches colours it. It stays as bright
 * as before: a Bubble is a wall of the maze and has to stand out from the floor.
 */
function catchLight(
  surface: Node<"vec3">,
  pearlGlow: ArenaPicture,
): Node<"vec3"> {
  // On the side that faces the light, the surface looks further out.
  const light = pearlGlow.at(positionWorld.xz.add(normalWorld.xz.mul(0.35)));
  const peak = max(max(light.r, light.g), light.b);
  const hue = mix(
    vec3(1, 1, 1),
    light.rgb.div(peak.max(0.001)),
    smoothstep(0, 0.25, peak).mul(PEARL_BOUNCE),
  );
  const lit = surface.mul(hue);
  return lit.mul(brightness(surface).div(brightness(lit)));
}

/** Clear glass for a Bubble with an Enemy inside, which has to stay visible. */
function createShells(
  windowReflection: Node<"float">,
  ray: CameraRay,
): Pick<PearlParts, "trappedShell" | "incubatingShell"> {
  const fresnel = pow(facing.oneMinus(), 2.6);
  const createGlass = (color: string): MeshStandardNodeMaterial => {
    const mat = new MeshStandardNodeMaterial({
      color,
      side: FrontSide,
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      depthWrite: false,
    });
    mat.name = `BubbleGlassMaterial_${color}`;
    mat.emissiveNode = tintNode(new Color(color)).mul(
      fresnel.mul(0.55).add(windowReflection.mul(0.4)),
    );
    mat.opacityNode = max(
      fresnel.mul(0.8).add(0.12),
      windowReflection.mul(0.7),
    ).mul(ray.fade);
    return mat;
  };
  return {
    trappedShell: createGlass(MODERN_ENTITY_COLORS.trappedShell),
    incubatingShell: createGlass(MODERN_ENTITY_COLORS.incubatingShell),
  };
}

/**
 * On High the pearls are opaque, because ambient occlusion only sees opaque surfaces. One
 * that hides Pip fades by covering fewer samples of each pixel. Balanced has no ambient
 * occlusion, and may have no multisampling, so the pearls blend there.
 */
function applyPearlMode(
  mat: MeshPhysicalNodeMaterial,
  mode: QualityPresetConfig["bubbleMaterialMode"],
): void {
  const isPhysical = mode === "physical";
  mat.clearcoat = isPhysical ? 1 : 0;
  mat.alphaToCoverage = isPhysical;
  mat.transparent = !isPhysical;
  mat.needsUpdate = true;
}
