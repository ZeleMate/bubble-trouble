import { type BufferGeometry, Color } from "three";
import type { LevelTheme } from "../../sim/index.js";
import {
  MeshSketch,
  grey,
  hashUnit,
  mixShade,
  noise3,
  smoothRamp,
  type Shade,
  type SurfaceTrait,
} from "./meshSketch.js";
import type { ReefDetail } from "./reefGeometry.js";
import {
  TERRACE_HALF_X,
  TERRACE_HALF_Z,
  TERRACE_STEP_Y,
} from "./seabedTerrain.js";

/** An arch between two columns: its middle at the springing line, its span and its rise. */
export interface ArchSpan {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly span: number;
  readonly height: number;
}

/** Distinct clean-room procedural ruin archetype assigned per biome. */
export type RuinArchitecture =
  "temple" | "basalt" | "shipwreck" | "crystal" | "obsidian";

export const ALL_RUIN_ARCHITECTURES: readonly RuinArchitecture[] =
  Object.freeze(["temple", "basalt", "shipwreck", "crystal", "obsidian"]);

/** Map a LevelTheme to its procedural ruin architecture. */
export function getRuinArchitecture(theme: LevelTheme): RuinArchitecture {
  switch (theme) {
    case "act1_shallows":
      return "temple";
    case "act2_coral":
      return "basalt";
    case "act3_kelp":
      return "shipwreck";
    case "act4_abyss":
    case "showcase_biolum":
      return "crystal";
    case "showcase_volcanic":
      return "obsidian";
  }
}

const TAU = Math.PI * 2;
const PALE: Shade = [1.1, 1.06, 0.98];
const MOSSY: Shade = [0.6, 0.78, 0.62];

// Basalt (Coral Canyons) palette shades
const BASALT_SIDE: Shade = [0.56, 0.52, 0.64];
const BASALT_TOP: Shade = [0.98, 0.86, 0.9];
const BASALT_CORAL: Shade = [1.25, 0.74, 0.72];

// Shipwreck (Kelp Trenches) palette shades
const OAK_DARK: Shade = [0.54, 0.4, 0.29];
const OAK_WARM: Shade = [0.84, 0.65, 0.46];
const OAK_SPLIT: Shade = [1.06, 0.87, 0.6];
const KELP_STAIN: Shade = [0.42, 0.66, 0.46];
const IRON_DARK: Shade = [0.3, 0.33, 0.38];

// Crystal (Abyss / Bioluminescent Rift) palette shades
const CRYSTAL_CORE: Shade = [0.55, 0.66, 0.94];
const CRYSTAL_EDGE: Shade = [1.38, 1.54, 1.76];

// Obsidian (Volcanic Caldera) palette shades
const OBSIDIAN_DARK: Shade = [0.4, 0.36, 0.44];
const OBSIDIAN_RIM: Shade = [0.82, 0.73, 0.76];
/** Dark on its own, so the glow and not the sunlight gives lava its colour. */
const MAGMA: SurfaceTrait = { shade: [1.5, 0.4, 0.06], glow: 4.5 };

/** Worn stone: pale on top, dark underneath, with moss in patches. */
function weathered(seed: number, moss: number): (n: number) => Shade {
  const tone = 0.86 + hashUnit(seed, 3, 81) * 0.26;
  return (ny) => {
    const base = mixShade(PALE, MOSSY, moss);
    const light = tone * (0.72 + 0.32 * smoothRamp(-0.6, 0.8, ny));
    return [base[0] * light, base[1] * light, base[2] * light];
  };
}

/**
 * Flat-faced N-gon radius around the Y axis. `sharpness` in `(0, 1]` softly rounds
 * corners when below `1` so edge highlights survive smooth normal welding.
 */
function polygonRadius(angle: number, facets: number, sharpness = 1): number {
  const sector = TAU / facets;
  const wrapped = ((angle % sector) + sector) % sector;
  const local = wrapped - sector * 0.5;
  return Math.cos(sector * 0.5) / Math.cos(local * sharpness);
}

/** Proximity to a flat face center (`0` at ridge corner, `1` at face center). */
function faceCenterProximity(angle: number, facets: number): number {
  const sector = TAU / facets;
  const wrapped = ((angle % sector) + sector) % sector;
  const local = Math.abs(wrapped - sector * 0.5) / (sector * 0.5);
  return 1 - local;
}

/**
 * Place a closed faceted prism (never collapsing two rings to zero radius). A positive
 * `tiltX` leans its tip towards +z, a positive `tiltZ` towards -x. Shading by
 * `faceCenterProximity` needs at least two sides per facet.
 */
function addCappedPrism(
  sketch: MeshSketch,
  options: {
    readonly profile: readonly (readonly [radius: number, height: number])[];
    readonly facets: number;
    readonly sides: number;
    readonly sharpness?: number;
    readonly phase?: number;
    readonly x?: number;
    readonly y?: number;
    readonly z?: number;
    readonly tiltX?: number;
    readonly tiltZ?: number;
    readonly trait: (t: number, angle: number) => SurfaceTrait;
  },
): void {
  const {
    profile,
    facets,
    sides,
    sharpness = 0.94,
    phase = 0,
    x = 0,
    y = 0,
    z = 0,
    tiltX = 0,
    tiltZ = 0,
    trait,
  } = options;
  const rows = profile.length - 1;
  const from = sketch.vertexCount;
  sketch.sheet(
    sides,
    rows,
    (u, v) => {
      const [r, h] = profile[Math.round(v * rows)] ?? [0.006, 0];
      const angle = -u * TAU + phase;
      const reach = r * polygonRadius(angle - phase, facets, sharpness);
      return [Math.cos(angle) * reach, h, Math.sin(angle) * reach];
    },
    (u, v) => trait(v, -u * TAU),
    true,
  );
  if (x !== 0 || y !== 0 || z !== 0 || tiltX !== 0 || tiltZ !== 0) {
    const cx = Math.cos(tiltX);
    const sx = Math.sin(tiltX);
    const cz = Math.cos(tiltZ);
    const sz = Math.sin(tiltZ);
    sketch.place(from, (p) => {
      const y1 = p.y * cx - p.z * sx;
      const z1 = p.y * sx + p.z * cx;
      const x2 = p.x * cz - y1 * sz;
      const y2 = p.x * sz + y1 * cz;
      p.set(x2 + x, y2 + y, z1 + z);
    });
  }
}

/** One slab of the Arena floor. Its top is flush with y = 0. */
export function createFloorSlabGeometry(): BufferGeometry {
  const sketch = new MeshSketch();
  sketch.block([0.965, 0.1, 0.965], [0, -0.05, 0], 0.022, () => grey(1));
  return withTopDownUv(sketch.build(), 1);
}

/** Low, rounded kerb stone around the Arena. */
export function createKerbGeometry(): BufferGeometry {
  const sketch = new MeshSketch();
  const stone = (_nx: number, ny: number): Shade =>
    grey(0.62 + 0.42 * smoothRamp(-0.4, 0.8, ny));
  sketch.block([0.98, 0.16, 0.98], [0, 0.06, 0], 0.035, stone);
  sketch.block([0.86, 0.13, 0.86], [0, 0.175, 0], 0.05, stone);
  return withTopDownUv(sketch.build(), 1);
}

/** Squat pillar inside the Arena: three worn courses, as high as a Bubble. */
export function createInnerWallGeometry(): BufferGeometry {
  const sketch = new MeshSketch();
  const stone = (_nx: number, ny: number): Shade =>
    grey(0.6 + 0.44 * smoothRamp(-0.4, 0.8, ny));
  sketch.block([0.94, 0.26, 0.94], [0, 0.12, 0], 0.05, stone);
  sketch.block([0.84, 0.3, 0.84], [0, 0.37, 0], 0.06, stone, 0.03);
  sketch.block([0.9, 0.2, 0.9], [0, 0.58, 0], 0.06, stone, -0.02);
  return withTopDownUv(sketch.build(), 1);
}

