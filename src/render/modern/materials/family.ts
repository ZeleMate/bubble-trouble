import type { ModernThemePalette, QualityPresetConfig } from "../palette3d.js";

/** The biome and the quality that the materials are made for. */
export interface MaterialLook {
  readonly palette: ModernThemePalette;
  readonly preset: QualityPresetConfig;
}

/** Materials of one subject, with the nodes and uniforms that only they need. */
export interface MaterialFamily<Parts extends object> {
  /** What the views use: the materials, and the ways to change what they show. */
  readonly parts: Parts;
  /** Take on another biome or quality without building a new shader. */
  retune?(look: MaterialLook): void;
  dispose(): void;
}

export function disposeAll(items: Iterable<{ dispose(): void }>): void {
  for (const item of items) {
    item.dispose();
  }
}
