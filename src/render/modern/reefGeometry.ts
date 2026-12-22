import { type BufferGeometry, CatmullRomCurve3, Vector3 } from "three";
import {
  MeshSketch,
  fractalNoise3,
  grey,
  hashUnit,
  mixShade,
  noise3,
  smoothRamp,
  type Shade,
  type SurfaceTrait,
} from "./meshSketch.js";

/** Everything that lies or grows on the seabed around the Arena. */
export const REEF_PROP_KINDS = [
  "boulder",
  "crag",
  "cobble",
  "staghorn",
  "table",
  "brain",
  "tubes",
  "fan",
  "anemone",
  "lettuce",
  "barrel",
  "clam",
  "nautilus",
  "seagrass",
  "kelp",
] as const;

export type ReefPropKind = (typeof REEF_PROP_KINDS)[number];

/** `full` is for High. `light` has about a third of the triangles. */
export type ReefDetail = "full" | "light";

/** Thin or swaying props, drawn from both sides. */
export const FLORA_KINDS: ReadonlySet<ReefPropKind> = new Set<ReefPropKind>([
  "fan",
  "anemone",
  "lettuce",
  "seagrass",
  "kelp",
]);

const TAU = Math.PI * 2;

/** Points along a smooth curve through `corners`. */
function curve(
  corners: readonly (readonly [number, number, number])[],
  steps: number,
): Vector3[] {
  return new CatmullRomCurve3(
    corners.map(([x, y, z]) => new Vector3(x, y, z)),
  ).getPoints(steps);
}

function pick<T>(detail: ReefDetail, full: T, light: T): T {
  return detail === "full" ? full : light;
}

/**
 * Weathered rock with a radius of about 1 that sits on y = 0. It starts as a ball, and
 * flat cuts from random sides leave broad faces with worn edges.
 */
function sculptRock(
  columns: number,
  rows: number,
  seed: number,
  cuts: number,
  roughness: number,
  height: number,
): BufferGeometry {
  const sketch = new MeshSketch();
  const planes = Array.from({ length: cuts }, (_, i) => {
    const up = 1 - (2 * (i + 0.5)) / cuts;
    const turn = i * 2.39996 + hashUnit(i, 1, seed) * 0.9;
    const flat = Math.sqrt(1 - up * up);
    return {
      normal: [Math.cos(turn) * flat, up, Math.sin(turn) * flat] as const,
      distance: 0.72 + hashUnit(i, 2, seed) * 0.26,
    };
  });
  const reach = (x: number, y: number, z: number): number => {
    let soft = Math.exp(-9 * 1.02);
    for (const { normal, distance } of planes) {
      const facing = x * normal[0] + y * normal[1] + z * normal[2];
      if (facing > 0.12) {
        soft += Math.exp((-9 * distance) / facing);
      }
    }
    const rock = -Math.log(soft) / 9 + 0.1;
    return (
      rock * (1 + fractalNoise3(x * 2.1, y * 2.1, z * 2.1, 3, seed) * roughness)
    );
  };
  sketch.sheet(
    columns,
    rows,
    (u, v) => {
      const angle = -u * TAU;
      const rise = -0.35 + v * 1.35;
      const pitch = Math.min(Math.PI / 2, rise * (Math.PI / 2));
      const flat = Math.cos(pitch);
      const x = Math.cos(angle) * flat;
      const y = Math.sin(pitch);
      const z = Math.sin(angle) * flat;
      const r = reach(x, y, z);
      return [x * r, y * r * height, z * r];
    },
    (u, v) => {
      const angle = -u * TAU;
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      const patch = noise3(x * 1.7 + seed, v * 3.1, z * 1.7, seed + 5);
      const base = 0.42 + 0.66 * smoothRamp(0.22, 0.95, v);
      const grain = 1 + noise3(x * 6, v * 9, z * 6, seed + 9) * 0.1;
      // Pink crusts and olive turf grow on old rock.
      const crust: Shade = [1.16, 0.84, 0.92];
      const turf: Shade = [0.84, 1.02, 0.74];
      const growth = mixShade(
        grey(1),
        patch > 0 ? crust : turf,
        smoothRamp(0.12, 0.6, Math.abs(patch)),
      );
      const light = base * grain;
      return {
        shade: [growth[0] * light, growth[1] * light, growth[2] * light],
      };
    },
    true,
  );
  return sketch.build();
}

