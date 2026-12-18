import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  SphereGeometry,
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
): EyeRig {
  const root = new Group();
  const sclera = new Mesh(
    new SphereGeometry(radius, 20, 14),
    material({ role: "eye", color: "#ffffff", gloss: 0.8 }),
  );
  const gaze = new Group();
  const pupil = new Mesh(
    new SphereGeometry(radius * 0.56, 16, 12),
    material({ role: "eye", color: "#0b0a14", gloss: 1 }),
  );
  pupil.position.x = radius * 0.6;
  const glint = new Mesh(
    new SphereGeometry(radius * 0.17, 8, 6),
    material({ role: "glint", color: "#ffffff", gloss: 1 }),
  );
  glint.position.set(radius * 1.06, radius * 0.3, -radius * 0.22);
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
