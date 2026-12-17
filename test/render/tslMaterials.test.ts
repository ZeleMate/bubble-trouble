import { Color, FrontSide, Vector3 } from "three";
import { normalView, positionViewDirection, positionWorld } from "three/tsl";
import { MeshSSSNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import { describe, expect, it } from "vitest";
import {
  getModernThemePalette,
  resolveQualityPreset,
} from "../../src/render/modern/palette3d.js";
import { createProceduralPbrTextureSet } from "../../src/render/modern/proceduralTextures.js";
import {
  createSharedTslMaterials,
  type SharedTslMaterials,
} from "../../src/render/modern/tslMaterials.js";

type Value = number | readonly number[];
type Inputs = ReadonlyMap<unknown, Value>;

/** The fields of a three.js node that the evaluator below reads. */
interface GraphNode {
  readonly type: string;
  readonly method?: string;
  readonly op?: string;
  readonly components?: string;
  readonly value?: unknown;
  readonly node?: unknown;
  readonly aNode?: unknown;
  readonly bNode?: unknown;
  readonly cNode?: unknown;
}

function scalar(value: Value): number {
  if (typeof value !== "number") {
    throw new Error("Expected a scalar");
  }
  return value;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

const OPERATORS: Readonly<Record<string, (a: number, b: number) => number>> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
};

/** GLSL/WGSL argument order, which is how MathNode stores aNode, bNode and cNode. */
const FUNCTIONS: Readonly<Record<string, (...args: number[]) => number>> = {
  sin: (a = NaN) => Math.sin(a),
  cos: (a = NaN) => Math.cos(a),
  abs: (a = NaN) => Math.abs(a),
  oneMinus: (a = NaN) => 1 - a,
  pow: (a = NaN, b = NaN) => Math.pow(a, b),
  max: (a = NaN, b = NaN) => Math.max(a, b),
  clamp: (a = NaN, lo = NaN, hi = NaN) => clamp(a, lo, hi),
  mix: (a = NaN, b = NaN, t = NaN) => a * (1 - t) + b * t,
  smoothstep: (lo = NaN, hi = NaN, x = NaN) => {
    const t = clamp((x - lo) / (hi - lo), 0, 1);
    return t * t * (3 - 2 * t);
  },
};

/**
 * Compute what a TSL graph outputs for one fragment, without a GPU.
 * `inputs` supplies the geometry nodes. Any node it does not know throws.
 */
function evaluate(raw: unknown, inputs: Inputs): Value {
  const input = inputs.get(raw);
  if (input !== undefined) {
    return input;
  }
  const node = raw as GraphNode;
  const operands = [node.aNode, node.bNode, node.cNode]
    .filter((child) => child !== undefined && child !== null)
    .map((child) => evaluate(child, inputs));

  if (node.type === "ConstNode" || node.type === "UniformNode") {
    if (typeof node.value === "number") {
      return node.value;
    }
    if (node.value instanceof Color) {
      return node.value.toArray();
    }
    if (node.value instanceof Vector3) {
      return [node.value.x, node.value.y, node.value.z];
    }
  }
  if (node.type === "SplitNode" && node.components?.length === 1) {
    const source = evaluate(node.node, inputs);
    const component =
      typeof source === "number"
        ? undefined
        : source["xyz".indexOf(node.components)];
    if (component !== undefined) {
      return component;
    }
  }
  if (node.type === "OperatorNode") {
    const apply = OPERATORS[node.op ?? ""];
    const [a, b] = operands;
    if (apply !== undefined && a !== undefined && b !== undefined) {
      if (typeof a !== "number") {
        if (typeof b !== "number") {
          return a.map((component, i) => apply(component, b[i] ?? NaN));
        }
        return a.map((component) => apply(component, b));
      }
      return apply(a, scalar(b));
    }
  }
  if (node.type === "MathNode") {
    const [a, b] = operands;
    if (node.method === "dot" && Array.isArray(a) && Array.isArray(b)) {
      const right = b as readonly number[];
      return (a as readonly number[]).reduce(
        (sum, component, i) => sum + component * (right[i] ?? NaN),
        0,
      );
    }
    if (node.method === "length" && Array.isArray(a)) {
      return Math.hypot(...(a as readonly number[]));
    }
    const apply = FUNCTIONS[node.method ?? ""];
    if (apply !== undefined) {
      return apply(...operands.map(scalar));
    }
  }
  throw new Error(
    `Unsupported node ${node.type} ${node.method ?? node.op ?? ""}`,
  );
}

/** Count ShaderCallNodeInternal nodes (e.g. voronoi2d) reachable from a TSL root node. */
function countShaderCallNodes(root: unknown): number {
  const seen = new Set<object>();
  let count = 0;
  const stack: unknown[] = [root];

  while (stack.length > 0) {
    const current = stack.pop();
    if (typeof current !== "object" || current === null || seen.has(current)) {
      continue;
    }
    seen.add(current);
    const rec = current as Record<string, unknown>;
    if (rec.isShaderCallNodeInternal === true) {
      count += 1;
    }
    for (const val of Object.values(rec)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          stack.push(item);
        }
      } else if (typeof val === "object" && val !== null) {
        stack.push(val);
      }
    }
  }
  return count;
}