/** Antler coral: limbs that fork a few times and end in pale, rounded tips. */
function createStaghorn(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const sides = pick(detail, 5, 4);
  const forks = pick(detail, 3, 2);
  const grow = (
    from: Vector3,
    heading: Vector3,
    length: number,
    width: number,
    level: number,
    seed: number,
  ): void => {
    const bend = new Vector3(
      hashUnit(seed, 1, 3) - 0.5,
      0.55,
      hashUnit(seed, 2, 3) - 0.5,
    );
    const middle = from.clone().addScaledVector(heading, length * 0.5);
    const end = middle
      .clone()
      .addScaledVector(
        heading.clone().addScaledVector(bend, 0.55).normalize(),
        length * 0.5,
      );
    const isTip = level === forks;
    sketch.tube(
      new CatmullRomCurve3([from, middle, end]).getPoints(
        pick(detail, isTip ? 4 : 3, 2),
      ),
      sides,
      (t) => width * (1 - t * (isTip ? 0.5 : 0.28)),
      (t) => {
        const height = (level + t) / (forks + 1);
        const light = 0.5 + 0.6 * height + (isTip ? 0.75 * t ** 3 : 0);
        return {
          shade: [light, light * (isTip ? 1 + 0.12 * t : 1), light],
          glow: isTip ? t * t : 0,
        };
      },
    );
    if (isTip) {
      return;
    }
    const children = level === 0 ? 3 : 2;
    for (let i = 0; i < children; i += 1) {
      const turn = (i / children) * TAU + hashUnit(seed, 5 + i, 3) * 1.6;
      const spread = 0.62 + hashUnit(seed, 9 + i, 3) * 0.3;
      const next = new Vector3(
        heading.x * 0.6 + Math.cos(turn) * spread,
        0.72 + heading.y * 0.25,
        heading.z * 0.6 + Math.sin(turn) * spread,
      ).normalize();
      grow(
        end.clone().addScaledVector(heading, -0.02),
        next,
        length * (0.74 + hashUnit(seed, 13 + i, 3) * 0.24),
        width * 0.74,
        level + 1,
        seed * 3 + i + 1,
      );
    }
  };
  const limbs = 4;
  for (let i = 0; i < limbs; i += 1) {
    const turn = (i / limbs) * TAU + 0.4;
    grow(
      new Vector3(Math.cos(turn) * 0.1, -0.08, Math.sin(turn) * 0.1),
      new Vector3(
        Math.cos(turn) * 0.62,
        0.8,
        Math.sin(turn) * 0.62,
      ).normalize(),
      0.44,
      0.085,
      0,
      i + 1,
    );
  }
  return sketch.build();
}

