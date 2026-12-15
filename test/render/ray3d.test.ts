import { describe, expect, it } from "vitest";

import { getPixel } from "../../src/render/retro/pixelSurface.js";
import {
  createStudioCanvas,
  downsampleStudioCanvas,
  drawBeveledBlock3D,
  drawBrilliantGem3D,
  drawCapsule3D,
  drawCylinder3D,
  drawEllipsoid3D,
  drawGlowOrb3D,
  drawSoftShadow,
  drawTorus3D,
  fbm3,
  hexToRgbFloat,
  marbleField,
  marbleGradient,
  mixRgb,
  shadeSurface3D,
} from "../../src/render/retro/ray3d.js";

describe("ray3d 3D offscreen studio primitives", () => {
  it("converts hex colors, mixes RGB tuples, and evaluates deterministic 3D noise/marbling", () => {
    const white = hexToRgbFloat("#FFFFFF");
    const black = hexToRgbFloat("#000000");
    expect(white).toEqual([1, 1, 1]);
    expect(mixRgb(black, white, -0.5)).toEqual([0, 0, 0]);
    expect(mixRgb(black, white, 1.5)).toEqual([1, 1, 1]);
    expect(mixRgb(black, white, 0.5)).toEqual([0.5, 0.5, 0.5]);

    const nA = fbm3(0.4, -0.3, 0.7, 3);
    const nB = fbm3(0.4, -0.3, 0.7, 3);
    expect(nA).toBe(nB);
    expect(nA).toBeGreaterThanOrEqual(0);
    expect(nA).toBeLessThanOrEqual(1);
    expect(fbm3(0, 0, 0, 0)).toBe(0.5);

    const m = marbleField(0.2, 0.5, 0.8, 2.2);
    expect(m).toBeGreaterThanOrEqual(0);
    expect(m).toBeLessThanOrEqual(1);
    const [gx, gy] = marbleGradient(0.2, 0.5, 0.8, 2.2);
    expect(Number.isFinite(gx)).toBe(true);
    expect(Number.isFinite(gy)).toBe(true);
  });

  it("evaluates 3-point studio, metallic chrome, bump, and emissive shading", () => {
    const mat = {
      base: [0.8, 0.85, 0.95] as const,
      deep: [0.2, 0.25, 0.45] as const,
      metallic: 0.75,
      bumpScale: 0.15,
      bumpFreq: 2.0,
      emissive: [0.05, 0.05, 0.1] as const,
    };
    const keyLit = shadeSurface3D(-0.5, -0.5, 0.7, -0.5, -0.5, 0.7, mat, {
      bumpDx: 0.02,
      bumpDy: -0.02,
    });
    const darkSide = shadeSurface3D(0.5, 0.6, 0.5, 0.5, 0.6, 0.5, {
      base: [0.8, 0.85, 0.95],
      deep: [0.2, 0.25, 0.45],
      metallic: 0,
    });

    expect(keyLit[0] + keyLit[1] + keyLit[2]).toBeGreaterThan(
      darkSide[0] + darkSide[1] + darkSide[2],
    );
    expect(keyLit[3]).toBe(1);

    // Zero normal vector still normalizes cleanly
    const degenerate = shadeSurface3D(0, 0, 0, 0, 0, 0, {
      base: [0.5, 0.5, 0.5],
      deep: [0.1, 0.1, 0.1],
    });
    expect(degenerate[3]).toBe(1);
  });

  it("renders soft shadows, opaque & translucent rotated ellipsoids, capsules, and cylinders with Z-buffering", () => {
    const studio = createStudioCanvas(48, 48);
    drawSoftShadow(studio, 24, 26, 20, 18, 0.4);

    // Back ellipsoid should be occluded by front capsule where front is closer
    drawEllipsoid3D(studio, {
      cx: 24,
      cy: 24,
      cz: -5,
      rx: 14,
      ry: 12,
      rz: 12,
      rotX: 0.2,
      rotY: 0.3,
      rotZ: 0.1,
      material: {
        base: [0.2, 0.5, 0.95],
        deep: [0.05, 0.15, 0.45],
      },
      surfaceModifier: (ctx) =>
        ctx.x > 0 ? { base: [0.3, 0.6, 1.0], opacity: 0.95 } : null,
    });

    drawCapsule3D(studio, {
      p0: [8, 24, 10],
      p1: [40, 24, 12],
      r0: 6,
      r1: 3,
      material: {
        base: [1.0, 0.3, 0.3],
        deep: [0.4, 0.05, 0.05],
      },
      surfaceModifier: (ctx) => (ctx.u > 0.5 ? { bumpDx: 0.05 } : null),
    });

    // Degenerate zero-length capsule
    drawCapsule3D(studio, {
      p0: [10, 10, 8],
      p1: [10, 10, 8],
      r0: 3,
      r1: 3,
      material: { base: [0.9, 0.9, 0.2], deep: [0.3, 0.3, 0.05] },
    });

    // Flat-capped cylinder with UV band modifier
    drawCylinder3D(studio, {
      p0: [12, 36, 4],
      p1: [36, 36, 8],
      radius: 5,
      material: { base: [1, 0.2, 0.6], deep: [0.4, 0.05, 0.2] },
      capMaterial: {
        base: [0.9, 0.9, 0.95],
        deep: [0.4, 0.4, 0.5],
        metallic: 0.8,
      },
      surfaceModifier: (ctx) =>
        ctx.u > 0.4 && ctx.u < 0.6 ? { base: [1, 1, 0.3] } : null,
    });

    // Translucent outer shell composited over opaque interior
    drawEllipsoid3D(studio, {
      cx: 24,
      cy: 24,
      cz: 0,
      rx: 18,
      ry: 18,
      rz: 18,
      translucent: true,
      material: {
        base: [0.9, 0.95, 1.0],
        deep: [0.5, 0.6, 0.9],
        opacity: 0.4,
      },
    });

    const out = downsampleStudioCanvas(studio, 12, 12, 0);
    expect(out.width).toBe(12);
    expect(out.height).toBe(12);
    expect(getPixel(out, 6, 6)[3]).toBeGreaterThan(200);
    expect(getPixel(out, 0, 0)[3]).toBe(0);
  });

  it("renders faceted brilliant gems, tori, beveled blocks, glow orbs, and Bayer-dithered downsamples", () => {
    const studio = createStudioCanvas(40, 40);
    drawBeveledBlock3D(studio, {
      x: 2,
      y: 2,
      width: 36,
      height: 36,
      bevel: 6,
      material: { base: [0.3, 0.5, 0.6], deep: [0.1, 0.2, 0.3] },
    });
    drawBrilliantGem3D(studio, {
      cx: 20,
      cy: 20,
      cz: 16,
      rx: 14,
      ry: 11,
      rz: 10,
      rotX: 0,
      facetFlashSeed: 12,
      material: { base: [0.2, 0.95, 0.65], deep: [0.05, 0.45, 0.3] },
    });
    drawTorus3D(studio, {
      cx: 20,
      cy: 20,
      cz: 22,
      majorRadius: 12,
      minorRadius: 2.5,
      rotX: 0.4,
      translucent: true,
      material: {
        base: [0.6, 0.95, 1.0],
        deep: [0.1, 0.4, 0.6],
        opacity: 0.65,
      },
    });
    drawGlowOrb3D(
      studio,
      20,
      20,
      8,
      [1, 1, 1],
      [1, 0.9, 0.3],
      [1, 0.3, 0.1],
      0.8,
    );

    const dithered = downsampleStudioCanvas(studio, 20, 20, 6 / 255);
    expect(dithered.width).toBe(20);
    expect(getPixel(dithered, 10, 10)[3]).toBe(255);
  });
});