const PALETTE = getModernThemePalette("act1_shallows");
const HIGH = resolveQualityPreset("high", false);
const BALANCED = resolveQualityPreset("balanced", false);

/** Opacity of a Bubble where the surface is `cosine` away from facing the camera. */
function bubbleOpacity(
  materials: SharedTslMaterials,
  remainingBounces: number,
  cosine: number,
  worldPos: readonly number[] = [8, 0.45, -4],
): number {
  return scalar(
    evaluate(
      materials.getBubbleTierMaterial(remainingBounces).opacityNode,
      new Map<unknown, Value>([
        [normalView, [0, 0, 1]],
        [positionViewDirection, [Math.sqrt(1 - cosine * cosine), 0, cosine]],
        [positionWorld, worldPos],
      ]),
    ),
  );
}

describe("createSharedTslMaterials Bubble opacity & camera-ray proximity fade", () => {
  it.each([0, 1, 2, 3])(
    "gives tier %i Bubbles crystal-transparent centers and steep pow(2.6) prismatic grazing rims",
    (tier) => {
      const expectedCore = tier === 0 ? 0.05 : 0.07;
      for (const preset of [HIGH, BALANCED]) {
        const materials = createSharedTslMaterials(PALETTE, preset);
        materials.setCameraRayTargets(
          { x: 0, y: 10, z: 12 },
          { x: 0, y: 0.45, z: 4 },
        );
        const mat = materials.getBubbleTierMaterial(tier);
        expect(mat.side).toBe(FrontSide);
        expect(mat.ior).toBeCloseTo(1.333, 3);
        expect(mat.clearcoat).toBe(
          preset.bubbleMaterialMode === "physical" ? 1 : 0,
        );
        expect(mat.depthWrite).toBe(false);
        expect(mat.roughness).toBeCloseTo(
          preset.bubbleMaterialMode === "physical" ? 0.015 : 0.045,
          3,
        );
        expect(mat.iridescence).toBeCloseTo(
          preset.bubbleMaterialMode === "physical" ? 1.0 : 0,
          2,
        );
        expect(bubbleOpacity(materials, tier, 1)).toBeCloseTo(expectedCore, 4);
        expect(bubbleOpacity(materials, tier, 0)).toBeCloseTo(0.92, 4);
        // Steep pow(fresnel, 2.6) keeps 45-degree shoulders clear too
        const midCos = Math.cos(Math.PI / 4);
        const expectedMid =
          expectedCore + Math.pow(1 - midCos, 2.6) * (0.92 - expectedCore);
        expect(bubbleOpacity(materials, tier, midCos)).toBeCloseTo(
          expectedMid,
          4,
        );
        materials.dispose();
      }
    },
  );

  it("dissolves foreground fragments lying directly along the camera-to-Pip ray", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    materials.setCameraRayTargets(
      { x: 0, y: 4, z: 12 },
      { x: 0, y: 0.45, z: 4 },
    );

    const midRay = [0, 2.225, 8];
    const farOffRay = [-6, 0.45, -3];

    const fadeOnRay = scalar(
      evaluate(
        materials.cameraRayFadeNode,
        new Map<unknown, Value>([[positionWorld, midRay]]),
      ),
    );
    const fadeOffRay = scalar(
      evaluate(
        materials.cameraRayFadeNode,
        new Map<unknown, Value>([[positionWorld, farOffRay]]),
      ),
    );

    expect(fadeOffRay).toBeCloseTo(1, 5);
    expect(fadeOnRay).toBeCloseTo(0.18, 5);
    expect(bubbleOpacity(materials, 0, 1, midRay)).toBeCloseTo(0.05 * 0.18, 5);
    expect(bubbleOpacity(materials, 0, 0, midRay)).toBeCloseTo(0.92 * 0.18, 4);

    materials.dispose();
  });

  it("updates physical thin-film roughness & iridescence on preset switches and constructs aim/fissure mats", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    expect(materials.bubblePhysical.roughness).toBeCloseTo(0.015, 3);
    materials.update(0, PALETTE, BALANCED);
    expect(materials.bubblePhysical.roughness).toBeCloseTo(0.045, 3);
    expect(materials.bubblePhysical.clearcoat).toBe(0);
    expect(materials.bubblePhysical.iridescence).toBe(0);
    materials.update(0, PALETTE, HIGH);
    expect(materials.bubblePhysical.roughness).toBeCloseTo(0.015, 3);
    expect(materials.bubblePhysical.clearcoat).toBe(1);
    expect(materials.bubblePhysical.iridescence).toBeCloseTo(1.0, 2);

    expect(materials.aimThread.transparent).toBe(true);
    expect(materials.aimThread.depthWrite).toBe(false);
    expect(materials.aimTargetRipple.transparent).toBe(true);
    expect(materials.telegraphFissure.transparent).toBe(true);
    materials.setAimThreadBounceAccent(true);
    materials.setAimThreadBounceAccent(false);
    materials.dispose();
  });
});