/** Table coral: thin, frilled plates on a short trunk, knobbly on top and dark below. */
function createTable(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const around = pick(detail, 36, 20);
  const plates = [
    { r: 0.98, y: 0.5, x: 0, z: 0 },
    { r: 0.68, y: 0.76, x: 0.26, z: -0.2 },
    { r: 0.44, y: 0.98, x: -0.16, z: 0.12 },
  ];
  for (const [index, plate] of plates.entries()) {
    const rim = (angle: number): number =>
      1 +
      0.07 * Math.sin(angle * 5 + index * 2) +
      0.05 * Math.sin(angle * 11 + index) +
      0.08 * noise3(Math.cos(angle) * 1.6, index * 3, Math.sin(angle) * 1.6, 4);
    const surface = (upper: boolean): void => {
      sketch.sheet(
        around,
        pick(detail, 6, 4),
        (u, v) => {
          const angle = (upper ? -u : u) * TAU;
          const q = upper ? 1 - v : v;
          const r = plate.r * q * rim(angle);
          const x = Math.cos(angle) * r;
          const z = Math.sin(angle) * r;
          const cup = 0.17 * q * q * plate.r;
          const knobs = upper
            ? 0.03 * noise3(x * 13, index, z * 13, 8) * smoothRamp(1, 0.8, q)
            : -0.075 * (1 - q * q);
          return [plate.x + x, plate.y + cup + knobs, plate.z + z];
        },
        (u, v) => {
          const angle = (upper ? -u : u) * TAU;
          const q = upper ? 1 - v : v;
          const spots =
            0.12 *
            noise3(Math.cos(angle) * q * 9, index, Math.sin(angle) * q * 9, 6);
          const light = upper ? 0.72 + 0.26 * q + spots : 0.34 + 0.2 * q;
          const edge = smoothRamp(0.86, 1, q) * (upper ? 0.6 : 0.25);
          return { shade: grey(light + edge), glow: smoothRamp(0.8, 1, q) };
        },
        true,
      );
    };
    surface(true);
    surface(false);
    sketch.tube(
      curve(
        [
          [plate.x * 0.2, -0.05, plate.z * 0.2],
          [plate.x * 0.55, plate.y * 0.55, plate.z * 0.55],
          [plate.x, plate.y - 0.03, plate.z],
        ],
        4,
      ),
      pick(detail, 8, 5),
      (t) => 0.2 - 0.17 * Math.sin(t * Math.PI) * 0.6 + t * t * 0.12,
      (t) => ({ shade: grey(0.36 + t * 0.14) }),
    );
  }
  return sketch.build();
}

/** Brain coral: a dome covered in winding ridges. */
function createBrain(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const ridge = (x: number, y: number, z: number): number => {
    const wx = x + noise3(x * 2.2, y * 2.2, z * 2.2, 21) * 0.42;
    const wy = y + noise3(x * 2.2, y * 2.2, z * 2.2, 22) * 0.42;
    const wz = z + noise3(x * 2.2, y * 2.2, z * 2.2, 23) * 0.42;
    return (
      0.5 + 0.5 * Math.sin(wx * 15 + Math.sin(wz * 7) * 1.4) * Math.cos(wy * 9)
    );
  };
  const direction = (u: number, v: number): [number, number, number] => {
    const pitch = (-0.12 + v * 1.12) * (Math.PI / 2);
    const angle = -u * TAU;
    return [
      Math.cos(angle) * Math.cos(pitch),
      Math.sin(pitch),
      Math.sin(angle) * Math.cos(pitch),
    ];
  };
  sketch.sheet(
    pick(detail, 60, 26),
    pick(detail, 18, 9),
    (u, v) => {
      const [x, y, z] = direction(u, v);
      const r = 0.74 + ridge(x, y, z) * 0.05 + noise3(x, y, z, 24) * 0.08;
      return [x * r, y * r * 0.86, z * r];
    },
    (u, v) => {
      const [x, y, z] = direction(u, v);
      const top = ridge(x, y, z);
      const light = (0.46 + 0.5 * smoothRamp(0, 0.7, v)) * (0.62 + 0.62 * top);
      return { shade: grey(light), glow: (1 - top) * 0.8 };
    },
    true,
  );
  return sketch.build();
}

/** Cluster of tube sponges with open, dark mouths. */
function createTubes(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const pipes = 7;
  for (let i = 0; i < pipes; i += 1) {
    const turn = i * 2.4;
    const away = i === 0 ? 0 : 0.15 + 0.035 * i;
    const height = 1.24 - i * 0.11 + hashUnit(i, 1, 31) * 0.16;
    const width = 0.125 - i * 0.005;
    const from = sketch.vertexCount;
    const profile: [number, number][] = [
      [width * 0.7, -0.05],
      [width * 0.86, height * 0.3],
      [width * 1.02, height * 0.65],
      [width * 1.16, height * 0.93],
      [width * 1.12, height],
      [width * 0.86, height * 0.985],
      [width * 0.66, height * 0.86],
      [0.001, height * 0.72],
    ];
    sketch.lathe(
      profile,
      pick(detail, 14, 8),
      (t) => {
        const inside = t > 0.8;
        const lip = smoothRamp(0.42, 0.62, t);
        return {
          shade: grey(inside ? 0.16 : 0.5 + 0.42 * t + 0.5 * lip),
          glow: inside ? 0.6 : lip,
        };
      },
      (angle, y) => 1 + 0.05 * Math.sin(angle * 5 + y * 3),
    );
    const lean = 0.16 + 0.035 * i;
    sketch.place(from, (point) => {
      const bend = lean * point.y * (0.7 + 0.3 * point.y);
      point.x += Math.cos(turn) * (away + (i === 0 ? 0.03 : bend));
      point.z += Math.sin(turn) * (away + (i === 0 ? 0.03 : bend));
    });
  }
  return sketch.build();
}

