import { describe, expect, it } from "vitest";

import {
  RETRO_FOREGROUND_PALETTE,
  THEME_PALETTES,
  getBounceTierColor,
  getThemePalette,
  hexToRgba,
} from "../../src/render/retro/palette.js";
import type { LevelTheme } from "../../src/sim/index.js";

describe("retro palette planner", () => {
  it("provides curated palettes for all 6 reconciled themes", () => {
    const themes: readonly LevelTheme[] = [
      "act1_shallows",
      "act2_coral",
      "act3_kelp",
      "act4_abyss",
      "showcase_biolum",
      "showcase_volcanic",
    ];

    for (const theme of themes) {
      const palette = getThemePalette(theme);
      expect(palette).toEqual(THEME_PALETTES[theme]);
      expect(palette.floorPrimary).toMatch(/^#[0-9A-F]{6}$/);
      expect(palette.floorAlt).toMatch(/^#[0-9A-F]{6}$/);
      expect(palette.seabed.crevice).toMatch(/^#[0-9A-F]{6}$/);
      expect(palette.seabed.base).toMatch(/^#[0-9A-F]{6}$/);
      expect(palette.seabed.mid).toMatch(/^#[0-9A-F]{6}$/);
      expect(palette.seabed.highlight).toMatch(/^#[0-9A-F]{6}$/);
      expect(palette.seabed.accentPrimary).toMatch(/^#[0-9A-F]{6}$/);
      expect(palette.seabed.accentSecondary).toMatch(/^#[0-9A-F]{6}$/);
    }

    const abyss = getThemePalette("act4_abyss");
    const biolum = getThemePalette("showcase_biolum");
    expect(biolum.floorPrimary).toBe(abyss.floorPrimary);
    expect(biolum.floorAlt).toBe(abyss.floorAlt);
    expect(biolum.wallBase).toBe(abyss.wallBase);
    expect(biolum.floorGlint).toBe("#38F2D6");
    expect(biolum.wallHighlight).toBe("#38F2D6");
  });

  it("maps Bounce Tier remaining counts to colorblind-safe foreground colors", () => {
    expect(getBounceTierColor(3)).toBe(RETRO_FOREGROUND_PALETTE.bubbleBounce3);
    expect(getBounceTierColor(5)).toBe(RETRO_FOREGROUND_PALETTE.bubbleBounce3);
    expect(getBounceTierColor(2)).toBe(RETRO_FOREGROUND_PALETTE.bubbleBounce2);
    expect(getBounceTierColor(1)).toBe(RETRO_FOREGROUND_PALETTE.bubbleBounce1);
    expect(getBounceTierColor(0)).toBe(RETRO_FOREGROUND_PALETTE.bubbleClear);
    expect(getBounceTierColor(-1)).toBe(RETRO_FOREGROUND_PALETTE.bubbleClear);
  });

  it("parses #RRGGBB hex strings into clamped RGBA byte tuples and rejects invalid input", () => {
    expect(hexToRgba("#144B5E")).toEqual([20, 75, 94, 255]);
    expect(hexToRgba("FFD23F", 128)).toEqual([255, 210, 63, 128]);
    expect(hexToRgba("#000000", -10)).toEqual([0, 0, 0, 0]);
    expect(hexToRgba("#FFFFFF", 999)).toEqual([255, 255, 255, 255]);

    expect(() => hexToRgba("#12345")).toThrow(RangeError);
    expect(() => hexToRgba("#GGGGGG")).toThrow(RangeError);
  });
});
