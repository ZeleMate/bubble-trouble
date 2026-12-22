import { type BufferGeometry, Color } from "three";
import {
  MeshSketch,
  grey,
  hashUnit,
  mixShade,
  noise3,
  smoothRamp,
  type Shade,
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

const TAU = Math.PI * 2;
const PALE: Shade = [1.1, 1.06, 0.98];
const MOSSY: Shade = [0.6, 0.78, 0.62];

/** Worn stone: pale on top, dark underneath, with moss in patches. */
function weathered(seed: number, moss: number): (n: number) => Shade {
  const tone = 0.86 + hashUnit(seed, 3, 81) * 0.26;
  return (ny) => {
    const base = mixShade(PALE, MOSSY, moss);
    const light = tone * (0.72 + 0.32 * smoothRamp(-0.6, 0.8, ny));
    return [base[0] * light, base[1] * light, base[2] * light];
  };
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

/** Round moulded foot of a column with a radius of 1, standing on y = 0. */
export function createColumnBaseGeometry(detail: ReefDetail): BufferGeometry {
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

/** Fluted shaft from y = 0 to y = 1, a little slimmer at the top. */
export function createColumnShaftGeometry(detail: ReefDetail): BufferGeometry {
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

/** Capital for a shaft with a radius of 1: a flared bell with leaves under a square slab. */
export function createColumnCapitalGeometry(
  detail: ReefDetail,
): BufferGeometry {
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

/** Jagged top of a broken shaft with a radius of 1. */
export function createColumnStumpGeometry(detail: ReefDetail): BufferGeometry {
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

/** Every arch of a biome in one mesh, each built from separate wedge-shaped stones. */
export function createArchesGeometry(
  arches: readonly ArchSpan[],
  stone: string,
): BufferGeometry {
  const sketch = new MeshSketch();
  const { r, g, b } = new Color(stone);
  for (const [index, arch] of arches.entries()) {
    const half = arch.span / 2;
    const at = (angle: number): readonly [number, number] => [
      -Math.cos(angle) * half,
      Math.sin(angle) * arch.height,
    ];
    // Walk along the curve and note the angle at every joint, so all stones are as long.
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
    const c = Math.cos(arch.yaw);
    const s = Math.sin(arch.yaw);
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
          return [red * r, green * g, blue * b];
        },
      );
      // Turn each stone to follow the curve, then turn the arch to face its columns.
      const tilt = Math.atan2(y1 - y0, x1 - x0);
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      sketch.place(from, (p) => {
        const x = p.x * ct - p.y * st + (x0 + x1) / 2;
        const y = p.x * st + p.y * ct + (y0 + y1) / 2;
        const { z } = p;
        p.set(arch.x + x * c - z * s, arch.y + y, arch.z + x * s + z * c);
      });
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
