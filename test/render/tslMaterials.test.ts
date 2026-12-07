import { Color } from "three";
import { normalView, positionViewDirection, positionWorld } from "three/tsl";
import { describe, expect, it } from "vitest";
import {
  getModernThemePalette,
  resolveQualityPreset,
} from "../../src/render/modern/palette3d.js";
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
};

/** GLSL/WGSL argument order, which is how MathNode stores aNode, bNode and cNode. */
const FUNCTIONS: Readonly<Record<string, (...args: number[]) => number>> = {
  sin: (a = NaN) => Math.sin(a),
  cos: (a = NaN) => Math.cos(a),
  abs: (a = NaN) => Math.abs(a),
  oneMinus: (a = NaN) => 1 - a,
  pow: (a = NaN, b = NaN) => Math.pow(a, b),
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
        return a.map((component) => apply(component, scalar(b)));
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
    const apply = FUNCTIONS[node.method ?? ""];
    if (apply !== undefined) {
      return apply(...operands.map(scalar));
    }
  }
  throw new Error(
    `Unsupported node ${node.type} ${node.method ?? node.op ?? ""}`,
  );
}

const PALETTE = getModernThemePalette("act1_shallows");
const HIGH = resolveQualityPreset("high", false);
const BALANCED = resolveQualityPreset("balanced", false);

/** Opacity of a Bubble where the surface is `cosine` away from facing the camera. */
function bubbleOpacity(
  materials: SharedTslMaterials,
  remainingBounces: number,
  cosine: number,
): number {
  return scalar(
    evaluate(
      materials.getBubbleTierMaterial(remainingBounces).opacityNode,
      new Map<unknown, Value>([
        [normalView, [0, 0, 1]],
        [positionViewDirection, [Math.sqrt(1 - cosine * cosine), 0, cosine]],
      ]),
    ),
  );
}

describe("createSharedTslMaterials Bubble opacity", () => {
  it.each([0, 1, 2, 3])(
    "keeps tier %i Bubbles fully covered on high, where transmission does the see-through",
    (tier) => {
      const materials = createSharedTslMaterials(PALETTE, HIGH);
      expect(bubbleOpacity(materials, tier, 1)).toBeCloseTo(1);
      expect(bubbleOpacity(materials, tier, 0)).toBeCloseTo(1);
      materials.dispose();
    },
  );

  it.each([0, 1, 2, 3])(
    "gives tier %i Bubbles a translucent centre and a denser rim on balanced",
    (tier) => {
      const materials = createSharedTslMaterials(PALETTE, BALANCED);
      expect(bubbleOpacity(materials, tier, 1)).toBeCloseTo(0.55);
      expect(bubbleOpacity(materials, tier, 0)).toBeCloseTo(0.95);
      materials.dispose();
    },
  );

  it("follows a preset change on live materials", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    materials.update(0, PALETTE, BALANCED);
    expect(bubbleOpacity(materials, 0, 1)).toBeCloseTo(0.55);
    materials.update(0, PALETTE, HIGH);
    expect(bubbleOpacity(materials, 0, 1)).toBeCloseTo(1);
    materials.dispose();
  });
});

describe("createSharedTslMaterials reef caustics", () => {
  /** Two caustic layers as the spec's quality matrix names them, at time 0. */
  function expectedLayers(x: number, z: number): [number, number] {
    const step = FUNCTIONS.smoothstep;
    if (step === undefined) {
      throw new Error("smoothstep missing");
    }
    const waveA = Math.abs(Math.sin(x * 2.2) * Math.cos(z * 2.2));
    const waveB = Math.abs(Math.sin(x * 3.4 + z * 1.8));
    return [step(0.58, 0.96, waveA), step(0.62, 0.98, waveA * waveB * 1.35)];
  }

  const tint = new Color(PALETTE.causticTint).toArray();
  const points: [number, number][] = [];
  for (let x = 0; x < 3; x += 0.25) {
    for (let z = 0; z < 3; z += 0.25) {
      points.push([x, z]);
    }
  }

  it.each(["reefCausticsFloor", "reefCausticsWall"] as const)(
    "lights %s with one layer on balanced and a blend of two on high",
    (name) => {
      const materials = createSharedTslMaterials(PALETTE, BALANCED);
      const glow = (x: number, z: number): Value =>
        evaluate(
          materials[name].emissiveNode,
          new Map<unknown, Value>([[positionWorld, [x, 0, z]]]),
        );
      const expectGlow = (x: number, z: number, strength: number): void => {
        const actual = glow(x, z) as readonly number[];
        tint.forEach((channel, i) => {
          expect(actual[i]).toBeCloseTo(
            channel * strength * PALETTE.causticIntensity * 0.3,
            4,
          );
        });
      };

      for (const [x, z] of points) {
        expectGlow(x, z, expectedLayers(x, z)[0]);
      }
      materials.update(0, PALETTE, HIGH);
      for (const [x, z] of points) {
        const [layer1, layer2] = expectedLayers(x, z);
        expectGlow(x, z, layer1 * 0.55 + layer2 * 0.65);
      }
      materials.dispose();
    },
  );
});
