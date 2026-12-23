import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";

/** Linear colour that multiplies the tint of an instance. Values above 1 brighten it. */
export type Shade = readonly [number, number, number];

/** What a sculpted surface tells the reef materials besides its shape. */
export interface SurfaceTrait {
  readonly shade: Shade;
  /** How strongly its own colour shines where the biome glows: up to 1, above it for lava. */
  readonly glow?: number;
  /** How far the current carries this point, in world units. */
  readonly sway?: number;
}

function hashCell(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x, 374761393) +
    Math.imul(y, 668265263) +
    Math.imul(z, 2147483647) +
    Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Repeatable random number from 0 to 1 for a pair of integers. */
export function hashUnit(a: number, b: number, seed: number): number {
  return hashCell(a | 0, b | 0, 7, seed | 0);
}

/** Smooth 3D value noise from -1 to 1. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  const u = ease(x - x0);
  const v = ease(y - y0);
  const w = ease(z - z0);
  const along = (dy: number, dz: number): number => {
    const a = hashCell(x0, y0 + dy, z0 + dz, seed);
    return a + (hashCell(x0 + 1, y0 + dy, z0 + dz, seed) - a) * u;
  };
  const near = along(0, 0) + (along(1, 0) - along(0, 0)) * v;
  const far = along(0, 1) + (along(1, 1) - along(0, 1)) * v;
  return (near + (far - near) * w) * 2 - 1;
}

/** Layers of `noise3`, each twice as fine and half as strong as the one before. */
export function fractalNoise3(
  x: number,
  y: number,
  z: number,
  octaves: number,
  seed = 0,
): number {
  let sum = 0;
  let strength = 0.5;
  let total = 0;
  let scale = 1;
  for (let i = 0; i < octaves; i += 1) {
    sum += noise3(x * scale, y * scale, z * scale, seed + i * 17) * strength;
    total += strength;
    strength *= 0.5;
    scale *= 2.03;
  }
  return total > 0 ? sum / total : 0;
}

