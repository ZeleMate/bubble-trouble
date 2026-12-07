import { Color, DoubleSide } from "three";
import {
  abs,
  cos,
  dot,
  float,
  fract,
  mix,
  normalView,
  positionViewDirection,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from "three/tsl";
import {
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
} from "three/webgpu";
import {
  MODERN_ENTITY_COLORS,
  type ModernThemePalette,
  type QualityPresetConfig,
} from "./palette3d.js";

export type TslMaterialFamilyId =
  | "BubblePhysicalMaterial"
  | "ReefCausticsMaterial"
  | "CurrentFlowMaterial"
  | "BiolumEmissiveMaterial";

/**
 * 4 shared TSL material families driving bubbles, reef caustics, current chevrons,
 * and selective HDR bioluminescent bloom across WebGPU and WebGL2 fallback.
 */
export interface SharedTslMaterials {
  readonly bubblePhysical: MeshPhysicalNodeMaterial;
  readonly getBubbleTierMaterial: (
    remainingBounces: number,
  ) => MeshPhysicalNodeMaterial;
  readonly reefCausticsFloor: MeshStandardNodeMaterial;
  readonly reefCausticsWall: MeshStandardNodeMaterial;
  readonly currentFlow: MeshBasicNodeMaterial;
  readonly biolumEmissive: MeshStandardNodeMaterial;
  update(
    elapsedSec: number,
    palette: ModernThemePalette,
    preset: QualityPresetConfig,
  ): void;
  dispose(): void;
}

/**
 * Caustic patches are about a tile wide. At full palette intensity they outshine Clear
 * Bubbles and read as objects in the lanes, so they are held to a faint floor shimmer.
 */
const CAUSTIC_GAIN = 0.3;

/** Construct the 4 shared TSL node material families using three/webgpu and three/tsl. */
export function createSharedTslMaterials(
  initialPalette: ModernThemePalette,
  initialPreset: QualityPresetConfig,
): SharedTslMaterials {
  const uTime = uniform(0);
  const uCausticTint = uniform(new Color(initialPalette.causticTint));
  const uCausticIntensity = uniform(initialPalette.causticIntensity);
  const initialLayers: number = initialPreset.causticLayers;
  const uCausticLayers = uniform(initialLayers);
  const uBubblePhysicalMode = uniform(
    initialPreset.bubbleMaterialMode === "physical" ? 1 : 0,
  );
  const uFlowColor = uniform(new Color(initialPalette.currentColor));
  const uBiolumColor = uniform(new Color(initialPalette.spawnerGlow));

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
  const bubbleOpacityNode = mix(
    float(1.0),
    float(0.55).add(bubbleFresnel.mul(0.4)),
    float(1.0).sub(uBubblePhysicalMode),
  );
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

  // 2. ReefCausticsMaterial (single or dual-layer animated world-space underwater caustics)
  // Keep material color pure white so InstancedMesh.instanceColor supplies exact per-tile albedo.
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
    const wx = positionWorld.x;
    const wz = positionWorld.z;
    const waveA = sin(wx.mul(2.2).add(uTime.mul(1.25)))
      .mul(cos(wz.mul(2.2).sub(uTime.mul(1.05))))
      .abs();
    const waveB = sin(wx.mul(3.4).sub(uTime.mul(1.6)).add(wz.mul(1.8))).abs();
    const layer1 = smoothstep(0.58, 0.96, waveA);
    const layer2 = smoothstep(0.62, 0.98, waveA.mul(waveB).mul(1.35));
    const dualBlend = smoothstep(1.2, 1.8, uCausticLayers);
    const combined = mix(
      layer1,
      layer1.mul(0.55).add(layer2.mul(0.65)),
      dualBlend,
    );
    mat.emissiveNode = uCausticTint
      .mul(combined)
      .mul(uCausticIntensity)
      .mul(CAUSTIC_GAIN);
    return mat;
  };

  const reefCausticsFloor = buildCausticMaterial(
    0.72,
    "ReefCausticsMaterial_Floor",
  );
  const reefCausticsWall = buildCausticMaterial(
    0.58,
    "ReefCausticsMaterial_Wall",
  );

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
    update(elapsedSec, palette, preset) {
      uTime.value = elapsedSec;
      uCausticTint.value.set(palette.causticTint);
      uCausticIntensity.value = palette.causticIntensity;
      uCausticLayers.value = preset.causticLayers;
      uFlowColor.value.set(palette.currentColor);
      uBiolumColor.value.set(palette.spawnerGlow);

      biolumEmissive.color.set(palette.spawnerGlow);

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
