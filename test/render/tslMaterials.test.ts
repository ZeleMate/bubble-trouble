import {
  Color,
  DataTexture,
  FrontSide,
  MeshStandardMaterial,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import {
  instanceIndex,
  diffuseColor,
  materialColor,
  materialEmissive,
  materialOpacity,
  normalGeometry,
  normalView,
  normalWorld,
  positionGeometry,
  positionLocal,
  positionViewDirection,
  positionWorld,
  reflectVector,
} from "three/tsl";
import {
  MeshSSSNodeMaterial,
  MeshStandardNodeMaterial,
  NodeMaterial,
} from "three/webgpu";
import { describe, expect, it } from "vitest";
import {
  getModernThemePalette,
  luminance,
  resolveQualityPreset,
} from "../../src/render/modern/palette3d.js";
import { createProceduralPbrTextureSet } from "../../src/render/modern/proceduralTextures.js";
import {
  ArenaMirror,
  MIRROR_ABOVE,
} from "../../src/render/modern/arenaMirror.js";
import { GLOW_COLS, GLOW_ROWS } from "../../src/render/modern/arenaGlow.js";
import {
  RIPPLE_COLS,
  RIPPLE_ROWS,
} from "../../src/render/modern/rippleField.js";
import {
  BOUNCE_RING_TUBE,
  MINE_TURN,
  RING_COLORS,
} from "../../src/render/modern/toyModels.js";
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
  readonly nodes?: readonly unknown[];
  readonly aNode?: unknown;
  readonly bNode?: unknown;
  readonly cNode?: unknown;
  readonly uvNode?: unknown;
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
  "<=": (a, b) => (a <= b ? 1 : 0),
};