/** Map `uv` to x and z, so a stone texture lies flat on top. */
function withTopDownUv(geometry: BufferGeometry, size: number): BufferGeometry {
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i += 1) {
    uv.setXY(
      i,
      position.getX(i) / size + 0.5,
      0.5 - (position.getZ(i) - position.getY(i) * 0.6) / size,
    );
  }
  return geometry;
}

/** The stepped stone terrace under the Arena, laid out of separate, uneven blocks. */
export function createTerraceGeometry(): BufferGeometry {
  const sketch = new MeshSketch();
  const courses = [
    { halfX: 9.95, halfZ: 7.45, top: -0.07, width: 1.05, height: 0.62 },
    {
      halfX: TERRACE_HALF_X,
      halfZ: TERRACE_HALF_Z,
      top: TERRACE_STEP_Y,
      width: 1.05,
      height: 0.8,
    },
  ];
  let seed = 0;
  for (const { halfX, halfZ, top, width, height } of courses) {
    const lay = (
      along: number,
      place: (t: number, length: number) => readonly [number, number, number],
    ): void => {
      const count = Math.max(1, Math.round(along / 1.7));
      const size = along / count;
      for (let i = 0; i < count; i += 1) {
        seed += 1;
        const [x, z, yaw] = place((i + 0.5) * size - along / 2, size);
        const drop = hashUnit(seed, 1, 83) * 0.05;
        const shade = weathered(
          seed,
          Math.max(0, noise3(x * 0.35, top, z * 0.35, 85)) * 1.1,
        );
        sketch.block(
          [size - 0.035, height, width + (hashUnit(seed, 2, 83) - 0.5) * 0.09],
          [x, top - height / 2 - drop, z],
          0.055,
          (_nx, ny) => shade(ny),
          yaw + (hashUnit(seed, 4, 83) - 0.5) * 0.014,
          (hashUnit(seed, 5, 83) - 0.5) * 0.02,
        );
      }
    };
    const inX = halfX - width / 2;
    const inZ = halfZ - width / 2;
    for (const side of [-1, 1]) {
      lay(halfX * 2, (t) => [t, side * inZ, 0]);
      lay(halfZ * 2 - width * 2, (t) => [side * inX, t, Math.PI / 2]);
    }
  }
  return sketch.build();
}

// ---------------------------------------------------------------------------
// 1. Temple (Act 1 Shallows) — original fluted Greco-Roman ruins
// ---------------------------------------------------------------------------

function buildTempleBase(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 36 : 18;
  sketch.block([2.7, 0.5, 2.7], [0, 0.1, 0], 0.07, (_nx, ny) =>
    grey(0.6 + 0.4 * smoothRamp(-0.4, 0.8, ny)),
  );
  sketch.lathe(
    [
      [1.18, 0.34],
      [1.3, 0.42],
      [1.32, 0.52],
      [1.24, 0.62],
      [1.06, 0.66],
      [1.04, 0.74],
      [1.14, 0.8],
      [1.16, 0.88],
      [1.08, 0.95],
      [0.94, 0.98],
      [0.88, 1.1],
    ],
    sides,
    (t) => ({ shade: grey(0.66 + 0.36 * t) }),
  );
  return sketch.build();
}

function buildTempleShaft(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const flutes = detail === "full" ? 18 : 12;
  const sides = flutes * (detail === "full" ? 4 : 2);
  const rows = detail === "full" ? 12 : 5;
  const groove = (angle: number): number =>
    Math.abs(Math.cos((angle * flutes) / 2)) ** 0.7;
  sketch.sheet(
    sides,
    rows,
    (u, v) => {
      const angle = -u * TAU;
      const belly = 0.9 - 0.16 * v ** 1.4;
      const worn =
        1 +
        noise3(Math.cos(angle) * 1.4, v * 7, Math.sin(angle) * 1.4, 91) * 0.035;
      const r = belly * worn * (0.915 + 0.085 * groove(angle));
      return [Math.cos(angle) * r, v, Math.sin(angle) * r];
    },
    (u, v) => {
      const angle = -u * TAU;
      const moss = Math.max(
        0,
        noise3(Math.cos(angle) * 1.1, v * 5, Math.sin(angle) * 1.1, 93),
      );
      const foot = smoothRamp(0.45, 0, v) * 0.55;
      const base = mixShade(PALE, MOSSY, Math.min(1, moss + foot));
      // Joints between the drums.
      const joint = Math.abs(((v * 4) % 1) - 0.5) > 0.47 ? 0.84 : 1;
      const light = (0.6 + 0.4 * groove(angle)) * joint;
      return { shade: [base[0] * light, base[1] * light, base[2] * light] };
    },
    true,
  );
  return sketch.build();
}

function buildTempleCapital(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  sketch.lathe(
    [
      [0.76, -0.06],
      [0.88, 0],
      [0.9, 0.08],
      [0.78, 0.13],
      [0.8, 0.4],
      [0.9, 0.72],
      [1.16, 0.98],
      [1.2, 1.06],
    ],
    detail === "full" ? 48 : 20,
    (t, angle) => ({
      shade: grey((0.62 + 0.3 * t) * (0.8 + 0.26 * Math.cos(angle * 8))),
    }),
    (angle, y) =>
      1 +
      0.1 * Math.cos(angle * 8) * smoothRamp(0.12, 0.5, y) +
      0.12 * Math.cos(angle * 4) ** 2 * smoothRamp(0.5, 1, y),
  );
  sketch.block([2.5, 0.28, 2.5], [0, 1.18, 0], 0.06, (_nx, ny) =>
    grey(0.66 + 0.36 * smoothRamp(-0.6, 0.8, ny)),
  );
  return sketch.build();
}

function buildTempleStump(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 36 : 18;
  const jag = (angle: number, q: number): number =>
    (0.34 * noise3(Math.cos(angle) * 1.6, 1, Math.sin(angle) * 1.6, 95) +
      0.3 * Math.cos(angle)) *
      q +
    0.14 * noise3(Math.cos(angle) * q * 3, 4, Math.sin(angle) * q * 3, 96);
  sketch.sheet(
    sides,
    6,
    (u, v) => {
      const angle = -u * TAU;
      const q = v < 0.3 ? 1 : 1 - (v - 0.3) / 0.7;
      const y = v < 0.3 ? -0.5 + (v / 0.3) * 0.75 : 0.25;
      const r = q * (v < 0.3 ? 0.76 : 0.74);
      return [
        Math.cos(angle) * r,
        y + (v < 0.1 ? 0 : jag(angle, q)),
        Math.sin(angle) * r,
      ];
    },
    (_u, v) => ({ shade: grey(v < 0.3 ? 0.8 : 0.66 + 0.4 * v) }),
    true,
  );
  return sketch.build();
}

// ---------------------------------------------------------------------------
// 2. Basalt (Act 2 Coral Canyons) — hexagonal volcanic organ pipes & chimneys
// ---------------------------------------------------------------------------