/** Sea fan: a flat lattice of thin branches that faces the current. */
function createFan(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const levels = pick(detail, 5, 4);
  const grow = (
    x: number,
    y: number,
    angle: number,
    length: number,
    width: number,
    level: number,
    seed: number,
  ): void => {
    const bend = angle + (hashUnit(seed, 1, 41) - 0.5) * 0.3;
    const endX = x + Math.sin(bend) * length;
    const endY = y + Math.cos(bend) * length;
    const relief = (px: number, py: number): number =>
      0.1 * Math.sin(px * 2.4) + 0.05 * Math.sin(py * 3.2);
    const place = (px: number, py: number): Vector3 =>
      new Vector3(px, py, relief(px, py));
    sketch.tube(
      [
        place(x, y),
        place((x + endX) / 2 + Math.cos(bend) * 0.012, (y + endY) / 2),
        place(endX, endY),
      ],
      3,
      (t) => width * (1 - t * 0.25),
      (t) => {
        const height = (level + t) / (levels + 1);
        return {
          shade: grey(0.55 + height * 0.7),
          glow: height * height,
          sway: 0.05 * (y + (endY - y) * t) ** 2,
        };
      },
    );
    if (level >= levels) {
      return;
    }
    const forks = level < 2 ? 3 : 2;
    for (let i = 0; i < forks; i += 1) {
      const side = (i - (forks - 1) / 2) * (level === 0 ? 0.62 : 0.56);
      grow(
        endX,
        endY,
        angle * 0.92 + side + (hashUnit(seed, 5 + i, 41) - 0.5) * 0.16,
        length * (0.8 + hashUnit(seed, 9 + i, 41) * 0.16),
        Math.max(0.009, width * 0.7),
        level + 1,
        seed * 3 + i + 1,
      );
    }
  };
  grow(0, -0.05, 0, 0.3, 0.04, 0, 1);
  return sketch.build();
}

/** Sea anemone: a squat trunk under a crown of long, soft arms with bright tips. */
function createAnemone(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  sketch.lathe(
    [
      [0.3, -0.05],
      [0.25, 0.1],
      [0.27, 0.22],
      [0.33, 0.29],
      [0.26, 0.33],
      [0.001, 0.29],
    ],
    pick(detail, 16, 9),
    (t) => ({ shade: grey(0.4 + t * 0.4) }),
  );
  const arms = pick(detail, 46, 22);
  for (let i = 0; i < arms; i += 1) {
    const q = Math.sqrt((i + 0.5) / arms);
    const turn = i * 2.39996;
    const r = 0.05 + q * 0.26;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const length = 0.42 + hashUnit(i, 1, 51) * 0.2;
    const lean = 0.12 + q * 0.62;
    const curl = (hashUnit(i, 2, 51) - 0.5) * 0.24;
    sketch.tube(
      curve(
        [
          [c * r, 0.28, s * r],
          [
            c * (r + lean * length * 0.4) - s * curl * 0.4,
            0.28 + length * 0.55,
            s * (r + lean * length * 0.4) + c * curl * 0.4,
          ],
          [
            c * (r + lean * length) - s * curl,
            0.28 + length * (1.02 - q * 0.42),
            s * (r + lean * length) + c * curl,
          ],
        ],
        pick(detail, 4, 3),
      ),
      pick(detail, 5, 3),
      (t) => 0.032 * (1 - t * 0.3) + (t > 0.9 ? 0.01 : 0),
      (t) => ({
        shade: mixShade(grey(0.55), [1.35, 1.35, 1.35], t ** 1.5),
        glow: t * t,
        sway: 0.1 * t * t,
      }),
    );
  }
  return sketch.build();
}

