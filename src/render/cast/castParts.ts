import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  SphereGeometry,
  Vector3,
  type BufferAttribute,
  type Object3D,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { CastMaterialFactory, CastPose } from "./castModel.js";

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
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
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
      each((i, x, y, z) => {
        place(x, y, z, point);
        position.setXYZ(i, point.x, point.y, point.z);
      });
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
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
