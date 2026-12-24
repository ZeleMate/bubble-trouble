import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  Sphere,
  SphereGeometry,
  Vector3,
  type BufferAttribute,
  type Object3D,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { CastMaterialFactory, CastPose } from "./castModel.js";

/**
 * Compute smooth vertex normals in place without per-triangle Vector3 allocations.
 * Uses the exact same `(pC - pB) × (pA - pB)` winding as Three.js's
 * `BufferGeometry.computeVertexNormals()` and falls back for non-indexed buffers.
 */
export function computeVertexNormalsFast(geometry: BufferGeometry): void {
  const index = geometry.getIndex();
  const posAttr = geometry.getAttribute("position") as
    BufferAttribute | undefined;
  if (
    index === null ||
    posAttr === undefined ||
    !(posAttr.array instanceof Float32Array) ||
    !(index.array instanceof Uint16Array || index.array instanceof Uint32Array)
  ) {
    geometry.computeVertexNormals();
    return;
  }

  let normalAttr = geometry.getAttribute("normal") as
    BufferAttribute | undefined;
  if (
    normalAttr?.count !== posAttr.count ||
    !(normalAttr.array instanceof Float32Array)
  ) {
    normalAttr = new Float32BufferAttribute(
      new Float32Array(posAttr.count * 3),
      3,
    );
    geometry.setAttribute("normal", normalAttr);
  }

  const pos = posAttr.array;
  const idx = index.array;
  const norm = normalAttr.array;
  norm.fill(0);

  for (let i = 0, il = idx.length; i < il; i += 3) {
    const a = idx[i] ?? 0;
    const b = idx[i + 1] ?? 0;
    const c = idx[i + 2] ?? 0;
    const a3 = a * 3;
    const b3 = b * 3;
    const c3 = c * 3;

    const pAx = pos[a3] ?? 0;
    const pAy = pos[a3 + 1] ?? 0;
    const pAz = pos[a3 + 2] ?? 0;
    const pBx = pos[b3] ?? 0;
    const pBy = pos[b3 + 1] ?? 0;
    const pBz = pos[b3 + 2] ?? 0;
    const pCx = pos[c3] ?? 0;
    const pCy = pos[c3 + 1] ?? 0;
    const pCz = pos[c3 + 2] ?? 0;

    const cbx = pCx - pBx;
    const cby = pCy - pBy;
    const cbz = pCz - pBz;
    const abx = pAx - pBx;
    const aby = pAy - pBy;
    const abz = pAz - pBz;

    const nx = cby * abz - cbz * aby;
    const ny = cbz * abx - cbx * abz;
    const nz = cbx * aby - cby * abx;

    norm[a3] = (norm[a3] ?? 0) + nx;
    norm[a3 + 1] = (norm[a3 + 1] ?? 0) + ny;
    norm[a3 + 2] = (norm[a3 + 2] ?? 0) + nz;

    norm[b3] = (norm[b3] ?? 0) + nx;
    norm[b3 + 1] = (norm[b3 + 1] ?? 0) + ny;
    norm[b3 + 2] = (norm[b3 + 2] ?? 0) + nz;

    norm[c3] = (norm[c3] ?? 0) + nx;
    norm[c3 + 1] = (norm[c3 + 1] ?? 0) + ny;
    norm[c3 + 2] = (norm[c3 + 2] ?? 0) + nz;
  }

  for (let i = 0, il = norm.length; i < il; i += 3) {
    const nx = norm[i] ?? 0;
    const ny = norm[i + 1] ?? 0;
    const nz = norm[i + 2] ?? 0;
    // Math.hypot would be right too, but it is several times slower.
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len > 0) {
      const inv = 1 / len;
      norm[i] = nx * inv;
      norm[i + 1] = ny * inv;
      norm[i + 2] = nz * inv;
    }
  }

  normalAttr.needsUpdate = true;
}