function buildBasaltBase(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 18 : 12;
  const pipeTrait = (t: number, angle: number): SurfaceTrait => {
    const shelf = smoothRamp(0.68, 0.96, t);
    const edge = smoothRamp(0.62, 0.95, 1 - faceCenterProximity(angle, 6));
    const sideTone = mixShade(BASALT_SIDE, BASALT_CORAL, edge * 0.22);
    return {
      shade: mixShade(sideTone, BASALT_TOP, shelf * 0.92),
      glow: shelf * 0.08,
    };
  };
  addCappedPrism(sketch, {
    profile: [
      [0.006, -0.16],
      [0.98, -0.16],
      [0.96, 0.98],
      [0.86, 1.08],
      [0.006, 1.08],
    ],
    facets: 6,
    sides,
    sharpness: 0.94,
    trait: pipeTrait,
  });
  const satellites = detail === "full" ? 6 : 4;
  for (let i = 0; i < satellites; i += 1) {
    const angle = (i / satellites) * TAU + 0.25;
    const dist = 0.95 + (i % 2) * 0.14;
    const top = 0.42 + hashUnit(i, 1, 141) * 0.46;
    const rad = 0.48 + hashUnit(i, 2, 141) * 0.14;
    addCappedPrism(sketch, {
      profile: [
        [0.006, -0.16],
        [rad, -0.16],
        [rad * 0.98, top - 0.07],
        [rad * 0.88, top],
        [0.006, top],
      ],
      facets: 6,
      sides,
      sharpness: 0.94,
      phase: angle,
      x: Math.cos(angle) * dist,
      z: Math.sin(angle) * dist,
      trait: (t, a) => {
        const topMask = smoothRamp(0.7, 0.96, t);
        const edge = smoothRamp(0.6, 0.95, 1 - faceCenterProximity(a, 6));
        const rim = mixShade(
          BASALT_SIDE,
          BASALT_CORAL,
          edge * 0.35 + (i % 2) * 0.15,
        );
        return {
          shade: mixShade(rim, BASALT_TOP, topMask),
        };
      },
    });
  }
  return sketch.build();
}

function buildBasaltShaft(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 18 : 12;
  // A tight ring of organ pipes, each cracked across at its own height.
  const pipes = 6;
  for (let i = 0; i < pipes; i += 1) {
    const angle = (i / pipes) * TAU;
    const r = 0.36 + hashUnit(i, 1, 145) * 0.06;
    const dist = 0.48 + hashUnit(i, 2, 145) * 0.05;
    const crack = 0.25 + hashUnit(i, 3, 145) * 0.5;
    const tone = 0.8 + hashUnit(i, 4, 145) * 0.42;
    addCappedPrism(sketch, {
      profile: [
        [0.006, 0],
        [r, 0],
        [r * 0.98, crack - 0.012],
        [r * 0.86, crack],
        [r * 0.96, crack + 0.012],
        [r * 0.92, 1],
        [0.006, 1],
      ],
      facets: 6,
      sides,
      phase: angle,
      x: Math.cos(angle) * dist,
      z: Math.sin(angle) * dist,
      trait: (t, a) => {
        const ridge = smoothRamp(0.6, 1, 1 - faceCenterProximity(a, 6));
        const base = mixShade(BASALT_SIDE, BASALT_CORAL, ridge * 0.42);
        const light = Math.abs(t - 0.5) < 0.01 ? tone * 0.5 : tone;
        return { shade: [base[0] * light, base[1] * light, base[2] * light] };
      },
    });
  }
  return sketch.build();
}

function buildBasaltCapital(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 18 : 12;
  addCappedPrism(sketch, {
    profile: [
      [0.006, -0.08],
      [0.82, -0.08],
      [0.98, 0.18],
      [1.16, 0.44],
      [1.22, 0.66],
      [1.1, 0.74],
      [0.006, 0.74],
    ],
    facets: 6,
    sides,
    sharpness: 0.93,
    trait: (t, angle) => {
      const shelf = smoothRamp(0.7, 0.95, t);
      const ridge = smoothRamp(0.55, 0.95, 1 - faceCenterProximity(angle, 6));
      return {
        shade: mixShade(
          mixShade(BASALT_SIDE, BASALT_CORAL, ridge * 0.3),
          BASALT_TOP,
          shelf * 0.88,
        ),
      };
    },
  });
  const chimneys = [
    { x: -0.34, z: -0.2, r: 0.44, top: 1.32 },
    { x: 0.38, z: -0.1, r: 0.38, top: 1.12 },
    { x: 0.02, z: 0.38, r: 0.34, top: 0.98 },
  ];
  for (const [i, ch] of chimneys.entries()) {
    addCappedPrism(sketch, {
      profile: [
        [0.006, 0.42],
        [ch.r, 0.42],
        [ch.r * 0.94, ch.top - 0.05],
        [ch.r * 0.82, ch.top],
        [ch.r * 0.66, ch.top],
        [ch.r * 0.56, ch.top - 0.16],
        [0.006, ch.top - 0.18],
      ],
      facets: 6,
      sides,
      sharpness: 0.93,
      phase: i * 0.45,
      x: ch.x,
      z: ch.z,
      trait: (t) => {
        if (t >= 0.72) {
          return { shade: BASALT_CORAL, glow: 0.45 };
        }
        const shelf = smoothRamp(0.45, 0.65, t);
        return { shade: mixShade(BASALT_SIDE, BASALT_TOP, shelf * 0.75) };
      },
    });
  }
  return sketch.build();
}

function buildBasaltStump(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 18 : 12;
  const pipes = [
    { x: -0.26, z: -0.18, r: 0.48, top: 0.66 },
    { x: 0.34, z: -0.06, r: 0.44, top: 0.44 },
    { x: 0.02, z: 0.3, r: 0.42, top: 0.2 },
  ];
  for (const [i, pipe] of pipes.entries()) {
    addCappedPrism(sketch, {
      profile: [
        [0.006, -0.5],
        [pipe.r, -0.5],
        [pipe.r * 0.98, pipe.top - 0.06],
        [pipe.r * 0.88, pipe.top],
        [0.006, pipe.top],
      ],
      facets: 6,
      sides,
      sharpness: 0.94,
      phase: i * 0.52,
      x: pipe.x,
      z: pipe.z,
      trait: (t, angle) => {
        const topMask = smoothRamp(0.68, 0.95, t);
        const edge = smoothRamp(0.6, 0.96, 1 - faceCenterProximity(angle, 6));
        return {
          shade: mixShade(
            mixShade(BASALT_SIDE, BASALT_CORAL, edge * 0.28),
            BASALT_TOP,
            topMask * 0.95,
          ),
        };
      },
    });
  }
  return sketch.build();
}

// ---------------------------------------------------------------------------
// 3. Shipwreck (Act 3 Kelp Trenches) — timber masts, iron hoops & hull frames
// ---------------------------------------------------------------------------

function buildShipwreckBase(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 16 : 8;
  sketch.block([2.4, 0.36, 2.4], [0, 0.08, 0], 0.045, (_nx, ny) =>
    mixShade(OAK_DARK, KELP_STAIN, smoothRamp(0.2, -0.6, ny) * 0.65),
  );
  sketch.lathe(
    [
      [0.006, -0.14],
      [1.02, -0.14],
      [0.98, 0.24],
      [0.95, 0.52],
      [1.04, 0.58],
      [1.04, 0.72],
      [0.92, 0.76],
      [0.88, 1.08],
      [0.006, 1.08],
    ],
    sides,
    (t, angle) => {
      if (t >= 0.48 && t <= 0.76) {
        return { shade: IRON_DARK };
      }
      const stave = 0.85 + 0.15 * Math.abs(Math.cos(angle * 4));
      const base = mixShade(OAK_DARK, OAK_WARM, smoothRamp(0.2, 0.95, t));
      return { shade: [base[0] * stave, base[1] * stave, base[2] * stave] };
    },
    (angle) => polygonRadius(angle, 8, 0.92),
  );
  const knees = detail === "full" ? 4 : 2;
  for (let i = 0; i < knees; i += 1) {
    const yaw = (i / knees) * TAU + Math.PI / 4;
    const from = sketch.vertexCount;
    sketch.block([0.42, 0.86, 0.34], [0.92, 0.44, 0], 0.04, (_nx, ny) =>
      mixShade(OAK_DARK, OAK_WARM, smoothRamp(-0.5, 0.8, ny)),
    );
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const tiltC = Math.cos(0.42);
    const tiltS = Math.sin(0.42);
    sketch.place(from, (p) => {
      const dx = p.x - 0.92;
      const dy = p.y - 0.44;
      const rx = dx * tiltC - dy * tiltS + 0.88;
      const ry = dx * tiltS + dy * tiltC + 0.46;
      const rz = p.z;
      p.set(rx * c - rz * s, ry, rx * s + rz * c);
    });
  }
  return sketch.build();
}

