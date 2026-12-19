import type { QualityPresetConfig } from "../../src/render/modern/palette3d.js";

export interface BenchVariant {
  readonly quality: "high" | "balanced";
  /** Settings to change from the shipped preset. */
  readonly preset: Partial<QualityPresetConfig>;
}

/** High as shipped, High with one effect switched off at a time, and Balanced. */
export const VARIANTS = {
  high: { quality: "high", preset: {} },
  "no-ao": { quality: "high", preset: { gtaoEnabled: false } },
  "no-bloom": { quality: "high", preset: { bloomEnabled: false } },
  "no-shadows": { quality: "high", preset: { shadowsEnabled: false } },
  "no-upscaling": { quality: "high", preset: { sceneResolutionScale: 1 } },
  "density-1x": { quality: "high", preset: { maxDpr: 1 } },
  balanced: { quality: "balanced", preset: {} },
} as const satisfies Record<string, BenchVariant>;

export type VariantId = keyof typeof VARIANTS;
