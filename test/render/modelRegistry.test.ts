import {
  Group,
  Mesh,
  BoxGeometry,
  MeshStandardMaterial,
  DataTexture,
  RGBAFormat,
} from "three";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_GLB_BYTES,
  MODEL_BUDGETS,
  MODEL_IDS,
  inspectGlbBuffer,
  isModelId,
  isSafeRelativeModelPath,
  parseModelManifest,
  validateModelMetrics,
} from "../../src/render/modern/modelManifest.js";
import { GlbModelRegistry } from "../../src/render/modern/modelRegistry.js";
import {
  buildProceduralModelTemplate,
  createPearlDecalTexture,
  disposeObject3DResources,
  findModelSubGroups,
  measureObject3DMetrics,
} from "../../src/render/modern/proceduralModels.js";
import type { PearlLetter } from "../../src/sim/index.js";

function encodeSyntheticGlb(
  jsonPayload: unknown,
  binPaddingBytes = 0,
): ArrayBuffer {
  const jsonText = JSON.stringify(jsonPayload);
  const rawJson = new TextEncoder().encode(jsonText);
  const paddedJsonLen = Math.ceil(rawJson.length / 4) * 4;
  const totalLen =
    12 + 8 + paddedJsonLen + (binPaddingBytes > 0 ? 8 + binPaddingBytes : 0);
  const buf = new ArrayBuffer(totalLen);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  view.setUint32(0, 0x46546c67, true); // glTF
  view.setUint32(4, 2, true); // version 2
  view.setUint32(8, totalLen, true);
  view.setUint32(12, paddedJsonLen, true);
  view.setUint32(16, 0x4e4f534a, true); // JSON
  bytes.set(rawJson, 20);
  for (let i = rawJson.length; i < paddedJsonLen; i += 1) {
    bytes[20 + i] = 0x20;
  }
  return buf;
}

function buildMinimalValidGlbWithTriangle(): ArrayBuffer {
  // 3 float32 vertices (36 bytes) + 3 uint16 indices (6 bytes + 2 pad = 8 bytes) = 44 bytes
  const binLen = 44;
  const gltfJson = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: "body" }],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0 },
            indices: 1,
          },
        ],
      },
    ],
    buffers: [{ byteLength: binLen }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
      { buffer: 0, byteOffset: 36, byteLength: 6, target: 34963 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [-0.2, 0, -0.2],
        max: [0.2, 0.5, 0.2],
      },
      {
        bufferView: 1,
        componentType: 5123,
        count: 3,
        type: "SCALAR",
      },
    ],
  };

  const rawJson = new TextEncoder().encode(JSON.stringify(gltfJson));
  const paddedJsonLen = Math.ceil(rawJson.length / 4) * 4;
  const totalLen = 12 + 8 + paddedJsonLen + 8 + binLen;
  const buf = new ArrayBuffer(totalLen);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);

  view.setUint32(12, paddedJsonLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(rawJson, 20);
  for (let i = rawJson.length; i < paddedJsonLen; i += 1) {
    bytes[20 + i] = 0x20;
  }

  const binHeaderOffset = 20 + paddedJsonLen;
  view.setUint32(binHeaderOffset, binLen, true);
  view.setUint32(binHeaderOffset + 4, 0x004e4942, true); // BIN\0

  const dataOffset = binHeaderOffset + 8;
  // Triangle vertices fitting inside 0.9x1.1x0.9
  const verts = [-0.2, 0, -0.2, 0.2, 0, -0.2, 0, 0.5, 0.2];
  for (let i = 0; i < verts.length; i += 1) {
    view.setFloat32(dataOffset + i * 4, verts[i] ?? 0, true);
  }
  view.setUint16(dataOffset + 36, 0, true);
  view.setUint16(dataOffset + 38, 1, true);
  view.setUint16(dataOffset + 40, 2, true);
  return buf;
}