/** GLSL/WGSL argument order, which is how MathNode stores aNode, bNode and cNode. */
const FUNCTIONS: Readonly<Record<string, (...args: number[]) => number>> = {
  sin: (a = NaN) => Math.sin(a),
  cos: (a = NaN) => Math.cos(a),
  // One fragment has no neighbours to differ from.
  dFdx: () => 0,
  dFdy: () => 0,
  abs: (a = NaN) => Math.abs(a),
  exp: (a = NaN) => Math.exp(a),
  oneMinus: (a = NaN) => 1 - a,
  negate: (a = NaN) => -a,
  fract: (a = NaN) => a - Math.floor(a),
  atan: (y = NaN, x = NaN) => Math.atan2(y, x),
  pow: (a = NaN, b = NaN) => Math.pow(a, b),
  max: (a = NaN, b = NaN) => Math.max(a, b),
  min: (a = NaN, b = NaN) => Math.min(a, b),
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
    if (
      node.value instanceof Vector2 ||
      node.value instanceof Vector3 ||
      node.value instanceof Vector4
    ) {
      return node.value.toArray();
    }
  }
  if (node.type === "TextureNode" && node.value instanceof DataTexture) {
    const { data, width, height } = node.value.image as {
      readonly data: Uint8Array;
      readonly width: number;
      readonly height: number;
    };
    const at = evaluate(node.uvNode, inputs);
    if (typeof at !== "number") {
      const col = Math.floor((at[0] ?? NaN) * width);
      const row = Math.floor((at[1] ?? NaN) * height);
      const start = (row * width + col) * 4;
      return Array.from(data.subarray(start, start + 4), (byte) => byte / 255);
    }
  }
  if (node.type === "SplitNode" && node.components !== undefined) {
    const source = evaluate(node.node, inputs);
    if (typeof source !== "number") {
      const parts = Array.from(node.components).map(
        (name) => source["xyzw".indexOf(name)] ?? NaN,
      );
      const [only] = parts;
      return parts.length === 1 && only !== undefined ? only : parts;
    }
  }
  if (node.type === "JoinNode" && node.nodes !== undefined) {
    return node.nodes.map((part) => scalar(evaluate(part, inputs)));
  }
  if (node.type === "ConvertNode") {
    return evaluate(node.node, inputs);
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
      return typeof b === "number"
        ? apply(a, b)
        : b.map((component) => apply(a, component));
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
    if (node.method === "cross" && Array.isArray(a) && Array.isArray(b)) {
      const [ax = NaN, ay = NaN, az = NaN] = a as readonly number[];
      const [bx = NaN, by = NaN, bz = NaN] = b as readonly number[];
      return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    }
    if (node.method === "normalize" && Array.isArray(a)) {
      const parts = a as readonly number[];
      const size = Math.hypot(...parts);
      return parts.map((part) => part / size);
    }
    if (node.method === "length" && Array.isArray(a)) {
      return Math.hypot(...(a as readonly number[]));
    }
    const apply = FUNCTIONS[node.method ?? ""];
    if (apply !== undefined) {
      const size = Math.max(
        ...operands.map((x) => (typeof x === "number" ? 0 : x.length)),
      );
      return size === 0
        ? apply(...operands.map(scalar))
        : Array.from({ length: size }, (_, i) =>
            apply(
              ...operands.map((x) =>
                typeof x === "number" ? x : (x[i] ?? NaN),
              ),
            ),
          );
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

/** Every node that `root` is made of. */
function nodesOf(root: unknown): readonly Record<string, unknown>[] {
  const seen = new Set<Record<string, unknown>>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (typeof current !== "object" || current === null) {
      continue;
    }
    const node = current as Record<string, unknown>;
    if (seen.has(node)) {
      continue;
    }
    if (Array.isArray(current)) {
      stack.push(...(current as unknown[]));
    } else if (node.isNode === true) {
      seen.add(node);
      stack.push(...Object.values(node));
    }
  }
  return [...seen];
}

/** The colour and every uniform of all materials, which is what a new biome changes. */
function coloursOf(materials: SharedTslMaterials): unknown {
  return Object.entries(materials)
    .filter(([, part]) => part instanceof NodeMaterial)
    .map(([name, material]) => [
      name,
      (material as { readonly color: Color }).color.getHexString(),
      Object.values(material as object)
        .flatMap(nodesOf)
        .filter((node) => node.type === "UniformNode")
        .map(({ value }) =>
          typeof value === "number"
            ? value
            : (value as { toArray(): readonly number[] }).toArray(),
        ),
    ]);
}

/** Compute a graph for one point of a mesh with these attributes and `userData`. */
function evaluateOnMesh(
  root: unknown,
  attributes: Readonly<Record<string, Value>>,
  userData: Readonly<Record<string, number>>,
  inputs: readonly (readonly [unknown, Value])[] = [],
): Value {
  const known = new Map<unknown, Value>(inputs);
  for (const node of nodesOf(root)) {
    if (typeof node._attributeName === "string") {
      const value = attributes[node._attributeName];
      if (value !== undefined) {
        known.set(node, value);
      }
    }
    if (node.isUniformNode === true && node.updateType === "object") {
      (node as unknown as { update(frame: unknown): void }).update({
        object: { userData },
      });
    }
  }
  return evaluate(root, known);
}

/** A camera that looks straight down on a flat floor. */
const FROM_ABOVE: readonly (readonly [unknown, Value])[] = [
  [normalView, [0, 0, 1]],
  [positionViewDirection, [0, 0, 1]],
  [reflectVector, [0, 1, 0]],
];

/** Green light all over the Arena, on the stone and on clear Bubbles. */
function greenGlow(): Uint8Array {
  return new Uint8Array(GLOW_COLS * GLOW_ROWS * 4).map((_, i) =>
    i % 2 === 1 ? 128 : 0,
  );
}

const PALETTE = getModernThemePalette("act1_shallows");
const HIGH = resolveQualityPreset("high", false);
const BALANCED = resolveQualityPreset("balanced", false);

/** Opacity of a Bubble shell where the surface is `cosine` away from facing the camera. */
function shellOpacity(
  material: { readonly opacityNode: unknown },
  cosine: number,
  worldPos: readonly number[] = [8, 0.45, -4],
): number {
  return scalar(
    evaluate(
      material.opacityNode,
      new Map<unknown, Value>([
        [normalView, [0, 0, 1]],
        [positionViewDirection, [Math.sqrt(1 - cosine * cosine), 0, cosine]],
        [positionWorld, worldPos],
        [reflectVector, [0, 0, 1]],
      ]),
    ),
  );
}

describe("createSharedTslMaterials Bubble opacity & camera-ray proximity fade", () => {
  it.each([0, 1, 2, 3])(
    "makes tier %i Bubbles solid pearls that hide what is behind them",
    (tier) => {
      for (const preset of [HIGH, BALANCED]) {
        const materials = createSharedTslMaterials(PALETTE, preset);
        materials.setCameraRayTargets(
          { x: 0, y: 10, z: 12 },
          { x: 0, y: 0.45, z: 4 },
        );
        const mat = materials.getBubbleTierMaterial(tier);
        expect(mat.side).toBe(FrontSide);
        expect(mat.depthWrite).toBe(true);
        expect(mat.clearcoat).toBe(
          preset.bubbleMaterialMode === "physical" ? 1 : 0,
        );
        // Ambient occlusion only sees opaque surfaces.
        expect(mat.transparent).toBe(!preset.gtaoEnabled);
        expect(mat.alphaToCoverage).toBe(preset.gtaoEnabled);
        expect(shellOpacity(mat, 1)).toBeCloseTo(1, 4);
        expect(shellOpacity(mat, 0)).toBeCloseTo(1, 4);
        materials.dispose();
      }
    },
  );

  it("keeps the shell around a trapped Enemy clear in the middle", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    for (const mat of [materials.trappedShell, materials.incubatingShell]) {
      expect(mat.depthWrite).toBe(false);
      expect(shellOpacity(mat, 1)).toBeLessThan(0.2);
      expect(shellOpacity(mat, 0)).toBeGreaterThan(0.8);
    }
    materials.dispose();
  });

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
        materials.reefCausticsWall.opacityNode,
        new Map<unknown, Value>([[positionWorld, midRay]]),
      ),
    );
    const fadeOffRay = scalar(
      evaluate(
        materials.reefCausticsWall.opacityNode,
        new Map<unknown, Value>([[positionWorld, farOffRay]]),
      ),
    );

    expect(fadeOffRay).toBeCloseTo(1, 5);
    expect(fadeOnRay).toBeCloseTo(0.18, 5);
    expect(
      shellOpacity(materials.getBubbleTierMaterial(0), 1, midRay),
    ).toBeCloseTo(0.18, 5);

    materials.dispose();
  });

  it("sways a fish's tail by the same small amount anywhere around the Arena", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    materials.update(3.1, PALETTE, HIGH);
    const moved = (modelZ: number, place: readonly number[]): number => {
      const end = evaluate(
        materials.fishSwim.positionNode,
        new Map<unknown, Value>([
          [positionGeometry, [0, 0, modelZ]],
          [positionLocal, place],
          [instanceIndex, 4],
        ]),
      );
      if (typeof end === "number") {
        throw new Error("Expected a position");
      }
      return Math.hypot(...end.map((part, i) => part - (place[i] ?? NaN)));
    };
    const near = moved(-0.44, [19, 2, 3]);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(0.1);
    expect(moved(-0.44, [2, 3, -17])).toBeCloseTo(near, 5);
    expect(moved(0.3, [2, 3, -17])).toBeCloseTo(0, 5);
    materials.dispose();
  });

  it("drops the clear coat on Balanced and constructs aim/fissure mats", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    materials.update(0, PALETTE, BALANCED);
    expect(materials.getBubbleTierMaterial(0).clearcoat).toBe(0);
    materials.update(0, PALETTE, HIGH);
    expect(materials.getBubbleTierMaterial(0).clearcoat).toBe(1);

    expect(materials.aimThread.transparent).toBe(true);
    expect(materials.aimThread.depthWrite).toBe(false);
    expect(materials.aimTargetRipple.transparent).toBe(true);
    expect(materials.telegraphFissure.transparent).toBe(true);
    materials.setAimTint("bounce");
    materials.setAimTint("plain");
    materials.dispose();
  });
});

