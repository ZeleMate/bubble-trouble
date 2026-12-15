import type { LevelTheme } from "../../sim/index.js";

/** RGBA color tuple with 0..255 byte channels. */
export type RgbaColor = readonly [number, number, number, number];

/** Curated 256-color-era palette for a single Arena LevelTheme. */
export interface ThemePalette {
  readonly theme: LevelTheme;
  readonly floorPrimary: string;
  readonly floorAlt: string;
  readonly wallBase: string;
  readonly wallHighlight: string;
  readonly wallShadow: string;
  readonly floorGlint: string | null;
}

/** Invariant colorblind-safe foreground palette shared across all Arena themes. */
export const RETRO_FOREGROUND_PALETTE = Object.freeze({
  outline: "#0B1020",
  shadow: "#060914",
  pipPrimary: "#FFD23F",
  pipTrim: "#C47B2B",
  pipEye: "#FFFFFF",
  bubbleClear: "#E8F7FF",
  bubbleClearHighlight: "#FFFFFF",
  bubbleClearMarble: "#E2E4FF",
  bubbleClearShade: "#8A90D4",
  bubbleClearRim: "#464C96",
  bubbleBounce1: "#2C7EFF",
  bubbleBounce1Deep: "#123C9E",
  bubbleBounce2: "#F238A8",
  bubbleBounce2Deep: "#8C105E",
  bubbleBounce3: "#FFBE2E",
  bubbleBounce3Deep: "#A86408",
  dynamiteBody: "#FF3B30",
  dynamiteDark: "#9E1B16",
  dynamiteSuper: "#FF2E9A",
  dynamiteSpark: "#FFF066",
  jewelPrimary: "#32F0A8",
  jewelDeep: "#0D7E58",
  jewelHighlight: "#FFFFFF",
  urchinPrimary: "#FF6B8B",
  urchinDeep: "#A62848",
  crabPrimary: "#FF884D",
  crabDeep: "#A84119",
  squidPrimary: "#9B72FF",
  squidDeep: "#522EA8",
  jellyPrimary: "#4DF3FF",
  jellyDeep: "#138DA6",
  inkTrapPrimary: "#D66BFF",
  inkTrapCore: "#2B1B4D",
  incubatingShell: "#9FE3FF",
  trappedShell: "#B8F2FF",
  pearlGold: "#FFE066",
  freezeCyan: "#74F2FF",
  invisViolet: "#D6A8FF",
  blastCore: "#FFF7A8",
  blastMid: "#FF8A2B",
  blastOuter: "#FF3B30",
  telegraphWarn: "#FFF066",
  telegraphDanger: "#FF3B30",
  pipDotFill: "#FFFFFF",
  currentArrow: "#8FF7FF",
  krakenBody: "#6E2B53",
  krakenArmor: "#A64B3A",
  krakenGlow: "#FF7838",
});

const ACT4_ABYSS_BASE: ThemePalette = Object.freeze({
  theme: "act4_abyss",
  floorPrimary: "#101730",
  floorAlt: "#172142",
  wallBase: "#3D3466",
  wallHighlight: "#8A7CE0",
  wallShadow: "#090D1D",
  floorGlint: null,
});

export const THEME_PALETTES: Readonly<Record<LevelTheme, ThemePalette>> =
  Object.freeze({
    act1_shallows: Object.freeze({
      theme: "act1_shallows",
      floorPrimary: "#144B5E",
      floorAlt: "#195C72",
      wallBase: "#2E8B8B",
      wallHighlight: "#76D7C4",
      wallShadow: "#0D303D",
      floorGlint: null,
    }),
    act2_coral: Object.freeze({
      theme: "act2_coral",
      floorPrimary: "#28294A",
      floorAlt: "#32345C",
      wallBase: "#9E4758",
      wallHighlight: "#E88B84",
      wallShadow: "#1A1B33",
      floorGlint: null,
    }),
    act3_kelp: Object.freeze({
      theme: "act3_kelp",
      floorPrimary: "#0E3330",
      floorAlt: "#14423C",
      wallBase: "#2B6B4F",
      wallHighlight: "#6FBF73",
      wallShadow: "#08211E",
      floorGlint: null,
    }),
    act4_abyss: ACT4_ABYSS_BASE,
    showcase_biolum: Object.freeze({
      theme: "showcase_biolum",
      floorPrimary: ACT4_ABYSS_BASE.floorPrimary,
      floorAlt: ACT4_ABYSS_BASE.floorAlt,
      wallBase: ACT4_ABYSS_BASE.wallBase,
      wallHighlight: "#38F2D6",
      wallShadow: ACT4_ABYSS_BASE.wallShadow,
      floorGlint: "#38F2D6",
    }),
    showcase_volcanic: Object.freeze({
      theme: "showcase_volcanic",
      floorPrimary: "#1C161B",
      floorAlt: "#261D22",
      wallBase: "#592622",
      wallHighlight: "#FF7838",
      wallShadow: "#110B0E",
      floorGlint: "#FF7838",
    }),
  });

/** Return the curated retro palette for a reconciled LevelTheme. */
export function getThemePalette(theme: LevelTheme): ThemePalette {
  return THEME_PALETTES[theme];
}

/** Return the colorblind-safe Bounce Tier hex color for remaining bounces. */
export function getBounceTierColor(remainingBounces: number): string {
  if (remainingBounces >= 3) {
    return RETRO_FOREGROUND_PALETTE.bubbleBounce3;
  }
  if (remainingBounces === 2) {
    return RETRO_FOREGROUND_PALETTE.bubbleBounce2;
  }
  if (remainingBounces === 1) {
    return RETRO_FOREGROUND_PALETTE.bubbleBounce1;
  }
  return RETRO_FOREGROUND_PALETTE.bubbleClear;
}

/** Parse a #RRGGBB hex string into a clamped RGBA byte tuple. */
export function hexToRgba(hex: string, alpha = 255): RgbaColor {
  const normalized = hex.startsWith("#") ? hex.slice(1) : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    throw new RangeError(`Invalid hex color: "${hex}"`);
  }
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  const a = Math.max(0, Math.min(255, Math.round(alpha)));
  return [r, g, b, a];
}