function buildShipwreckShaft(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 32 : 16;
  const rows = detail === "full" ? 20 : 10;
  const isHoop = (v: number): boolean =>
    Math.abs(v - 0.2) < 0.025 ||
    Math.abs(v - 0.5) < 0.025 ||
    Math.abs(v - 0.8) < 0.025;
  sketch.sheet(
    sides,
    rows,
    (u, v) => {
      const angle = -u * TAU;
      const hoop = isHoop(v);
      const staveGroove = 0.93 + 0.07 * Math.abs(Math.cos(angle * 4));
      const baseRadius = 0.9 - 0.14 * v;
      const r = baseRadius * (hoop ? 1.07 : staveGroove);
      return [Math.cos(angle) * r, v, Math.sin(angle) * r];
    },
    (u, v) => {
      if (isHoop(v)) {
        return { shade: IRON_DARK };
      }
      const angle = -u * TAU;
      const plankLight = 0.82 + 0.22 * Math.abs(Math.cos(angle * 4));
      const kelp = smoothRamp(0.38, 0, v) * 0.55;
      const grain =
        0.55 +
        0.25 * noise3(Math.cos(angle) * 2, v * 8, Math.sin(angle) * 2, 161);
      const base = mixShade(
        mixShade(OAK_DARK, OAK_WARM, grain),
        KELP_STAIN,
        kelp,
      );
      return {
        shade: [
          base[0] * plankLight,
          base[1] * plankLight,
          base[2] * plankLight,
        ],
      };
    },
    true,
  );
  return sketch.build();
}

function buildShipwreckCapital(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 16 : 8;
  sketch.lathe(
    [
      [0.006, -0.08],
      [0.82, -0.08],
      [0.86, 0.2],
      [0.98, 0.26],
      [0.98, 0.4],
      [0.88, 0.44],
      [0.86, 0.8],
      [0.006, 0.8],
    ],
    sides,
    (t) => ({ shade: t >= 0.35 && t <= 0.65 ? IRON_DARK : OAK_DARK }),
  );
  sketch.block([2.6, 0.32, 0.46], [0, 0.72, 0], 0.04, (_nx, ny) =>
    mixShade(OAK_DARK, OAK_WARM, smoothRamp(-0.4, 0.8, ny)),
  );
  sketch.block([0.46, 0.32, 2.1], [0, 0.72, 0], 0.04, (_nx, ny) =>
    mixShade(OAK_DARK, OAK_WARM, smoothRamp(-0.4, 0.8, ny)),
  );
  const knees = detail === "full" ? 4 : 2;
  for (let i = 0; i < knees; i += 1) {
    const yaw = (i / knees) * TAU;
    const from = sketch.vertexCount;
    sketch.block([0.28, 0.64, 0.26], [0.74, 0.32, 0], 0.035, () => OAK_DARK);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const tiltC = Math.cos(-0.55);
    const tiltS = Math.sin(-0.55);
    sketch.place(from, (p) => {
      const dx = p.x - 0.74;
      const dy = p.y - 0.32;
      const rx = dx * tiltC - dy * tiltS + 0.78;
      const ry = dx * tiltS + dy * tiltC + 0.36;
      const rz = p.z;
      p.set(rx * c - rz * s, ry, rx * s + rz * c);
    });
  }
  sketch.lathe(
    [
      [0.98, 0.88],
      [1.08, 0.9],
      [1.14, 1.22],
      [1.02, 1.24],
      [0.94, 1.22],
      [0.92, 0.92],
      [0.98, 0.88],
    ],
    detail === "full" ? 24 : 12,
    (t, angle) => {
      const slat = 0.8 + 0.2 * Math.abs(Math.cos(angle * 6));
      const base = mixShade(OAK_DARK, OAK_WARM, smoothRamp(0.2, 0.8, t));
      return { shade: [base[0] * slat, base[1] * slat, base[2] * slat] };
    },
  );
  return sketch.build();
}

function buildShipwreckStump(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 32 : 16;
  const rows = detail === "full" ? 8 : 5;
  sketch.sheet(
    sides,
    rows,
    (u, v) => {
      const angle = -u * TAU;
      const isBottom = v < 0.01;
      const isBand = v > 0.19 && v < 0.34;
      const splinterWave =
        Math.abs(Math.sin(angle * 3.5 + 0.4)) * 0.36 +
        Math.abs(Math.cos(angle * 5 - 0.8)) * 0.24;
      const peak = 0.16 + splinterWave;
      const y = isBottom
        ? -0.5
        : v < 0.72
          ? -0.5 + (v / 0.72) * (0.5 + peak)
          : peak * (1 - (v - 0.72) / 0.28);
      const q = v < 0.72 ? 1 : Math.max(0.015, 1 - (v - 0.72) / 0.28);
      const r =
        (isBand ? 0.84 : 0.77) *
        q *
        (0.94 + 0.06 * Math.abs(Math.cos(angle * 4)));
      return [Math.cos(angle) * r, y, Math.sin(angle) * r];
    },
    (_u, v) => {
      if (v > 0.19 && v < 0.34) {
        return { shade: IRON_DARK };
      }
      if (v >= 0.72) {
        return { shade: OAK_SPLIT };
      }
      return { shade: mixShade(OAK_DARK, OAK_WARM, smoothRamp(0.1, 0.7, v)) };
    },
    true,
  );
  return sketch.build();
}

// ---------------------------------------------------------------------------
// 4. Crystal (Act 4 Abyss & Showcase Biolum) — glowing faceted spires
// ---------------------------------------------------------------------------

function buildCrystalBase(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = 12;
  const crystalTrait = (t: number, angle: number): SurfaceTrait => {
    const ridge = smoothRamp(0.45, 0.96, 1 - faceCenterProximity(angle, 6));
    const tip = smoothRamp(0.45, 0.95, t);
    const k = Math.min(1, ridge * 0.45 + tip * 0.72);
    return {
      shade: mixShade(CRYSTAL_CORE, CRYSTAL_EDGE, k),
      glow: 0.2 + k * 0.6,
    };
  };
  addCappedPrism(sketch, {
    profile: [
      [0.006, -0.16],
      [1.04, -0.16],
      [0.98, 0.86],
      [0.82, 1.08],
      [0.006, 1.08],
    ],
    facets: 6,
    sides,
    sharpness: 0.96,
    trait: crystalTrait,
  });
  const shards = detail === "full" ? 5 : 3;
  for (let i = 0; i < shards; i += 1) {
    const angle = (i / shards) * TAU + 0.3;
    const tiltMag = 0.36 + (i % 2) * 0.14;
    const h = 0.72 + hashUnit(i, 4, 181) * 0.3;
    const r = 0.32 + hashUnit(i, 5, 181) * 0.1;
    addCappedPrism(sketch, {
      profile: [
        [0.006, -0.1],
        [r, -0.1],
        [r * 0.86, h * 0.68],
        [0.008, h],
      ],
      facets: 6,
      sides,
      sharpness: 0.96,
      phase: angle,
      x: Math.cos(angle) * 0.82,
      y: -0.06,
      z: Math.sin(angle) * 0.82,
      tiltX: Math.sin(angle) * tiltMag,
      tiltZ: -Math.cos(angle) * tiltMag,
      trait: (t, a) => {
        const tip = smoothRamp(0.35, 0.95, t);
        const ridge = smoothRamp(0.45, 0.95, 1 - faceCenterProximity(a, 6));
        return {
          shade: mixShade(
            CRYSTAL_CORE,
            CRYSTAL_EDGE,
            Math.min(1, tip + ridge * 0.35),
          ),
          glow: 0.45 + tip * 0.35,
        };
      },
    });
  }
  return sketch.build();
}

