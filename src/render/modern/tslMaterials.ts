import {
  AdditiveBlending,
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  type MeshStandardMaterial,
  LinearFilter,
  RGBAFormat,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import { voronoi2d } from "three/addons/tsl/math/voronoiNoise.js";
import {
  abs,
  atan,
  attribute,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  diffuseColor,
  materialColor,
  materialEmissive,
  materialOpacity,
  dot,
  exp,
  float,
  fract,
  instanceIndex,
  length,
  max,
  mix,
  mx_noise_float,
  normalGeometry,
  normalView,
  normalWorld,
  normalize,
  positionGeometry,
  positionLocal,
  positionViewDirection,
  positionWorld,
  pow,
  reflectVector,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
} from "three/tsl";
import {
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshSSSNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
  type UniformNode,
} from "three/webgpu";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../sim/index.js";
import { CAUSTIC_PEAK } from "./causticTexture.js";
import type { Vec3Tuple } from "./cameraPlanner.js";
import {
  BUBBLE_PEARLS,
  characterFill,
  MODERN_ENTITY_COLORS,
  LUMINANCE_WEIGHTS,
  PEARL_GLOW,
  pearlVeils,
  type ModernThemePalette,
  type QualityPresetConfig,
} from "./palette3d.js";
import {
  MAX_REEF_PULSES,
  REEF_PULSE_WIDTH,
  type PlannedReefPulse,
} from "./reefPulse.js";
import {
  BOUNCE_ALBEDO,
  GLOW_COLS,
  GLOW_ROWS,
  STONE_YIELD,
} from "./arenaGlow.js";
import {
  MIRROR_ABOVE,
  MIRROR_COLS,
  MIRROR_GLANCING,
  MIRROR_HEIGHT,
  MIRROR_ROWS,
} from "./arenaMirror.js";
import { RIPPLE_COLS, RIPPLE_ROWS } from "./rippleField.js";
import {
  BOUNCE_RING_TUBE,
  CORD_BURNS,
  RING_COLORS,
  MINE_TURN,
} from "./toyModels.js";
import type { ProceduralPbrTextureSet } from "./proceduralTextures.js";

export type TslMaterialFamilyId =
  | "BubblePearlMaterial"
  | "ReefCausticsMaterial"
  | "CurrentFlowMaterial"
  | "BiolumEmissiveMaterial";

/** A plain way, one that comes back from the wall, and one that ends in a Jewel fusion. */
export type AimTint = "plain" | "bounce" | "fusion";

/** Blue for the player's own ghost, and the green of an old terminal for the Agent's. */
const GHOST_TINTS: Readonly<
  Record<
    "player" | "agent",
    Readonly<Record<"body" | "rim", readonly [number, number, number]>>
  >
> = {
  player: { body: [0.06, 0.36, 1], rim: [0.62, 0.92, 1] },
  agent: { body: [0.03, 0.62, 0.12], rim: [0.7, 1, 0.55] },
};

const AIM_TINTS: Readonly<Record<AimTint, readonly [number, number, number]>> =
  {
    plain: [0.42, 0.95, 1],
    bounce: [1, 0.88, 0.48],
    fusion: [0.3, 1, 0.6],
  };

/**
 * Shared TSL material families driving bubbles, sunlight with caustics, the living reef,
 * current chevrons, camera-ray proximity fade, and selective HDR bioluminescent bloom
 * across WebGPU and WebGL2 fallback.
 */
export interface SharedTslMaterials {
  readonly uCamPos: UniformNode<"vec3">;
  readonly uPipPos: UniformNode<"vec3">;
  readonly cameraRayFadeNode: Node<"float">;
  readonly bubblePearl: MeshPhysicalNodeMaterial;
  readonly getBubbleTierMaterial: (
    remainingBounces: number,
  ) => MeshPhysicalNodeMaterial;
  readonly trappedShell: MeshStandardNodeMaterial;
  readonly incubatingShell: MeshStandardNodeMaterial;
  readonly reefCausticsFloor: MeshStandardNodeMaterial;
  readonly reefCausticsWall: MeshStandardNodeMaterial;
  readonly reefCausticsInnerWall: MeshStandardNodeMaterial;
  /** Light of the sun after the waves have focused it, for `DirectionalLight.colorNode`. */
  readonly sunlight: Node<"vec3">;
  /** Rock, ruins and stony corals: vertex colours times the instance tint. */
  readonly reefSolid: MeshStandardNodeMaterial;
  /** Thin and soft growth that moves in the current and lets light through. */
  readonly reefFlora: MeshStandardNodeMaterial;
  readonly seabedSand: MeshStandardNodeMaterial;
  readonly planktonGlow: MeshBasicNodeMaterial;
  readonly snellsWindowCanopy: MeshBasicNodeMaterial;
  readonly godRayCurtain: MeshBasicNodeMaterial;
  readonly mantaGlide: MeshStandardNodeMaterial;
  readonly fishSwim: MeshStandardNodeMaterial;
  readonly aimThread: MeshBasicNodeMaterial;
  readonly ghostPip: MeshBasicNodeMaterial;
  readonly ghostDepth: MeshBasicNodeMaterial;
  readonly aimTargetRipple: MeshBasicNodeMaterial;
  readonly telegraphFissure: MeshBasicNodeMaterial;
  readonly finGossamerSss: MeshStandardNodeMaterial;
  readonly urchinSpineSss: MeshStandardNodeMaterial;
  readonly krakenVolcanicMantle: MeshStandardNodeMaterial;
  readonly magmaCaldera: MeshBasicNodeMaterial;
  readonly currentFlow: MeshBasicNodeMaterial;
  readonly biolumEmissive: MeshStandardNodeMaterial;
  /** Billows of a blast. Reads the instance attribute `puff`: heat, erosion, seed. */
  readonly fireball: MeshBasicNodeMaterial;
  /** Small air bubbles, in the colour of the instance. */
  readonly airBead: MeshBasicNodeMaterial;
  /** Stars, shell splinters and embers that glow in the colour of the instance. */
  readonly toyGlow: MeshStandardNodeMaterial;
  /**
   * All parts of a mine. `userData.burnt` of a mesh says how much of its fuse is gone: the spark
   * eats the cord first, then fire runs down the seams of the hull.
   */
  readonly mine: MeshStandardNodeMaterial;
  /**
   * Rings of a Bounce Bubble, in the colour of the Bounce Tier in `userData.tier`. At a
   * `userData.loose` of 1 a ring has worn away to nothing.
   */
  readonly bounceRing: MeshStandardNodeMaterial;
  setCameraRayTargets(camPos: Vec3Tuple, pipPos: Vec3Tuple): void;
  /** The colour of the way that a pushed Bubble will take. */
  setAimTint(tint: AimTint): void;
  /** Whose ghost it is, how visible it is, how far its tail swings and where in the swing it is. */
  setGhost(
    opacity: number,
    sway: number,
    phase: number,
    byAgent: boolean,
  ): void;
  /** Waves of light that run over the Arena and through the reef. */
  setReefPulses(pulses: readonly PlannedReefPulse[]): void;
  /** Show a new state of the water over the Arena, as `RippleField` paints it. */
  setRipples(texels: Uint8Array): void;
  /** Show new coloured light on the stone, as `ArenaGlow` paints it. */
  setStoneGlow(texels: Uint8Array): void;
  /** Show new coloured light on clear Bubbles, as `ArenaGlow` paints it. */
  setPearlGlow(texels: Uint8Array): void;
  /** Show new bodies in the polished floor, as `ArenaMirror` paints them. */
  setFloorMirror(texels: Uint8Array): void;
  /**
   * Let Pip or an Enemy bring their own light: an edge in its own colour and a little of that colour
   * all over, or eyes that stay white in coloured water.
   */
  lightCharacter(material: MeshStandardMaterial, part: "body" | "eye"): void;
  /** Dark skin, horn or rock of the Kraken in the look of `source`, with a lit outline. */
  createKrakenHide(source: MeshStandardMaterial): MeshStandardNodeMaterial;
  /** Brightness of the lava in the veins of the Kraken. */
  setKrakenHeat(heat: number): void;
  /** `direction` points from the scene to the sun. */
  setSunlight(color: Color, intensity: number, direction: Vector3): void;
  update(
    elapsedSec: number,
    palette: ModernThemePalette,
    preset: QualityPresetConfig,
    suppressMotion?: boolean,
  ): void;
  dispose(): void;
}

/**
 * Build a lightweight TSL camera-ray proximity fade node that smoothly dissolves
 * foreground bubbles or reef outcrops sitting directly along the segment between
 * `uCamPos` and `uPipPos` so Pip is never occluded at low 3rd-person angles.
 */
export function createCameraRayFadeNode(
  uCamPos: UniformNode<"vec3">,
  uPipPos: UniformNode<"vec3">,
  fadeRadius = 1.45,
  minOpacity = 0.18,
): Node<"float"> {
  const camToPip = uPipPos.sub(uCamPos);
  const segLenSq = max(dot(camToPip, camToPip), float(0.0001));
  const t = dot(positionWorld.sub(uCamPos), camToPip).div(segLenSq);
  const closest = uCamPos.add(camToPip.mul(clamp(t, 0.0, 1.0)));
  const perpDist = length(positionWorld.sub(closest));
  const betweenMask = smoothstep(0.06, 0.16, t).mul(smoothstep(0.95, 0.8, t));
  const rayProximity = smoothstep(fadeRadius, fadeRadius * 0.32, perpDist).mul(
    betweenMask,
  );
  return mix(float(1.0), float(minOpacity), rayProximity);
}

/**
 * An explosion under water: billows of hot gas with soft edges, which run together into one
 * cloud. It glows from white over gold to amber, and what has cooled is thin silver vapour.
 */
function createFireballMaterial(
  uTime: UniformNode<"float">,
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
    .add(vec3(varying(puff.z).mul(0.05), uTime.mul(-2.4), 0));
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

/** How far ripples bend the net of sunlight, in tiles. */
const RIPPLE_BEND = 0.8;
/** How much brighter the light under a crest gets. */
const RIPPLE_LIGHT = 1.5;
/** How much darker it gets under a hollow. Far below 1, or the light would turn negative. */
const RIPPLE_SHADE = 0.4;
/** How brightly a crest glints on the dark stone of the Arena. */
const RIPPLE_GLINT = 0.5;

/** How far a neighbour's light can colour a pearl. */
const PEARL_BOUNCE = 0.65;

/** A small picture of the whole Arena, seen from above, that is painted again while playing. */
function createArenaTexture(
  name: string,
  cols: number,
  rows: number,
  fill: number,
): DataTexture & { readonly image: { readonly data: Uint8Array } } {
  const data = new Uint8Array(cols * rows * 4).fill(fill);
  const map = new DataTexture(data, cols, rows, RGBAFormat);
  map.name = name;
  map.magFilter = LinearFilter;
  map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map as DataTexture & { readonly image: { readonly data: Uint8Array } };
}

/** Construct the 4 shared TSL node material families using three/webgpu and three/tsl. */
export function createSharedTslMaterials(
  initialPalette: ModernThemePalette,
  initialPreset: QualityPresetConfig,
  textures?: ProceduralPbrTextureSet,
): SharedTslMaterials {
  const uTime = uniform(0);
  const uCausticTint = uniform(new Color(initialPalette.causticTint));
  const uCausticIntensity = uniform(initialPalette.causticIntensity);
  const uCausticArenaGain = uniform(initialPalette.causticArenaGain);
  const uCausticOuterGain = uniform(initialPalette.causticOuterGain);
  const initialLayers: number = initialPreset.causticLayers;
  const uCausticLayers = uniform(initialLayers);
  const uFlowColor = uniform(new Color(initialPalette.currentColor));
  const uBiolumColor = uniform(new Color(initialPalette.spawnerGlow));
  const uCanopyColor = uniform(new Color(initialPalette.canopyColor));
  const uGodRayColor = uniform(new Color(initialPalette.godRayColor));
  const canopyKindValue = (kind: ModernThemePalette["canopyKind"]): number =>
    kind === "biolum_spores" ? 1 : kind === "hydrothermal_plumes" ? 2 : 0;
  const uCanopyMode = uniform(canopyKindValue(initialPalette.canopyKind));
  const uMotionEnabled = uniform(1);
  const uAimTint = uniform(new Color(...AIM_TINTS.plain));
  const uCamPos = uniform(new Vector3(0, 24, 24));
  const uPipPos = uniform(new Vector3(0, 0.45, 4));
  const cameraRayFadeNode = createCameraRayFadeNode(uCamPos, uPipPos);

  // 0. Sunlight. Waves focus it into a net of bright lines, projected along the light, so
  // the net falls on everything the sun reaches and bends over whatever it hits.
  const uSunRadiance = uniform(new Color(1, 1, 1));
  const uSunDirection = uniform(new Vector3(0.4, 0.85, 0.3).normalize());
  const flow = uTime.mul(uMotionEnabled);
  const caustics = textures?.caustics;
  const sampleCaustics = (at: Node<"vec2">): Node<"vec3"> =>
    caustics === undefined
      ? vec3(1, 1, 1)
      : texture(caustics, at).rgb.mul(CAUSTIC_PEAK);
  const calmWaterPlane = vec2(positionWorld.x, positionWorld.z).sub(
    vec2(uSunDirection.x, uSunDirection.z).mul(
      positionWorld.y.div(uSunDirection.y),
    ),
  );
  // Whatever moves in the Arena stirs the water, which bends the net and draws its own lines.
  // Flat water, until `setRipples` changes it.
  const rippleMap = createArenaTexture(
    "ripples",
    RIPPLE_COLS,
    RIPPLE_ROWS,
    128,
  );
  const insideArena = smoothstep(9.2, 7.9, abs(positionWorld.x)).mul(
    smoothstep(6.7, 5.4, abs(positionWorld.z)),
  );
  // Only on the floor: on Pip and the Bubbles the hollow they make would look like dirt.
  const onFloor = smoothstep(0.02, 0.1, positionWorld.y).oneMinus();
  const ripple = texture(
    rippleMap,
    calmWaterPlane.div(vec2(ARENA_WIDTH, ARENA_HEIGHT)).add(0.5),
  )
    .xyz.mul(255 / 127)
    .sub(128 / 127)
    .mul(insideArena)
    .mul(onFloor);
  // Light that glowing things cast on the stone around them.
  const stoneGlowMap = createArenaTexture(
    "stone-glow",
    GLOW_COLS,
    GLOW_ROWS,
    0,
  );
  const stoneGlow = texture(
    stoneGlowMap,
    positionWorld.xz.div(vec2(ARENA_WIDTH, ARENA_HEIGHT)).add(0.5),
  );
  // A pearl is too bright for more light to show, so what it catches colours it, on the side
  // that faces the light: there the surface looks further out.
  const pearlGlowMap = createArenaTexture(
    "pearl-glow",
    GLOW_COLS,
    GLOW_ROWS,
    0,
  );
  const caughtLight = texture(
    pearlGlowMap,
    positionWorld.xz
      .add(normalWorld.xz.mul(0.35))
      .div(vec2(ARENA_WIDTH, ARENA_HEIGHT))
      .add(0.5),
  );
  const caughtPeak = max(max(caughtLight.r, caughtLight.g), caughtLight.b);
  const caughtHue = mix(
    vec3(1, 1, 1),
    caughtLight.rgb.div(caughtPeak.max(0.001)),
    smoothstep(0, 0.25, caughtPeak).mul(PEARL_BOUNCE),
  );
  const brightness = (color: Node<"vec3">): Node<"float"> =>
    dot(color, vec3(...LUMINANCE_WEIGHTS));
  /** As bright as before: a Bubble is a wall of the maze and has to stand out from the floor. */
  const catchLight = (surface: Node<"vec3">): Node<"vec3"> => {
    const lit = surface.mul(caughtHue);
    return lit.mul(brightness(surface).div(brightness(lit)));
  };
  const glowReach = smoothstep(0, 0.9, positionWorld.y)
    .oneMinus()
    .mul(insideArena);
  const bounceLight = stoneGlow.rgb.mul(glowReach);
  // It takes the place of the stone's own colour, since the two would add up to grey.
  const stoneShare = max(max(stoneGlow.r, stoneGlow.g), stoneGlow.b)
    .mul(glowReach)
    .mul(STONE_YIELD)
    .oneMinus();
  const onWaterPlane = calmWaterPlane.add(ripple.xy.mul(RIPPLE_BEND));
  /** Slow bending of the net, so it looks alive instead of sliding past. */
  const wobble = (at: Node<"vec2">, phase: number): Node<"vec2"> =>
    vec2(
      sin(at.y.mul(1.1).add(flow.mul(0.9)).add(phase)),
      sin(
        at.x
          .mul(1.3)
          .sub(flow.mul(0.76))
          .add(phase * 1.7),
      ),
    ).mul(0.16);
  // The stone of the Arena is dark, so there the crests need some light of their own.
  const crest = smoothstep(0.02, 0.6, ripple.z);
  const rippleGlint = mix(
    vec3(0.1, 0.55, 0.6),
    vec3(0.5, 0.95, 1).mul(uCausticTint),
    crest,
  )
    .mul(crest)
    .mul(uSunRadiance.g.mul(0.12).add(0.2))
    .mul(RIPPLE_GLINT);
  const netA = sampleCaustics(
    onWaterPlane
      .add(wobble(onWaterPlane, 0))
      .mul(0.2)
      .add(vec2(flow.mul(0.011), flow.mul(0.007))),
  );
  const netB = sampleCaustics(
    vec2(
      onWaterPlane.x.mul(0.78).sub(onWaterPlane.y.mul(0.62)),
      onWaterPlane.x.mul(0.62).add(onWaterPlane.y.mul(0.78)),
    )
      .add(wobble(onWaterPlane, 2.4))
      .mul(0.155)
      .sub(vec2(flow.mul(0.008), flow.mul(0.012))),
  );
  const net =
    initialPreset.causticLayers >= 2
      ? mix(netA, netA.add(netB).mul(0.5), smoothstep(1.2, 1.8, uCausticLayers))
      : netA;
  // The net stays faint on the Arena floor, where it must not hide a threat.
  const netStrength = uCausticIntensity.mul(
    mix(uCausticOuterGain, uCausticArenaGain, insideArena),
  );
  const sunlight = net
    .mul(uCausticTint)
    .sub(1)
    .mul(netStrength)
    .add(ripple.z.max(0).mul(RIPPLE_LIGHT))
    .add(ripple.z.min(0).mul(RIPPLE_SHADE))
    .add(1)
    .mul(uSunRadiance);

  // Waves that big moments send out: where each one is, and how brightly it lights this point.
  const pulseUniforms = Array.from({ length: MAX_REEF_PULSES }, () => ({
    /** x, z, radius and strength. */
    place: uniform(new Vector4(0, 0, 0, 0)),
    color: uniform(new Color(0, 0, 0)),
  }));
  const pulseFront = (
    at: Node<"vec2">,
    place: UniformNode<"vec4">,
  ): Node<"float"> => {
    const offset = length(at.sub(place.xy)).sub(place.z).div(REEF_PULSE_WIDTH);
    return exp(offset.mul(offset).negate()).mul(place.w);
  };
  let pulseGlow: Node<"vec3"> = vec3(0, 0, 0);
  let pulseLight: Node<"float"> = float(0);
  for (const { place, color } of pulseUniforms) {
    const front = pulseFront(vec2(positionWorld.x, positionWorld.z), place);
    pulseLight = pulseLight.add(front);
    pulseGlow = pulseGlow.add(color.mul(front));
  }

  /** What the sunlight of the biome lacks for true colours. */
  const uCharacterFill = uniform(new Vector3(...characterFill(initialPalette)));

  // 1. BubblePearlMaterial: a solid, milky core with a coloured rim. Bubbles are the walls
  // of the maze, so they have to stand out from the floor in every camera.
  const facing = dot(normalView, positionViewDirection).abs().clamp(0, 1);
  const pearlRim = smoothstep(0.3, 0.88, facing.oneMinus());
  const windowRipple = sin(
    positionWorld.x
      .mul(9.0)
      .add(positionWorld.z.mul(7.0))
      .add(uTime.mul(1.6).mul(uMotionEnabled)),
  ).mul(0.035);
  // From below, the surface shows as a bright disc about 48.6 degrees off vertical:
  // Snell's window. Its reflection is the highlight on every Bubble, so the window is
  // in view even when the camera looks down.
  const windowReflection = smoothstep(
    0.7,
    0.84,
    reflectVector.y.add(windowRipple),
  );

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

  // Depth inside the pearl. How the normal changes from pixel to pixel ties the view to
  // the pearl's own surface, whichever way it has rolled, so what lies under the shell can
  // slide behind it as the camera or the Bubble moves.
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
  // Two soft veils of opal colour at different depths. They tint without darkening, since
  // a pearl has to stay brighter than the floor.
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
  const deepVeil = veil(0.75, 0);
  const shallowVeil = veil(0.4, 2.1);
  // Sunlight that enters on one side gathers on the other.
  const gathered = pow(
    clamp(dot(normalWorld, uSunDirection).negate().mul(0.75).add(0.5), 0, 1),
    2,
  ).mul(smoothstep(0.1, 0.6, facing));

  const tintNode = ({ r, g, b }: Color): Node<"vec3"> => vec3(r, g, b);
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
    applyPearlMode(mat, initialPreset.bubbleMaterialMode);
    mat.name = `BubblePearlMaterial_${pearl.core}`;
    const nacre = vec3(core.r, core.g, core.b)
      .mul(milk.mul(0.2).add(0.88))
      .mul(film.mul(filmStrength).add(1));
    const rimColor = vec3(rim.r, rim.g, rim.b);
    const veils = pearlVeils(pearl.core);
    const opal = mix(
      mix(tintNode(veils.aqua), tintNode(veils.rose), deepVeil),
      mix(tintNode(veils.lavender), tintNode(veils.peach), deepVeil),
      shallowVeil,
    );
    const inside = nacre.mul(mix(vec3(1, 1, 1), opal, pearl.veil));
    const shell = mix(inside, rimColor, pearlRim);
    const surface = catchesLight ? catchLight(shell) : shell;
    mat.colorNode = surface;
    // Light passing through the milk keeps the shaded side from going dark.
    // A Bounce Bubble is told apart by its colour, so it keeps that in every biome.
    mat.emissiveNode = surface
      .mul(catchesLight ? PEARL_GLOW : uCharacterFill.add(PEARL_GLOW - 0.1))
      .add(film.mul(0.5).add(0.5).mul(pearlRim.mul(filmStrength)))
      .add(inside.mul(uSunRadiance).mul(gathered.mul(0.09)))
      .add(uCanopyColor.mul(windowReflection.mul(0.4)));
    mat.opacityNode = cameraRayFadeNode;
    return mat;
  };

  const bubbleTiers = {
    // Only the white ones: the colour of the others tells them apart.
    0: buildPearlMat(BUBBLE_PEARLS[0], 0.13, true),
    1: buildPearlMat(BUBBLE_PEARLS[1], 0.1),
    2: buildPearlMat(BUBBLE_PEARLS[2], 0.1),
    3: buildPearlMat(BUBBLE_PEARLS[3], 0.07),
  } as const;

  // Clear glass for a Bubble with an Enemy inside, which has to stay visible.
  const glassFresnel = pow(facing.oneMinus(), 2.6);
  const buildGlassMat = (tintHex: string): MeshStandardNodeMaterial => {
    const tint = new Color(tintHex);
    const mat = new MeshStandardNodeMaterial({
      color: tintHex,
      side: FrontSide,
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      depthWrite: false,
    });
    mat.name = `BubbleGlassMaterial_${tintHex}`;
    mat.emissiveNode = vec3(tint.r, tint.g, tint.b).mul(
      glassFresnel.mul(0.55).add(windowReflection.mul(0.4)),
    );
    mat.opacityNode = max(
      glassFresnel.mul(0.8).add(0.12),
      windowReflection.mul(0.7),
    ).mul(cameraRayFadeNode);
    return mat;
  };
  const trappedShell = buildGlassMat(MODERN_ENTITY_COLORS.trappedShell);
  const incubatingShell = buildGlassMat(MODERN_ENTITY_COLORS.incubatingShell);

  // 2. ReefCausticsMaterial: cut stone of the Arena. The caustics come with the sunlight.
  // Keep material color pure white so InstancedMesh.instanceColor supplies exact per-tile albedo.
  // The wet floor mirrors what stands on it: follow the view ray from the stone up to the
  // height of a Bubble's middle, and look there in a picture of the Arena from above.
  const mirrorMap = createArenaTexture(
    "floor-mirror",
    MIRROR_COLS,
    MIRROR_ROWS,
    0,
  );
  const mirrorStep = reflectVector.xz
    // Never as far as a whole tile, or it would see what stands behind an inner wall.
    .div(reflectVector.y.max(0.45))
    .mul(MIRROR_HEIGHT)
    .add(ripple.xy.mul(0.5));
  const mirrored = texture(
    mirrorMap,
    positionWorld.xz
      .add(mirrorStep)
      .div(vec2(ARENA_WIDTH, ARENA_HEIGHT))
      .add(0.5),
  )
    .rgb.mul(mix(MIRROR_GLANCING, MIRROR_ABOVE, smoothstep(0.2, 0.7, facing)))
    .mul(insideArena)
    .mul(onFloor);

  /** Both hues, but no brighter than the brighter one, so that Bubbles still stand out. */
  const brighterOf = (a: Node<"vec3">, b: Node<"vec3">): Node<"vec3"> => {
    const both = max(a, b);
    return both.mul(
      max(brightness(a), brightness(b)).div(brightness(both).max(1e-5)),
    );
  };

  const buildArenaStone = (
    roughness: number,
    name: string,
    isFloor = false,
  ): MeshStandardNodeMaterial => {
    const mat = new MeshStandardNodeMaterial({
      color: "#ffffff",
      vertexColors: true,
      roughness,
      metalness: 0,
    });
    mat.name = name;
    // Without alpha, or the walls would turn see-through.
    mat.colorNode = materialColor.rgb.mul(stoneShare);
    const bounced = diffuseColor.rgb.add(BOUNCE_ALBEDO).mul(bounceLight);
    // Mostly the light of the water itself: a pure tint would turn teal stone to mud.
    mat.emissiveNode = pulseLight
      .mul(vec3(0.02, 0.17, 0.2))
      .add(pulseGlow.mul(0.05))
      .add(rippleGlint)
      .add(isFloor ? brighterOf(bounced, mirrored) : bounced);
    return mat;
  };

  const reefCausticsFloor = buildArenaStone(
    textures !== undefined ? 1.0 : 0.72,
    "ReefCausticsMaterial_Floor",
    true,
  );
  const reefCausticsWall = buildArenaStone(
    textures !== undefined ? 1.0 : 0.58,
    "ReefCausticsMaterial_Wall",
  );
  reefCausticsWall.transparent = true;
  reefCausticsWall.opacityNode = cameraRayFadeNode;
  const reefCausticsInnerWall = buildArenaStone(
    textures !== undefined ? 1.0 : 0.58,
    "ReefCausticsMaterial_InnerWall",
  );
  reefCausticsInnerWall.transparent = true;
  reefCausticsInnerWall.opacityNode = cameraRayFadeNode;

  const bindSurfaceMaps = (): void => {
    if (textures === undefined) {
      return;
    }
    // The floor is cut stone in every biome, so threats never lie on a busy pattern.
    const floorSet = textures.flagstone;
    reefCausticsFloor.map = floorSet.map;
    reefCausticsFloor.normalMap = floorSet.normalMap;
    reefCausticsFloor.roughnessMap = floorSet.roughnessMap;
    reefCausticsFloor.roughness = 1.0;
    reefCausticsFloor.normalScale = new Vector2(0.65, 0.65);

    for (const wallMat of [reefCausticsWall, reefCausticsInnerWall]) {
      wallMat.map = textures.coralStone.map;
      wallMat.normalMap = textures.coralStone.normalMap;
      wallMat.roughnessMap = textures.coralStone.roughnessMap;
      wallMat.roughness = 1.0;
      wallMat.normalScale = new Vector2(0.75, 0.75);
    }
    seabedSand.map = textures.sand.map;
    seabedSand.normalMap = textures.sand.normalMap;
  };

  const fireball = createFireballMaterial(uTime);
  const airBead = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
  });
  airBead.name = "AirBeadMaterial";
  const beadRim = smoothstep(0.25, 0.95, facing.oneMinus());
  const beadGlint = smoothstep(
    0.86,
    0.94,
    dot(normalView, vec3(-0.42, 0.62, 0.66)),
  );
  airBead.colorNode = vec3(1, 1, 1)
    .mul(beadRim.mul(0.75).add(0.5))
    .add(beadGlint);
  airBead.opacityNode = max(beadRim.mul(0.8).add(0.24), beadGlint);

  const toyGlow = new MeshStandardNodeMaterial({
    color: "#ffffff",
    roughness: 0.32,
    metalness: 0,
    side: DoubleSide,
  });
  toyGlow.name = "ToyGlowMaterial";
  toyGlow.emissiveNode = diffuseColor.rgb.mul(0.75);

  /** A number in the `userData` of the mesh that is drawn, so that all can share a material. */
  const ofMesh = (key: string): Node<"float"> =>
    uniform(0).onObjectUpdate(({ object }) => {
      const value: unknown = object?.userData[key];
      return typeof value === "number" ? value : 0;
    });

  const vertexTint = attribute<"vec3">("color", "vec3");
  const minePart = attribute<"vec3">("minePart", "vec3");
  const burnt = ofMesh("burnt");
  const onHull = smoothstep(0.05, 0.15, minePart.x).oneMinus();
  const hullPoint = normalGeometry;
  // Seams run from pole to pole, 60 degrees apart. The band hides where they cross the middle.
  const seamGap = abs(sin(atan(hullPoint.z, hullPoint.x).add(MINE_TURN).mul(3)))
    .mul(length(hullPoint.xz))
    .div(3);
  const seam = smoothstep(0.012, 0.034, seamGap).oneMinus().mul(onHull);
  const seamHaze = exp(seamGap.mul(-9)).mul(onHull);
  // The fire starts under the collar once the cord is gone and reaches the bottom with the blast.
  const seamsBurnt = clamp(burnt.sub(CORD_BURNS).div(1 - CORD_BURNS), 0, 1);
  const fireFront = hullPoint.y
    .oneMinus()
    .mul(0.5)
    .sub(seamsBurnt.mul(1.12).sub(0.06));
  const onFire = smoothstep(-0.05, 0.03, fireFront).oneMinus();
  const fireHead = exp(abs(fireFront).mul(-16)).mul(
    smoothstep(0, 0.05, seamsBurnt),
  );
  const flicker = sin(flow.mul(17).add(hullPoint.y.mul(6)))
    .mul(0.14)
    .add(0.86);
  const aboutToBlow = smoothstep(0.62, 1, burnt).mul(
    sin(flow.mul(24)).mul(0.5).add(0.5),
  );
  const mine = new MeshStandardNodeMaterial({ color: "#ffffff" });
  mine.name = "MineMaterial";
  // The hull turns red-hot down to the fire, darkest next to the seams, which sets them off.
  const lacquer = vertexTint
    .mul(seam.mul(0.55).oneMinus())
    .mul(
      mix(
        vec3(1, 1, 1),
        vec3(1, 0.54, 0.36).mul(exp(seamGap.mul(-9)).mul(0.6).oneMinus()),
        onFire.mul(onHull).mul(smoothstep(0, 0.05, seamsBurnt)),
      ),
    );
  mine.colorNode = lacquer;
  mine.metalnessNode = smoothstep(0.5, 1, minePart.x).mul(0.9);
  mine.roughnessNode = mix(float(0.7), float(0.22), max(onHull, minePart.x));
  mine.emissiveNode = lacquer
    .mul(uCharacterFill.add(onHull.mul(0.24)).add(minePart.y))
    .add(
      vec3(3, 0.85, 0.08).mul(
        seam.mul(1.5).add(seamHaze.mul(0.32)).mul(onFire).mul(flicker),
      ),
    )
    .add(vec3(2.4, 1.5, 0.5).mul(seamHaze.mul(fireHead)))
    .add(vec3(0.5, 0.13, 0.02).mul(onHull).mul(aboutToBlow));
  mine.maskNode = minePart.z.lessThanEqual(
    max(burnt.div(CORD_BURNS).oneMinus(), -0.5),
  );

  const loose = ofMesh("loose");
  // A bright bead runs around each ring and pulls a tail of light behind it.
  const runner = pow(fract(uv().x.sub(flow.mul(0.55))), 5);
  const bounceRing = new MeshStandardNodeMaterial({
    color: "#ffffff",
    roughness: 0.3,
    metalness: 0,
  });
  bounceRing.name = "BounceRingMaterial";
  const ringTier = ofMesh("tier");
  const ringTint = mix(
    mix(
      tintNode(new Color(RING_COLORS[1])),
      tintNode(new Color(RING_COLORS[2])),
      clamp(ringTier.sub(1), 0, 1),
    ),
    tintNode(new Color(RING_COLORS[3])),
    clamp(ringTier.sub(2), 0, 1),
  );
  bounceRing.colorNode = ringTint;
  bounceRing.emissiveNode = ringTint.mul(
    runner.mul(2.4).add(0.28).add(loose.mul(1.6)),
  );
  bounceRing.positionNode = positionLocal.sub(
    normalGeometry.mul(loose.mul(BOUNCE_RING_TUBE)),
  );

  // 3. CurrentFlowMaterial (glowing hydrodynamic silk ribbons + gliding chevrons along +Z)
  const currentFlow = new MeshBasicNodeMaterial({
    color: initialPalette.currentColor,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  currentFlow.name = "CurrentFlowMaterial";
  const flowClock = uTime.mul(uMotionEnabled);
  const centeredX = abs(uv().x.sub(0.5)).mul(2.0);
  // One soft arrowhead per tile shows the direction. It stays dimmer than any threat.
  const chevronPhase = fract(
    uv().y.add(flowClock.mul(0.9)).sub(centeredX.mul(0.4)),
  );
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
          .sub(sin(uv().y.mul(waveLength).sub(flowClock.mul(speed))).mul(0.05)),
      ),
    );
  const TAU = Math.PI * 2;
  const flowLines = flowLine(-0.24, TAU, 3.0).add(flowLine(0.24, TAU, 2.4));
  const edgeFade = smoothstep(1.0, 0.6, centeredX);
  currentFlow.colorNode = uFlowColor;
  currentFlow.opacityNode = chevron
    .mul(0.3)
    .add(flowLines.mul(0.15))
    .add(0.03)
    .mul(edgeFade);

  // 4. BiolumEmissiveMaterial (selective HDR Bloom accent for fuses, Volt Jelly, Jewels, Kraken cracks)
  const biolumEmissive = new MeshStandardNodeMaterial({
    color: initialPalette.spawnerGlow,
    roughness: 0.25,
    metalness: 0.15,
  });
  biolumEmissive.name = "BiolumEmissiveMaterial";
  const biolumPulse = sin(uTime.mul(3.4)).mul(0.25).add(1.15);
  biolumEmissive.emissiveNode = uBiolumColor.mul(biolumPulse);

  // 5. Reef. Shape, shading and glow are sculpted into the vertices (see `meshSketch.ts`);
  // the shader adds stone grain, a soft veil of water light on edges, and the biome's glow.
  const uReefGlow = uniform(initialPalette.reefGlow);
  const uWaterLight = uniform(new Color(initialPalette.waterZenith));
  const velvet = pow(facing.oneMinus(), 3.0).mul(0.11);
  const ownColor = diffuseColor.rgb;
  const glowPulse = sin(
    flow.mul(1.1).add(positionWorld.x.mul(0.7)).add(positionWorld.z.mul(0.5)),
  )
    .mul(0.22)
    .add(0.9);
  const shine = ownColor
    .mul(uv().x.mul(uReefGlow).mul(glowPulse))
    .add(pulseGlow.mul(ownColor.mul(1.5).add(0.05)));

  const reefSolid = new MeshStandardNodeMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
  });
  reefSolid.name = "ReefSolidMaterial";
  if (textures !== undefined) {
    const grain = textures.coralStone.map;
    const fromAbove = texture(
      grain,
      vec2(positionWorld.x, positionWorld.z).mul(0.42),
    ).g;
    const fromSide = texture(
      grain,
      vec2(positionWorld.x.add(positionWorld.z.mul(0.83)), positionWorld.y).mul(
        0.42,
      ),
    ).g;
    const isTop = smoothstep(0.45, 0.8, abs(normalWorld.y));
    reefSolid.colorNode = vec3(
      mix(fromSide, fromAbove, isTop).sub(0.62).mul(1.15).add(1),
    );
  }
  reefSolid.emissiveNode = shine
    .add(uWaterLight.mul(velvet))
    .add(ownColor.mul(0.05));

  // 6. Everything soft bends with one slow wave that travels across the reef.
  const reefFlora = new MeshStandardNodeMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.7,
    metalness: 0,
    side: DoubleSide,
  });
  reefFlora.name = "ReefFloraMaterial";
  const wave = flow
    .mul(1.15)
    .add(positionLocal.x.mul(0.42))
    .add(positionLocal.z.mul(0.31));
  const lift = positionLocal.y.mul(0.55);
  // A passing wave pushes everything soft outwards.
  let pulsePush: Node<"vec3"> = vec3(0, 0, 0);
  for (const { place } of pulseUniforms) {
    const at = vec2(positionLocal.x, positionLocal.z);
    const away = normalize(at.sub(place.xy).add(0.001));
    const push = pulseFront(at, place);
    pulsePush = pulsePush.add(vec3(away.x.mul(push), 0, away.y.mul(push)));
  }
  reefFlora.positionNode = positionLocal.add(
    vec3(
      sin(wave.sub(lift)).add(sin(wave.mul(2.3).sub(lift.mul(1.6))).mul(0.3)),
      float(0),
      cos(wave.mul(0.83).sub(lift)).mul(0.7),
    )
      .mul(uv().y)
      .add(pulsePush.mul(uv().y.mul(2.6))),
  );
  // Sunlight from behind shows through a leaf.
  const throughLeaf = dot(normalWorld, uSunDirection).negate().clamp(0, 1);
  reefFlora.emissiveNode = shine
    .add(ownColor.mul(uSunRadiance).mul(throughLeaf.mul(0.12).add(0.035)))
    .add(uWaterLight.mul(velvet.mul(0.6)));

  const seabedSand = new MeshStandardNodeMaterial({
    color: initialPalette.seabed,
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
  });
  seabedSand.name = "SeabedSandMaterial";
  seabedSand.normalScale = new Vector2(0.8, 0.8);
  // Around the volcano the ground has split open. The cracks have the shape of a caustic
  // net that stands still, and glow in some places more than in others.
  const uLava = uniform(initialPalette.theme === "showcase_volcanic" ? 1 : 0);
  const ground = vec2(positionWorld.x, positionWorld.z);
  const crack = smoothstep(
    1.5,
    3.6,
    sampleCaustics(
      ground
        .mul(0.085)
        .add(vec2(sin(ground.y.mul(0.9)), sin(ground.x.mul(0.8))).mul(0.018)),
    ).g,
  );
  const heat = sin(ground.x.mul(0.31).add(flow.mul(0.35)))
    .mul(sin(ground.y.mul(0.37).sub(flow.mul(0.28))))
    .mul(0.45)
    .add(0.6);
  seabedSand.emissiveNode = mix(
    vec3(1.0, 0.16, 0.02),
    vec3(1.0, 0.62, 0.18),
    crack.mul(heat),
  )
    .mul(crack.mul(heat).mul(uLava).mul(2.4))
    .add(pulseGlow.mul(0.22));
  bindSurfaceMaps();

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

  // 7. Snell's window in the water surface: a bright disc with a rippling edge, under which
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
  const surfaceNet = sampleCaustics(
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
  const isClearSurface = smoothstep(0.5, 0.0, uCanopyMode);
  snellsWindowCanopy.colorNode = uCanopyColor.mul(
    surfaceNet.mul(0.5).add(windowDisc.mul(0.75)).add(0.25),
  );
  snellsWindowCanopy.opacityNode = pow(windowDisc, 1.35)
    .mul(mix(float(0.55), float(0.92), isClearSurface))
    .mul(surfaceNet.mul(0.22).add(0.62))
    .clamp(0.0, 0.95);

  // 8. Shafts of sunlight that end in a pool of light on the seabed.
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
  const rayCamFade = smoothstep(5.0, 13.0, length(positionWorld.sub(uCamPos)));
  // Bands of light and shade slide through each shaft as waves pass overhead.
  const rayClock = flow.mul(0.012);
  const rayBands = sampleCaustics(
    vec2(
      uv().x.mul(0.36).add(positionWorld.x.mul(0.004)).add(rayClock),
      rayClock.mul(0.7).add(uv().y.mul(0.012)),
    ),
  )
    .g.clamp(0, 2.2)
    .mul(0.7)
    .add(0.22);
  godRayCurtain.colorNode = uGodRayColor;
  godRayCurtain.opacityNode = raySoftEdge
    .mul(rayVert)
    .mul(rayBands)
    .mul(rayCamFade)
    .mul(0.3);

  // Distant animals move their own bodies: rays beat their wings, fish sway their tails.
  const swimClock = uTime.mul(uMotionEnabled);
  const buildAnimalMat = (
    name: string,
    offset: Node<"vec3">,
  ): MeshStandardNodeMaterial => {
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
  };
  const wing = abs(uv().x.sub(0.5)).mul(2.0);
  const mantaGlide = buildAnimalMat(
    "MantaGlideMaterial",
    vec3(
      0,
      // The tip follows the shoulder, so the beat travels outwards.
      sin(
        swimClock
          .mul(1.5)
          .add(instanceIndex.toFloat().mul(2.1))
          .sub(wing.mul(1.1)),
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
    swimClock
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

  // 9. Hydrodynamic Silk Push-Lane Aim-Thread & Target Tile Ripple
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
  const threadFlow = sin(
    threadReach.x.mul(4.2).sub(uTime.mul(6.5).mul(uMotionEnabled)),
  )
    .mul(0.25)
    .add(0.75);
  // Short dashes on the way back from the wall.
  const threadDash = mix(
    smoothstep(
      -0.35,
      0.25,
      sin(threadReach.x.mul(14).sub(uTime.mul(6.5).mul(uMotionEnabled))),
    ),
    float(1),
    step(0, threadReach.z),
  );
  aimThread.colorNode = uAimTint.mul(threadFlow.mul(1.35));
  aimThread.opacityNode = threadCore
    .mul(threadLenFade)
    .mul(threadDash)
    .mul(threadFlow)
    .mul(0.72);

  // 9b. Ghost Pip: see-through light, blue or green. An unseen copy fills the depth first, so that only
  // the front of the body shows and not every part inside it.
  const uGhostOpacity = uniform(0);
  const uGhostSway = uniform(0);
  const uGhostPhase = uniform(0);
  const uGhostBody = uniform(new Color(...GHOST_TINTS.player.body));
  const uGhostRim = uniform(new Color(...GHOST_TINTS.player.rim));
  // The back half swings from side to side, like the tail of the real one.
  const ghostPosition = positionLocal.add(
    vec3(
      sin(positionGeometry.z.mul(5).add(uGhostPhase))
        .mul(smoothstep(0.05, -0.45, positionGeometry.z))
        .mul(uGhostSway),
      0,
      0,
    ),
  );
  const ghostDepth = new MeshBasicNodeMaterial({
    transparent: true,
    colorWrite: false,
    // Fins are single sheets, seen from both sides.
    side: DoubleSide,
    forceSinglePass: true,
  });
  ghostDepth.name = "GhostDepthMaterial";
  ghostDepth.positionNode = ghostPosition;
  const ghostPip = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
  });
  ghostPip.name = "GhostPipMaterial";
  ghostPip.positionNode = ghostPosition;
  const ghostRim = smoothstep(
    0.3,
    1,
    abs(dot(normalView, positionViewDirection)).oneMinus(),
  );
  const ghostShade = attribute("ghostShade", "float");
  const ghostTint = mix(
    mix(vec3(0.005, 0.01, 0.06), uGhostBody, smoothstep(0.2, 0.55, ghostShade)),
    vec3(0.9, 0.98, 1),
    smoothstep(0.8, 1, ghostShade),
  );
  ghostPip.colorNode = mix(ghostTint, uGhostRim, ghostRim.mul(0.8));
  ghostPip.opacityNode = ghostRim.mul(0.25).add(0.6).mul(uGhostOpacity);

  const aimTargetRipple = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  aimTargetRipple.name = "AimTargetRippleMaterial";
  const rippleRad = length(uv().sub(vec2(0.5, 0.5)).mul(2.0));
  const ripplePulsePhase = fract(
    rippleRad.mul(1.6).sub(uTime.mul(0.9).mul(uMotionEnabled)),
  );
  const rippleInnerWave = smoothstep(0.15, 0.45, ripplePulsePhase).mul(
    smoothstep(0.85, 0.5, ripplePulsePhase),
  );
  const rippleOuterRing = smoothstep(0.68, 0.82, rippleRad).mul(
    smoothstep(1.0, 0.86, rippleRad),
  );
  const rippleMask = smoothstep(1.0, 0.82, rippleRad).mul(
    smoothstep(0.12, 0.35, rippleRad),
  );
  aimTargetRipple.colorNode = uAimTint.mul(1.25);
  aimTargetRipple.opacityNode = rippleOuterRing
    .mul(0.65)
    .add(rippleInnerWave.mul(rippleMask).mul(0.38));

  // 10. Etched Floor Telegraph Fissures (per-instance color modulated)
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

  // 11. Translucent Backlit Coral-Gold Gossamer Veil Fins (Pip & Ink Squid ray-ribbed fins)
  let finGossamerSss: MeshStandardNodeMaterial;
  if (initialPreset.quality === "high") {
    const sss = new MeshSSSNodeMaterial({
      color: "#ffffff",
      vertexColors: true,
      emissive: "#FF8432",
      emissiveIntensity: 0.34,
      roughness: 0.26,
      metalness: 0.04,
      side: DoubleSide,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
    sss.thicknessColorNode = vec3(1.0, 0.56, 0.24);
    sss.thicknessDistortionNode = float(0.22);
    sss.thicknessAttenuationNode = float(0.5);
    sss.thicknessPowerNode = float(2.2);
    sss.thicknessScaleNode = float(0.55);
    finGossamerSss = sss;
  } else {
    finGossamerSss = new MeshStandardNodeMaterial({
      color: "#ffffff",
      vertexColors: true,
      emissive: "#FF8432",
      emissiveIntensity: 0.34,
      roughness: 0.3,
      metalness: 0.04,
      side: DoubleSide,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
  }
  finGossamerSss.name = "FinGossamerSSSMaterial";

  // 12. Urchin Obsidian-to-Ruby SSS Spines (uv().y ramps from 0 base -> 1 glowing tip)
  let urchinSpineSss: MeshStandardNodeMaterial;
  if (initialPreset.quality === "high") {
    const sss = new MeshSSSNodeMaterial({
      color: "#22192E",
      roughness: 0.34,
      metalness: 0.16,
    });
    sss.thicknessColorNode = vec3(1.0, 0.29, 0.43);
    sss.thicknessDistortionNode = float(0.16);
    sss.thicknessAttenuationNode = float(0.5);
    sss.thicknessPowerNode = float(2.8);
    sss.thicknessScaleNode = float(0.35);
    urchinSpineSss = sss;
  } else {
    urchinSpineSss = new MeshStandardNodeMaterial({
      color: "#22192E",
      roughness: 0.38,
      metalness: 0.14,
    });
  }
  urchinSpineSss.name = "UrchinSpineSSSMaterial";
  const spineTipGlow = pow(clamp(uv().y, 0.0, 1.0), 2.1);
  urchinSpineSss.emissiveNode = mix(
    vec3(0.08, 0.04, 0.12),
    vec3(1.0, 0.34, 0.42),
    spineTipGlow,
  ).mul(spineTipGlow.mul(1.45).add(0.15));

  // 12b. Abyssal Kraken Crimson-Obsidian Volcanic Mantle with HDR Magma Fissure Glow
  const krakenVolcanicMantle = new MeshStandardNodeMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.24,
  });
  krakenVolcanicMantle.name = "KrakenVolcanicMantleMaterial";
  const vCol = attribute("color", "vec3");
  const uKrakenHeat = uniform(1);
  // Light from the surface catches the outline, most of all from above. Without it the dark
  // body melts into the dark stone.
  const krakenOutline = smoothstep(0.22, 0.85, facing.oneMinus())
    .mul(normalWorld.y.mul(0.35).add(0.65))
    .mul(vec3(0.8, 0.44, 0.98));
  // One node per part for the whole cast, so that they share shaders.
  const characterEdge = smoothstep(0.35, 0.9, facing.oneMinus()).mul(
    normalWorld.y.mul(0.35).add(0.65),
  );
  // An invisible Pip fades to violet without a light in orange. It flashes back on while they
  // blink at the end, to warn that they will be seen.
  const solid = smoothstep(0.58, 0.7, materialOpacity);
  const characterLight = {
    body: materialEmissive.add(
      diffuseColor.rgb
        .mul(uCharacterFill)
        .add(mix(diffuseColor.rgb, vec3(1.0), 0.12).mul(characterEdge.mul(0.7)))
        .mul(solid),
    ),
    eye: materialEmissive.add(
      diffuseColor.rgb.mul(uCharacterFill.add(0.15)).mul(solid),
    ),
  };
  // One node for every hide, so that they all share a shader.
  const krakenHideLight = materialEmissive.add(krakenOutline);
  krakenVolcanicMantle.colorNode = clamp(vCol, vec3(0.0), vec3(1.0));
  krakenVolcanicMantle.emissiveNode = max(
    vCol.sub(vec3(0.75, 0.6, 0.55)),
    vec3(0.0),
  )
    .mul(uKrakenHeat.mul(1.25))
    .add(krakenOutline);

  // 13. Animated Voronoi Molten Magma Caldera Rift (showcase-03 3x3 central fissure pit)
  const magmaCaldera = new MeshBasicNodeMaterial({
    color: "#ffffff",
  });
  magmaCaldera.name = "MagmaCalderaRiftMaterial";
  const magmaTime = uTime.mul(0.55).mul(uMotionEnabled);
  const magmaUv1 = vec2(positionWorld.x, positionWorld.z).mul(1.35);
  const magmaNoise1 = voronoi2d(magmaUv1, magmaTime);
  const magmaNoise =
    initialPreset.causticLayers >= 2
      ? mix(
          magmaNoise1,
          magmaNoise1
            .mul(0.68)
            .add(
              voronoi2d(
                vec2(positionWorld.x, positionWorld.z).mul(2.7),
                magmaTime.mul(-0.65),
              ).mul(0.45),
            ),
          smoothstep(1.2, 1.8, uCausticLayers),
        )
      : magmaNoise1;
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

  let currentBubbleMode = initialPreset.bubbleMaterialMode;

  return {
    uCamPos,
    uPipPos,
    cameraRayFadeNode,
    bubblePearl: bubbleTiers[0],
    trappedShell,
    incubatingShell,
    getBubbleTierMaterial(remainingBounces) {
      if (remainingBounces >= 3) return bubbleTiers[3];
      if (remainingBounces === 2) return bubbleTiers[2];
      if (remainingBounces === 1) return bubbleTiers[1];
      return bubbleTiers[0];
    },
    reefCausticsFloor,
    reefCausticsWall,
    reefCausticsInnerWall,
    sunlight,
    reefSolid,
    reefFlora,
    seabedSand,
    planktonGlow,
    fireball,
    airBead,
    toyGlow,
    mine,
    bounceRing,
    snellsWindowCanopy,
    godRayCurtain,
    mantaGlide,
    fishSwim,
    aimThread,
    ghostPip,
    ghostDepth,
    aimTargetRipple,
    telegraphFissure,
    finGossamerSss,
    urchinSpineSss,
    krakenVolcanicMantle,
    magmaCaldera,
    currentFlow,
    biolumEmissive,
    setCameraRayTargets(camPos, pipPos) {
      uCamPos.value.set(camPos.x, camPos.y, camPos.z);
      uPipPos.value.set(pipPos.x, pipPos.y, pipPos.z);
    },
    setAimTint(tint) {
      uAimTint.value.setRGB(...AIM_TINTS[tint]);
    },
    setGhost(opacity, sway, phase, byAgent) {
      const { body, rim } = GHOST_TINTS[byAgent ? "agent" : "player"];
      uGhostBody.value.setRGB(...body);
      uGhostRim.value.setRGB(...rim);
      uGhostOpacity.value = opacity;
      uGhostSway.value = sway;
      uGhostPhase.value = phase;
    },
    setReefPulses(pulses) {
      for (const [i, { place, color }] of pulseUniforms.entries()) {
        const pulse = pulses[i];
        place.value.set(
          pulse?.x ?? 0,
          pulse?.z ?? 0,
          pulse?.radius ?? 0,
          pulse?.strength ?? 0,
        );
        color.value.set(pulse?.color ?? "#000000");
      }
    },
    setRipples(texels) {
      rippleMap.image.data.set(texels);
      rippleMap.needsUpdate = true;
    },
    setStoneGlow(texels) {
      stoneGlowMap.image.data.set(texels);
      stoneGlowMap.needsUpdate = true;
    },
    setFloorMirror(texels) {
      mirrorMap.image.data.set(texels);
      mirrorMap.needsUpdate = true;
    },
    setPearlGlow(texels) {
      pearlGlowMap.image.data.set(texels);
      pearlGlowMap.needsUpdate = true;
    },
    lightCharacter(material, part) {
      // three.js takes the node over into the node material that it builds from this one.
      const lit: MeshStandardMaterial & { emissiveNode?: Node | null } =
        material;
      lit.emissiveNode = characterLight[part];
      // It doesn't look at the node when it shares shaders between ordinary materials.
      lit.customProgramCacheKey = () => `character_${part}`;
    },
    createKrakenHide(source) {
      const hide = new MeshStandardNodeMaterial({
        color: source.color,
        vertexColors: source.vertexColors,
        roughness: source.roughness,
        metalness: source.metalness,
        emissive: source.emissive,
        emissiveIntensity: source.emissiveIntensity,
      });
      hide.name = "KrakenHideMaterial";
      hide.emissiveNode = krakenHideLight;
      return hide;
    },
    setKrakenHeat(heat) {
      uKrakenHeat.value = heat;
    },
    setSunlight(color, intensity, direction) {
      uSunRadiance.value.copy(color).multiplyScalar(intensity);
      uSunDirection.value.copy(direction).normalize();
    },
    update(elapsedSec, palette, preset, suppressMotion = false) {
      uTime.value = elapsedSec;
      uMotionEnabled.value = suppressMotion ? 0 : 1;
      uCausticTint.value.set(palette.causticTint);
      uCausticIntensity.value = palette.causticIntensity;
      uCausticArenaGain.value = palette.causticArenaGain;
      uCausticOuterGain.value = palette.causticOuterGain;
      uCausticLayers.value = preset.causticLayers;
      uFlowColor.value.set(palette.currentColor);
      uBiolumColor.value.set(palette.spawnerGlow);
      uReefGlow.value = palette.reefGlow;
      uCharacterFill.value.set(...characterFill(palette));
      uWaterLight.value.set(palette.waterZenith);
      seabedSand.color.set(palette.seabed);
      uCanopyColor.value.set(palette.canopyColor);
      uCanopyMode.value = canopyKindValue(palette.canopyKind);
      uGodRayColor.value.set(palette.godRayColor);

      biolumEmissive.color.set(palette.spawnerGlow);
      uLava.value = palette.theme === "showcase_volcanic" ? 1 : 0;

      if (preset.bubbleMaterialMode !== currentBubbleMode) {
        currentBubbleMode = preset.bubbleMaterialMode;
        for (const mat of Object.values(bubbleTiers)) {
          applyPearlMode(mat, currentBubbleMode);
        }
      }
    },
    dispose() {
      for (const mat of Object.values(bubbleTiers)) {
        mat.dispose();
      }
      trappedShell.dispose();
      incubatingShell.dispose();
      reefCausticsFloor.dispose();
      reefCausticsWall.dispose();
      reefCausticsInnerWall.dispose();
      reefSolid.dispose();
      reefFlora.dispose();
      seabedSand.dispose();
      planktonGlow.dispose();
      fireball.dispose();
      rippleMap.dispose();
      stoneGlowMap.dispose();
      pearlGlowMap.dispose();
      mirrorMap.dispose();
      airBead.dispose();
      toyGlow.dispose();
      mine.dispose();
      bounceRing.dispose();
      snellsWindowCanopy.dispose();
      godRayCurtain.dispose();
      mantaGlide.dispose();
      fishSwim.dispose();
      aimThread.dispose();
      ghostPip.dispose();
      ghostDepth.dispose();
      aimTargetRipple.dispose();
      telegraphFissure.dispose();
      finGossamerSss.dispose();
      urchinSpineSss.dispose();
      krakenVolcanicMantle.dispose();
      magmaCaldera.dispose();
      currentFlow.dispose();
      biolumEmissive.dispose();
    },
  };
}
