import type { LevelTheme } from "../../sim/index.js";

/** Curated 3D PBR lighting, water, and reef material theme for ModernRenderer. */
export interface ModernThemePalette {
  readonly theme: LevelTheme;
  readonly waterBackground: string;
  readonly fogColor: string;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly floorPrimary: string;
  readonly floorAlt: string;
  readonly bedrock: string;
  readonly wallOuter: string;
  readonly wallOuterCap: string;
  readonly wallInner: string;
  readonly wallInnerCap: string;
  readonly causticTint: string;
  readonly causticIntensity: number;
  readonly sunColor: string;
  readonly sunIntensity: number;
  readonly ambientSkyColor: string;
  readonly ambientGroundColor: string;
  readonly ambientIntensity: number;
  readonly rimLightColor: string;
  readonly rimLightIntensity: number;
  readonly currentColor: string;
  readonly spawnerGlow: string;
}

/** Colorblind-safe foreground PBR & emissive colors aligned with Retro palette. */
export const MODERN_ENTITY_COLORS = Object.freeze({
  pipBody: "#FFD23F",
  pipTrim: "#C47B2B",
  pipEyeWhite: "#FFFFFF",
  pipPupil: "#0B1020",
  bubbleClear: "#E8F7FF",
  bubbleBounce1: "#3FA9F5",
  bubbleBounce2: "#B66CFF",
  bubbleBounce3: "#FFBE2E",
  bubbleHollowRing: "#E8F7FF",
  dynamiteStd: "#FF3B30",
  dynamiteSuper: "#FF6B2B",
  dynamiteCap: "#C47B2B",
  dynamiteSpark: "#FFF066",
  jewel: "#38F2D6",
  jewelCore: "#FFFFFF",
  urchinBody: "#FF6B8B",
  urchinSpines: "#A62848",
  crabBody: "#FF884D",
  crabClaws: "#A84119",
  squidBody: "#9B72FF",
  squidMantle: "#522EA8",
  jellyBody: "#4DF3FF",
  jellyCore: "#138DA6",
  inkTrap: "#D66BFF",
  inkTrapCore: "#2B1B4D",
  incubatingShell: "#9FE3FF",
  trappedShell: "#B8F2FF",
  pearlGold: "#FFE066",
  freezeCyan: "#74F2FF",
  invisViolet: "#D6A8FF",
  krakenBody: "#6E2B53",
  krakenArmor: "#A64B3A",
  krakenGlow: "#FF7838",
  krakenShield: "#74F2FF",
  tentacleBody: "#7E315F",
  tentacleDanger: "#FF3B30",
  telegraphWarn: "#FFF066",
  telegraphDanger: "#FF3B30",
  blastCore: "#FFF7A8",
  blastOuter: "#FF4D29",
});

/** Quality matrix preset calibrated for Apple Silicon WebGPU (high) and battery / WebGL2 fallback (balanced). */
export interface QualityPresetConfig {
  readonly quality: "high" | "balanced";
  readonly maxDpr: number;
  readonly shadowMapSize: 1024 | 2048;
  readonly shadowsEnabled: boolean;
  readonly gtaoEnabled: boolean;
  readonly bloomEnabled: boolean;
  readonly bloomStrength: number;
  readonly bloomRadius: number;
  readonly bloomThreshold: number;
  readonly dofEnabled: boolean;
  readonly causticLayers: 1 | 2;
  readonly bubbleMaterialMode: "physical" | "fresnel";
  readonly maxDynamicLights: number;
  readonly particleScale: number;
}

export const QUALITY_PRESETS: Readonly<
  Record<"high" | "balanced", QualityPresetConfig>
> = Object.freeze({
  high: Object.freeze({
    quality: "high",
    maxDpr: 2,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    gtaoEnabled: true,
    bloomEnabled: true,
    bloomStrength: 0.42,
    bloomRadius: 0.35,
    bloomThreshold: 0.85,
    dofEnabled: true,
    causticLayers: 2,
    bubbleMaterialMode: "physical",
    maxDynamicLights: 8,
    particleScale: 1,
  }),
  balanced: Object.freeze({
    quality: "balanced",
    maxDpr: 1.5,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    gtaoEnabled: false,
    bloomEnabled: true,
    bloomStrength: 0.28,
    bloomRadius: 0.25,
    bloomThreshold: 0.9,
    dofEnabled: false,
    causticLayers: 1,
    bubbleMaterialMode: "fresnel",
    maxDynamicLights: 4,
    particleScale: 0.6,
  }),
});

/** Resolve effective quality preset, automatically falling back to balanced on WebGL2. */
export function resolveQualityPreset(
  requestedQuality: "high" | "balanced",
  isWebGLFallback = false,
): QualityPresetConfig {
  if (isWebGLFallback || requestedQuality === "balanced") {
    return QUALITY_PRESETS.balanced;
  }
  return QUALITY_PRESETS.high;
}

export const MODERN_THEME_PALETTES: Readonly<
  Record<LevelTheme, ModernThemePalette>