function buildCrystalShaft(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 24 : 12;
  const rows = detail === "full" ? 14 : 6;
  const twistTotal = 0.26;
  sketch.sheet(
    sides,
    rows,
    (u, v) => {
      const localAngle = -u * TAU;
      const angle = localAngle + v * twistTotal;
      const taper = 0.78 - 0.06 * v;
      const r = taper * polygonRadius(localAngle, 6, 0.96);
      return [Math.cos(angle) * r, v, Math.sin(angle) * r];
    },
    (u, v) => {
      const localAngle = -u * TAU;
      const ridge = smoothRamp(
        0.5,
        0.96,
        1 - faceCenterProximity(localAngle, 6),
      );
      const pulse = 0.4 + 0.6 * v;
      const glow = 0.18 + ridge * 0.47;
      return {
        shade: mixShade(
          CRYSTAL_CORE,
          CRYSTAL_EDGE,
          ridge * 0.72 + pulse * 0.22,
        ),
        glow,
      };
    },
    true,
  );
  // Younger crystals climb the spire and end in points of their own.
  const companions = detail === "full" ? 5 : 3;
  for (let i = 0; i < companions; i += 1) {
    const angle = (i / companions) * TAU + 0.4;
    const r = 0.26 + hashUnit(i, 1, 183) * 0.1;
    const top = 0.22 + hashUnit(i, 2, 183) * 0.5;
    addCappedPrism(sketch, {
      profile: [
        [0.006, 0],
        [r, 0],
        [r * 0.92, top - 0.07],
        [0.008, top],
      ],
      facets: 6,
      sides: 12,
      sharpness: 0.96,
      phase: angle,
      x: Math.cos(angle) * 0.64,
      z: Math.sin(angle) * 0.64,
      trait: (t, a) => {
        const ridge = smoothRamp(0.5, 0.96, 1 - faceCenterProximity(a, 6));
        const tip = smoothRamp(0.6, 1, t);
        return {
          shade: mixShade(
            CRYSTAL_CORE,
            CRYSTAL_EDGE,
            Math.min(1, ridge * 0.6 + tip),
          ),
          glow: 0.2 + ridge * 0.4 + tip * 0.5,
        };
      },
    });
  }
  return sketch.build();
}

function buildCrystalCapital(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = 12;
  addCappedPrism(sketch, {
    profile: [
      [0.006, -0.08],
      [0.78, -0.08],
      [1.06, 0.36],
      [0.98, 0.56],
      [0.52, 0.94],
      [0.008, 1.42],
    ],
    facets: 6,
    sides,
    sharpness: 0.96,
    trait: (t, angle) => {
      const ridge = smoothRamp(0.45, 0.95, 1 - faceCenterProximity(angle, 6));
      const tip = smoothRamp(0.35, 0.98, t);
      return {
        shade: mixShade(
          CRYSTAL_CORE,
          CRYSTAL_EDGE,
          Math.min(1, tip + ridge * 0.3),
        ),
        glow: 0.35 + tip * 0.5,
      };
    },
  });
  const points = detail === "full" ? 4 : 2;
  for (let i = 0; i < points; i += 1) {
    const angle = (i / points) * TAU + Math.PI / 4;
    addCappedPrism(sketch, {
      profile: [
        [0.006, 0.08],
        [0.34, 0.16],
        [0.28, 0.62],
        [0.008, 0.98],
      ],
      facets: 6,
      sides,
      sharpness: 0.96,
      phase: angle,
      x: Math.cos(angle) * 0.64,
      y: 0.12,
      z: Math.sin(angle) * 0.64,
      tiltX: Math.sin(angle) * 0.44,
      tiltZ: -Math.cos(angle) * 0.44,
      trait: (t) => {
        const tip = smoothRamp(0.3, 0.95, t);
        return {
          shade: mixShade(CRYSTAL_CORE, CRYSTAL_EDGE, tip),
          glow: 0.5 + tip * 0.35,
        };
      },
    });
  }
  return sketch.build();
}

function buildCrystalStump(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 24 : 12;
  const rows = detail === "full" ? 8 : 5;
  sketch.sheet(
    sides,
    rows,
    (u, v) => {
      const angle = -u * TAU;
      const hex = polygonRadius(angle, 6, 0.96);
      const cleave = 0.24 + Math.max(0, Math.cos(angle - 0.5)) * 0.4;
      const q = v < 0.68 ? 1 : Math.max(0.015, 1 - (v - 0.68) / 0.32);
      const y =
        v < 0.68
          ? -0.5 + (v / 0.68) * (0.5 + cleave)
          : cleave * q + 0.44 * (1 - q);
      return [
        Math.cos(angle) * 0.78 * hex * q,
        y,
        Math.sin(angle) * 0.78 * hex * q,
      ];
    },
    (u, v) => {
      const angle = -u * TAU;
      const isCleavage = v >= 0.65;
      const ridge = smoothRamp(0.45, 0.96, 1 - faceCenterProximity(angle, 6));
      return {
        shade: mixShade(
          CRYSTAL_CORE,
          CRYSTAL_EDGE,
          isCleavage ? 0.85 : ridge * 0.65,
        ),
        glow: isCleavage ? 0.75 : 0.22 + ridge * 0.45,
      };
    },
    true,
  );
  return sketch.build();
}

// ---------------------------------------------------------------------------
// 5. Obsidian (Showcase Volcanic Caldera) — jagged blades & molten lava veins
// ---------------------------------------------------------------------------

function buildObsidianBase(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const coreSides = detail === "full" ? 30 : 10;
  sketch.lathe(
    [
      [0.006, -0.18],
      [1.34, -0.18],
      [1.18, 0.16],
      [0.98, 0.56],
      [0.9, 1.08],
      [0.006, 1.08],
    ],
    coreSides,
    (t, angle) => {
      const cleft = Math.max(0, -Math.cos(angle * 5));
      if (cleft > 0.82 && t < 0.68) {
        return MAGMA;
      }
      const rim = smoothRamp(0.3, 0.95, Math.max(0, Math.cos(angle * 5)));
      return { shade: mixShade(OBSIDIAN_DARK, OBSIDIAN_RIM, rim * 0.72) };
    },
    (angle, y) =>
      0.88 + 0.18 * Math.cos(angle * 5) * smoothRamp(1.08, -0.18, y),
  );
  const fins = detail === "full" ? 6 : 4;
  for (let i = 0; i < fins; i += 1) {
    const yaw = (i / fins) * TAU;
    const from = sketch.vertexCount;
    sketch.block([0.86, 0.78, 0.24], [0.84, 0.28, 0], 0.03, (nx, ny) =>
      mixShade(OBSIDIAN_DARK, OBSIDIAN_RIM, smoothRamp(-0.2, 0.85, nx + ny)),
    );
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const tiltC = Math.cos(-0.48);
    const tiltS = Math.sin(-0.48);
    sketch.place(from, (p) => {
      const dx = p.x - 0.84;
      const dy = p.y - 0.28;
      const rx = dx * tiltC - dy * tiltS + 0.78;
      const ry = dx * tiltS + dy * tiltC + 0.28;
      const rz = p.z;
      p.set(rx * c - rz * s, ry, rx * s + rz * c);
    });
  }
  return sketch.build();
}

