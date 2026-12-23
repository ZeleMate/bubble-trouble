import { Color, type BufferAttribute } from "three";
import { describe, expect, it } from "vitest";
import {
  getModernThemePalette,
  luminance,
} from "../../src/render/modern/palette3d.js";
import { createStudioDome } from "../../src/render/modern/picture/studioDome.js";
import { createWaterLens } from "../../src/render/modern/picture/waterLens.js";
import { MAX_REEF_PULSES } from "../../src/render/modern/reefPulse.js";

/** Values of all uniforms that `root` is made of. */
function uniformsOf(root: unknown): readonly (readonly number[])[] {
  const seen = new Set<unknown>();
  const found: (readonly number[])[] = [];
  const visit = (value: unknown): void => {
    if (typeof value !== "object" || value === null || seen.has(value)) {
      return;
    }
    seen.add(value);
    const node = value as Readonly<Record<string, unknown>>;
    if (node.type === "UniformNode") {
      const uniform = node.value as { toArray?(): readonly number[] };
      found.push(uniform.toArray?.() ?? []);
      return;
    }
    if (Array.isArray(value) || node.isNode === true) {
      Object.values(node).forEach(visit);
    }
  };
  visit(root);
  return found;
}

describe("createStudioDome", () => {
  const palette = getModernThemePalette("act1_shallows");
  const dome = createStudioDome(palette);
  const position = dome.geometry.getAttribute("position");
  const color = dome.geometry.getAttribute("color") as BufferAttribute;
  /** Mean brightness of the dome where `inside` holds for the height, from -1 to 1. */
  const brightnessWhere = (inside: (height: number) => boolean): number => {
    const samples = Array.from({ length: position.count }, (_, i) => i)
      .filter((i) => inside(position.getY(i) / 20))
      .map((i) => {
        const at = new Color().fromBufferAttribute(color, i);
        return luminance(at.r, at.g, at.b);
      });
    return samples.reduce((sum, x) => sum + x, 0) / samples.length;
  };

  it("lets daylight in overhead, over a dark reef along the horizon", () => {
    const overhead = brightnessWhere((height) => height > 0.92);
    const water = brightnessWhere((height) => height > 0.4 && height < 0.7);
    const reef = brightnessWhere((height) => height > 0 && height < 0.05);
    expect(overhead).toBeGreaterThan(water * 2);
    expect(water).toBeGreaterThan(reef);
  });

  it("throws light back up from the sand", () => {
    expect(brightnessWhere((height) => height < -0.7)).toBeGreaterThan(
      brightnessWhere((height) => height < -0.01 && height > -0.06),
    );
  });
});

describe("createWaterLens", () => {
  it("bends where the waves are, and lies still once they are gone", () => {
    const lens = createWaterLens();
    const still = Array.from({ length: MAX_REEF_PULSES }, () => [0, 0, 0, 0]);
    expect(uniformsOf(lens.at)).toHaveLength(MAX_REEF_PULSES);
    lens.bend([
      { u: 0.25, v: 0.5, radius: 0.1, shift: 0.02 },
      { u: 0.75, v: 0.5, radius: 0.2, shift: 0.01 },
    ]);
    for (const node of [lens.at, lens.gathered]) {
      const waves = uniformsOf(node);
      expect(waves).toContainEqual([0.25, 0.5, 0.1, 0.02]);
      expect(waves).toContainEqual([0.75, 0.5, 0.2, 0.01]);
    }
    lens.bend([]);
    expect(uniformsOf(lens.at)).toEqual(still);
  });
});
