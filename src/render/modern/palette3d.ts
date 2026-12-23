import { Color } from "three";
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
  readonly grassColor: string;
  /** Bare rock, before crusts and turf. */
  readonly reefRock: string;
  readonly clamColor: string;
  /** Colours of corals and sponges, repeated to make them more common. */
  readonly reefTints: readonly string[];
  /** How strongly tips and rims of living things shine by themselves. */
  readonly reefGlow: number;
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
  /** The light of a blast or a burning fuse on what is around it. */
  blastLight: "#FF9838",
});

/**
 * Core and rim colours of a pearl Bubble, by remaining bounces, and how strongly the veils
 * inside it show. Bounce Bubbles keep to their own colour, which tells them apart.
 */
export const BUBBLE_PEARLS = Object.freeze({
  0: Object.freeze({ core: "#DCDCF0", rim: "#6A74D2", veil: 0.85 }),
  1: Object.freeze({ core: "#74BEFA", rim: "#0F55BE", veil: 0.4 }),
  2: Object.freeze({ core: "#C09BF8", rim: "#5A16BE", veil: 0.4 }),
  3: Object.freeze({ core: "#EDB138", rim: "#B86606", veil: 0.3 }),
});

/** Tints of the veils inside a pearl, as linear factors. `pearlVeils` fits them to a pearl. */
const PEARL_VEILS = Object.freeze({
  aqua: Object.freeze([0.62, 0.95, 1.12] as const),
  rose: Object.freeze([1.14, 0.74, 0.98] as const),
  lavender: Object.freeze([0.84, 0.78, 1.2] as const),
  peach: Object.freeze([1.18, 0.96, 0.7] as const),
});

/** Shares of red, green and blue in how bright a linear colour looks. */
export const LUMINANCE_WEIGHTS = [0.2126, 0.7152, 0.0722] as const;

/** Relative luminance of a linear colour. */
export function luminance(red: number, green: number, blue: number): number {
  const [r, g, b] = LUMINANCE_WEIGHTS;
  return r * red + g * green + b * blue;
}

/** Red, green and blue of the sunlight in a biome. */
function sunlightOf({
  sunColor,
  sunIntensity,
}: Pick<ModernThemePalette, "sunColor" | "sunIntensity">): [
  number,
  number,
  number,
] {
  const { r, g, b } = new Color(sunColor);
  return [r * sunIntensity, g * sunIntensity, b * sunIntensity];
}

/**
 * How much of its own colour a character has to give off, for red, green and blue: a little in
 * the shallows, where everyone shows their true colours, and more of what other biomes lack.
 * Some have hardly any red in their light, and Pip the orange fish would turn green there.
 */
export function characterFill(
  palette: Pick<ModernThemePalette, "sunColor" | "sunIntensity">,
): readonly [number, number, number] {
  const [r, g, b] = sunlightOf(palette);
  const [fullR, fullG, fullB] = sunlightOf(MODERN_THEME_PALETTES.act1_shallows);
  const fill = (light: number, full: number): number =>
    0.1 + 0.42 * Math.max(0, 1 - light / full);
  return [fill(r, fullR), fill(g, fullG), fill(b, fullB)];
}

/**
 * The tints of the veils inside a pearl, scaled so that each one leaves the pearl exactly as
 * bright as it was: a Bubble is a wall of the maze and has to stand out from the floor.
 */