> = Object.freeze({
  act1_shallows: Object.freeze({
    theme: "act1_shallows",
    waterBackground: "#0A2B3B",
    fogColor: "#0E384B",
    fogNear: 24,
    fogFar: 64,
    floorPrimary: "#144B5E",
    floorAlt: "#195C72",
    bedrock: "#0B2936",
    wallOuter: "#2E8B8B",
    wallOuterCap: "#76D7C4",
    wallInner: "#267378",
    wallInnerCap: "#66C8B8",
    causticTint: "#7AEFFF",
    causticIntensity: 0.48,
    sunColor: "#FFF5DB",
    sunIntensity: 2.3,
    ambientSkyColor: "#7CE0F5",
    ambientGroundColor: "#0D2B38",
    ambientIntensity: 0.95,
    rimLightColor: "#38F2D6",
    rimLightIntensity: 0.75,
    currentColor: "#74F2FF",
    spawnerGlow: "#38F2D6",
  }),
  act2_coral: Object.freeze({
    theme: "act2_coral",
    waterBackground: "#16152C",
    fogColor: "#1D1B38",
    fogNear: 24,
    fogFar: 64,
    floorPrimary: "#28294A",
    floorAlt: "#32345C",
    bedrock: "#15162B",
    wallOuter: "#9E4758",
    wallOuterCap: "#E88B84",
    wallInner: "#803747",
    wallInnerCap: "#D97976",
    causticTint: "#FFA6B8",
    causticIntensity: 0.38,
    sunColor: "#FFE2D6",
    sunIntensity: 2.1,
    ambientSkyColor: "#B38CEB",
    ambientGroundColor: "#1A1830",
    ambientIntensity: 0.9,
    rimLightColor: "#FF8B94",
    rimLightIntensity: 0.85,
    currentColor: "#9EEBFF",
    spawnerGlow: "#FF9F80",
  }),
  act3_kelp: Object.freeze({
    theme: "act3_kelp",
    waterBackground: "#061D1B",
    fogColor: "#0A2623",
    fogNear: 24,
    fogFar: 62,
    floorPrimary: "#0E3330",
    floorAlt: "#14423C",
    bedrock: "#071E1C",
    wallOuter: "#2B6B4F",
    wallOuterCap: "#6FBF73",
    wallInner: "#235740",
    wallInnerCap: "#5CA862",
    causticTint: "#7CF5B4",
    causticIntensity: 0.42,
    sunColor: "#DCFFE6",
    sunIntensity: 2.0,
    ambientSkyColor: "#63D49E",
    ambientGroundColor: "#08211E",
    ambientIntensity: 0.9,
    rimLightColor: "#80FFAE",
    rimLightIntensity: 0.75,
    currentColor: "#74F2FF",
    spawnerGlow: "#7CF5B4",
  }),
  act4_abyss: Object.freeze({
    theme: "act4_abyss",
    waterBackground: "#060A18",
    fogColor: "#0B1126",
    fogNear: 22,
    fogFar: 58,
    floorPrimary: "#101730",
    floorAlt: "#172142",
    bedrock: "#080C1C",
    wallOuter: "#3D3466",
    wallOuterCap: "#8A7CE0",
    wallInner: "#302854",
    wallInnerCap: "#7466C7",
    causticTint: "#9B8CFF",
    causticIntensity: 0.34,
    sunColor: "#B8C8FF",
    sunIntensity: 1.85,
    ambientSkyColor: "#7870D6",
    ambientGroundColor: "#080B1A",
    ambientIntensity: 0.85,
    rimLightColor: "#8A7CE0",
    rimLightIntensity: 0.9,
    currentColor: "#88E0FF",
    spawnerGlow: "#9B72FF",
  }),
  showcase_biolum: Object.freeze({
    theme: "showcase_biolum",
    waterBackground: "#050B1A",
    fogColor: "#08142B",
    fogNear: 22,
    fogFar: 60,
    floorPrimary: "#101730",
    floorAlt: "#172142",
    bedrock: "#070B1A",
    wallOuter: "#3D3466",
    wallOuterCap: "#38F2D6",
    wallInner: "#2B2854",
    wallInnerCap: "#38F2D6",
    causticTint: "#38F2D6",
    causticIntensity: 0.62,
    sunColor: "#8CFFEC",
    sunIntensity: 1.9,
    ambientSkyColor: "#38F2D6",
    ambientGroundColor: "#070C1C",
    ambientIntensity: 0.9,
    rimLightColor: "#38F2D6",
    rimLightIntensity: 1.15,
    currentColor: "#38F2D6",
    spawnerGlow: "#38F2D6",
  }),
  showcase_volcanic: Object.freeze({
    theme: "showcase_volcanic",
    waterBackground: "#100A0E",
    fogColor: "#1A1014",
    fogNear: 22,
    fogFar: 58,
    floorPrimary: "#1C161B",
    floorAlt: "#261D22",
    bedrock: "#0F0A0D",
    wallOuter: "#592622",
    wallOuterCap: "#FF7838",
    wallInner: "#471D1A",
    wallInnerCap: "#FF6328",
    causticTint: "#FF8E42",
    causticIntensity: 0.55,
    sunColor: "#FFCCA8",
    sunIntensity: 2.0,
    ambientSkyColor: "#FF7838",
    ambientGroundColor: "#110B0E",
    ambientIntensity: 0.85,
    rimLightColor: "#FF7838",
    rimLightIntensity: 1.2,
    currentColor: "#74F2FF",
    spawnerGlow: "#FF9048",
  }),
});

/** Retrieve the curated 3D theme palette for a LevelTheme. */
export function getModernThemePalette(theme: LevelTheme): ModernThemePalette {
  return MODERN_THEME_PALETTES[theme];
}

/** Return the colorblind-safe bounce color for remaining bounces. */
export function getModernBounceColor(remainingBounces: number): string {
  if (remainingBounces >= 3) {
    return MODERN_ENTITY_COLORS.bubbleBounce3;
  }
  if (remainingBounces === 2) {
    return MODERN_ENTITY_COLORS.bubbleBounce2;
  }
  if (remainingBounces === 1) {
    return MODERN_ENTITY_COLORS.bubbleBounce1;
  }
  return MODERN_ENTITY_COLORS.bubbleClear;
}