function buildObsidianShaft(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 50 : 35;
  const rows = detail === "full" ? 14 : 7;
  sketch.sheet(
    sides,
    rows,
    (u, v) => {
      const angle = -u * TAU;
      const bladePhase = angle * 5 + Math.sin(v * Math.PI * 2) * 0.55;
      const blade = Math.cos(bladePhase);
      const jagged =
        1 +
        0.08 * noise3(Math.cos(angle) * 2.1, v * 9, Math.sin(angle) * 2.1, 201);
      const taper = 0.92 - 0.14 * v;
      const r = taper * jagged * (0.84 + 0.18 * blade);
      return [Math.cos(angle) * r, v, Math.sin(angle) * r];
    },
    (u, v) => {
      const angle = -u * TAU;
      const bladePhase = angle * 5 + Math.sin(v * Math.PI * 2) * 0.55;
      const blade = Math.cos(bladePhase);
      if (blade < -0.88) {
        return MAGMA;
      }
      const rim = smoothRamp(0.25, 0.95, blade);
      return { shade: mixShade(OBSIDIAN_DARK, OBSIDIAN_RIM, rim * 0.8) };
    },
    true,
  );
  return sketch.build();
}

function buildObsidianCapital(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const collarSides = detail === "full" ? 20 : 10;
  addCappedPrism(sketch, {
    profile: [
      [0.006, -0.08],
      [0.82, -0.08],
      [1.12, 0.34],
      [1.04, 0.58],
      [0.006, 0.58],
    ],
    facets: 5,
    sides: collarSides,
    sharpness: 0.9,
    trait: (t, angle) => {
      const rim = smoothRamp(0.4, 0.95, 1 - faceCenterProximity(angle, 5));
      return {
        shade: mixShade(OBSIDIAN_DARK, OBSIDIAN_RIM, rim * 0.6 + t * 0.25),
      };
    },
  });
  sketch.lathe(
    [
      [0.006, 0.4],
      [0.44, 0.52],
      [0.52, 0.72],
      [0.42, 0.94],
      [0.006, 1.04],
    ],
    detail === "full" ? 16 : 8,
    () => MAGMA,
  );
  const fangs = detail === "full" ? 4 : 3;
  const fangSides = detail === "full" ? 10 : 5;
  for (let i = 0; i < fangs; i += 1) {
    const angle = (i / fangs) * TAU + 0.2;
    addCappedPrism(sketch, {
      profile: [
        [0.006, 0.28],
        [0.36, 0.3],
        [0.24, 0.88],
        [0.008, 1.4],
      ],
      facets: 5,
      sides: fangSides,
      sharpness: 0.92,
      phase: angle,
      x: Math.cos(angle) * 0.72,
      z: Math.sin(angle) * 0.72,
      tiltX: -Math.sin(angle) * 0.24,
      tiltZ: Math.cos(angle) * 0.24,
      trait: (t) => ({
        shade: mixShade(OBSIDIAN_DARK, OBSIDIAN_RIM, smoothRamp(0.2, 0.95, t)),
      }),
    });
  }
  return sketch.build();
}

function buildObsidianStump(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = detail === "full" ? 30 : 15;
  const rows = detail === "full" ? 8 : 5;
  sketch.sheet(
    sides,
    rows,
    (u, v) => {
      const angle = -u * TAU;
      const shard = Math.cos(angle * 5);
      const peak =
        0.22 + Math.max(0, shard) * 0.44 + (shard < -0.3 ? -0.14 : 0);
      const q = v < 0.65 ? 1 : Math.max(0.02, 1 - (v - 0.65) / 0.35);
      const y =
        v < 0.65 ? -0.5 + (v / 0.65) * (0.5 + peak) : peak * q + 0.14 * (1 - q);
      const r = 0.82 * q * (0.86 + 0.14 * shard);
      return [Math.cos(angle) * r, y, Math.sin(angle) * r];
    },
    (u, v) => {
      const angle = -u * TAU;
      if (v >= 0.7) {
        return MAGMA;
      }
      const rim = smoothRamp(0.2, 0.9, Math.cos(angle * 5));
      return { shade: mixShade(OBSIDIAN_DARK, OBSIDIAN_RIM, rim * 0.72) };
    },
    true,
  );
  return sketch.build();
}

// ---------------------------------------------------------------------------
// Public column & arch builders
// ---------------------------------------------------------------------------

/** Moulded foot of a column with a radius of 1, standing on y = 0. */
export function createColumnBaseGeometry(
  detail: ReefDetail,
  architecture: RuinArchitecture = "temple",
): BufferGeometry {
  switch (architecture) {
    case "temple":
      return buildTempleBase(detail);
    case "basalt":
      return buildBasaltBase(detail);
    case "shipwreck":
      return buildShipwreckBase(detail);
    case "crystal":
      return buildCrystalBase(detail);
    case "obsidian":
      return buildObsidianBase(detail);
  }
}

/** Column shaft from y = 0 to y = 1, slimmer at the top. */
export function createColumnShaftGeometry(
  detail: ReefDetail,
  architecture: RuinArchitecture = "temple",
): BufferGeometry {
  switch (architecture) {
    case "temple":
      return buildTempleShaft(detail);
    case "basalt":
      return buildBasaltShaft(detail);
    case "shipwreck":
      return buildShipwreckShaft(detail);
    case "crystal":
      return buildCrystalShaft(detail);
    case "obsidian":
      return buildObsidianShaft(detail);
  }
}

/** Capital for a shaft with a radius of 1. */
export function createColumnCapitalGeometry(
  detail: ReefDetail,
  architecture: RuinArchitecture = "temple",
): BufferGeometry {
  switch (architecture) {
    case "temple":
      return buildTempleCapital(detail);
    case "basalt":
      return buildBasaltCapital(detail);
    case "shipwreck":
      return buildShipwreckCapital(detail);
    case "crystal":
      return buildCrystalCapital(detail);
    case "obsidian":
      return buildObsidianCapital(detail);
  }
}

/** Top of a broken shaft with a radius of 1. */
export function createColumnStumpGeometry(
  detail: ReefDetail,
  architecture: RuinArchitecture = "temple",
): BufferGeometry {
  switch (architecture) {
    case "temple":
      return buildTempleStump(detail);
    case "basalt":
      return buildBasaltStump(detail);
    case "shipwreck":
      return buildShipwreckStump(detail);
    case "crystal":
      return buildCrystalStump(detail);
    case "obsidian":
      return buildObsidianStump(detail);
  }
}

/** Transform vertices added since `from` into an arch's local curve and world pose. */
function placeArchSegment(
  sketch: MeshSketch,
  from: number,
  arch: ArchSpan,
  cx: number,
  cy: number,
  tilt: number,
): void {
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const c = Math.cos(arch.yaw);
  const s = Math.sin(arch.yaw);
  sketch.place(from, (p) => {
    const x = p.x * ct - p.y * st + cx;
    const y = p.x * st + p.y * ct + cy;
    const { z } = p;
    p.set(arch.x + x * c - z * s, arch.y + y, arch.z + x * s + z * c);
  });
}