/** Unit sphere with shared seam and pole vertices, so deformed bodies shade without a seam. */
export function createWeldedSphere(
  widthSegments: number,
  heightSegments: number,
): BufferGeometry {
  const sphere = new SphereGeometry(1, widthSegments, heightSegments);
  sphere.deleteAttribute("uv");
  sphere.deleteAttribute("normal");
  const welded = mergeVertices(sphere, 1e-4);
  sphere.dispose();
  welded.computeVertexNormals();
  return welded;
}

export interface FinSpec {
  readonly ribs: number;
  readonly length: number;
  /** Opening angle in radians. */
  readonly spread: number;
  readonly rootColor: string;
  readonly tipColor: string;
  /** Depth of the notches between ribs, from 0 to 1. */
  readonly scallop: number;
}

/** Ribbed fan in the XY plane with its root at the origin, opening along -X. */
export function createFinGeometry(spec: FinSpec): BufferGeometry {
  const segments = spec.ribs * 6;
  const rings = 6;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const root = new Color(spec.rootColor);
  const tip = new Color(spec.tipColor);
  for (let i = 0; i <= segments; i += 1) {
    const u = i / segments;
    const angle = (u - 0.5) * spec.spread;
    const rib = Math.abs(Math.sin(u * spec.ribs * Math.PI));
    const reach =
      spec.length *
      (1 - spec.scallop * (1 - rib)) *
      (1 - 0.36 * Math.abs(u - 0.5));
    for (let j = 0; j <= rings; j += 1) {
      const q = j / rings;
      positions.push(
        -Math.cos(angle) * reach * q,
        Math.sin(angle) * reach * q,
        (rib - 0.5) * 0.07 * q,
      );
      const color = root
        .clone()
        .lerp(tip, q)
        .multiplyScalar(0.72 + 0.36 * rib);
      colors.push(color.r, color.g, color.b);
    }
  }
  const stride = rings + 1;
  for (let i = 0; i < segments; i += 1) {
    for (let j = 0; j < rings; j += 1) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Eyeball looking along +X, with a moving pupil and two eyelids. */
export interface EyeRig {
  readonly root: Group;
  /** `side` is 1 for the creature's right eye (+Z) and -1 for its left, so tilts mirror. */
  set(pose: CastPose, side: 1 | -1): void;
}

export function createEyeRig(
  radius: number,
  lidColor: string,
  material: CastMaterialFactory,
  look: { readonly color?: string; readonly slit?: boolean } = {},
): EyeRig {
  const root = new Group();
  const sclera = new Mesh(
    new SphereGeometry(radius, 20, 14),
    material({ role: "eye", color: look.color ?? "#ffffff", gloss: 0.8 }),
  );
  const gaze = new Group();
  const pupil = new Mesh(
    new SphereGeometry(radius * 0.56, 16, 12),
    material({ role: "eye", color: "#0b0a14", gloss: 1 }),
  );
  pupil.position.x = radius * 0.6;
  if (look.slit === true) {
    pupil.scale.set(1, 1.35, 0.42);
  }
  const glint = new Mesh(
    new SphereGeometry(radius * 0.17, 8, 6),
    material({ role: "glint", color: "#ffffff", gloss: 1 }),
  );
  // Flat against the pupil, so it never shows as a bead from the side.
  glint.position.set(radius * 1.08, radius * 0.24, -radius * 0.2);
  glint.scale.x = 0.3;
  glint.userData.pupil = { x: pupil.position.x, radius: radius * 0.56 };
  gaze.add(pupil, glint);

  const lidMaterial = material({ role: "skin", color: lidColor, gloss: 0.35 });
  const upper = new Mesh(
    new SphereGeometry(radius * 1.1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    lidMaterial,
  );
  const upperTilt = new Group();
  upperTilt.add(upper);
  const lower = new Mesh(
    new SphereGeometry(
      radius * 1.08,
      20,
      8,
      0,
      Math.PI * 2,
      Math.PI / 2,
      Math.PI / 2,
    ),
    lidMaterial,
  );
  root.add(sclera, gaze, upperTilt, lower);

  return {
    root,
    set(pose, side) {
      upper.rotation.z = -0.1 + pose.lid * 1.15;
      lower.rotation.z = 0.12 - pose.lid * 0.75;
      upperTilt.rotation.x = pose.lidTilt * side;
      gaze.rotation.set(0, pose.gazeX, pose.gazeY);
    },
  };
}

export interface TentacleSpec {
  readonly rootRadius: number;
  readonly tipRadius: number;
  readonly rootColor: string;
  readonly tipColor: string;
  readonly segments?: number;
  readonly sides?: number;
  readonly gloss?: number;
}

/** Tapered tube that can follow any curve, for tentacles, feelers and pincers. */
export interface Tentacle {
  readonly mesh: Mesh;
  /** Lay the tube along `curve`, where `t` runs from 0 at the root to 1 at the tip. */
  bend(curve: (t: number, out: Vector3) => void): void;
}

const ALONG = new Vector3();
const SIDE = new Vector3();
const OVER = new Vector3();

export function createTentacle(
  spec: TentacleSpec,
  material: CastMaterialFactory,
): Tentacle {
  const { segments = 12, sides = 8 } = spec;
  const geometry = new BufferGeometry();
  const colors: number[] = [];
  const indices: number[] = [];
  const root = new Color(spec.rootColor);
  const tip = new Color(spec.tipColor);
  for (let i = 0; i <= segments; i += 1) {
    const color = root.clone().lerp(tip, i / segments);
    for (let j = 0; j < sides; j += 1) {
      colors.push(color.r, color.g, color.b);
      if (i < segments) {
        const a = i * sides + j;
        const b = i * sides + ((j + 1) % sides);
        indices.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  }
  const position = new Float32BufferAttribute(
    new Float32Array((segments + 1) * sides * 3),
    3,
  );
  geometry.setAttribute("position", position);
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const points = Array.from({ length: segments + 1 }, () => new Vector3());
  const mesh = new Mesh(
    geometry,
    material({
      role: "skin",
      color: spec.rootColor,
      gloss: spec.gloss ?? 0.6,
      vertexColors: true,
    }),
  );
  // The curve moves every pose, so a box worked out once would be wrong later.
  mesh.frustumCulled = false;
  return {
    mesh,
    bend(curve) {
      points.forEach((point, i) => {
        curve(i / segments, point);
      });
      SIDE.set(0, 0, 1);
      points.forEach((point, i) => {
        ALONG.copy(points[Math.min(segments, i + 1)] ?? point)
          .sub(points[Math.max(0, i - 1)] ?? point)
          .normalize();
        // Carry the side direction along the curve, so the tube never twists.
        SIDE.addScaledVector(ALONG, -SIDE.dot(ALONG));
        if (SIDE.lengthSq() < 1e-6) {
          SIDE.set(ALONG.y, -ALONG.x, 0);
        }
        SIDE.normalize();
        OVER.crossVectors(ALONG, SIDE);
        const t = i / segments;
        // The last ring closes to a point.
        const radius =
          i === segments
            ? 0.001
            : spec.rootRadius + (spec.tipRadius - spec.rootRadius) * t;
        for (let j = 0; j < sides; j += 1) {
          const angle = (j / sides) * Math.PI * 2;
          const c = Math.cos(angle) * radius;
          const s = Math.sin(angle) * radius;
          position.setXYZ(
            i * sides + j,
            point.x + SIDE.x * c + OVER.x * s,
            point.y + SIDE.y * c + OVER.y * s,
            point.z + SIDE.z * c + OVER.z * s,
          );
        }
      });
      position.needsUpdate = true;
      computeVertexNormalsFast(geometry);
    },
  };
}

const UP = new Vector3(0, 1, 0);

/** Stretch a 1-unit tall mesh between two points, for jointed legs and arms. */
export function spanLimb(mesh: Mesh, from: Vector3, to: Vector3): void {
  ALONG.copy(to).sub(from);
  const length = ALONG.length();
  mesh.position.copy(from).addScaledVector(ALONG, 0.5);
  mesh.scale.y = length;
  mesh.quaternion.setFromUnitVectors(UP, ALONG.divideScalar(length));
}

/** The vertices of a body at rest, and a way to reshape them for each pose. */
export interface SoftBody {
  readonly geometry: BufferGeometry;
  /** Move every vertex; the callback gets its place on the unit sphere. */
  reshape(place: (x: number, y: number, z: number, out: Vector3) => void): void;
  /** Colour every vertex. Values above 1 look lit from inside. */
  paint(color: (x: number, y: number, z: number, out: Color) => void): void;
}

export function createSoftBody(
  widthSegments: number,
  heightSegments: number,
): SoftBody {
  const geometry = createWeldedSphere(widthSegments, heightSegments);
  const position = geometry.getAttribute("position") as BufferAttribute;
  const unit = Float32Array.from(position.array);
  const color = new Float32BufferAttribute(new Float32Array(unit.length), 3);
  geometry.setAttribute("color", color);
  const point = new Vector3();
  const shade = new Color();
  const each = (
    visit: (i: number, x: number, y: number, z: number) => void,
  ) => {
    for (let i = 0; i < position.count; i += 1) {
      visit(i, unit[i * 3] ?? 0, unit[i * 3 + 1] ?? 0, unit[i * 3 + 2] ?? 0);
    }
  };
  return {
    geometry,
    reshape(place) {
      const posArr = position.array as Float32Array;
      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < position.count; i += 1) {
        const o = i * 3;
        place(unit[o] ?? 0, unit[o + 1] ?? 0, unit[o + 2] ?? 0, point);
        const px = point.x;
        const py = point.y;
        const pz = point.z;
        posArr[o] = px;
        posArr[o + 1] = py;
        posArr[o + 2] = pz;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      position.needsUpdate = true;
      computeVertexNormalsFast(geometry);
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      let maxRadiusSq = 0;
      for (let i = 0; i < posArr.length; i += 3) {
        const dx = (posArr[i] ?? 0) - cx;
        const dy = (posArr[i + 1] ?? 0) - cy;
        const dz = (posArr[i + 2] ?? 0) - cz;
        const rSq = dx * dx + dy * dy + dz * dz;
        if (rSq > maxRadiusSq) maxRadiusSq = rSq;
      }
      geometry.boundingSphere ??= new Sphere();
      geometry.boundingSphere.center.set(cx, cy, cz);
      geometry.boundingSphere.radius = Math.sqrt(maxRadiusSq);
    },
    paint(paint) {
      each((i, x, y, z) => {
        paint(x, y, z, shade);
        color.setXYZ(i, shade.r, shade.g, shade.b);
      });
      color.needsUpdate = true;
    },
  };
}

/** Apply heading, lunge, squash, roll and size, plus the creature's own sway. */
export function placeBody(
  root: Object3D,
  body: Object3D,
  pose: CastPose,
  sway: {
    readonly x?: number;
    readonly y?: number;
    readonly roll?: number;
    readonly yaw?: number;
    readonly pitch?: number;
  } = {},
): void {
  const { scale, squash } = pose;
  const girth = scale * (1 - squash * 0.65);
  body.scale.set(scale * (1 + squash), girth, girth);
  body.rotation.set(
    pose.roll + (sway.roll ?? 0),
    sway.yaw ?? 0,
    sway.pitch ?? 0,
  );
  body.position.set(
    (sway.x ?? 0) * scale + pose.lunge,
    (sway.y ?? 0) * scale,
    0,
  );
  root.rotation.y = pose.heading;
}

/** Evenly spread unit directions over a sphere. */
export function fibonacciDirections(
  count: number,
): readonly (readonly [number, number, number])[] {
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const ring = Math.sqrt(1 - y * y);
    const angle = i * goldenAngle;
    return [Math.cos(angle) * ring, y, Math.sin(angle) * ring] as const;
  });
}