describe("createSharedTslMaterials stone, reef and effects", () => {
  it.each([
    "reefCausticsFloor",
    "reefCausticsWall",
    "reefCausticsInnerWall",
  ] as const)(
    "keeps a white base tint on %s and lets waves light it",
    (name) => {
      const materials = createSharedTslMaterials(PALETTE, HIGH);
      const mat = materials[name];
      expect(mat.color.getHexString()).toBe("ffffff");
      expect(mat.emissiveNode).not.toBeNull();
      if (name === "reefCausticsInnerWall") {
        expect(mat.transparent).toBe(true);
        expect(mat.opacityNode).toBe(
          materials.getBubbleTierMaterial(0).opacityNode,
        );
      }
      materials.dispose();
    },
  );

  it("lights the Arena stone only where a wave is", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const glowAt = (x: number): number => {
      const glow = evaluate(
        materials.reefCausticsFloor.emissiveNode,
        new Map<unknown, Value>([
          [positionWorld, [x, 0, 0]],
          [diffuseColor, [0, 0, 0]],
          ...FROM_ABOVE,
        ]),
      );
      return typeof glow === "number" ? glow : Math.max(...glow);
    };
    materials.setReefPulses([]);
    expect(glowAt(4)).toBe(0);
    materials.setReefPulses([
      { x: 0, z: 0, radius: 4, strength: 1, bend: 0, color: "#ffffff" },
    ]);
    expect(glowAt(4)).toBeGreaterThan(0.1);
    expect(glowAt(0)).toBeLessThan(0.001);
    materials.setReefPulses([]);
    expect(glowAt(4)).toBe(0);
    materials.dispose();
  });

  it("lets the Arena stone glint under a crest, but not under flat water", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const glintAt = (height: number): number => {
      const glow = evaluate(
        materials.reefCausticsFloor.emissiveNode,
        new Map<unknown, Value>([
          [positionWorld, [2, height, 1]],
          [diffuseColor, [0, 0, 0]],
          ...FROM_ABOVE,
        ]),
      );
      return typeof glow === "number" ? glow : Math.max(...glow);
    };
    expect(glintAt(0)).toBe(0);
    const water = new Uint8Array(RIPPLE_COLS * RIPPLE_ROWS * 4);
    materials.setRipples(water.fill(220));
    expect(glintAt(0)).toBeGreaterThan(0.05);
    // What stands on the floor stays clean.
    expect(glintAt(0.1)).toBe(0);
    materials.setRipples(water.fill(40));
    expect(glintAt(0)).toBe(0);
    materials.dispose();
  });

  it("gathers sunlight under a crest and never takes away more than there is", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    materials.setSunlight(new Color(1, 1, 1), 1, new Vector3(0, 1, 0));
    const sunAt = (ripple: number): number => {
      materials.setRipples(
        new Uint8Array(RIPPLE_COLS * RIPPLE_ROWS * 4).fill(ripple),
      );
      const sun = evaluate(
        materials.sunlight,
        new Map<unknown, Value>([[positionWorld, [2, 0, 1]]]),
      );
      return typeof sun === "number" ? sun : Math.min(...sun);
    };
    const flat = sunAt(128);
    expect(sunAt(200)).toBeGreaterThan(flat);
    expect(sunAt(60)).toBeLessThan(flat);
    expect(sunAt(0)).toBeGreaterThan(flat * 0.4);
    materials.dispose();
  });

  it("lights dark stone in the colour of what glows, low down and in the Arena", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const lightAt = (at: readonly number[]): Value =>
      evaluate(
        materials.reefCausticsFloor.emissiveNode,
        new Map<unknown, Value>([
          [positionWorld, at],
          [diffuseColor, [0, 0, 0]],
          ...FROM_ABOVE,
        ]),
      );
    expect(lightAt([2, 0, 1])).toEqual([0, 0, 0]);
    materials.setStoneGlow(greenGlow());
    const [r = NaN, g = NaN, b = NaN] = lightAt([2, 0, 1]) as readonly number[];
    expect(g).toBeGreaterThan(0.1);
    expect([r, b]).toEqual([0, 0]);
    expect(lightAt([2, 1, 1])).toEqual([0, 0, 0]);
    materials.dispose();
  });

  it("burns the cord of a mine first, and then runs down its seams", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const { emissiveNode, maskNode } = materials.mine;
    const HULL = [0, 0, -1];
    const shows = (part: readonly number[], burnt: number): boolean =>
      evaluateOnMesh(maskNode, { minePart: part }, { burnt }) === 1;
    const midCord = [0.3, 0, 0.5];
    expect(shows(midCord, 0)).toBe(true);
    expect(shows(midCord, 0.1)).toBe(true);
    expect(shows(midCord, 0.3)).toBe(false);
    // The hull stays to the last moment.
    expect(shows(HULL, 1)).toBe(true);

    const redAt = (height: number, burnt: number, isSeam = true): number => {
      const wide = Math.sqrt(1 - height * height);
      const around = (isSeam ? 0 : Math.PI / 6) - MINE_TURN;
      const [red = NaN] = evaluateOnMesh(
        emissiveNode,
        { color: [0.5, 0.2, 0.1], minePart: HULL },
        { burnt },
        [
          [
            normalGeometry,
            [Math.cos(around) * wide, height, Math.sin(around) * wide],
          ],
        ],
      ) as readonly number[];
      return red;
    };
    expect(redAt(0.6, 0.2)).toBeLessThan(0.3);
    expect(redAt(0.6, 0.65)).toBeGreaterThan(2);
    expect(redAt(-0.6, 0.65)).toBeLessThan(0.3);
    expect(redAt(-0.6, 1)).toBeGreaterThan(2);
    expect(redAt(0.6, 0.65, false)).toBeLessThan(1);
    materials.dispose();
  });

  it("gives the rings of a Bounce Bubble the colour of the bounces left", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    for (const tier of [1, 2, 3] as const) {
      const tint = evaluateOnMesh(
        materials.bounceRing.colorNode,
        {},
        { tier },
      ) as readonly number[];
      const expected = new Color(RING_COLORS[tier]).toArray();
      expected.forEach((channel, i) => {
        expect(tint[i]).toBeCloseTo(channel);
      });
    }
    // A ring that flies off wears away to nothing.
    const at = evaluateOnMesh(
      materials.bounceRing.positionNode,
      {},
      { loose: 1 },
      [
        [positionLocal, [0.432 + BOUNCE_RING_TUBE, 0, 0]],
        [normalGeometry, [1, 0, 0]],
      ],
    ) as readonly number[];
    expect(at[0]).toBeCloseTo(0.432);
    materials.dispose();
  });

  it("lights the outline of the Kraken, but not its middle", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const source = new MeshStandardMaterial({
      color: "#2a1826",
      roughness: 0.3,
    });
    const hide = materials.createKrakenHide(source);
    expect(hide.color.getHexString()).toBe("2a1826");
    expect(hide.roughness).toBe(0.3);
    const lightOf = (node: unknown, view: readonly number[]): number =>
      Math.max(
        ...(evaluate(
          node,
          new Map<unknown, Value>([
            [materialEmissive, [0, 0, 0]],
            [normalView, [0, 0, 1]],
            [normalWorld, [0, 1, 0]],
            [positionViewDirection, view],
          ]),
        ) as readonly number[]),
      );
    expect(lightOf(hide.emissiveNode, [0, 0, 1])).toBe(0);
    expect(lightOf(hide.emissiveNode, [1, 0, 0])).toBeGreaterThan(0.5);
    materials.dispose();
  });

  it("lets characters bring their own light, in the measure of the biome", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const lightOf = (
      part: "body" | "eye",
      view: readonly number[],
      opacity = 1,
    ): readonly number[] => {
      const source: MeshStandardMaterial & { emissiveNode?: unknown } =
        new MeshStandardMaterial();
      materials.lightCharacter(source, part);
      return evaluate(
        source.emissiveNode,
        new Map<unknown, Value>([
          [materialEmissive, [0, 0, 0]],
          [diffuseColor, [1, 0.5, 0, 1]],
          [materialOpacity, opacity],
          [normalView, [0, 0, 1]],
          [normalWorld, [0, 1, 0]],
          [positionViewDirection, view],
        ]),
      ) as readonly number[];
    };
    const front = [0, 0, 1];
    const [sunny = NaN] = lightOf("body", front);
    const [edge = NaN, , edgeBlue = NaN] = lightOf("body", [1, 0, 0]);
    // The edge keeps the colour of the body.
    expect(edge).toBeGreaterThan(sunny + 0.4);
    expect(edgeBlue).toBeLessThan(0.3 * edge);
    expect(lightOf("eye", front)[0]).toBeGreaterThan(sunny);
    // An invisible Pip gives off no light until they blink at the end; the glassy Volt Jelly does.
    expect(lightOf("body", [1, 0, 0], 0.55)[0]).toBe(0);
    expect(lightOf("body", front, 0.72)[0]).toBeCloseTo(sunny);
    expect(lightOf("body", front, 0.85)[0]).toBeCloseTo(sunny);

    materials.update(0, getModernThemePalette("showcase_biolum"), HIGH);
    expect(lightOf("body", front)[0]).toBeGreaterThan(sunny + 0.25);
    materials.dispose();
  });

  it("never shares a shader between the parts of a character", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const [body, eye, plain] = [0, 1, 2].map(() => new MeshStandardMaterial());
    if (body === undefined || eye === undefined || plain === undefined) {
      throw new Error("Expected three materials");
    }
    materials.lightCharacter(body, "body");
    materials.lightCharacter(eye, "eye");
    const keys = [body, eye, plain].map((mat) => mat.customProgramCacheKey());
    expect(new Set(keys).size).toBe(3);
    materials.dispose();
  });

  it("mirrors in the floor what stands where the view ray leads", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const mirror = new ArenaMirror();
    mirror.paint([{ x: 2, z: -2, color: "#ffffff", radius: 0.4 }]);
    materials.setFloorMirror(mirror.texels);
    const seen = (
      name: "reefCausticsFloor" | "reefCausticsWall",
      z: number,
      facing: number,
      height = 0,
    ): number => {
      const flat = Math.sqrt(1 - facing * facing);
      const light = evaluate(
        materials[name].emissiveNode,
        new Map<unknown, Value>([
          [positionWorld, [2, height, z]],
          [diffuseColor, [0, 0, 0]],
          [normalView, [0, 0, 1]],
          [positionViewDirection, [0, flat, facing]],
          // The camera is south of the stone, so the ray goes on to the north.
          [reflectVector, [0, facing, -flat]],
        ]),
      );
      return typeof light === "number" ? light : Math.max(...light);
    };
    // Straight down it shows right below, at an angle in front of it.
    expect(seen("reefCausticsFloor", -2, 1)).toBeCloseTo(MIRROR_ABOVE, 2);
    expect(seen("reefCausticsFloor", -1.2, 1)).toBe(0);
    expect(seen("reefCausticsFloor", -1.2, 0.45)).toBeGreaterThan(MIRROR_ABOVE);
    // A wall one tile deep hides what stands behind it, however low the camera.
    for (const facing of [0.05, 0.2, 0.45, 0.6]) {
      expect(seen("reefCausticsFloor", -0.5, facing)).toBe(0);
    }
    // Walls and what is above the floor don't mirror.
    expect(seen("reefCausticsWall", -2, 1)).toBe(0);
    expect(seen("reefCausticsFloor", -2, 1, 0.2)).toBe(0);
    materials.dispose();
  });

  it("keeps walls solid where light falls on them", () => {
    const textures = createProceduralPbrTextureSet(8);
    const materials = createSharedTslMaterials(PALETTE, HIGH, textures);
    materials.setStoneGlow(greenGlow());
    for (const wall of [
      materials.reefCausticsWall,
      materials.reefCausticsInnerWall,
    ]) {
      const color = evaluate(
        wall.colorNode,
        new Map<unknown, Value>([
          [positionWorld, [2, 0, 1]],
          [materialColor, [1, 1, 1, 1]],
        ]),
      );
      // No alpha, and less of the stone's own colour.
      expect(color).toHaveLength(3);
      expect(Math.max(...(color as readonly number[]))).toBeLessThan(0.5);
    }
    materials.dispose();
    textures.dispose();
  });

  it("colours clear Bubbles near a light, but never Bounce Bubbles", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const colorOf = (tier: number): Value =>
      evaluate(
        materials.getBubbleTierMaterial(tier).colorNode,
        new Map<unknown, Value>([
          [positionWorld, [2, 0.5, 1]],
          [normalWorld, [0, 1, 0]],
          [normalView, [0, 0, 1]],
          [normalGeometry, [0, 1, 0]],
          [positionGeometry, [0, 0.45, 0]],
          [positionViewDirection, [0, 0, 1]],
          [reflectVector, [0, 0, 1]],
        ]),
      );
    const before = [0, 1, 2, 3].map(colorOf);
    materials.setPearlGlow(greenGlow());
    const after = [0, 1, 2, 3].map(colorOf);
    expect(after.slice(1)).toEqual(before.slice(1));
    const [clear, lit] = [before[0], after[0]].map(
      (color) => color as readonly [number, number, number],
    );
    if (clear === undefined || lit === undefined) {
      throw new Error("Expected two colours");
    }
    expect(lit[0] / lit[1]).toBeLessThan((clear[0] / clear[1]) * 0.6);
    // A Bubble is a wall of the maze: it stays as bright.
    expect(luminance(...lit)).toBeCloseTo(luminance(...clear), 5);
    materials.dispose();
  });

  it("builds a swaying reef, effects, Snell's canopy, and god-rays", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    expect(materials.reefFlora.positionNode).not.toBeNull();
    expect(materials.reefSolid.positionNode).toBeNull();
    // Gas has soft edges, so it has to blend.
    expect(materials.fireball.opacityNode).not.toBeNull();
    expect(materials.fireball.transparent).toBe(true);
    expect(materials.airBead.transparent).toBe(true);
    expect(materials.toyGlow.emissiveNode).not.toBeNull();
    expect(materials.snellsWindowCanopy.transparent).toBe(true);
    expect(materials.godRayCurtain.transparent).toBe(true);
    expect(materials.finGossamerSss).toBeInstanceOf(MeshSSSNodeMaterial);
    expect(materials.finGossamerSss.vertexColors).toBe(true);
    expect(materials.urchinSpineSss).toBeInstanceOf(MeshSSSNodeMaterial);
    expect(materials.urchinSpineSss.emissiveNode).not.toBeNull();
    expect(materials.krakenVolcanicMantle).toBeInstanceOf(
      MeshStandardNodeMaterial,
    );
    expect(materials.krakenVolcanicMantle.vertexColors).toBe(true);
    expect(materials.krakenVolcanicMantle.emissiveNode).not.toBeNull();
    expect(
      countShaderCallNodes(materials.magmaCaldera.colorNode),
    ).toBeGreaterThanOrEqual(2);

    // Balanced preset uses standard node materials
    const balancedMats = createSharedTslMaterials(PALETTE, BALANCED);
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
    balancedMats.dispose();

    materials.dispose();
  });

  it.each(["act4_abyss", "showcase_biolum", "showcase_volcanic"] as const)(
    "looks the same after a change to %s as when built for it",
    (theme) => {
      const palette = getModernThemePalette(theme);
      const changed = createSharedTslMaterials(PALETTE, HIGH);
      const built = createSharedTslMaterials(palette, HIGH);
      expect(coloursOf(changed)).not.toEqual(coloursOf(built));
      changed.update(0, palette, HIGH);
      expect(coloursOf(changed)).toEqual(coloursOf(built));
      changed.dispose();
      built.dispose();
    },
  );

  it("holds the water still for players who want less motion", () => {
    const materials = createSharedTslMaterials(PALETTE, HIGH);
    const chevronAt = (elapsedSec: number, lessMotion: boolean): Value => {
      materials.update(elapsedSec, PALETTE, HIGH, lessMotion);
      return evaluateOnMesh(
        materials.currentFlow.opacityNode,
        { uv: [0.5, 0.2] },
        {},
      );
    };
    const atStart = chevronAt(0, false);
    expect(chevronAt(0.3, false)).not.toEqual(atStart);
    expect(chevronAt(0.3, true)).toEqual(atStart);
    materials.dispose();
  });

  it("binds the same cut stone in every biome", () => {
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
    expect(materials.reefCausticsFloor.map).toBe(textures.flagstone.map);
    expect(materials.reefCausticsWall.map).toBe(textures.coralStone.map);

    materials.update(2.4, PALETTE, BALANCED);
    expect(materials.reefCausticsFloor.map).toBe(textures.flagstone.map);
    expect(materials.reefCausticsWall.map).toBe(textures.coralStone.map);

    materials.dispose();
    textures.dispose();
  });
});