export function pearlVeils(
  core: string,
): Readonly<Record<keyof typeof PEARL_VEILS, Color>> {
  const { r, g, b } = new Color(core);
  const fit = ([red, green, blue]: readonly [number, number, number]): Color =>
    new Color(red, green, blue).multiplyScalar(
      luminance(r, g, b) / luminance(r * red, g * green, b * blue),
    );
  return {
    aqua: fit(PEARL_VEILS.aqua),
    rose: fit(PEARL_VEILS.rose),
    lavender: fit(PEARL_VEILS.lavender),
    peach: fit(PEARL_VEILS.peach),
  };
}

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
  /** Blur in front of and behind the action, in a shot only. During play it hides threats. */
  readonly shotDepthOfField: boolean;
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
    shotDepthOfField: true,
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
    shotDepthOfField: false,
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
    floorPrimary: "#285468",
    floorAlt: "#2F6078",
    bedrock: "#17394A",
    seabed: "#D6B296",
    wallOuter: "#4F9AA2",
    wallOuterCap: "#5BB8AE",
    wallInner: "#2A6F78",
    wallInnerCap: "#4CA39C",
    colonnadeColor: "#C6A79C",
    coralPrimary: "#E86E5A",
    coralAccent: "#FFAC6B",
    kelpColor: "#43B884",
    grassColor: "#6FB86A",
    reefRock: "#A59A8C",
    clamColor: "#D8CDBE",
    reefTints: Object.freeze([
      "#FF6F61",
      "#FF9A4D",
      "#F0508C",
      "#FFC94A",
      "#B77BEA",
      "#FF8FA3",
      "#F2795B",
      "#7ED6C4",
    ]),
    reefGlow: 0.1,
    godRayColor: "#9CF0FF",
    canopyColor: "#B8F6FF",
    canopyKind: "snells_window",
    causticTint: "#F0FAFF",
    causticIntensity: 0.82,
    causticArenaGain: 0.18,
    causticOuterGain: 0.58,
    sunColor: "#FFEFDC",
    sunIntensity: 4.6,
    ambientSkyColor: "#4FB4E0",
    ambientGroundColor: "#1C4C74",
    ambientIntensity: 0.5,
    rimLightColor: "#38F2D6",
    rimLightIntensity: 1.15,
    brazierColor: "#FFAE52",
    environmentIntensity: 0.42,
    iblZenithColor: "#9CEEFF",
    iblHorizonColor: "#2C86A8",
    iblNadirColor: "#0D3448",
    iblWarmBounceColor: "#FFB566",
    iblCoolBounceColor: "#2EC4E6",
    toneMappingExposure: 1.08,
    currentColor: "#74F2FF",
    spawnerGlow: "#38F2D6",
  }),
  act2_coral: Object.freeze({
    theme: "act2_coral",
    waterZenith: "#FFB9A0",
    waterHorizon: "#8E3A86",
    waterDeep: "#2E2078",
    fogDensity: 0.036,
    floorPrimary: "#574879",
    floorAlt: "#625088",
    bedrock: "#33254A",
    seabed: "#C89C84",
    wallOuter: "#7C5288",
    wallOuterCap: "#D97577",
    wallInner: "#7E394F",
    wallInnerCap: "#C2656A",
    colonnadeColor: "#A8929E",
    coralPrimary: "#F0607E",
    coralAccent: "#FFB885",
    kelpColor: "#5C4C8A",
    grassColor: "#8C6FB8",
    reefRock: "#7D6A84",
    clamColor: "#E2C3C6",
    reefTints: Object.freeze([
      "#FF4F6D",
      "#FF7A59",
      "#FFB36B",
      "#E8459C",
      "#C56BFF",
      "#FF8FB8",
      "#FFD27A",
    ]),
    reefGlow: 0.16,
    godRayColor: "#FFD4CE",
    canopyColor: "#FFE2D4",
    canopyKind: "snells_window",
    causticTint: "#FFECDC",
    causticIntensity: 0.78,
    causticArenaGain: 0.2,
    causticOuterGain: 0.54,
    sunColor: "#FFE6C8",
    sunIntensity: 4.3,
    ambientSkyColor: "#8A6CE0",
    ambientGroundColor: "#4A2A5C",
    ambientIntensity: 0.55,
    rimLightColor: "#FF8B94",
    rimLightIntensity: 1.2,
    brazierColor: "#FF945C",
    environmentIntensity: 0.4,
    iblZenithColor: "#F5C6FF",
    iblHorizonColor: "#8A4C78",
    iblNadirColor: "#2A1838",
    iblWarmBounceColor: "#FF9E6D",
    iblCoolBounceColor: "#7C6AE6",
    toneMappingExposure: 1.05,
    currentColor: "#9EEBFF",
    spawnerGlow: "#FF9F80",
  }),
  act3_kelp: Object.freeze({
    theme: "act3_kelp",
    waterZenith: "#C8F59A",
    waterHorizon: "#157F78",
    waterDeep: "#0A4458",
    fogDensity: 0.038,
    floorPrimary: "#1E4C54",
    floorAlt: "#245862",
    bedrock: "#163A32",
    seabed: "#B8A088",
    wallOuter: "#4F8A84",
    wallOuterCap: "#5EA86A",
    wallInner: "#2B684F",
    wallInnerCap: "#4D915A",
    colonnadeColor: "#A29490",
    coralPrimary: "#4EC48E",
    coralAccent: "#A6FFB8",
    kelpColor: "#2D7A4D",
    grassColor: "#8FB04A",
    reefRock: "#746F62",
    clamColor: "#CFD2B0",
    reefTints: Object.freeze([
      "#E8A33D",
      "#D9683E",
      "#B9D65A",
      "#E6C65C",
      "#A46BC4",
      "#F08A6A",
    ]),
    reefGlow: 0.12,
    godRayColor: "#B5FFD9",
    canopyColor: "#CCFFE6",
    canopyKind: "snells_window",
    causticTint: "#FCFFEA",
    causticIntensity: 0.76,
    causticArenaGain: 0.15,
    causticOuterGain: 0.52,
    sunColor: "#FFE9C4",
    sunIntensity: 4.4,
    ambientSkyColor: "#3FA8A0",
    ambientGroundColor: "#17485A",
    ambientIntensity: 0.55,
    rimLightColor: "#80FFAE",
    rimLightIntensity: 1.05,
    brazierColor: "#FFD06B",
    environmentIntensity: 0.4,
    iblZenithColor: "#B3FFE0",
    iblHorizonColor: "#2F8A74",
    iblNadirColor: "#0D3630",
    iblWarmBounceColor: "#FFD175",
    iblCoolBounceColor: "#3CD6A0",
    toneMappingExposure: 1.05,
    currentColor: "#74F2FF",
    spawnerGlow: "#7CF5B4",
  }),
  act4_abyss: Object.freeze({
    theme: "act4_abyss",
    waterZenith: "#9DB8FF",
    waterHorizon: "#3355C8",
    waterDeep: "#1A2378",
    fogDensity: 0.036,
    floorPrimary: "#2E3C78",
    floorAlt: "#364686",
    bedrock: "#1C2658",
    seabed: "#5C64A0",
    wallOuter: "#5E559E",
    wallOuterCap: "#7A6FD1",
    wallInner: "#3F387E",
    wallInnerCap: "#665BB8",
    colonnadeColor: "#8C86B4",
    coralPrimary: "#6B5CE6",
    coralAccent: "#A899FF",
    kelpColor: "#2B326B",
    grassColor: "#4C6BC9",
    reefRock: "#565A8C",
    clamColor: "#A9AEE6",
    reefTints: Object.freeze([
      "#7C6BFF",
      "#4FC3FF",
      "#B86BFF",
      "#5CE0E6",
      "#FF7AC8",
      "#8E9BFF",
    ]),
    reefGlow: 0.8,
    godRayColor: "#8098FF",
    canopyColor: "#8F9CFF",
    canopyKind: "biolum_spores",
    causticTint: "#D4D0FF",
    causticIntensity: 0.72,
    causticArenaGain: 0.16,
    causticOuterGain: 0.45,
    sunColor: "#C8D4FF",
    sunIntensity: 3.0,
    ambientSkyColor: "#635DC7",
    ambientGroundColor: "#28357E",
    ambientIntensity: 0.42,
    rimLightColor: "#8A7CE0",
    rimLightIntensity: 1.25,
    brazierColor: "#FFAD66",
    environmentIntensity: 0.42,
    iblZenithColor: "#A6B8FF",
    iblHorizonColor: "#3A55B0",
    iblNadirColor: "#141C48",
    iblWarmBounceColor: "#FFB370",
    iblCoolBounceColor: "#5C68E6",
    toneMappingExposure: 1.08,
    currentColor: "#88E0FF",
    spawnerGlow: "#9B72FF",
  }),
  showcase_biolum: Object.freeze({
    theme: "showcase_biolum",
    waterZenith: "#74FFD8",
    waterHorizon: "#157C96",
    waterDeep: "#2C2390",
    fogDensity: 0.036,
    floorPrimary: "#1B3D6E",
    floorAlt: "#21477A",
    bedrock: "#102548",
    seabed: "#5E78B8",
    wallOuter: "#4A5CA8",
    wallOuterCap: "#38F2D6",
    wallInner: "#323E80",
    wallInnerCap: "#38F2D6",
    colonnadeColor: "#6E8EC4",
    coralPrimary: "#2CE6C8",
    coralAccent: "#6EFFF0",
    kelpColor: "#1C5C6E",
    grassColor: "#1FB8A8",
    reefRock: "#4C6796",
    clamColor: "#9CC8EE",
    reefTints: Object.freeze([
      "#38F2D6",
      "#5CA8FF",
      "#B66CFF",
      "#6EFFF0",
      "#FF6FD8",
      "#7CFFB2",
    ]),
    reefGlow: 0.9,
    godRayColor: "#38F2D6",
    canopyColor: "#54FFE8",
    canopyKind: "biolum_spores",
    causticTint: "#8CF6E6",
    causticIntensity: 0.92,
    causticArenaGain: 0.1,
    causticOuterGain: 0.62,
    sunColor: "#9EFFF0",
    sunIntensity: 2.4,
    ambientSkyColor: "#38F2D6",
    ambientGroundColor: "#1C3F7C",
    ambientIntensity: 0.45,
    rimLightColor: "#38F2D6",
    rimLightIntensity: 1.35,
    brazierColor: "#38F2D6",
    environmentIntensity: 0.42,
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
    floorPrimary: "#574A52",
    floorAlt: "#62535C",
    bedrock: "#2E2028",
    seabed: "#4E4248",
    wallOuter: "#7A4C48",
    wallOuterCap: "#FF7838",
    wallInner: "#69302C",
    wallInnerCap: "#FF6328",
    colonnadeColor: "#8A7478",
    coralPrimary: "#D94C2B",
    coralAccent: "#FF9B42",
    kelpColor: "#4A2218",
    grassColor: "#7A4A38",
    reefRock: "#4E4248",
    clamColor: "#B89A92",
    reefTints: Object.freeze([
      "#FF6A3C",
      "#FFB04A",
      "#E84A3A",
      "#FF8A5C",
      "#D9C2B0",
    ]),
    reefGlow: 0.4,
    godRayColor: "#FF8442",
    canopyColor: "#FF7838",
    canopyKind: "hydrothermal_plumes",
    causticTint: "#FFC79C",
    causticIntensity: 0.88,
    causticArenaGain: 0.2,
    causticOuterGain: 0.6,
    sunColor: "#BFE4FF",
    sunIntensity: 4.0,
    ambientSkyColor: "#D96C3E",
    ambientGroundColor: "#553042",
    ambientIntensity: 0.5,
    rimLightColor: "#FF7838",
    rimLightIntensity: 1.4,
    brazierColor: "#FF7838",
    environmentIntensity: 0.45,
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