describe("createSharedTslMaterials chromatic Voronoi caustics and PBR map binding", () => {
  it.each([
    "reefCausticsFloor",
    "reefCausticsWall",
    "reefCausticsInnerWall",
  ] as const)(
    "wires chromatic voronoi2d caustics and keeps white base tint on %s",
    (name) => {
      const materials = createSharedTslMaterials(PALETTE, HIGH);
      const mat = materials[name];
      expect(mat.color.getHexString()).toBe("ffffff");
      expect(mat.emissiveNode).not.toBeNull();
      // 3 chromatic RGB channels × 2 Voronoi scales = 6 voronoi2d shader calls (+ inner hash2d)
      expect(countShaderCallNodes(mat.emissiveNode)).toBeGreaterThanOrEqual(6);
      if (name === "reefCausticsInnerWall") {
        expect(mat.transparent).toBe(true);
        expect(mat.opacityNode).toBe(materials.cameraRayFadeNode);
      }
      materials.dispose();
    },
  );

  it("constructs MeshSSSNodeMaterial corals & swaying kelp, Snell's canopy, and god-rays", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    expect(materials.coralSss).toBeInstanceOf(MeshSSSNodeMaterial);
    expect(materials.kelpSway).toBeInstanceOf(MeshSSSNodeMaterial);
    expect(materials.kelpSway.positionNode).not.toBeNull();
    expect(materials.snellsWindowCanopy.transparent).toBe(true);
    expect(materials.godRayCurtain.transparent).toBe(true);
    expect(materials.finGossamerSss).toBeInstanceOf(MeshSSSNodeMaterial);
    expect(materials.urchinSpineSss).toBeInstanceOf(MeshSSSNodeMaterial);
    expect(materials.urchinSpineSss.emissiveNode).not.toBeNull();
    expect(
      countShaderCallNodes(materials.magmaCaldera.colorNode),
    ).toBeGreaterThanOrEqual(2);

    // Balanced preset uses lightweight single-layer caustics and standard node materials
    const balancedMats = createSharedTslMaterials(PALETTE, BALANCED);
    expect(balancedMats.coralSss).toBeInstanceOf(MeshStandardNodeMaterial);
    expect(balancedMats.coralSss).not.toBeInstanceOf(MeshSSSNodeMaterial);
    expect(balancedMats.kelpSway).toBeInstanceOf(MeshStandardNodeMaterial);
    expect(balancedMats.kelpSway).not.toBeInstanceOf(MeshSSSNodeMaterial);
    expect(balancedMats.kelpSway.positionNode).not.toBeNull();
    expect(balancedMats.finGossamerSss).toBeInstanceOf(
      MeshStandardNodeMaterial,
    );
    expect(balancedMats.finGossamerSss).not.toBeInstanceOf(MeshSSSNodeMaterial);
    expect(balancedMats.urchinSpineSss).toBeInstanceOf(
      MeshStandardNodeMaterial,
    );
    expect(balancedMats.urchinSpineSss).not.toBeInstanceOf(MeshSSSNodeMaterial);
    expect(
      countShaderCallNodes(balancedMats.magmaCaldera.colorNode),
    ).toBeLessThan(countShaderCallNodes(materials.magmaCaldera.colorNode));
    // Single caustic layer × 3 chromatic channels (+ shared inner hash2d) = 4 shader calls
    expect(
      countShaderCallNodes(balancedMats.reefCausticsFloor.emissiveNode),
    ).toBe(4);
    balancedMats.dispose();

    // Updating across all canopy modes & reducedMotion freezes motion safely
    materials.update(1.5, getModernThemePalette("act4_abyss"), HIGH, true);
    materials.update(
      2.5,
      getModernThemePalette("showcase_volcanic"),
      BALANCED,
      false,
    );
    materials.dispose();
  });

  it("binds procedural PBR maps and swaps volcanicBasalt on showcase_volcanic", () => {
    const textures = createProceduralPbrTextureSet(4);
    const materials = createSharedTslMaterials(PALETTE, HIGH, textures);

    expect(materials.reefCausticsFloor.map).toBe(textures.flagstone.map);
    expect(materials.reefCausticsFloor.normalMap).toBe(
      textures.flagstone.normalMap,
    );
    expect(materials.reefCausticsFloor.roughnessMap).toBe(
      textures.flagstone.roughnessMap,
    );
    expect(materials.reefCausticsWall.map).toBe(textures.coralStone.map);

    const volcanic = getModernThemePalette("showcase_volcanic");
    materials.update(1.2, volcanic, HIGH);
    expect(materials.reefCausticsFloor.map).toBe(textures.volcanicBasalt.map);
    expect(materials.reefCausticsWall.map).toBe(textures.volcanicBasalt.map);

    materials.update(2.4, PALETTE, BALANCED);
    expect(materials.reefCausticsFloor.map).toBe(textures.flagstone.map);
    expect(materials.reefCausticsWall.map).toBe(textures.coralStone.map);

    materials.dispose();
    textures.dispose();
  });
});