/** Lettuce coral: a rosette of thin, ruffled leaves. */
function createLettuce(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const leaves = 11;
  for (let i = 0; i < leaves; i += 1) {
    const ring = i < 4 ? 0 : 1;
    const turn = i * 2.39996;
    const height = ring === 0 ? 0.78 : 0.56;
    const lean = ring === 0 ? 0.2 : 0.62;
    const width = ring === 0 ? 0.36 : 0.44;
    const from = sketch.vertexCount;
    sketch.sheet(
      pick(detail, 14, 7),
      pick(detail, 6, 3),
      (u, v) => {
        const side = (u - 0.5) * 2;
        const top = height * (1 - 0.32 * side * side);
        const ruffle =
          Math.sin(side * 7.5 + i * 1.9) * 0.085 * v * v +
          Math.sin(side * 17 + i) * 0.02 * v * v;
        return [
          side * width * (0.35 + 0.72 * Math.sin((v * Math.PI) / 1.7)),
          -0.05 + top * v,
          0.07 + lean * v * v * 0.8 - 0.16 * side * side * (1 - v) + ruffle,
        ];
      },
      (_u, v) => ({
        shade: grey(0.4 + 0.46 * v + 0.62 * smoothRamp(0.8, 1, v)),
        glow: smoothRamp(0.72, 1, v),
        sway: 0.012 * v * v,
      }),
    );
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    sketch.place(from, (point) => {
      const { x, z } = point;
      point.x = x * c + z * s;
      point.z = -x * s + z * c;
    });
  }
  return sketch.build();
}

/** Barrel sponge: a ribbed vase with a deep mouth. */
function createBarrel(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  sketch.lathe(
    [
      [0.34, -0.08],
      [0.46, 0.12],
      [0.58, 0.4],
      [0.62, 0.68],
      [0.58, 0.94],
      [0.52, 1.06],
      [0.43, 1.05],
      [0.36, 0.9],
      [0.24, 0.6],
      [0.001, 0.5],
    ],
    pick(detail, 48, 20),
    (t, angle) => {
      const rib = 0.5 + 0.5 * Math.cos(angle * 12);
      const inside = t > 0.7;
      return {
        shade: grey(inside ? 0.2 : (0.44 + 0.62 * t) * (0.66 + 0.5 * rib)),
        glow: inside ? 0.5 : smoothRamp(0.45, 0.6, t) * 0.7,
      };
    },
    (angle, y) => 1 + 0.085 * Math.cos(angle * 12) * smoothRamp(1.1, 0.8, y),
  );
  return sketch.build();
}

