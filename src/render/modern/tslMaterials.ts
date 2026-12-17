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
  positionLocal,
  positionViewDirection,
  positionWorld,
  pow,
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
  MODERN_ENTITY_COLORS,
  type ModernThemePalette,
  type QualityPresetConfig,
} from "./palette3d.js";
import type { ProceduralPbrTextureSet } from "./proceduralTextures.js";

export type TslMaterialFamilyId =
  | "BubblePhysicalMaterial"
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
  readonly bubblePhysical: MeshPhysicalNodeMaterial;
  readonly getBubbleTierMaterial: (
    remainingBounces: number,
  ) => MeshPhysicalNodeMaterial;
  readonly reefCausticsFloor: MeshStandardNodeMaterial;
  readonly reefCausticsWall: MeshStandardNodeMaterial;
  readonly reefCausticsInnerWall: MeshStandardNodeMaterial;
  readonly coralSss: MeshStandardNodeMaterial;
  readonly kelpSway: MeshStandardNodeMaterial;
  readonly snellsWindowCanopy: MeshBasicNodeMaterial;
  readonly godRayCurtain: MeshBasicNodeMaterial;
  readonly aimThread: MeshBasicNodeMaterial;
  readonly aimTargetRipple: MeshBasicNodeMaterial;
  readonly telegraphFissure: MeshBasicNodeMaterial;
  readonly finGossamerSss: MeshStandardNodeMaterial;
  readonly urchinSpineSss: MeshStandardNodeMaterial;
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

  // 1. BubblePhysicalMaterial (prismatic optical thin-film glass with steep Fresnel rim)
  const bubbleFresnel = dot(normalView, positionViewDirection)
    .abs()
    .oneMinus()
    .clamp(0, 1)
    .pow(2.6);
  const bubbleShimmer = sin(
    uTime
      .mul(2.1)
      .mul(uMotionEnabled)
      .add(positionWorld.x.mul(1.7))
      .add(positionWorld.z.mul(1.7)),
  )
    .mul(0.22)
    .add(0.78);
  const prismPhase = positionWorld.x
    .mul(1.35)
    .add(positionWorld.z.mul(1.35))
    .add(uTime.mul(1.8).mul(uMotionEnabled));
  const prismRgb = vec3(
    sin(prismPhase).mul(0.28).add(0.72),
    sin(prismPhase.add(2.094)).mul(0.28).add(0.72),
    sin(prismPhase.add(4.189)).mul(0.28).add(0.72),
  );

  const buildBubbleTierMat = (
    tintHex: string,
    coreOpacity: number,
    prismMix: number,
  ): MeshPhysicalNodeMaterial => {
    const tintColor = new Color(tintHex);
    const isPhysical = initialPreset.bubbleMaterialMode === "physical";
    const mat = new MeshPhysicalNodeMaterial({
      color: tintHex,
      side: FrontSide,
      roughness: isPhysical ? 0.015 : 0.045,
      metalness: 0.0,
      ior: 1.333,
      iridescence: isPhysical ? 1.0 : 0,
      iridescenceIOR: 1.3,
      iridescenceThicknessMinimum: 180,
      iridescenceThicknessMaximum: 640,
      clearcoat: isPhysical ? 1.0 : 0,
      clearcoatRoughness: 0.02,
      transparent: true,
      depthWrite: false,
    });
    mat.name = `BubblePhysicalMaterial_${tintHex}`;
    const baseOpacity = float(coreOpacity).add(
      bubbleFresnel.mul(float(0.92 - coreOpacity)),
    );
    mat.opacityNode = baseOpacity.mul(cameraRayFadeNode);
    const baseTintVec = vec3(tintColor.r, tintColor.g, tintColor.b);
    mat.emissiveNode = isPhysical
      ? mix(baseTintVec, prismRgb, float(prismMix))
          .mul(0.72)
          .mul(bubbleFresnel)
          .mul(bubbleShimmer)
      : baseTintVec.mul(0.55).mul(bubbleFresnel);
    return mat;
  };

  const bubbleTiers = {
    0: buildBubbleTierMat(MODERN_ENTITY_COLORS.bubbleClear, 0.05, 0.62),
    1: buildBubbleTierMat(MODERN_ENTITY_COLORS.bubbleBounce1, 0.07, 0.32),
    2: buildBubbleTierMat(MODERN_ENTITY_COLORS.bubbleBounce2, 0.07, 0.32),
    3: buildBubbleTierMat(MODERN_ENTITY_COLORS.bubbleBounce3, 0.07, 0.32),
  } as const;
  const bubblePhysical = bubbleTiers[0];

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

    const floorSet = useVolcanic ? textures.volcanicBasalt : textures.flagstone;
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
  const centeredX = abs(uv().x.sub(0.5)).mul(2.0);
  const flowClock = uTime.mul(uMotionEnabled);
  const chevronPhase = fract(
    uv().y.add(flowClock.mul(1.55)).sub(centeredX.mul(0.45)),
  );
  const chevronBand = smoothstep(0.16, 0.34, chevronPhase).mul(
    smoothstep(0.74, 0.48, chevronPhase),
  );
  const ribbonWaveA = abs(
    uv()
      .x.sub(0.5)
      .sub(sin(uv().y.mul(8.5).sub(flowClock.mul(3.6))).mul(0.14)),
  );
  const ribbonWaveB = abs(
    uv()
      .x.sub(0.5)
      .add(sin(uv().y.mul(6.5).sub(flowClock.mul(2.9)).add(1.4)).mul(0.12)),
  );
  const silkThread = smoothstep(0.09, 0.015, ribbonWaveA).add(
    smoothstep(0.08, 0.015, ribbonWaveB).mul(0.75),
  );
  const edgeFade = smoothstep(1.0, 0.56, centeredX);
  currentFlow.colorNode = uFlowColor.mul(silkThread.mul(0.55).add(1.35));
  currentFlow.opacityNode = clamp(
    chevronBand.mul(0.78).add(silkThread.mul(0.52)),
    0.0,
    0.95,
  ).mul(edgeFade);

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

  // 7. Overhead Snell's Window / Biolum Spore / Hydrothermal Canopy
  // FrontSide faces -Y after rotateX(+PI/2) so steep top-down cameras cull it cleanly
  // while low-angle 3rd-person cameras looking upward see the shimmering surface.
  const snellsWindowCanopy = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: FrontSide,
  });
  snellsWindowCanopy.name = "SnellsWindowCanopyMaterial";
  const canopyCentered = uv().sub(vec2(0.5, 0.5)).mul(2.0);
  const canopyRad = length(canopyCentered);
  const canopyTime = uTime.mul(0.55).mul(uMotionEnabled);
  const canopyRipple = voronoi2d(canopyCentered.mul(5.2), canopyTime);
  const snellCore = smoothstep(0.96, 0.14, canopyRad);
  const rimRing = smoothstep(0.98, 0.68, canopyRad).mul(
    smoothstep(0.35, 0.68, canopyRad),
  );
  const canopyFilament = pow(clamp(canopyRipple.mul(1.25), 0.0, 1.0), 2.8);
  const canopyPattern = mix(
    snellCore.mul(0.32).add(canopyFilament.mul(0.45).mul(snellCore)),
    canopyFilament.mul(0.7).add(0.15).mul(snellCore),
    smoothstep(0.5, 1.5, uCanopyMode),
  );
  snellsWindowCanopy.colorNode = uCanopyColor.mul(
    canopyPattern.mul(1.6).add(0.4),
  );
  snellsWindowCanopy.opacityNode = snellCore.mul(0.44).add(rimRing.mul(0.16));

  // 8. Soft-edge Additive Cathedral God-Ray Curtain (faded near camera lens)
  const godRayCurtain = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  godRayCurtain.name = "GodRayCurtainMaterial";
  const rayHoriz = pow(clamp(sin(uv().x.mul(Math.PI)), 0.0, 1.0), 2.4);
  const rayVert = smoothstep(0.0, 0.25, uv().y).mul(
    smoothstep(1.0, 0.72, uv().y),
  );
  const rayCamFade = smoothstep(4.0, 13.0, length(positionWorld.sub(uCamPos)));
  const rayShimmer = sin(
    uv().x.mul(9.0).add(uTime.mul(0.85).mul(uMotionEnabled)),
  )
    .mul(0.18)
    .add(0.82);
  godRayCurtain.colorNode = uGodRayColor.mul(rayShimmer);
  godRayCurtain.opacityNode = rayHoriz.mul(rayVert).mul(rayCamFade).mul(0.095);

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

  // 11. Translucent Backlit Coral-Gold Gossamer Veil Fins (Pip & Ink Squid spear fins)
  let finGossamerSss: MeshStandardNodeMaterial;
  if (initialPreset.quality === "high") {
    const sss = new MeshSSSNodeMaterial({
      color: "#FFD280",
      emissive: "#FF8C42",
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.04,
      side: DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    sss.thicknessColorNode = vec3(1.0, 0.62, 0.34);
    sss.thicknessDistortionNode = float(0.2);
    sss.thicknessAttenuationNode = float(0.55);
    sss.thicknessPowerNode = float(2.4);
    sss.thicknessScaleNode = float(0.45);
    finGossamerSss = sss;
  } else {
    finGossamerSss = new MeshStandardNodeMaterial({
      color: "#FFD280",
      emissive: "#FF8C42",
      emissiveIntensity: 0.42,
      roughness: 0.32,
      metalness: 0.04,
      side: DoubleSide,
      transparent: true,
      opacity: 0.78,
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

  // 13. Animated Voronoi Molten Magma Caldera Rift (showcase-03 3x3 central fissure pit)
  const magmaCaldera = new MeshBasicNodeMaterial({
    color: "#ffffff",
  });
  magmaCaldera.name = "MagmaCalderaRiftMaterial";
  const magmaTime = uTime.mul(0.55).mul(uMotionEnabled);
  const magmaUv1 = vec2(positionWorld.x, positionWorld.z).mul(1.45);
  const magmaNoise1 = voronoi2d(magmaUv1, magmaTime);
  const magmaNoise =
    initialPreset.causticLayers >= 2
      ? mix(
          magmaNoise1,
          magmaNoise1
            .mul(0.65)
            .add(
              voronoi2d(
                vec2(positionWorld.x, positionWorld.z).mul(2.8),
                magmaTime.mul(-0.7),
              ).mul(0.45),
            ),
          smoothstep(1.2, 1.8, uCausticLayers),
        )
      : magmaNoise1;
  const magmaCentered = uv().sub(vec2(0.5, 0.5)).mul(2.0);
  const magmaRadFade = smoothstep(1.08, 0.25, length(magmaCentered));
  const crackHeat = pow(clamp(magmaNoise.mul(1.28), 0.0, 1.0), 2.2).mul(
    magmaRadFade.mul(0.7).add(0.3),
  );
  const calderaColor = mix(
    vec3(0.11, 0.03, 0.05),
    vec3(0.88, 0.18, 0.04),
    smoothstep(0.12, 0.55, crackHeat),
  );
  magmaCaldera.colorNode = mix(
    calderaColor,
    vec3(1.0, 0.78, 0.24),
    smoothstep(0.52, 0.92, crackHeat),
  ).mul(magmaRadFade.mul(0.65).add(0.65));

  let currentBubbleMode = initialPreset.bubbleMaterialMode;

  return {
    uCamPos,
    uPipPos,
    cameraRayFadeNode,
    bubblePhysical,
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
    aimThread,
    aimTargetRipple,
    telegraphFissure,
    finGossamerSss,
    urchinSpineSss,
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
        const isPhysical = currentBubbleMode === "physical";
        for (const mat of Object.values(bubbleTiers)) {
          mat.roughness = isPhysical ? 0.015 : 0.045;
          mat.clearcoat = isPhysical ? 1.0 : 0;
          mat.iridescence = isPhysical ? 1.0 : 0;
          mat.needsUpdate = true;
        }
      }
    },
    dispose() {
      for (const mat of Object.values(bubbleTiers)) {
        mat.dispose();
      }
      reefCausticsFloor.dispose();
      reefCausticsWall.dispose();
      reefCausticsInnerWall.dispose();
      coralSss.dispose();
      kelpSway.dispose();
      snellsWindowCanopy.dispose();
      godRayCurtain.dispose();
      aimThread.dispose();
      aimTargetRipple.dispose();
      telegraphFissure.dispose();
      finGossamerSss.dispose();
      urchinSpineSss.dispose();
      magmaCaldera.dispose();
      currentFlow.dispose();
      biolumEmissive.dispose();
    },
  };
}
