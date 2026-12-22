import {
  AdditiveBlending,
  Color,
  DoubleSide,
  FrontSide,
  Vector2,
  Vector3,
} from "three";
import { voronoi2d } from "three/addons/tsl/math/voronoiNoise.js";
import {
  abs,
  attribute,
  clamp,
  cos,
  dot,
  float,
  fract,
  instanceIndex,
  length,
  max,
  mix,
  normalView,
  normalize,
  positionGeometry,
  positionLocal,
  positionViewDirection,
  positionWorld,
  pow,
  reflectVector,
  sin,
  smoothstep,
  uniform,
  uv,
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
import type { Vec3Tuple } from "./cameraPlanner.js";
import {
  BUBBLE_PEARLS,
  MODERN_ENTITY_COLORS,
  PEARL_GLOW,
  type ModernThemePalette,
  type QualityPresetConfig,
} from "./palette3d.js";
import type { ProceduralPbrTextureSet } from "./proceduralTextures.js";

export type TslMaterialFamilyId =
  | "BubblePearlMaterial"
  | "ReefCausticsMaterial"
  | "CurrentFlowMaterial"
  | "BiolumEmissiveMaterial";

/**
 * 4 shared TSL material families driving bubbles, chromatic Voronoi reef caustics,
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
  readonly coralSss: MeshStandardNodeMaterial;
  readonly kelpSway: MeshStandardNodeMaterial;
  readonly snellsWindowCanopy: MeshBasicNodeMaterial;
  readonly godRayCurtain: MeshBasicNodeMaterial;
  readonly mantaGlide: MeshStandardNodeMaterial;
  readonly fishSwim: MeshStandardNodeMaterial;
  readonly aimThread: MeshBasicNodeMaterial;
  readonly aimTargetRipple: MeshBasicNodeMaterial;
  readonly telegraphFissure: MeshBasicNodeMaterial;
  readonly finGossamerSss: MeshStandardNodeMaterial;
  readonly urchinSpineSss: MeshStandardNodeMaterial;
  readonly krakenVolcanicMantle: MeshStandardNodeMaterial;
  readonly magmaCaldera: MeshBasicNodeMaterial;
  readonly currentFlow: MeshBasicNodeMaterial;
  readonly biolumEmissive: MeshStandardNodeMaterial;
  setCameraRayTargets(camPos: Vec3Tuple, pipPos: Vec3Tuple): void;
  setAimThreadBounceAccent(isBounce: boolean): void;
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
  const uCoralAccentColor = uniform(new Color(initialPalette.coralAccent));
  const uCanopyColor = uniform(new Color(initialPalette.canopyColor));
  const uGodRayColor = uniform(new Color(initialPalette.godRayColor));
  const canopyKindValue = (kind: ModernThemePalette["canopyKind"]): number =>
    kind === "biolum_spores" ? 1 : kind === "hydrothermal_plumes" ? 2 : 0;
  const uCanopyMode = uniform(canopyKindValue(initialPalette.canopyKind));
  const uMotionEnabled = uniform(1);
  const uAimBounceAccent = uniform(0);
  const uCamPos = uniform(new Vector3(0, 24, 24));
  const uPipPos = uniform(new Vector3(0, 0.45, 4));
  const cameraRayFadeNode = createCameraRayFadeNode(uCamPos, uPipPos);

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

  const buildPearlMat = (
    coreHex: string,
    rimHex: string,
  ): MeshPhysicalNodeMaterial => {
    const core = new Color(coreHex);
    const rim = new Color(rimHex);
    const mat = new MeshPhysicalNodeMaterial({
      color: coreHex,
      side: FrontSide,
      roughness: 0.32,
      metalness: 0,
      clearcoatRoughness: 0.08,
    });
    applyPearlMode(mat, initialPreset.bubbleMaterialMode);
    mat.name = `BubblePearlMaterial_${coreHex}`;
    const surface = mix(
      vec3(core.r, core.g, core.b),
      vec3(rim.r, rim.g, rim.b),
      pearlRim,
    );
    mat.colorNode = surface;
    // Light passing through the milk keeps the shaded side from going dark.
    mat.emissiveNode = surface
      .mul(PEARL_GLOW)
      .add(uCanopyColor.mul(windowReflection.mul(0.55)));
    mat.opacityNode = cameraRayFadeNode;
    return mat;
  };

  const bubbleTiers = {
    0: buildPearlMat(BUBBLE_PEARLS[0].core, BUBBLE_PEARLS[0].rim),
    1: buildPearlMat(BUBBLE_PEARLS[1].core, BUBBLE_PEARLS[1].rim),
    2: buildPearlMat(BUBBLE_PEARLS[2].core, BUBBLE_PEARLS[2].rim),
    3: buildPearlMat(BUBBLE_PEARLS[3].core, BUBBLE_PEARLS[3].rim),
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

  // 2. ReefCausticsMaterial (dual-scale chromatic-dispersion Voronoi caustics + wet-stone PBR maps)
  // Keep material color pure white so InstancedMesh.instanceColor supplies exact per-tile albedo.
  const sampleCausticRgb = (
    uvBase: Node<"vec2">,
    timeNode: Node<"float">,
  ): Node<"vec3"> => {
    const dispersion = vec2(0.012, 0.006);
    const r = pow(
      clamp(voronoi2d(uvBase.add(dispersion), timeNode).mul(1.22), 0.0, 1.0),
      3.6,
    );
    const g = pow(clamp(voronoi2d(uvBase, timeNode).mul(1.22), 0.0, 1.0), 3.6);
    const b = pow(
      clamp(voronoi2d(uvBase.sub(dispersion), timeNode).mul(1.22), 0.0, 1.0),
      3.6,
    );
    return vec3(r, g, b);
  };

  const buildCausticMaterial = (
    roughness: number,
    name: string,
  ): MeshStandardNodeMaterial => {
    const mat = new MeshStandardNodeMaterial({
      color: "#ffffff",
      roughness,
      metalness: 0.06,
    });
    mat.name = name;
    const worldXZ = vec2(positionWorld.x, positionWorld.z);
    const uv1 = worldXZ.mul(0.82);
    const layer1 = sampleCausticRgb(uv1, uTime.mul(0.75));
    const combinedRgb =
      initialPreset.causticLayers >= 2
        ? mix(
            layer1,
            layer1
              .mul(0.62)
              .add(
                sampleCausticRgb(
                  worldXZ.mul(1.55).add(vec2(3.7, -2.1)),
                  uTime.mul(-0.58),
                ).mul(0.58),
              ),
            smoothstep(1.2, 1.8, uCausticLayers),
          )
        : layer1;

    const insideArena = smoothstep(8.6, 7.6, abs(positionWorld.x)).mul(
      smoothstep(6.1, 5.1, abs(positionWorld.z)),
    );
    const spatialGain = mix(uCausticOuterGain, uCausticArenaGain, insideArena);
    const radialDist = length(worldXZ);
    const depthAtten = smoothstep(42.0, 10.0, radialDist).mul(0.85).add(0.15);

    mat.emissiveNode = combinedRgb
      .mul(uCausticTint)
      .mul(uCausticIntensity)
      .mul(spatialGain)
      .mul(depthAtten);
    return mat;
  };

  const reefCausticsFloor = buildCausticMaterial(
    textures !== undefined ? 1.0 : 0.72,
    "ReefCausticsMaterial_Floor",
  );
  const reefCausticsWall = buildCausticMaterial(
    textures !== undefined ? 1.0 : 0.58,
    "ReefCausticsMaterial_Wall",
  );
  reefCausticsWall.transparent = true;
  reefCausticsWall.opacityNode = cameraRayFadeNode;
  const reefCausticsInnerWall = buildCausticMaterial(
    textures !== undefined ? 1.0 : 0.58,
    "ReefCausticsMaterial_InnerWall",
  );
  reefCausticsInnerWall.transparent = true;
  reefCausticsInnerWall.opacityNode = cameraRayFadeNode;

  let boundVolcanicMaps: boolean | null = null;
  const syncPbrSurfaceMaps = (theme: ModernThemePalette["theme"]): void => {
    if (textures === undefined) {
      return;
    }
    const useVolcanic = theme === "showcase_volcanic";
    if (boundVolcanicMaps === useVolcanic) {
      return;
    }
    boundVolcanicMaps = useVolcanic;

    // The floor is cut stone in every biome, so threats never lie on a busy pattern. Lava
    // cracks only show on the walls, the scenery and in the joints between the slabs.
    const floorSet = textures.flagstone;
    reefCausticsFloor.map = floorSet.map;
    reefCausticsFloor.normalMap = floorSet.normalMap;
    reefCausticsFloor.roughnessMap = floorSet.roughnessMap;
    reefCausticsFloor.roughness = 1.0;
    reefCausticsFloor.normalScale = new Vector2(0.65, 0.65);
    reefCausticsFloor.needsUpdate = true;

    const wallSet = useVolcanic ? textures.volcanicBasalt : textures.coralStone;
    for (const wallMat of [reefCausticsWall, reefCausticsInnerWall]) {
      wallMat.map = wallSet.map;
      wallMat.normalMap = wallSet.normalMap;
      wallMat.roughnessMap = wallSet.roughnessMap;
      wallMat.roughness = 1.0;
      wallMat.normalScale = new Vector2(0.75, 0.75);
      wallMat.needsUpdate = true;
    }

    if (initialPreset.quality === "high") {
      coralSss.normalMap = wallSet.normalMap;
      coralSss.roughnessMap = wallSet.roughnessMap;
      coralSss.roughness = 1.0;
      coralSss.normalScale = new Vector2(0.85, 0.85);
      coralSss.needsUpdate = true;
    }
  };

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

  // 5. CoralSSS Material (MeshSSSNodeMaterial on high/WebGPU, fast PBR normal-mapped on balanced/WebGL2)
  let coralSss: MeshStandardNodeMaterial;
  if (initialPreset.quality === "high") {
    const sss = new MeshSSSNodeMaterial({
      color: "#ffffff",
      roughness: 0.62,
      metalness: 0.04,
    });
    sss.thicknessColorNode = uCoralAccentColor;
    sss.thicknessDistortionNode = float(0.14);
    sss.thicknessAttenuationNode = float(0.45);
    sss.thicknessPowerNode = float(3.2);
    sss.thicknessScaleNode = float(0.28);
    coralSss = sss;
  } else {
    coralSss = new MeshStandardNodeMaterial({
      color: "#ffffff",
      roughness: 0.68,
      metalness: 0.04,
    });
  }
  coralSss.name = "CoralSSSMaterial";
  syncPbrSurfaceMaps(initialPalette.theme);

  // 6. KelpSway Material (anchored UV.y^2 current-wave vertex sway + SSS backlit translucency on high)
  let kelpSway: MeshStandardNodeMaterial;
  if (initialPreset.quality === "high") {
    const sss = new MeshSSSNodeMaterial({
      color: "#ffffff",
      roughness: 0.56,
      metalness: 0.02,
      side: DoubleSide,
    });
    sss.thicknessColorNode = uCoralAccentColor;
    sss.thicknessDistortionNode = float(0.18);
    sss.thicknessAttenuationNode = float(0.5);
    sss.thicknessPowerNode = float(3.0);
    sss.thicknessScaleNode = float(0.34);
    kelpSway = sss;
  } else {
    kelpSway = new MeshStandardNodeMaterial({
      color: "#ffffff",
      roughness: 0.6,
      metalness: 0.02,
      side: DoubleSide,
    });
  }
  kelpSway.name = "KelpSwaySSSMaterial";
  const swayPhase = uTime
    .mul(1.65)
    .add(instanceIndex.toFloat().mul(1.37))
    .add(uv().y.mul(4.2));
  const swayAmp = uv().y.mul(uv().y).mul(0.38).mul(uMotionEnabled);
  kelpSway.positionNode = positionLocal.add(
    vec3(
      sin(swayPhase).mul(swayAmp),
      float(0),
      cos(swayPhase.mul(0.83)).mul(swayAmp.mul(0.65)),
    ),
  );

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
  const canopyTime = uTime.mul(0.55).mul(uMotionEnabled);
  const canopyRipple = voronoi2d(canopyCentered.mul(6.5), canopyTime);
  const canopyRad = length(canopyCentered).add(canopyRipple.mul(0.14));
  const windowDisc = smoothstep(0.86, 0.72, canopyRad);
  const windowEdge = smoothstep(0.62, 0.78, canopyRad).mul(
    smoothstep(0.9, 0.8, canopyRad),
  );
  const canopyFilament = pow(clamp(canopyRipple.mul(1.25), 0.0, 1.0), 2.8);
  const isClearSurface = smoothstep(0.5, 0.0, uCanopyMode);
  snellsWindowCanopy.colorNode = uCanopyColor.mul(
    canopyFilament.mul(0.6).add(windowEdge.mul(0.35)).add(0.7),
  );
  snellsWindowCanopy.opacityNode = windowDisc
    .mul(mix(float(0.36), float(0.5), isClearSurface))
    .add(windowEdge.mul(0.25))
    .add(canopyFilament.mul(smoothstep(1.0, 0.8, canopyRad)).mul(0.22))
    .clamp(0.0, 0.92);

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
  const rayClock = uTime.mul(0.4).mul(uMotionEnabled);
  const rayBands = sin(uv().x.mul(17.0).add(rayClock).add(positionWorld.x))
    .mul(sin(uv().x.mul(29.0).sub(rayClock.mul(1.7))))
    .mul(0.35)
    .add(0.65);
  godRayCurtain.colorNode = uGodRayColor;
  godRayCurtain.opacityNode = raySoftEdge
    .mul(rayVert)
    .mul(rayBands)
    .mul(rayCamFade)
    .mul(0.34);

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
  const aimTint = mix(
    vec3(0.42, 0.95, 1.0),
    vec3(1.0, 0.88, 0.48),
    uAimBounceAccent,
  );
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
  const threadLenFade = smoothstep(0.0, 0.14, uv().y).mul(
    smoothstep(1.0, 0.84, uv().y),
  );
  const threadFlow = sin(
    uv().y.mul(14.0).sub(uTime.mul(6.5).mul(uMotionEnabled)),
  )
    .mul(0.25)
    .add(0.75);
  aimThread.colorNode = aimTint.mul(threadFlow.mul(1.35));
  aimThread.opacityNode = threadCore
    .mul(threadLenFade)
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
  aimTargetRipple.colorNode = aimTint.mul(1.25);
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
  const magmaPulse = sin(uTime.mul(3.1).mul(uMotionEnabled)).mul(0.14).add(1.0);
  krakenVolcanicMantle.colorNode = clamp(vCol, vec3(0.0), vec3(1.0));
  krakenVolcanicMantle.emissiveNode = max(
    vCol.sub(vec3(0.75, 0.6, 0.55)),
    vec3(0.0),
  ).mul(magmaPulse.mul(1.25));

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
    coralSss,
    kelpSway,
    snellsWindowCanopy,
    godRayCurtain,
    mantaGlide,
    fishSwim,
    aimThread,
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
    setAimThreadBounceAccent(isBounce) {
      uAimBounceAccent.value = isBounce ? 1 : 0;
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
      uCoralAccentColor.value.set(palette.coralAccent);
      uCanopyColor.value.set(palette.canopyColor);
      uCanopyMode.value = canopyKindValue(palette.canopyKind);
      uGodRayColor.value.set(palette.godRayColor);

      biolumEmissive.color.set(palette.spawnerGlow);
      syncPbrSurfaceMaps(palette.theme);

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
      coralSss.dispose();
      kelpSway.dispose();
      snellsWindowCanopy.dispose();
      godRayCurtain.dispose();
      mantaGlide.dispose();
      fishSwim.dispose();
      aimThread.dispose();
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