/** Giant clam, gaping at the light, with a wavy mantle and a pearl. */
function createClam(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const columns = pick(detail, 40, 18);
  const shell = (upper: boolean): void => {
    const from = sketch.vertexCount;
    const wave = (u: number): number => Math.cos((u - 0.5) * Math.PI * 10);
    const point = (
      u: number,
      v: number,
      inset: number,
    ): [number, number, number] => {
      // Triangles face down when `u` runs to the right, so the upper shell runs to the left.
      const angle = (upper ? 0.5 - u : u - 0.5) * Math.PI * 1.05;
      const fan = Math.sin((v * Math.PI) / 2);
      const r = (0.86 - inset) * fan * (1 + 0.04 * wave(u) * v);
      return [
        Math.sin(angle) * r * 1.1,
        (1 - Math.cos((v * Math.PI) / 2) ** 0.8) * -0.02 +
          Math.sin(v * Math.PI) * (0.3 - inset) +
          0.08 * wave(u) * v ** 3 * (upper ? 1 : -1),
        Math.cos(angle) * r - 0.34,
      ];
    };
    const rows = pick(detail, 8, 4);
    sketch.sheet(
      columns,
      rows,
      (u, v) => point(u, v, 0),
      (u, v) => ({
        shade: grey((0.62 + 0.3 * v) * (0.84 + 0.2 * wave(u))),
      }),
    );
    // Soft mantle inside the shell.
    sketch.sheet(
      columns,
      rows,
      (u, v) => {
        const [x, y, z] = point(1 - u, v, 0.07);
        return [x, y - 0.03, z];
      },
      (u, v) => ({
        shade: mixShade(
          [1.25, 1.15, 1.2],
          [0.35, 0.75, 1.45],
          smoothRamp(0.55, 0.95, v) * (0.75 + 0.25 * wave(1 - u)),
        ),
        glow: smoothRamp(0.6, 1, v),
      }),
    );
    const gape = upper ? -0.62 : 0.1;
    const cos = Math.cos(gape);
    const sin = Math.sin(gape);
    sketch.place(from, (p) => {
      const y = upper ? p.y : -p.y;
      const z = p.z + 0.34;
      p.y = y * cos - z * sin + 0.27;
      p.z = y * sin + z * cos - 0.34;
    });
  };
  shell(true);
  shell(false);
  const pearlFrom = sketch.vertexCount;
  sketch.sheet(
    pick(detail, 16, 8),
    pick(detail, 10, 6),
    (u, v) => {
      const pitch = (v - 0.5) * Math.PI;
      const angle = -u * TAU;
      return [
        Math.cos(angle) * Math.cos(pitch) * 0.16,
        Math.sin(pitch) * 0.16,
        Math.sin(angle) * Math.cos(pitch) * 0.16,
      ];
    },
    () => ({ shade: [1.7, 1.65, 1.75], glow: 0.7 }),
    true,
  );
  sketch.place(pearlFrom, (p) => {
    p.y += 0.24;
    p.z += 0.1;
  });
  return sketch.build();
}

/** Coiled logarithmic nautilus shell with ribbed growth chambers, resting on the sand. */
function createNautilus(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const steps = pick(detail, 44, 24);
  const sides = pick(detail, 12, 8);
  const turns = 1.9;
  const path: Vector3[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = t * turns * TAU;
    const spiralR = 0.05 + 0.52 * t ** 1.45;
    const tubeR = 0.035 + 0.145 * t * t;
    path.push(
      new Vector3(
        Math.cos(angle) * spiralR,
        tubeR * 0.82,
        Math.sin(angle) * spiralR,
      ),
    );
  }
  sketch.tube(
    path,
    sides,
    (t) => 0.035 + 0.145 * t * t,
    (t) => {
      const band = 0.5 + 0.5 * Math.cos(t * 28);
      return {
        shade: mixShade(
          [0.72, 0.54, 0.34],
          [1.06, 0.98, 0.84],
          0.35 + 0.65 * band,
        ),
        u: t,
        v: 0.5 + 0.5 * band,
      };
    },
  );
  return sketch.build();
}

/** Flat blade from the seabed upwards that leans and tapers to a point. */
function addBlade(
  sketch: MeshSketch,
  spec: {
    readonly x: number;
    readonly z: number;
    readonly turn: number;
    readonly height: number;
    readonly width: number;
    readonly lean: number;
    readonly rows: number;
    readonly trait: (v: number) => SurfaceTrait;
  },
): void {
  const c = Math.cos(spec.turn);
  const s = Math.sin(spec.turn);
  sketch.sheet(
    1,
    spec.rows,
    (u, v) => {
      const across = (u - 0.5) * spec.width * (1 - v ** 2.4 * 0.94);
      const away = spec.lean * v * v;
      return [
        spec.x + across * c + away * s,
        -0.04 + spec.height * v * (1 - 0.12 * spec.lean * v),
        spec.z - across * s + away * c,
      ];
    },
    (_u, v) => spec.trait(v),
  );
}

/** Tuft of seagrass, about 0.7 high. */
function createSeagrass(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const blades = pick(detail, 17, 8);
  for (let i = 0; i < blades; i += 1) {
    const turn = i * 2.39996;
    const r = 0.3 * Math.sqrt((i + 0.5) / blades);
    const height = 0.4 + hashUnit(i, 1, 61) * 0.36;
    addBlade(sketch, {
      x: Math.cos(turn) * r,
      z: Math.sin(turn) * r,
      turn: turn + hashUnit(i, 2, 61) * 2,
      height,
      width: 0.055 + hashUnit(i, 3, 61) * 0.025,
      lean: 0.08 + hashUnit(i, 4, 61) * 0.22,
      rows: pick(detail, 4, 3),
      trait: (v) => ({
        shade: mixShade([0.3, 0.36, 0.34], [1.35, 1.3, 0.95], v),
        glow: v * v * 0.6,
        sway: 0.2 * v * v * height,
      }),
    });
  }
  return sketch.build();
}

