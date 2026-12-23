import {
  AnimationClip,
  Group,
  InstancedMesh,
  Mesh,
  NumberKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Bone,
  BoxGeometry,
  MeshStandardMaterial,
  DataTexture,
  RGBAFormat,
  BufferGeometry,
  Float32BufferAttribute,
  Uint16BufferAttribute,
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
  type ModelId,
} from "../../src/render/modern/modelManifest.js";
import { GlbModelRegistry } from "../../src/render/modern/modelRegistry.js";
import { findModelSubGroups } from "../../src/render/modern/modelParts.js";
import {
  disposeObject3DResources,
  measureObject3DMetrics,
} from "../../src/render/modern/objectResources.js";
import { createPearlDecalTexture } from "../../src/render/modern/stage/pearlDecal.js";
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

/** A model without any .glb overrides, all of its own. */
function buildModel(modelId: ModelId): Group {
  return new GlbModelRegistry().createInstance(modelId).root;
}

describe("ModelManifest, 23 procedural sculpts, and GlbModelRegistry", () => {
  it("builds all 23 canonical procedural sculpts within strict triangle and bounding budgets", () => {
    expect(MODEL_IDS).toHaveLength(23);
    expect(isModelId("pip")).toBe(true);
    expect(isModelId("abyssal_kraken")).toBe(true);
    expect(isModelId("unknown_model")).toBe(false);

    for (const modelId of MODEL_IDS) {
      const group = buildModel(modelId);
      const metrics = measureObject3DMetrics(group);
      const budget = MODEL_BUDGETS[modelId];
      const validation = validateModelMetrics(modelId, metrics);

      expect(metrics.triangles).toBeGreaterThan(0);
      expect(metrics.triangles).toBeLessThanOrEqual(budget.maxTriangles);
      expect(validation, `${modelId} ${JSON.stringify(metrics)}`).toMatchObject(
        { ok: true },
      );

      const subGroups = findModelSubGroups(group);
      expect(subGroups.body).not.toBeNull();
      disposeObject3DResources(group);
    }

    // Verify upgraded #95 optical bubble, astrolabe, cut jewel, naval mine, and drifter sub-meshes
    const clearBubble = buildModel("bubble_clear");
    const clearMetrics = measureObject3DMetrics(clearBubble);
    expect(clearMetrics.bounds.x).toBeGreaterThanOrEqual(0.86);
    expect(clearMetrics.bounds.x).toBeLessThanOrEqual(0.9);
    expect(clearBubble.getObjectByName("bubble_shell")).toBeDefined();
    disposeObject3DResources(clearBubble);

    const bounce3 = buildModel("bubble_bounce_3");
    expect(bounce3.getObjectByName("bounce_pip_1")).toBeDefined();
    expect(bounce3.getObjectByName("bounce_pip_2")).toBeDefined();
    expect(bounce3.getObjectByName("bounce_pip_3")).toBeDefined();
    expect(bounce3.getObjectByName("bounce_pip_4")).toBeUndefined();
    disposeObject3DResources(bounce3);

    const jewel = buildModel("jewel");
    expect(jewel.getObjectByName("jewel_crystal")).toBeDefined();
    expect(jewel.getObjectByName("jewel_core")).toBeDefined();
    expect(jewel.getObjectByName("jewel_filigree")).toBeDefined();
    disposeObject3DResources(jewel);

    const mineSuper = buildModel("dynamite_super");
    expect(mineSuper.getObjectByName("mine_hull")).toBeDefined();
    expect(mineSuper.getObjectByName("mine_spark")).toBeDefined();
    expect(mineSuper.getObjectByName("mine_super_ring")).toBeDefined();
    disposeObject3DResources(mineSuper);

    const pearl = buildModel("drifter_pearl");
    expect(pearl.getObjectByName("pearl_decal")).toBeDefined();
    expect(pearl.getObjectByName("pearl_bezel")).toBeDefined();
    disposeObject3DResources(pearl);

    // Verify upgraded #121 shared posable cast & colossal gilded-obsidian Abyssal Kraken
    const pip = buildModel("pip");
    expect(pip.getObjectByName("pip_hull")).toBeDefined();
    expect(pip.getObjectByName("pip_tail")).toBeDefined();
    expect(pip.getObjectByName("pip_fin_left")).toBeDefined();
    expect(pip.getObjectByName("pip_dorsal_fin")).toBeDefined();
    disposeObject3DResources(pip);

    const urchin = buildModel("drift_urchin");
    expect(urchin.getObjectByName("urchin_spines")).toBeDefined();
    const instSpies: ReturnType<typeof vi.spyOn>[] = [];
    urchin.traverse((obj) => {
      if (obj instanceof InstancedMesh) {
        instSpies.push(vi.spyOn(obj, "dispose"));
      }
    });
    expect(instSpies.length).toBeGreaterThan(0);
    disposeObject3DResources(urchin);
    for (const spy of instSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }

    // Keep tight 2,500-triangle override cap on non-cast actors (ink_trap, drifters)
    expect(MODEL_BUDGETS.ink_trap.maxTriangles).toBe(2500);
    expect(MODEL_BUDGETS.drifter_pearl.maxTriangles).toBe(2500);
    expect(MODEL_BUDGETS.pip.maxTriangles).toBe(15_000);
    expect(MODEL_BUDGETS.abyssal_kraken.maxTriangles).toBe(40_000);

    const crab = buildModel("pinch_crab");
    expect(crab.getObjectByName("crab_claw_left")).toBeDefined();
    expect(crab.getObjectByName("crab_claw_right")).toBeDefined();
    expect(crab.getObjectByName("crab_legs")).toBeDefined();
    disposeObject3DResources(crab);

    const squid = buildModel("ink_squid");
    expect(squid.getObjectByName("squid_mantle")).toBeDefined();
    expect(squid.getObjectByName("squid_tentacles")).toBeDefined();
    disposeObject3DResources(squid);

    const jelly = buildModel("volt_jelly");
    expect(jelly.getObjectByName("jelly_bell")).toBeDefined();
    expect(jelly.getObjectByName("jelly_nucleus")).toBeDefined();
    disposeObject3DResources(jelly);

    const kraken = buildModel("abyssal_kraken");
    const krakenMetrics = measureObject3DMetrics(kraken);
    expect(krakenMetrics.bounds.y).toBeGreaterThanOrEqual(2.3);
    expect(kraken.getObjectByName("kraken_mantle")).toBeDefined();
    expect(kraken.getObjectByName("kraken_crown_gem")).toBeDefined();
    expect(kraken.getObjectByName("armor_plate_1")).toBeDefined();
    expect(kraken.getObjectByName("armor_plate_2")).toBeDefined();
    expect(kraken.getObjectByName("armor_plate_3")).toBeDefined();
    disposeObject3DResources(kraken);
  });

  it("clones SkinnedMesh .glb overrides via SkeletonUtils and preserves AnimationClips", async () => {
    const validGlb = buildMinimalValidGlbWithTriangle();
    const skinnedRoot = new Group();
    const bone = new Bone();
    skinnedRoot.add(bone);
    const geo = new BoxGeometry(0.2, 0.4, 0.2);
    const vertCount = geo.getAttribute("position").count;
    geo.setAttribute(
      "skinIndex",
      new Uint16BufferAttribute(new Uint16Array(vertCount * 4), 4),
    );
    const weights = new Float32Array(vertCount * 4);
    for (let i = 0; i < vertCount; i += 1) {
      weights[i * 4] = 1;
    }
    geo.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    const skinned = new SkinnedMesh(geo, new MeshStandardMaterial());
    skinned.bind(new Skeleton([bone]));
    skinnedRoot.add(skinned);
    const clip = new AnimationClip("idle", 1, [
      new NumberKeyframeTrack(".position[y]", [0, 1], [0, 0.1]),
    ]);

    const reg = new GlbModelRegistry({
      fetchFn: (url) => {
        if (url === "/assets/models/manifest.json") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                models: { pip: { src: "/assets/models/pip_rigged.glb" } },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(validGlb, { status: 200 }));
      },
      parseGlbFn: () =>
        Promise.resolve({ scene: skinnedRoot, animations: [clip] }),
    });
    const res = await reg.load();
    expect(res.overriddenCount).toBe(1);
    const inst = reg.createInstance("pip");
    expect(inst.clips).toHaveLength(1);
    expect(inst.clips[0]?.name).toBe("idle");
    let hasSkinned = false;
    inst.root.traverse((o) => {
      if (o instanceof SkinnedMesh) hasSkinned = true;
    });
    expect(hasSkinned).toBe(true);
    inst.dispose();
    reg.dispose();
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
    // JSON chunk fits the buffer but runs past the length the header declares
    const overrunGlb = encodeSyntheticGlb({ asset: { version: "2.0" } });
    new DataView(overrunGlb).setUint32(8, overrunGlb.byteLength - 4, true);
    expect(inspectGlbBuffer(overrunGlb).ok).toBe(false);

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
        triangles: 2500,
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

  it("keeps the overrides of the latest load when an older one ends after it", async () => {
    const manifest = JSON.stringify({
      schemaVersion: 1,
      models: { pip: { src: "/assets/models/pip.glb" } },
    });
    const glb = buildMinimalValidGlbWithTriangle();
    const freed: string[] = [];
    let answerFirst: ((response: Response) => void) | undefined;
    const registry = new GlbModelRegistry({
      fetchFn: (url) =>
        url === "/first.json"
          ? new Promise((resolve) => {
              answerFirst = resolve;
            })
          : Promise.resolve(
              new Response(url === "/second.json" ? manifest : glb),
            ),
      parseGlbFn: () => {
        const geometry = new BoxGeometry(0.5, 0.5, 0.5);
        geometry.addEventListener("dispose", () => freed.push("pip"));
        const scene = new Group();
        scene.add(new Mesh(geometry, new MeshStandardMaterial()));
        return Promise.resolve({ scene, animations: [] });
      },
    });
    const first = registry.load("/first.json");
    await registry.load("/second.json");
    expect(registry.hasOverride("pip")).toBe(true);
    answerFirst?.(new Response("gone", { status: 404 }));
    await first;
    expect(registry.hasOverride("pip")).toBe(true);
    expect(freed).toEqual([]);
    registry.dispose();
    expect(freed).toEqual(["pip"]);
  });

  it("preserves full wall+cap height in single merged geometry for tile walls", () => {
    for (const [id, expectedHeight, expectedTriangles] of [
      ["tile_wall_outer", 0.26, 216],
      ["tile_wall_inner", 0.69, 324],
    ] as const) {
      const wall = buildModel(id);
      let meshCount = 0;
      wall.traverse((obj) => {
        if (obj instanceof Mesh) {
          meshCount += 1;
        }
      });
      expect(meshCount).toBe(1);
      const metrics = measureObject3DMetrics(wall);
      expect(metrics.triangles).toBe(expectedTriangles);
      expect(metrics.bounds.y).toBeCloseTo(expectedHeight, 5);
      disposeObject3DResources(wall);
    }
  });

  it("rejects external or unsafe GLB buffer/image URIs and malformed manifests before GLTFLoader runs", async () => {
    expect(isSafeRelativeModelPath("/assets/models/pip.glb?token=1")).toBe(
      false,
    );
    expect(isSafeRelativeModelPath("/assets/models/my pip.glb")).toBe(false);

    const rootBad = parseModelManifest("not-an-object");
    expect(rootBad.ok).toBe(false);
    expect(rootBad.warnings[0]).toContain("<root>");

    // Corrupt JSON chunk & non-object JSON root
    const badJsonGlb = encodeSyntheticGlb({ asset: { version: "2.0" } });
    new Uint8Array(badJsonGlb, 20, 4).set([0x7b, 0x7b, 0x21, 0x7d]);
    expect(inspectGlbBuffer(badJsonGlb)).toEqual({
      ok: false,
      reason: "Failed to decode GLB JSON chunk.",
    });

    const nullRootGlb = encodeSyntheticGlb(null);
    expect(inspectGlbBuffer(nullRootGlb)).toEqual({
      ok: false,
      reason: "GLB JSON root must be an object.",
    });

    const meshoptGlb = encodeSyntheticGlb({
      extensionsUsed: ["EXT_meshopt_compression"],
    });
    expect(inspectGlbBuffer(meshoptGlb).ok).toBe(false);

    // External/unsafe buffers[].uri and images[].uri rejection vs safe embedded data URIs
    const externalBufGlb = encodeSyntheticGlb({
      asset: { version: "2.0" },
      buffers: [{ byteLength: 16, uri: "https://evil.example/data.bin" }],
    });
    expect(inspectGlbBuffer(externalBufGlb)).toEqual({
      ok: false,
      reason:
        "Disallowed external or unsafe URI in GLB buffers (embedded binary bufferView required).",
    });

    const traversalBufGlb = encodeSyntheticGlb({
      asset: { version: "2.0" },
      buffers: [{ byteLength: 16, uri: "../secret.bin" }],
    });
    expect(inspectGlbBuffer(traversalBufGlb).ok).toBe(false);

    const nonStringBufUriGlb = encodeSyntheticGlb({
      asset: { version: "2.0" },
      buffers: [{ byteLength: 16, uri: 123 }],
    });
    expect(inspectGlbBuffer(nonStringBufUriGlb).ok).toBe(false);

    const externalImgGlb = encodeSyntheticGlb({
      asset: { version: "2.0" },
      images: [{ uri: "http://127.0.0.1:8080/ssrf.png" }],
    });
    expect(inspectGlbBuffer(externalImgGlb)).toEqual({
      ok: false,
      reason:
        "Disallowed external or unsafe URI in GLB images (embedded binary bufferView required).",
    });

    const svgDataImgGlb = encodeSyntheticGlb({
      asset: { version: "2.0" },
      images: [{ uri: "data:image/svg+xml;base64,AAAA" }],
    });
    expect(inspectGlbBuffer(svgDataImgGlb).ok).toBe(false);

    const safeDataUriGlb = encodeSyntheticGlb({
      asset: { version: "2.0" },
      buffers: [
        null,
        { byteLength: 16 },
        {
          byteLength: 4,
          uri: "data:application/octet-stream;base64,AAAA",
        },
        {
          byteLength: 4,
          uri: "data:application/gltf-buffer;base64,BBBB",
        },
      ],
      images: [
        {},
        { bufferView: 0, mimeType: "image/png" },
        { uri: "data:image/png;base64,iVBORw0KGgo=" },
      ],
    });
    expect(inspectGlbBuffer(safeDataUriGlb).ok).toBe(true);

    // Non-finite metrics checks
    expect(
      validateModelMetrics("pip", {
        triangles: -1,
        bounds: { x: 0.5, y: 0.5, z: 0.5 },
        maxTextureDim: 16,
      }).ok,
    ).toBe(false);
    expect(
      validateModelMetrics("pip", {
        triangles: 10,
        bounds: { x: 0.5, y: 0.5, z: 0.5 },
        maxTextureDim: Number.NaN,
      }).ok,
    ).toBe(false);
    expect(
      validateModelMetrics("pip", {
        triangles: 10,
        bounds: { x: Number.NaN, y: 0.5, z: 0.5 },
        maxTextureDim: 16,
      }).ok,
    ).toBe(false);

    // GlbModelRegistry must reject external-URI GLBs BEFORE parseGlbFn is ever invoked
    const parseSpy = vi.fn(() =>
      Promise.resolve({ scene: new Group(), animations: [] }),
    );
    const ssrfRegistry = new GlbModelRegistry({
      fetchFn: (url) => {
        if (url === "/assets/models/manifest.json") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                models: {
                  pip: { src: "/assets/models/ext_buf.glb" },
                  jewel: { src: "/assets/models/ext_img.glb" },
                },
              }),
              { status: 200 },
            ),
          );
        }
        if (url === "/assets/models/ext_buf.glb") {
          return Promise.resolve(new Response(externalBufGlb, { status: 200 }));
        }
        return Promise.resolve(new Response(externalImgGlb, { status: 200 }));
      },
      parseGlbFn: parseSpy,
    });
    const ssrfRes = await ssrfRegistry.load();
    expect(ssrfRes.overriddenCount).toBe(0);
    expect(ssrfRes.warnings).toHaveLength(2);
    expect(
      ssrfRes.warnings.every((w) =>
        w.includes("Disallowed external or unsafe URI"),
      ),
    ).toBe(true);
    expect(parseSpy).not.toHaveBeenCalled();
    ssrfRegistry.dispose();

    // Non-Error fetch/parse rejections and mid-fetch disposal branches
    const rejectNonError = Promise.reject.bind(Promise) as (
      reason: unknown,
    ) => Promise<never>;
    const nonErrFetchReg = new GlbModelRegistry({
      fetchFn: () => rejectNonError("socket closed"),
    });
    const nonErrFetchRes = await nonErrFetchReg.load();
    expect(nonErrFetchRes.warnings[0]).toContain("unknown error");
    nonErrFetchReg.dispose();

    const realGlb = buildMinimalValidGlbWithTriangle();
    const nonErrParseReg = new GlbModelRegistry({
      fetchFn: (url) => {
        if (url === "/assets/models/manifest.json") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                models: { pip: { src: "/assets/models/pip.glb" } },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(realGlb, { status: 200 }));
      },
      parseGlbFn: () => rejectNonError("raw string failure"),
    });
    const nonErrParseRes = await nonErrParseReg.load();
    expect(nonErrParseRes.warnings[0]).toContain("parse error");
    nonErrParseReg.dispose();

    // Dispose mid-fetch skips remaining overrides & createInstance after dispose stays uncached
    const fetchGate: { resolve: ((r: Response) => void) | null } = {
      resolve: null,
    };
    const midFetchReg = new GlbModelRegistry({
      fetchFn: (url) => {
        if (url === "/assets/models/manifest.json") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                models: {
                  pip: { src: "/assets/models/pip.glb" },
                  jewel: { src: "/assets/models/jewel.glb" },
                },
              }),
              { status: 200 },
            ),
          );
        }
        return new Promise<Response>((resolve) => {
          fetchGate.resolve = resolve;
        });
      },
    });
    const pendingFetchLoad = midFetchReg.load();
    await vi.waitFor(() => {
      expect(fetchGate.resolve).not.toBeNull();
    });
    midFetchReg.dispose();
    fetchGate.resolve?.(new Response(realGlb, { status: 200 }));
    expect((await pendingFetchLoad).overriddenCount).toBe(0);
    const postDisposeInst = midFetchReg.createInstance("pip");
    postDisposeInst.dispose();

    // Procedural helpers: multi-material mesh, non-indexed geometry, document.createElement fallback
    const customGroup = new Group();
    const nonIndexed = new BufferGeometry();
    nonIndexed.setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    );
    const texNoImage = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
    (texNoImage as unknown as { image: unknown }).image = undefined;
    const matA = new MeshStandardMaterial({ map: texNoImage });
    const matB = new MeshStandardMaterial();
    customGroup.add(new Mesh(nonIndexed, [matA, matB]));
    const customMetrics = measureObject3DMetrics(customGroup);
    expect(customMetrics.triangles).toBe(1);
    expect(customMetrics.maxTextureDim).toBe(0);
    disposeObject3DResources(customGroup);

    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => null,
      }),
    });
    try {
      const docFallbackTex = createPearlDecalTexture("E");
      expect(docFallbackTex).toBeInstanceOf(DataTexture);
      docFallbackTex.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