function addTempleArch(
  sketch: MeshSketch,
  arch: ArchSpan,
  index: number,
  tint: Color,
): void {
  const half = arch.span / 2;
  const at = (angle: number): readonly [number, number] => [
    -Math.cos(angle) * half,
    Math.sin(angle) * arch.height,
  ];
  const steps = 240;
  const lengths = [0];
  for (let i = 1; i <= steps; i += 1) {
    const [x0, y0] = at(((i - 1) / steps) * Math.PI);
    const [x1, y1] = at((i / steps) * Math.PI);
    lengths.push((lengths[i - 1] ?? 0) + Math.hypot(x1 - x0, y1 - y0));
  }
  const total = lengths[steps] ?? 1;
  const stones = Math.max(7, Math.round(total / 0.95) | 1);
  const joints = Array.from({ length: stones + 1 }, (_, i) => {
    const step = lengths.findIndex((l) => l >= (total * i) / stones - 1e-6);
    return ((step < 0 ? steps : step) / steps) * Math.PI;
  });
  for (let i = 0; i < stones; i += 1) {
    const [x0, y0] = at(joints[i] ?? 0);
    const [x1, y1] = at(joints[i + 1] ?? Math.PI);
    const isKey = i === (stones - 1) / 2;
    const depth = isKey ? 1.3 : 1.08;
    const rise = isKey ? 1.15 : 0.86;
    const from = sketch.vertexCount;
    const shade = weathered(
      index * 40 + i,
      Math.max(0, noise3(i * 0.5, index * 3, 0, 97)) * 1.2,
    );
    sketch.block(
      [Math.hypot(x1 - x0, y1 - y0) + 0.05, rise, depth],
      [0, (hashUnit(i, index, 98) - 0.5) * 0.05, 0],
      0.06,
      (_nx, ny) => {
        const [red, green, blue] = shade(ny);
        return [red * tint.r, green * tint.g, blue * tint.b];
      },
    );
    placeArchSegment(
      sketch,
      from,
      arch,
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      Math.atan2(y1 - y0, x1 - x0),
    );
  }
}

function addBasaltArch(
  sketch: MeshSketch,
  arch: ArchSpan,
  index: number,
  tint: Color,
): void {
  // A vault of hanging columns: their feet draw the arch, their heads a rough crown.
  const pipes = Math.max(7, Math.round(arch.span / 0.62));
  const step = arch.span / pipes;
  for (let i = 0; i < pipes; i += 1) {
    const across = ((i + 0.5) / pipes) * 2 - 1;
    const curve = Math.sqrt(1 - across * across) * arch.height;
    const foot = curve - 0.4 - hashUnit(i, index, 146) * 0.3;
    const head =
      (arch.height + curve) / 2 + 0.4 + hashUnit(i, index, 147) * 0.45;
    const r = step * (0.6 + hashUnit(i, index, 148) * 0.08);
    const tone = 0.8 + hashUnit(i, index, 149) * 0.4;
    const from = sketch.vertexCount;
    addCappedPrism(sketch, {
      profile: [
        [0.006, foot],
        [r * 0.86, foot],
        [r, foot + 0.07],
        [r, head - 0.07],
        [r * 0.86, head],
        [0.006, head],
      ],
      facets: 6,
      sides: 12,
      z: (i % 2 === 0 ? 1 : -1) * 0.16,
      trait: (t, angle) => {
        const ridge = smoothRamp(0.6, 1, 1 - faceCenterProximity(angle, 6));
        const side = mixShade(BASALT_SIDE, BASALT_CORAL, ridge * 0.38);
        const base = mixShade(side, BASALT_TOP, smoothRamp(0.7, 0.8, t));
        return {
          shade: [
            base[0] * tone * tint.r,
            base[1] * tone * tint.g,
            base[2] * tone * tint.b,
          ],
        };
      },
    });
    placeArchSegment(sketch, from, arch, across * (arch.span / 2), 0, 0);
  }
}

function addShipwreckArch(
  sketch: MeshSketch,
  arch: ArchSpan,
  tint: Color,
): void {
  const half = arch.span / 2;
  const segments = 9;
  const at = (i: number): readonly [number, number] => {
    const angle = (i / segments) * Math.PI;
    return [-Math.cos(angle) * half, Math.sin(angle) * arch.height];
  };
  for (let i = 0; i < segments; i += 1) {
    const [x0, y0] = at(i);
    const [x1, y1] = at(i + 1);
    const len = Math.hypot(x1 - x0, y1 - y0);
    const tilt = Math.atan2(y1 - y0, x1 - x0);
    const midY = (y0 + y1) / 2;
    const moss = smoothRamp(arch.height * 0.6, 0, midY) * 0.55;
    const ribFrom = sketch.vertexCount;
    sketch.block([len + 0.14, 0.58, 0.94], [0, 0, 0], 0.045, (_nx, ny) => {
      const wood = mixShade(
        mixShade(OAK_DARK, OAK_WARM, smoothRamp(-0.4, 0.85, ny)),
        KELP_STAIN,
        moss,
      );
      return [wood[0] * tint.r, wood[1] * tint.g, wood[2] * tint.b];
    });
    placeArchSegment(sketch, ribFrom, arch, (x0 + x1) / 2, midY, tilt);

    const jointFrom = sketch.vertexCount;
    if (i % 2 === 0) {
      sketch.block([0.28, 0.72, 1.06], [0, 0, 0], 0.03, () => [
        IRON_DARK[0] * tint.r,
        IRON_DARK[1] * tint.g,
        IRON_DARK[2] * tint.b,
      ]);
    } else {
      sketch.block([0.36, 0.92, 1.72], [0, 0.08, 0], 0.035, (_nx, ny) => {
        const wood = mixShade(OAK_DARK, OAK_WARM, smoothRamp(-0.5, 0.8, ny));
        return [wood[0] * tint.r, wood[1] * tint.g, wood[2] * tint.b];
      });
    }
    placeArchSegment(sketch, jointFrom, arch, (x0 + x1) / 2, midY, tilt);
  }
}

function addCrystalArch(
  sketch: MeshSketch,
  arch: ArchSpan,
  index: number,
  tint: Color,
): void {
  const segments = 10;
  const at = (u: number): readonly [number, number] => [
    (u - 0.5) * arch.span,
    arch.height * (1 - Math.abs(2 * u - 1) ** 1.65),
  ];
  for (let i = 0; i < segments; i += 1) {
    const u0 = i / segments;
    const u1 = (i + 1) / segments;
    const [x0, y0] = at(u0);
    const [x1, y1] = at(u1);
    const len = Math.hypot(x1 - x0, y1 - y0);
    const tilt = Math.atan2(y1 - y0, x1 - x0);
    const from = sketch.vertexCount;
    const glow = 0.35 + (1 - Math.abs(u0 + u1 - 1)) * 0.25;
    sketch.block(
      [len + 0.14, 0.72, 0.92],
      [0, 0, 0],
      0.04,
      (_nx, ny) => {
        const shade = mixShade(
          CRYSTAL_CORE,
          CRYSTAL_EDGE,
          smoothRamp(-0.6, 0.75, -ny) * 0.65 + 0.25,
        );
        return [shade[0] * tint.r, shade[1] * tint.g, shade[2] * tint.b];
      },
      0,
      0,
      glow,
    );
    placeArchSegment(sketch, from, arch, (x0 + x1) / 2, (y0 + y1) / 2, tilt);
  }
  for (let i = 1; i < segments; i += 1) {
    if (i === segments / 2) {
      continue;
    }
    const [x, y] = at(i / segments);
    const size = 0.5 + hashUnit(i, index, 184) * 0.8;
    const from = sketch.vertexCount;
    addCappedPrism(sketch, {
      profile: [
        [0.006, 0.1],
        [0.2, 0.1],
        [0.24, 0.3 + size * 0.5],
        [0.008, 0.3 + size],
      ],
      facets: 6,
      sides: 12,
      sharpness: 0.96,
      z: (hashUnit(i, index, 185) - 0.5) * 0.4,
      tiltZ: (0.5 - i / segments) * 0.9,
      trait: (t, angle) => {
        const ridge = smoothRamp(0.5, 0.96, 1 - faceCenterProximity(angle, 6));
        const lit = Math.min(1, smoothRamp(0.4, 1, t) + ridge * 0.4);
        const shade = mixShade(CRYSTAL_CORE, CRYSTAL_EDGE, lit);
        return {
          shade: [shade[0] * tint.r, shade[1] * tint.g, shade[2] * tint.b],
          glow: 0.35 + lit * 0.6,
        };
      },
    });
    placeArchSegment(sketch, from, arch, x, y, 0);
  }
  const keyFrom = sketch.vertexCount;
  sketch.block(
    [0.92, 0.92, 1.18],
    [0, 0, 0],
    0.04,
    () => [
      CRYSTAL_EDGE[0] * Math.max(tint.r, 0.65),
      CRYSTAL_EDGE[1] * Math.max(tint.g, 0.75),
      CRYSTAL_EDGE[2] * Math.max(tint.b, 0.95),
    ],
    0,
    0,
    0.95,
  );
  placeArchSegment(sketch, keyFrom, arch, 0, arch.height + 0.05, Math.PI / 4);
}

