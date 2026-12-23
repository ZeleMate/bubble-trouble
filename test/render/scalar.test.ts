import { describe, expect, it } from "vitest";

import { clamp01, clampByte, smoothstep } from "../../src/render/scalar.js";

describe("scalar helpers", () => {
  it("clamps to the unit range and treats NaN as nothing", () => {
    expect([-1, 0, 0.25, 1, 7, Number.NaN].map(clamp01)).toEqual([
      0, 0, 0.25, 1, 1, 0,
    ]);
  });

  it("rounds to a colour channel", () => {
    expect([-3, 0.4, 127.5, 300, Number.NaN].map(clampByte)).toEqual([
      0, 0, 128, 255, 0,
    ]);
  });

  it("eases between two edges in either direction", () => {
    expect(smoothstep(2, 4, 1)).toBe(0);
    expect(smoothstep(2, 4, 3)).toBe(0.5);
    expect(smoothstep(2, 4, 5)).toBe(1);
    expect(smoothstep(4, 2, 2)).toBe(1);
    expect(smoothstep(4, 2, 5)).toBe(0);
  });
});