describe("ModelManifest, 23 procedural sculpts, and GlbModelRegistry", () => {
  it("builds all 23 canonical procedural sculpts within strict triangle and bounding budgets", () => {
    expect(MODEL_IDS).toHaveLength(23);
    expect(isModelId("pip")).toBe(true);
    expect(isModelId("abyssal_kraken")).toBe(true);
    expect(isModelId("unknown_model")).toBe(false);

    for (const modelId of MODEL_IDS) {
      const group = buildProceduralModelTemplate(modelId);
      const metrics = measureObject3DMetrics(group);
      const budget = MODEL_BUDGETS[modelId];
      const validation = validateModelMetrics(modelId, metrics);

      expect(metrics.triangles).toBeGreaterThan(0);
      expect(metrics.triangles).toBeLessThanOrEqual(budget.maxTriangles);
      expect(validation.ok).toBe(true);

      const subGroups = findModelSubGroups(group);
      expect(subGroups.body).not.toBeNull();
      disposeObject3DResources(group);
    }
  });

  it("creates dynamic PEARL decal textures in both Canvas2D and headless DataTexture modes", () => {
    const letters: readonly PearlLetter[] = ["P", "E", "A", "R", "L"];
    for (const letter of letters) {
      const fallbackTex = createPearlDecalTexture(letter);
      expect(fallbackTex).toBeInstanceOf(DataTexture);
      fallbackTex.dispose();

      const fillTextSpy = vi.fn();
      const canvasTex = createPearlDecalTexture(letter, () => {
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            clearRect: vi.fn(),
            beginPath: vi.fn(),
            arc: vi.fn(),
            fill: vi.fn(),
            stroke: vi.fn(),
            fillText: fillTextSpy,
            fillStyle: "",
            strokeStyle: "",
            lineWidth: 1,
            font: "",
            textAlign: "left",
            textBaseline: "alphabetic",
          }),
        } as unknown as HTMLCanvasElement;
      });
      expect(fillTextSpy).toHaveBeenCalledWith(letter, 64, 68);
      canvasTex.dispose();
    }
  });

  it("validates relative model paths, Zod override manifests, GLB headers, and asset budgets", () => {
    expect(isSafeRelativeModelPath("/assets/models/pip.glb")).toBe(true);
    expect(isSafeRelativeModelPath("models/crab.glb")).toBe(true);
    expect(isSafeRelativeModelPath("../secret.glb")).toBe(false);
    expect(isSafeRelativeModelPath("https://evil.com/pip.glb")).toBe(false);
    expect(isSafeRelativeModelPath("//cdn/pip.glb")).toBe(false);
    expect(isSafeRelativeModelPath("assets\\pip.glb")).toBe(false);
    expect(isSafeRelativeModelPath("/assets/models/pip.png")).toBe(false);
    expect(isSafeRelativeModelPath("")).toBe(false);

    const invalidRoot = parseModelManifest({ schemaVersion: 2, models: {} });
    expect(invalidRoot.ok).toBe(false);
    expect(invalidRoot.warnings.length).toBeGreaterThan(0);

    const mixed = parseModelManifest({
      schemaVersion: 1,
      models: {
        pip: { src: "/assets/models/pip.glb", scale: 0.9, yOffset: 0 },
        unknown_id: { src: "/assets/models/x.glb" },
        jewel: { src: "https://remote.example/jewel.glb" },
      },
    });
    expect(mixed.ok).toBe(true);
    expect(mixed.validModels.pip?.src).toBe("/assets/models/pip.glb");
    expect(mixed.validModels.jewel).toBeUndefined();
    expect(mixed.warnings).toHaveLength(2);

    // GLB binary header & compression checks
    expect(inspectGlbBuffer(new ArrayBuffer(8)).ok).toBe(false);
    expect(inspectGlbBuffer(new ArrayBuffer(MAX_GLB_BYTES + 4)).ok).toBe(false);
    const badMagic = encodeSyntheticGlb({ asset: { version: "2.0" } });
    new DataView(badMagic).setUint32(0, 0x12345678, true);
    expect(inspectGlbBuffer(badMagic).ok).toBe(false);

    const badLen = encodeSyntheticGlb({ asset: { version: "2.0" } });
    new DataView(badLen).setUint32(8, 999999, true);
    expect(inspectGlbBuffer(badLen).ok).toBe(false);

    const badChunk = encodeSyntheticGlb({ asset: { version: "2.0" } });
    new DataView(badChunk).setUint32(16, 0x11111111, true);
    expect(inspectGlbBuffer(badChunk).ok).toBe(false);

    const dracoGlb = encodeSyntheticGlb({
      extensionsUsed: ["KHR_draco_mesh_compression"],
    });
    expect(inspectGlbBuffer(dracoGlb).ok).toBe(false);
    expect(inspectGlbBuffer(dracoGlb).reason).toContain(
      "KHR_draco_mesh_compression",
    );

    const ktx2Glb = encodeSyntheticGlb({
      extensionsRequired: ["KHR_texture_basisu"],
    });
    expect(inspectGlbBuffer(ktx2Glb).ok).toBe(false);

    const validGlb = encodeSyntheticGlb({ asset: { version: "2.0" } });
    expect(inspectGlbBuffer(validGlb).ok).toBe(true);

    // Budget metrics check
    expect(
      validateModelMetrics("bubble_clear", {
        triangles: 600,
        bounds: { x: 0.8, y: 0.8, z: 0.8 },
        maxTextureDim: 512,
      }).ok,
    ).toBe(false);
    expect(
      validateModelMetrics("pip", {
        triangles: 500,
        bounds: { x: 0.8, y: 0.8, z: 0.8 },
        maxTextureDim: 2048,
      }).ok,
    ).toBe(false);
    expect(
      validateModelMetrics("pip", {
        triangles: 500,
        bounds: { x: 1.5, y: 0.8, z: 0.8 },
        maxTextureDim: 512,
      }).ok,
    ).toBe(false);
  });

  it("loads valid .glb overrides via default GLTFLoader, falls back per-ModelId on invalid entries, and disposes cleanly", async () => {
    const realGlb = buildMinimalValidGlbWithTriangle();
    const dracoGlb = encodeSyntheticGlb({
      extensionsUsed: ["KHR_draco_mesh_compression"],
    });
    const warnings: string[] = [];

    const registry = new GlbModelRegistry({
      fetchFn: (url) => {
        if (url === "/assets/models/manifest.json") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                models: {
                  pip: { src: "/assets/models/pip.glb", scale: 1, yOffset: 0 },
                  jewel: { src: "/assets/models/jewel_draco.glb" },
                  drift_urchin: { src: "/assets/models/missing.glb" },
                },
              }),
              { status: 200 },
            ),
          );
        }
        if (url === "/assets/models/pip.glb") {
          return Promise.resolve(new Response(realGlb, { status: 200 }));
        }
        if (url === "/assets/models/jewel_draco.glb") {
          return Promise.resolve(new Response(dracoGlb, { status: 200 }));
        }
        return Promise.resolve(new Response("not found", { status: 404 }));
      },
      onWarning: (msg) => {
        warnings.push(msg);
      },
    });

    const loadRes = await registry.load();
    expect(loadRes.overriddenCount).toBe(1);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
    expect(registry.hasOverride("pip")).toBe(true);
    expect(registry.hasOverride("jewel")).toBe(false);

    const pipInst = registry.createInstance("pip");
    expect(pipInst.isOverride).toBe(true);
    pipInst.dispose();

    const jewelInst = registry.createInstance("jewel");
    expect(jewelInst.isOverride).toBe(false);
    jewelInst.dispose();

    // Test oversized GLTF parse fallback & disposal of rejected scene
    const overBudgetRegistry = new GlbModelRegistry({
      fetchFn: (url) => {
        if (url === "/assets/models/manifest.json") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                models: {
                  bubble_clear: { src: "/assets/models/giant.glb", scale: 2 },
                },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(realGlb, { status: 200 }));
      },
      parseGlbFn: () => {
        const g = new Group();
        const hugeMesh = new Mesh(
          new BoxGeometry(5, 5, 5),
          new MeshStandardMaterial({
            map: new DataTexture(new Uint8Array(16), 2, 2, RGBAFormat),
          }),
        );
        g.add(hugeMesh);
        return Promise.resolve({ scene: g, animations: [] });
      },
    });

    const overRes = await overBudgetRegistry.load();
    expect(overRes.overriddenCount).toBe(0);
    expect(overRes.warnings.some((w) => w.includes("exceed"))).toBe(true);

    // 404 / error / missing fetch fallbacks
    const notFoundReg = new GlbModelRegistry({
      fetchFn: () => Promise.resolve(new Response("missing", { status: 404 })),
    });
    expect((await notFoundReg.load()).overriddenCount).toBe(0);

    const errReg = new GlbModelRegistry({
      fetchFn: () => Promise.reject(new Error("offline")),
    });
    expect((await errReg.load()).overriddenCount).toBe(0);

    vi.stubGlobal("fetch", undefined);
    try {
      const noFetchReg = new GlbModelRegistry();
      expect((await noFetchReg.load()).overriddenCount).toBe(0);
      noFetchReg.dispose();
    } finally {
      vi.unstubAllGlobals();
    }

    registry.dispose();
    overBudgetRegistry.dispose();
    notFoundReg.dispose();
    errReg.dispose();
    // Load after dispose is safe no-op
    expect((await registry.load()).overriddenCount).toBe(0);

    // parseGlbFn rejection and dispose mid-parse fall back safely
    const midParseRef: {
      resolve: ((asset: { scene: Group; animations: [] }) => void) | null;
    } = { resolve: null };
    const midDisposeReg = new GlbModelRegistry({
      fetchFn: (url) => {
        if (url === "/assets/models/manifest.json") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                models: {
                  pip: { src: "/assets/models/pip.glb" },
                  jewel: { src: "/assets/models/throw.glb" },
                },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(realGlb, { status: 200 }));
      },
      parseGlbFn: () =>
        new Promise((resolve) => {
          midParseRef.resolve = resolve;
        }),
    });
    const pendingLoad = midDisposeReg.load();
    await vi.waitFor(() => {
      expect(midParseRef.resolve).not.toBeNull();
    });
    midDisposeReg.dispose();
    midParseRef.resolve?.({ scene: new Group(), animations: [] });
    expect((await pendingLoad).overriddenCount).toBe(0);

    const throwingParseReg = new GlbModelRegistry({
      fetchFn: (url) => {
        if (url === "/assets/models/manifest.json") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                models: { jewel: { src: "/assets/models/bad_parse.glb" } },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(realGlb, { status: 200 }));
      },
      parseGlbFn: () => Promise.reject(new Error("corrupt glTF")),
    });
    const throwRes = await throwingParseReg.load();
    expect(throwRes.overriddenCount).toBe(0);
    expect(throwRes.warnings.some((w) => w.includes("corrupt glTF"))).toBe(
      true,
    );
    throwingParseReg.dispose();
  });
});