export function smoothRamp(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function mixShade(a: Shade, b: Shade, t: number): Shade {
  const k = Math.min(1, Math.max(0, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

export const grey = (value: number): Shade => [value, value, value];

const WHITE: SurfaceTrait = { shade: grey(1) };

/**
 * Collects sculpted surfaces into one indexed, smooth-shaded mesh. Besides position and
 * normal, every vertex has a `color` that multiplies the instance tint, and a `uv` that
 * holds glow (x) and sway (y) for the reef materials.
 */
export class MeshSketch {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly traits: number[] = [];
  private readonly indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  vertex(x: number, y: number, z: number, trait: SurfaceTrait = WHITE): number {
    const index = this.vertexCount;
    this.positions.push(x, y, z);
    this.colors.push(...trait.shade);
    this.traits.push(trait.glow ?? 0, trait.sway ?? 0);
    return index;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  /**
   * Grid of `columns` x `rows` cells over `at(u, v)`, with u and v from 0 to 1. The front
   * faces where u runs right and v runs up. `closed` joins the last column to the first.
   */
  sheet(
    columns: number,
    rows: number,
    at: (u: number, v: number) => readonly [number, number, number],
    trait: (u: number, v: number) => SurfaceTrait,
    closed = false,
  ): void {
    const first = this.vertexCount;
    const across = closed ? columns : columns + 1;
    for (let j = 0; j <= rows; j += 1) {
      for (let i = 0; i < across; i += 1) {
        const u = i / columns;
        const v = j / rows;
        const [x, y, z] = at(u, v);
        this.vertex(x, y, z, trait(u, v));
      }
    }
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < columns; i += 1) {
        const next = (i + 1) % across;
        const a = first + j * across + i;
        const b = first + j * across + next;
        const c = a + across;
        const d = b + across;
        this.triangle(a, b, d);
        this.triangle(a, d, c);
      }
    }
  }

  /** Round limb through `path` with a rounded tip. */
  tube(
    path: readonly Vector3[],
    sides: number,
    radius: (t: number) => number,
    trait: (t: number) => SurfaceTrait,
  ): void {
    const last = path.length - 1;
    const start = path[0];
    const end = path[last];
    if (start === undefined || end === undefined || last < 1) {
      return;
    }
    const first = this.vertexCount;
    const tangent = new Vector3();
    const before = new Vector3();
    const side = new Vector3();
    const up = new Vector3();
    for (let i = 0; i <= last; i += 1) {
      const point = path[i] ?? end;
      tangent
        .copy(path[Math.min(last, i + 1)] ?? end)
        .sub(path[Math.max(0, i - 1)] ?? start)
        .normalize();
      if (i === 0) {
        side.set(
          Math.abs(tangent.y) > 0.9 ? 1 : 0,
          Math.abs(tangent.y) > 0.9 ? 0 : 1,
          0,
        );
      }
      // Carry the frame along without letting it twist.
      side.addScaledVector(tangent, -side.dot(tangent)).normalize();
      up.crossVectors(tangent, side);
      before.copy(tangent);
      const t = i / last;
      const r = radius(t);
      const surface = trait(t);
      for (let k = 0; k < sides; k += 1) {
        const angle = (k / sides) * Math.PI * 2;
        const c = Math.cos(angle) * r;
        const s = Math.sin(angle) * r;
        this.vertex(
          point.x + side.x * c + up.x * s,
          point.y + side.y * c + up.y * s,
          point.z + side.z * c + up.z * s,
          surface,
        );
      }
    }
    for (let i = 0; i < last; i += 1) {
      for (let k = 0; k < sides; k += 1) {
        const a = first + i * sides + k;
        const b = first + i * sides + ((k + 1) % sides);
        this.triangle(a, b, b + sides);
        this.triangle(a, b + sides, a + sides);
      }
    }
    const tip = this.vertex(
      end.x + before.x * radius(1) * 0.8,
      end.y + before.y * radius(1) * 0.8,
      end.z + before.z * radius(1) * 0.8,
      trait(1),
    );
    const ring = first + last * sides;
    for (let k = 0; k < sides; k += 1) {
      this.triangle(ring + k, ring + ((k + 1) % sides), tip);
    }
  }

  /** Surface of revolution around the Y axis. `profile` runs from the foot upwards. */
  lathe(
    profile: readonly (readonly [radius: number, height: number])[],
    sides: number,
    trait: (t: number, angle: number) => SurfaceTrait,
    swell: (angle: number, height: number) => number = () => 1,
  ): void {
    const rows = profile.length - 1;
    this.sheet(
      sides,
      rows,
      (u, v) => {
        const [r, y] = profile[Math.round(v * rows)] ?? [0, 0];
        const angle = -u * Math.PI * 2;
        const reach = r * swell(angle, y);
        return [Math.cos(angle) * reach, y, Math.sin(angle) * reach];
      },
      (u, v) => trait(v, -u * Math.PI * 2),
      true,
    );
  }

  /** Stone block with rounded edges, centred on `at` and turned by `yaw` and `tilt`. */
  block(
    size: readonly [number, number, number],
    at: readonly [number, number, number],
    bevel: number,
    shade: (nx: number, ny: number, nz: number) => Shade,
    yaw = 0,
    tilt = 0,
    glow = 0,
  ): void {
    const half = size.map((s) => s / 2) as [number, number, number];
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const cosTilt = Math.cos(tilt);
    const sinTilt = Math.sin(tilt);
    for (let axis = 0; axis < 3; axis += 1) {
      for (const sign of [-1, 1]) {
        const first = this.vertexCount;
        const uAxis = (axis + 1) % 3;
        const vAxis = (axis + 2) % 3;
        const stops = (a: number): number[] => {
          const edge = half[a as 0 | 1 | 2];
          return [-edge, -edge + bevel, edge - bevel, edge];
        };
        for (const v of stops(vAxis)) {
          for (const u of stops(uAxis)) {
            const p: [number, number, number] = [0, 0, 0];
            p[axis as 0 | 1 | 2] = sign * half[axis as 0 | 1 | 2];
            p[uAxis as 0 | 1 | 2] = u;
            p[vAxis as 0 | 1 | 2] = v;
            // Pull corners onto a ball of radius `bevel` around the inner box.
            const core = p.map((value, i) => {
              const limit = half[i as 0 | 1 | 2] - bevel;
              return Math.min(limit, Math.max(-limit, value));
            }) as [number, number, number];
            const n = new Vector3(
              p[0] - core[0],
              p[1] - core[1],
              p[2] - core[2],
            ).normalize();
            const x = core[0] + n.x * bevel;
            const y = core[1] + n.y * bevel;
            const z = core[2] + n.z * bevel;
            const ty = y * cosTilt - z * sinTilt;
            const tz = y * sinTilt + z * cosTilt;
            this.vertex(
              at[0] + x * cosYaw + tz * sinYaw,
              at[1] + ty,
              at[2] - x * sinYaw + tz * cosYaw,
              { shade: shade(n.x, n.y, n.z), glow },
            );
          }
        }
        for (let j = 0; j < 3; j += 1) {
          for (let i = 0; i < 3; i += 1) {
            const a = first + j * 4 + i;
            if (sign > 0) {
              this.triangle(a, a + 1, a + 5);
              this.triangle(a, a + 5, a + 4);
            } else {
              this.triangle(a, a + 5, a + 1);
              this.triangle(a, a + 4, a + 5);
            }
          }
        }
      }
    }
  }

  /** Move every vertex added since `from`. */
  place(from: number, move: (point: Vector3) => void): void {
    const point = new Vector3();
    for (let i = from; i < this.vertexCount; i += 1) {
      point.fromArray(this.positions, i * 3);
      move(point);
      point.toArray(this.positions, i * 3);
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(this.positions, 3),
    );
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(this.traits, 2));
    geometry.setIndex(this.indices);
    weldNormals(geometry);
    return geometry;
  }
}

/** Smooth normals that also match where separate sheets share an edge. */
function weldNormals(geometry: BufferGeometry): void {
  geometry.computeVertexNormals();
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const shared = new Map<string, number[]>();
  for (let i = 0; i < position.count; i += 1) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)]
      .map((value) => Math.round(value * 2e3))
      .join();
    const group = shared.get(key);
    if (group === undefined) {
      shared.set(key, [i]);
    } else {
      group.push(i);
    }
  }
  const sum = new Vector3();
  const one = new Vector3();
  for (const group of shared.values()) {
    if (group.length < 2) continue;
    sum.set(0, 0, 0);
    for (const i of group) {
      sum.add(one.fromBufferAttribute(normal, i));
    }
    // The two sides of a leaf cancel out, and keep their own normals.
    if (sum.length() < 0.2 * group.length) continue;
    sum.normalize();
    for (const i of group) {
      normal.setXYZ(i, sum.x, sum.y, sum.z);
    }
  }
}