/** Giant kelp of height 1: a thin stalk with long, wavy leaves on alternating sides. */
function createKelp(detail: ReefDetail): BufferGeometry {
  const sketch = new MeshSketch();
  const stalk = (y: number): [number, number] => [
    0.035 * Math.sin(y * 5.1),
    0.03 * Math.sin(y * 4.3 + 1),
  ];
  const sway = (y: number): number => 0.9 * y * y;
  const steps = pick(detail, 10, 6);
  sketch.tube(
    Array.from({ length: steps + 1 }, (_, i) => {
      const y = i / steps;
      const [x, z] = stalk(y);
      return new Vector3(x, y - 0.01, z);
    }),
    pick(detail, 5, 3),
    (t) => 0.0085 * (1 - t * 0.6),
    (t) => ({ shade: [0.55, 0.5, 0.34], sway: sway(t) }),
  );
  const leaves = pick(detail, 22, 13);
  for (let i = 0; i < leaves; i += 1) {
    const y = 0.1 + (i / leaves) * 0.88;
    const [x, z] = stalk(y);
    const turn = i * 2.2 + hashUnit(i, 1, 71) * 0.7;
    const length = 0.24 * (1 - 0.35 * y) + hashUnit(i, 2, 71) * 0.06;
    const width = 0.058;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    sketch.sheet(
      2,
      pick(detail, 6, 4),
      (u, v) => {
        const side = (u - 0.5) * 2;
        const half = width * 0.5 * Math.sin(Math.PI * (0.06 + 0.94 * v) ** 0.7);
        const out = length * Math.sin(v * 1.35) * 0.8;
        const wave = Math.sin(v * 11 + i) * 0.012 * Math.abs(side);
        const across = side * half;
        return [
          x + c * out - s * across,
          y +
            length * (0.75 * v - 0.62 * v * v) +
            wave -
            Math.abs(side) * 0.006,
          z + s * out + c * across,
        ];
      },
      (u, v) => {
        const rib = 1 - Math.abs(u - 0.5) * 2;
        return {
          shade: mixShade(
            [0.62, 0.66, 0.42],
            [1.34, 1.24, 0.72],
            v * 0.7 + rib * 0.3,
          ),
          glow: v * 0.6,
          sway: sway(y) + 0.1 * v * v,
        };
      },
    );
  }
  return sketch.build();
}

/** Sculpt one kind of reef prop. It stands on y = 0 and is about one unit wide or high. */
export function createReefPropGeometry(
  kind: ReefPropKind,
  detail: ReefDetail,
): BufferGeometry {
  switch (kind) {
    case "boulder":
      return sculptRock(
        pick(detail, 40, 18),
        pick(detail, 18, 9),
        3,
        15,
        0.2,
        0.82,
      );
    case "crag":
      return sculptRock(
        pick(detail, 44, 18),
        pick(detail, 26, 12),
        8,
        19,
        0.3,
        1.45,
      );
    case "cobble":
      return sculptRock(
        pick(detail, 14, 9),
        pick(detail, 7, 5),
        5,
        9,
        0.15,
        0.6,
      );
    case "staghorn":
      return createStaghorn(detail);
    case "table":
      return createTable(detail);
    case "brain":
      return createBrain(detail);
    case "tubes":
      return createTubes(detail);
    case "fan":
      return createFan(detail);
    case "anemone":
      return createAnemone(detail);
    case "lettuce":
      return createLettuce(detail);
    case "barrel":
      return createBarrel(detail);
    case "clam":
      return createClam(detail);
    case "nautilus":
      return createNautilus(detail);
    case "seagrass":
      return createSeagrass(detail);
    case "kelp":
      return createKelp(detail);
  }
}
