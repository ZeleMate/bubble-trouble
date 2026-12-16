import { Color, DoubleSide, Vector2, Vector3 } from "three";
import { voronoi2d } from "three/addons/tsl/math/voronoiNoise.js";
import {
  abs,
  clamp,
  dot,
  float,
  fract,
  length,
  max,
  mix,
  normalView,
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
  readonly currentFlow: MeshBasicNodeMaterial;
  readonly biolumEmissive: MeshStandardNodeMaterial;
  setCameraRayTargets(camPos: Vec3Tuple, pipPos: Vec3Tuple): void;
  update(
    elapsedSec: number,
    palette: ModernThemePalette,
    preset: QualityPresetConfig,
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
  const uBubblePhysicalMode = uniform(
    initialPreset.bubbleMaterialMode === "physical" ? 1 : 0,
  );
  const uFlowColor = uniform(new Color(initialPalette.currentColor));
  const uBiolumColor = uniform(new Color(initialPalette.spawnerGlow));
  const uCamPos = uniform(new Vector3(0, 24, 24));
  const uPipPos = uniform(new Vector3(0, 0.45, 4));
  const cameraRayFadeNode = createCameraRayFadeNode(uCamPos, uPipPos);

  // 1. BubblePhysicalMaterial (transmission + iridescence on high, Fresnel translucency on balanced)
  const bubbleFresnel = dot(normalView, positionViewDirection)
    .abs()
    .oneMinus()
    .clamp(0, 1)
    .pow(2.2);
  const bubbleShimmer = sin(
    uTime.mul(2.1).add(positionWorld.x.mul(1.7)).add(positionWorld.z.mul(1.7)),
  )
    .mul(0.22)
    .add(0.78);
  // Use mix(a, b, t) here: the chained form t.mix(a, b) takes the blend factor as its receiver.
  const baseBubbleOpacity = mix(
    float(1.0),
    float(0.28).add(bubbleFresnel.mul(0.62)),
    float(1.0).sub(uBubblePhysicalMode),
  );
  const bubbleOpacityNode = baseBubbleOpacity.mul(cameraRayFadeNode);

  const buildBubbleTierMat = (tintHex: string): MeshPhysicalNodeMaterial => {
    const tintColor = new Color(tintHex);
    const mat = new MeshPhysicalNodeMaterial({
      color: tintHex,
      roughness: initialPreset.bubbleMaterialMode === "physical" ? 0.08 : 0.14,
      metalness: 0.02,
      ior: 1.333,
      thickness: 0.42,
      iridescence: initialPreset.bubbleMaterialMode === "physical" ? 0.9 : 0.35,
      iridescenceIOR: 1.3,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transmission: initialPreset.bubbleMaterialMode === "physical" ? 0.82 : 0,
      transparent: true,
      depthWrite: false,
    });
    mat.name = `BubblePhysicalMaterial_${tintHex}`;
    mat.opacityNode = bubbleOpacityNode;
    mat.emissiveNode = vec3(tintColor.r, tintColor.g, tintColor.b)
      .mul(0.45)
      .mul(bubbleFresnel)
      .mul(bubbleShimmer);
    return mat;
  };

  const bubbleTiers = {
    0: buildBubbleTierMat(MODERN_ENTITY_COLORS.bubbleClear),
    1: buildBubbleTierMat(MODERN_ENTITY_COLORS.bubbleBounce1),
    2: buildBubbleTierMat(MODERN_ENTITY_COLORS.bubbleBounce2),
    3: buildBubbleTierMat(MODERN_ENTITY_COLORS.bubbleBounce3),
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
    const uv2 = worldXZ.mul(1.55).add(vec2(3.7, -2.1));
    const layer1 = sampleCausticRgb(uv1, uTime.mul(0.75));
    const layer2 = sampleCausticRgb(uv2, uTime.mul(-0.58));
    const dualBlend = smoothstep(1.2, 1.8, uCausticLayers);
    const combinedRgb = mix(
      layer1,
      layer1.mul(0.62).add(layer2.mul(0.58)),
      dualBlend,
    );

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
    reefCausticsWall.map = wallSet.map;
    reefCausticsWall.normalMap = wallSet.normalMap;
    reefCausticsWall.roughnessMap = wallSet.roughnessMap;
    reefCausticsWall.roughness = 1.0;
    reefCausticsWall.normalScale = new Vector2(0.75, 0.75);
    reefCausticsWall.needsUpdate = true;
  };
  syncPbrSurfaceMaps(initialPalette.theme);

  // 3. CurrentFlowMaterial (scrolling UV chevrons pointing along +Z)
  const currentFlow = new MeshBasicNodeMaterial({
    color: initialPalette.currentColor,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  currentFlow.name = "CurrentFlowMaterial";
  const centeredX = abs(uv().x.sub(0.5)).mul(2.0);
  const chevronPhase = fract(
    uv().y.add(uTime.mul(1.45)).sub(centeredX.mul(0.45)),
  );
  const chevronBand = smoothstep(0.18, 0.34, chevronPhase).mul(
    smoothstep(0.72, 0.5, chevronPhase),
  );
  const edgeFade = smoothstep(1.0, 0.68, centeredX);
  currentFlow.colorNode = uFlowColor.mul(1.45);
  currentFlow.opacityNode = chevronBand.mul(edgeFade).mul(0.85);

  // 4. BiolumEmissiveMaterial (selective HDR Bloom accent for fuses, Volt Jelly, Jewels, Kraken cracks)
  const biolumEmissive = new MeshStandardNodeMaterial({
    color: initialPalette.spawnerGlow,
    roughness: 0.25,
    metalness: 0.15,
  });
  biolumEmissive.name = "BiolumEmissiveMaterial";
  const biolumPulse = sin(uTime.mul(3.4)).mul(0.25).add(1.15);
  biolumEmissive.emissiveNode = uBiolumColor.mul(biolumPulse);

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
    currentFlow,
    biolumEmissive,
    setCameraRayTargets(camPos, pipPos) {
      uCamPos.value.set(camPos.x, camPos.y, camPos.z);
      uPipPos.value.set(pipPos.x, pipPos.y, pipPos.z);
    },
    update(elapsedSec, palette, preset) {
      uTime.value = elapsedSec;
      uCausticTint.value.set(palette.causticTint);
      uCausticIntensity.value = palette.causticIntensity;
      uCausticArenaGain.value = palette.causticArenaGain;
      uCausticOuterGain.value = palette.causticOuterGain;
      uCausticLayers.value = preset.causticLayers;
      uFlowColor.value.set(palette.currentColor);
      uBiolumColor.value.set(palette.spawnerGlow);

      biolumEmissive.color.set(palette.spawnerGlow);
      syncPbrSurfaceMaps(palette.theme);

      if (preset.bubbleMaterialMode !== currentBubbleMode) {
        currentBubbleMode = preset.bubbleMaterialMode;
        const isPhysical = currentBubbleMode === "physical";
        uBubblePhysicalMode.value = isPhysical ? 1 : 0;
        for (const mat of Object.values(bubbleTiers)) {
          mat.transmission = isPhysical ? 0.82 : 0;
          mat.iridescence = isPhysical ? 0.9 : 0.35;
          mat.roughness = isPhysical ? 0.08 : 0.14;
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
      currentFlow.dispose();
      biolumEmissive.dispose();
    },
  };
}