function addObsidianArch(
  sketch: MeshSketch,
  arch: ArchSpan,
  index: number,
  tint: Color,
): void {
  // Jagged dark stones around a thin molten core that shows only in the cracks.
  const half = arch.span / 2;
  const segments = 11;
  const at = (i: number): readonly [number, number] => {
    const angle = (i / segments) * Math.PI;
    return [-Math.cos(angle) * half, Math.sin(angle) * arch.height];
  };
  const tinted = (shade: Shade): Shade => [
    shade[0] * tint.r,
    shade[1] * tint.g,
    shade[2] * tint.b,
  ];
  const lava = tinted(MAGMA.shade);
  const glass = (_nx: number, ny: number): Shade =>
    tinted(mixShade(OBSIDIAN_DARK, OBSIDIAN_RIM, smoothRamp(-0.2, 0.85, ny)));
  for (let i = 0; i < segments; i += 1) {
    const [x0, y0] = at(i);
    const [x1, y1] = at(i + 1);
    const len = Math.hypot(x1 - x0, y1 - y0);
    const tilt = Math.atan2(y1 - y0, x1 - x0);
    const x = (x0 + x1) / 2;
    const y = (y0 + y1) / 2;
    const isKey = i === (segments - 1) / 2;
    const rise = isKey ? 1.15 : 0.7 + hashUnit(i, index, 211) * 0.3;

    const coreFrom = sketch.vertexCount;
    sketch.block(
      [len + 0.06, 0.5, 0.78],
      [0, 0, 0],
      0.03,
      () => lava,
      0,
      0,
      MAGMA.glow,
    );
    placeArchSegment(sketch, coreFrom, arch, x, y, tilt);

    const stoneFrom = sketch.vertexCount;
    sketch.block(
      [len - 0.1, rise, isKey ? 1.25 : 1.02],
      [0, 0, 0],
      0.05,
      glass,
      0,
      (hashUnit(i, index, 212) - 0.5) * 0.1,
    );
    placeArchSegment(sketch, stoneFrom, arch, x, y, tilt);

    // Short near the columns, so no spike runs into them.
    const spike =
      (0.45 + hashUnit(i, index, 213) * 0.75) *
      Math.sin(((i + 0.5) / segments) * Math.PI);
    const spikeFrom = sketch.vertexCount;
    addCappedPrism(sketch, {
      profile: [
        [0.006, rise / 2 - 0.12],
        [0.27, rise / 2 - 0.12],
        [0.16, rise / 2 + spike * 0.5],
        [0.008, rise / 2 + spike],
      ],
      facets: 5,
      sides: 10,
      tiltZ: (hashUnit(i, index, 214) - 0.5) * 0.5,
      trait: (t) => ({
        shade: tinted(
          mixShade(OBSIDIAN_DARK, OBSIDIAN_RIM, smoothRamp(0.3, 1, t)),
        ),
      }),
    });
    placeArchSegment(sketch, spikeFrom, arch, x, y, tilt);
  }
}

/** Every arch of a biome in one mesh, styled for its ruin architecture. */
export function createArchesGeometry(
  arches: readonly ArchSpan[],
  stone: string,
  architecture: RuinArchitecture = "temple",
): BufferGeometry {
  const sketch = new MeshSketch();
  const tint = new Color(stone);
  for (const [index, arch] of arches.entries()) {
    switch (architecture) {
      case "temple":
        addTempleArch(sketch, arch, index, tint);
        break;
      case "basalt":
        addBasaltArch(sketch, arch, index, tint);
        break;
      case "shipwreck":
        addShipwreckArch(sketch, arch, tint);
        break;
      case "crystal":
        addCrystalArch(sketch, arch, index, tint);
        break;
      case "obsidian":
        addObsidianArch(sketch, arch, index, tint);
        break;
    }
  }
  return sketch.build();
}

export interface ShrineLampGeometries {
  readonly pedestalGeo: BufferGeometry;
  readonly bronzeRingGeo: BufferGeometry;
  readonly flameGeo: BufferGeometry;
}

/** Corner lamp: a stone cup with a bronze rim that holds a glowing pearl. */
export function createShrineLampGeometries(): ShrineLampGeometries {
  const pedestal = new MeshSketch();
  pedestal.block([0.86, 0.12, 0.86], [0, 0.03, 0], 0.03, (_nx, ny) =>
    grey(0.7 + 0.3 * Math.max(0, ny)),
  );
  pedestal.lathe(
    [
      [0.34, 0.06],
      [0.3, 0.12],
      [0.17, 0.2],
      [0.14, 0.32],
      [0.2, 0.4],
      [0.36, 0.5],
      [0.43, 0.62],
      [0.4, 0.63],
      [0.3, 0.54],
      [0.001, 0.48],
    ],
    32,
    (t, angle) => ({
      shade: grey(
        (t > 0.8 ? 0.4 : 0.6 + 0.4 * t) * (0.92 + 0.1 * Math.cos(angle * 8)),
      ),
    }),
  );
  const ring = new MeshSketch();
  ring.lathe(
    [
      [0.4, 0.6],
      [0.45, 0.6],
      [0.475, 0.63],
      [0.46, 0.665],
      [0.42, 0.67],
      [0.385, 0.645],
      [0.4, 0.6],
    ],
    40,
    () => ({ shade: grey(1) }),
  );
  ring.lathe(
    [
      [0.17, 0.27],
      [0.195, 0.29],
      [0.195, 0.33],
      [0.17, 0.35],
    ],
    32,
    () => ({ shade: grey(1) }),
  );
  const pearl = new MeshSketch();
  pearl.sheet(
    24,
    14,
    (u, v) => {
      const pitch = (v - 0.5) * Math.PI;
      const angle = -u * TAU;
      return [
        Math.cos(angle) * Math.cos(pitch) * 0.27,
        0.76 + Math.sin(pitch) * 0.27,
        Math.sin(angle) * Math.cos(pitch) * 0.27,
      ];
    },
    () => ({ shade: grey(1) }),
    true,
  );
  return {
    pedestalGeo: pedestal.build(),
    bronzeRingGeo: ring.build(),
    flameGeo: pearl.build(),
  };
}
