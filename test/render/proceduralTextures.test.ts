import {
  CanvasTexture,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "three";
import { describe, expect, it, vi } from "vitest";
import {
  buildSobelNormalPixels,
  clampAnisotropy,
  createProceduralPbrTextureSet,
} from "../../src/render/modern/proceduralTextures.js";

describe("Procedural PBR Texture Bakery", () => {
  it("clamps maxAnisotropy safely into [1, 16]", () => {
    expect(clampAnisotropy(Number.NaN)).toBe(1);
    expect(clampAnisotropy(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampAnisotropy(0)).toBe(1);
    expect(clampAnisotropy(-4)).toBe(1);
    expect(clampAnisotropy(1)).toBe(1);
    expect(clampAnisotropy(4.4)).toBe(4);
    expect(clampAnisotropy(8)).toBe(8);
    expect(clampAnisotropy(32)).toBe(16);
  });

  it("derives toroidal unit-length Sobel normal maps from scalar heightfields", () => {
    const flat = new Float32Array(16).fill(0.5);
    const flatNormals = buildSobelNormalPixels(flat, 4, 2);
    expect(flatNormals).toHaveLength(16 * 4);
    for (let i = 0; i < flatNormals.length; i += 4) {
      expect(flatNormals[i]).toBe(128);
      expect(flatNormals[i + 1]).toBe(128);
      expect(flatNormals[i + 2]).toBe(255);
      expect(flatNormals[i + 3]).toBe(255);
    }

    // Sloped ramp along +X produces negative nx tilt (< 128) at interior samples
    const ramp = new Float32Array(16);
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        ramp[y * 4 + x] = x / 4;
      }
    }
    const rampNormals = buildSobelNormalPixels(ramp, 4, 1.5);
    expect(rampNormals[(1 * 4 + 1) * 4]).toBeLessThan(128);
    expect(rampNormals[(1 * 4 + 1) * 4 + 1]).toBe(128);
    expect(rampNormals[(1 * 4 + 1) * 4 + 3]).toBe(255);
  });

  it("bakes DataTexture PBR bundles with proper colorSpace, anisotropy, contrast, and disposal", () => {
    const set = createProceduralPbrTextureSet(8);
    expect(set.anisotropy).toBe(8);
    // Only the 4 environment PBR bundles (13 textures) bake eagerly on mount.
    expect(set.textures).toHaveLength(13);

    const imageDims = (tex: Texture): { width: number; height: number } =>
      tex.image as { width: number; height: number };

    // Dimensions
    expect(imageDims(set.flagstone.map)).toMatchObject({
      width: 512,
      height: 512,
    });
    expect(imageDims(set.volcanicBasalt.map)).toMatchObject({
      width: 512,
      height: 512,
    });
    expect(imageDims(set.sand.map)).toMatchObject({ width: 256, height: 256 });
    expect(imageDims(set.coralStone.map)).toMatchObject({
      width: 256,
      height: 256,
    });
    expect(imageDims(set.bronze.normalMap)).toMatchObject({
      width: 256,
      height: 256,
    });
    expect(imageDims(set.chromatophore.map)).toMatchObject({
      width: 256,
      height: 256,
    });
    expect(imageDims(set.contactShadow)).toMatchObject({
      width: 256,
      height: 256,
    });
    expect(imageDims(set.bubbleCausticPuddle)).toMatchObject({
      width: 256,
      height: 256,
    });
    // Accessing the 4 lazy prop/cast bundles brings the tracked pool to all 19 textures (idempotently).
    expect(set.bronze.roughnessMap).toBe(set.bronze.roughnessMap);
    expect(set.chromatophore.map).toBe(set.chromatophore.map);
    expect(set.contactShadow).toBe(set.contactShadow);
    expect(set.bubbleCausticPuddle).toBe(set.bubbleCausticPuddle);
    expect(set.textures).toHaveLength(19);

    // ColorSpaces, filters, and wrapping
    expect(set.flagstone.map).toBeInstanceOf(DataTexture);
    expect(set.flagstone.map.colorSpace).toBe(SRGBColorSpace);
    expect(set.flagstone.normalMap.colorSpace).toBe(NoColorSpace);
    expect(set.flagstone.roughnessMap.colorSpace).toBe(NoColorSpace);
    expect(set.volcanicBasalt.emissiveMap.colorSpace).toBe(SRGBColorSpace);
    expect(set.chromatophore.emissiveMap.colorSpace).toBe(SRGBColorSpace);

    expect(set.flagstone.map.wrapS).toBe(RepeatWrapping);
    expect(set.flagstone.map.wrapT).toBe(RepeatWrapping);
    expect(set.contactShadow.wrapS).toBe(ClampToEdgeWrapping);
    expect(set.bubbleCausticPuddle.wrapT).toBe(ClampToEdgeWrapping);

    for (const tex of set.textures) {
      expect(tex.flipY).toBe(false);
      expect(tex.generateMipmaps).toBe(true);
      expect(tex.minFilter).toBe(LinearMipmapLinearFilter);
      expect(tex.magFilter).toBe(LinearFilter);
      expect(tex.anisotropy).toBe(8);
    }

    // Wet carved flagstones must be materially smoother than matte porous coral stone
    const meanRoughness = (tex: typeof set.flagstone.roughnessMap): number => {
      const data = (tex.image as { readonly data: Uint8Array }).data;
      let sum = 0;
      const step = 16;
      let count = 0;
      for (let i = 0; i < data.length; i += 4 * step) {
        sum += (data[i] ?? 0) / 255;
        count += 1;
      }
      return sum / count;
    };
    const flagstoneRough = meanRoughness(set.flagstone.roughnessMap);
    const coralRough = meanRoughness(set.coralStone.roughnessMap);
    expect(flagstoneRough).toBeLessThan(0.45);
    expect(coralRough).toBeGreaterThan(0.7);
    expect(coralRough - flagstoneRough).toBeGreaterThan(0.3);

    // Idempotent disposal frees every texture once
    const spies = set.textures.map((tex) => vi.spyOn(tex, "dispose"));
    set.dispose();
    set.dispose();
    for (const spy of spies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
  });

  it("uses CanvasTexture when a 2D canvas context is available", () => {
    const putImageData = vi.fn();
    const fakeCtx = {
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      putImageData,
    };
    const fakeDoc = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => fakeCtx,
      }),
    };
    vi.stubGlobal("document", fakeDoc);
    try {
      const set = createProceduralPbrTextureSet(16);
      expect(set.flagstone.map).toBeInstanceOf(CanvasTexture);
      expect(set.flagstone.map.flipY).toBe(false);
      expect(set.anisotropy).toBe(16);
      expect(putImageData).toHaveBeenCalledTimes(13);
      // Trigger lazy bundles on CanvasTexture path as well
      expect(set.bronze.normalMap).toBeInstanceOf(CanvasTexture);
      expect(set.chromatophore.map).toBeInstanceOf(CanvasTexture);
      expect(set.contactShadow).toBeInstanceOf(CanvasTexture);
      expect(set.bubbleCausticPuddle).toBeInstanceOf(CanvasTexture);
      expect(putImageData).toHaveBeenCalledTimes(19);
      set.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
