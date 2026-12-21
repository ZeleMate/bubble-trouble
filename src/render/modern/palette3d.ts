import type { LevelTheme } from "../../sim/index.js";

export type OverheadCanopyKind =
  "snells_window" | "biolum_spores" | "hydrothermal_plumes";

/** Curated 3D PBR lighting, water, and reef material theme for ModernRenderer. */
export interface ModernThemePalette {
  readonly theme: LevelTheme;
  /** Water dome straight overhead, at eye level and straight down. Fog fades into it. */
  readonly waterZenith: string;
  readonly waterHorizon: string;
  readonly waterDeep: string;
  /** Share of light lost per unit of water outside the Arena. */
  readonly fogDensity: number;
  readonly floorPrimary: string;
  readonly floorAlt: string;
  /** Slab under the floor tiles, seen as the gaps between them. */
  readonly bedrock: string;
  /** Open sand or rock around the Arena. */
  readonly seabed: string;
  readonly wallOuter: string;
  readonly wallOuterCap: string;
  readonly wallInner: string;
  readonly wallInnerCap: string;
  readonly colonnadeColor: string;
  readonly coralPrimary: string;
  readonly coralAccent: string;
  readonly kelpColor: string;
  readonly godRayColor: string;
  readonly canopyColor: string;
  readonly canopyKind: OverheadCanopyKind;
  readonly causticTint: string;
  readonly causticIntensity: number;
  readonly causticArenaGain: number;
  readonly causticOuterGain: number;
  readonly sunColor: string;
  readonly sunIntensity: number;
  readonly ambientSkyColor: string;
  readonly ambientGroundColor: string;
  readonly ambientIntensity: number;
  readonly rimLightColor: string;
  readonly rimLightIntensity: number;
  readonly brazierColor: string;
  readonly environmentIntensity: number;
  readonly iblZenithColor: string;
  readonly iblHorizonColor: string;
  readonly iblNadirColor: string;
  readonly iblWarmBounceColor: string;
  readonly iblCoolBounceColor: string;
  readonly toneMappingExposure: number;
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

/** Core and rim colours of a pearl Bubble, by remaining bounces. */
export const BUBBLE_PEARLS = Object.freeze({
  0: Object.freeze({ core: "#C5C6EA", rim: "#4F62CC" }),
  1: Object.freeze({ core: "#74BEFA", rim: "#0F55BE" }),
  2: Object.freeze({ core: "#C09BF8", rim: "#5A16BE" }),
  3: Object.freeze({ core: "#EDB138", rim: "#B86606" }),
});

/** Hull colours of Dynamite: as bright as the pearls, since it is a wall of the maze too. */
export const DYNAMITE_HULLS = Object.freeze({
  dynamite_std: "#FF8E70",
  dynamite_super: "#FFA24D",
});

/** Share of a pearl's own colour that glows, so its shaded side stays milky. */
export const PEARL_GLOW = 0.16;

/** Quality matrix preset calibrated for Apple Silicon WebGPU (high) and battery / WebGL2 fallback (balanced). */
export interface QualityPresetConfig {
  readonly quality: "high" | "balanced";
  readonly maxDpr: number;
  /** Share of the canvas resolution the scene is drawn at before FSR1 upscales it. */
  readonly sceneResolutionScale: number;
  readonly shadowMapSize: 1024 | 2048;
  readonly shadowsEnabled: boolean;
  readonly gtaoEnabled: boolean;
  readonly gtaoResolutionScale: number;
  readonly gtaoSamples: number;
  readonly bloomEnabled: boolean;
  readonly bloomStrength: number;
  readonly bloomRadius: number;
  readonly bloomThreshold: number;
  readonly causticLayers: 1 | 2;
  /** `physical` adds a clear coat with sharp reflections to pearl Bubbles. */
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
    sceneResolutionScale: 0.75,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    gtaoEnabled: true,
    gtaoResolutionScale: 0.5,
    gtaoSamples: 8,
    bloomEnabled: true,
    bloomStrength: 0.36,
    bloomRadius: 0.44,
    bloomThreshold: 0.82,
    causticLayers: 2,
    bubbleMaterialMode: "physical",
    maxDynamicLights: 8,
    particleScale: 1,
  }),
  balanced: Object.freeze({
    quality: "balanced",
    maxDpr: 1.5,
    sceneResolutionScale: 1,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    gtaoEnabled: false,
    gtaoResolutionScale: 0.5,
    gtaoSamples: 8,
    bloomEnabled: true,
    bloomStrength: 0.28,
    bloomRadius: 0.32,
    bloomThreshold: 0.86,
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

/**
 * How far below the canvas resolution to draw the scene. It never goes under one drawn
 * pixel per CSS pixel, so a 1x display is not upscaled at all.
 */
export function resolveSceneResolutionScale(
  preset: QualityPresetConfig,
  pixelRatio: number,
): number {
  const onePixelPerCssPixel = 1 / Math.max(1, pixelRatio);
  return Math.min(
    1,
    Math.max(preset.sceneResolutionScale, onePixelPerCssPixel),
  );
}

export const MODERN_THEME_PALETTES: Readonly<
  Record<LevelTheme, ModernThemePalette>
> = Object.freeze({
  act1_shallows: Object.freeze({
    theme: "act1_shallows",
    waterZenith: "#8FF2FF",
    waterHorizon: "#1487BE",
    waterDeep: "#0A4F8C",
    fogDensity: 0.04,
    floorPrimary: "#143747",
    floorAlt: "#1A4557",
    bedrock: "#174A60",
    seabed: "#6DB5A6",
    wallOuter: "#3A8C8C",
    wallOuterCap: "#5BB8AE",
    wallInner: "#2A6F78",
    wallInnerCap: "#4CA39C",
    colonnadeColor: "#7FA8A2",
    coralPrimary: "#E86E5A",
    coralAccent: "#FFAC6B",
    kelpColor: "#43B884",
    godRayColor: "#9CF0FF",
    canopyColor: "#B8F6FF",
    canopyKind: "snells_window",
    causticTint: "#7AEFFF",
    causticIntensity: 0.82,
    causticArenaGain: 0.18,
    causticOuterGain: 0.58,
    sunColor: "#FFF2D2",
    sunIntensity: 3.6,
    ambientSkyColor: "#57B9D9",
    ambientGroundColor: "#1C5C7C",
    ambientIntensity: 0.55,
    rimLightColor: "#38F2D6",
    rimLightIntensity: 1.15,
    brazierColor: "#FFAE52",
    environmentIntensity: 0.6,
    iblZenithColor: "#9CEEFF",
    iblHorizonColor: "#2C86A8",
    iblNadirColor: "#0D3448",
    iblWarmBounceColor: "#FFB566",
    iblCoolBounceColor: "#2EC4E6",
    toneMappingExposure: 1.1,
    currentColor: "#74F2FF",
    spawnerGlow: "#38F2D6",
  }),
  act2_coral: Object.freeze({
    theme: "act2_coral",
    waterZenith: "#FFB9A0",
    waterHorizon: "#A33A74",
    waterDeep: "#3B2480",
    fogDensity: 0.036,
    floorPrimary: "#443460",
    floorAlt: "#523F70",
    bedrock: "#6A3F6E",
    seabed: "#A86A92",
    wallOuter: "#95455C",
    wallOuterCap: "#D97577",
    wallInner: "#7E394F",
    wallInnerCap: "#C2656A",
    colonnadeColor: "#9A6A8C",
    coralPrimary: "#F0607E",
    coralAccent: "#FFB885",
    kelpColor: "#5C4C8A",
    godRayColor: "#FFD4CE",
    canopyColor: "#FFE2D4",
    canopyKind: "snells_window",
    causticTint: "#FFB0C4",
    causticIntensity: 0.78,
    causticArenaGain: 0.2,
    causticOuterGain: 0.54,
    sunColor: "#FFE2D4",
    sunIntensity: 2.95,
    ambientSkyColor: "#9E78D9",
    ambientGroundColor: "#5A2F5C",
    ambientIntensity: 0.66,
    rimLightColor: "#FF8B94",
    rimLightIntensity: 1.2,
    brazierColor: "#FF945C",
    environmentIntensity: 0.58,
    iblZenithColor: "#F5C6FF",
    iblHorizonColor: "#8A4C78",
    iblNadirColor: "#2A1838",
    iblWarmBounceColor: "#FF9E6D",
    iblCoolBounceColor: "#7C6AE6",
    toneMappingExposure: 1.1,
    currentColor: "#9EEBFF",
    spawnerGlow: "#FF9F80",
  }),
  act3_kelp: Object.freeze({
    theme: "act3_kelp",
    waterZenith: "#D2FF9A",
    waterHorizon: "#1C9678",
    waterDeep: "#0A5560",
    fogDensity: 0.038,
    floorPrimary: "#1D473E",
    floorAlt: "#26564A",
    bedrock: "#1F6151",
    seabed: "#8FA872",
    wallOuter: "#33795D",
    wallOuterCap: "#5EA86A",
    wallInner: "#2B684F",
    wallInnerCap: "#4D915A",
    colonnadeColor: "#5E9680",
    coralPrimary: "#4EC48E",
    coralAccent: "#A6FFB8",
    kelpColor: "#2D7A4D",
    godRayColor: "#B5FFD9",
    canopyColor: "#CCFFE6",
    canopyKind: "snells_window",
    causticTint: "#7CF5B4",
    causticIntensity: 0.76,
    causticArenaGain: 0.15,
    causticOuterGain: 0.52,
    sunColor: "#D8FFE6",
    sunIntensity: 2.85,
    ambientSkyColor: "#4AB88A",
    ambientGroundColor: "#1B5A4C",
    ambientIntensity: 0.68,
    rimLightColor: "#80FFAE",
    rimLightIntensity: 1.05,
    brazierColor: "#FFD06B",
    environmentIntensity: 0.56,
    iblZenithColor: "#B3FFE0",
    iblHorizonColor: "#2F8A74",
    iblNadirColor: "#0D3630",
    iblWarmBounceColor: "#FFD175",
    iblCoolBounceColor: "#3CD6A0",
    toneMappingExposure: 1.08,
    currentColor: "#74F2FF",
    spawnerGlow: "#7CF5B4",
  }),
  act4_abyss: Object.freeze({
    theme: "act4_abyss",
    waterZenith: "#9DB8FF",
    waterHorizon: "#3355C8",
    waterDeep: "#1A2378",
    fogDensity: 0.036,
    floorPrimary: "#2A3770",
    floorAlt: "#354482",
    bedrock: "#2E3F8C",
    seabed: "#5F74C4",
    wallOuter: "#4A4190",
    wallOuterCap: "#7A6FD1",
    wallInner: "#3F387E",
    wallInnerCap: "#665BB8",
    colonnadeColor: "#6E7AC0",
    coralPrimary: "#6B5CE6",
    coralAccent: "#A899FF",
    kelpColor: "#2B326B",
    godRayColor: "#8098FF",
    canopyColor: "#8F9CFF",
    canopyKind: "biolum_spores",
    causticTint: "#9B8CFF",
    causticIntensity: 0.72,
    causticArenaGain: 0.16,
    causticOuterGain: 0.45,
    sunColor: "#B6CAFF",
    sunIntensity: 2.8,
    ambientSkyColor: "#635DC7",
    ambientGroundColor: "#28357E",
    ambientIntensity: 0.66,
    rimLightColor: "#8A7CE0",
    rimLightIntensity: 1.25,
    brazierColor: "#FFAD66",
    environmentIntensity: 0.52,
    iblZenithColor: "#A6B8FF",
    iblHorizonColor: "#3A55B0",
    iblNadirColor: "#141C48",
    iblWarmBounceColor: "#FFB370",
    iblCoolBounceColor: "#5C68E6",
    toneMappingExposure: 1.12,
    currentColor: "#88E0FF",
    spawnerGlow: "#9B72FF",
  }),
  showcase_biolum: Object.freeze({
    theme: "showcase_biolum",
    waterZenith: "#74FFD8",
    waterHorizon: "#157C96",
    waterDeep: "#2C2390",
    fogDensity: 0.036,
    floorPrimary: "#13274A",
    floorAlt: "#192F56",
    bedrock: "#1F4A86",
    seabed: "#4A6CB8",
    wallOuter: "#3A4690",
    wallOuterCap: "#38F2D6",
    wallInner: "#323E80",
    wallInnerCap: "#38F2D6",
    colonnadeColor: "#4F7CB4",
    coralPrimary: "#2CE6C8",
    coralAccent: "#6EFFF0",
    kelpColor: "#1C5C6E",
    godRayColor: "#38F2D6",
    canopyColor: "#54FFE8",
    canopyKind: "biolum_spores",
    causticTint: "#38F2D6",
    causticIntensity: 0.92,
    causticArenaGain: 0.1,
    causticOuterGain: 0.62,
    sunColor: "#9EFFF0",
    sunIntensity: 2.95,
    ambientSkyColor: "#38F2D6",
    ambientGroundColor: "#1C3F7C",
    ambientIntensity: 0.62,
    rimLightColor: "#38F2D6",
    rimLightIntensity: 1.35,
    brazierColor: "#38F2D6",
    environmentIntensity: 0.62,
    iblZenithColor: "#88FFF0",
    iblHorizonColor: "#23709C",
    iblNadirColor: "#101F4C",
    iblWarmBounceColor: "#38F2D6",
    iblCoolBounceColor: "#587CFF",
    toneMappingExposure: 1.12,
    currentColor: "#38F2D6",
    spawnerGlow: "#38F2D6",
  }),
  showcase_volcanic: Object.freeze({
    theme: "showcase_volcanic",
    waterZenith: "#FFB066",
    waterHorizon: "#93393A",
    waterDeep: "#331A4A",
    fogDensity: 0.038,
    floorPrimary: "#43363F",
    floorAlt: "#504049",
    bedrock: "#5E3A48",
    seabed: "#7A5A5E",
    wallOuter: "#7A3834",
    wallOuterCap: "#FF7838",
    wallInner: "#69302C",
    wallInnerCap: "#FF6328",
    colonnadeColor: "#8C5E62",
    coralPrimary: "#D94C2B",
    coralAccent: "#FF9B42",
    kelpColor: "#4A2218",
    godRayColor: "#FF8442",
    canopyColor: "#FF7838",
    canopyKind: "hydrothermal_plumes",
    causticTint: "#FF8E42",
    causticIntensity: 0.88,
    causticArenaGain: 0.2,
    causticOuterGain: 0.6,
    sunColor: "#BFE4FF",
    sunIntensity: 3.35,
    ambientSkyColor: "#D96C3E",
    ambientGroundColor: "#553042",
    ambientIntensity: 0.62,
    rimLightColor: "#FF7838",
    rimLightIntensity: 1.4,
    brazierColor: "#FF7838",
    environmentIntensity: 0.64,
    iblZenithColor: "#A8D8FF",
    iblHorizonColor: "#7C4650",
    iblNadirColor: "#28161E",
    iblWarmBounceColor: "#FF7033",
    iblCoolBounceColor: "#4C8CFF",
    toneMappingExposure: 1.14,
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
