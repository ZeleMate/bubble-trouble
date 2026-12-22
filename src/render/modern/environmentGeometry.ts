import {
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Float32BufferAttribute,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Curve,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Normalize and merge multiple geometries into a single non-indexed BufferGeometry
 * with matching `position`, `normal`, and `uv` attributes, disposing all inputs.
 */
export function normalizeAndMergeGeometries(
  parts: BufferGeometry[],
): BufferGeometry {
  const nonIndexedParts: BufferGeometry[] = [];
  try {
    for (const part of parts) {
      const flat = part.index === null ? part.clone() : part.toNonIndexed();
      const pos = flat.attributes.position;
      const count = pos?.count ?? 0;
      if (flat.attributes.normal === undefined) {
        flat.computeVertexNormals();
      }
      if (flat.attributes.uv === undefined) {
        flat.setAttribute(
          "uv",
          new Float32BufferAttribute(new Float32Array(count * 2), 2),
        );
      }
      // Strip extra attributes (e.g. tangent) so mergeGeometries never rejects mismatches.
      for (const attrName of Object.keys(flat.attributes)) {
        if (
          attrName !== "position" &&
          attrName !== "normal" &&
          attrName !== "uv"
        ) {
          flat.deleteAttribute(attrName);
        }
      }
      nonIndexedParts.push(flat);
    }
    const merged = mergeGeometries(nonIndexedParts, false);
    return merged;
  } finally {
    for (const p of parts) {
      p.dispose();
    }
    for (const p of nonIndexedParts) {
      p.dispose();
    }
  }
}

/**
 * Build a smooth parallel-transport Bishop-frame lofted tube along any 3D curve
 * (zero Frenet twist flips at inflections). Used for fins, horns and tails.
 */
export function createBishopLoftGeometry(
  curve: Curve<Vector3>,
  tubularSegments: number,
  radialSegments: number,
  radiusAtT: (t: number) => number,
): BufferGeometry {
  const tSegs = Math.max(2, Math.floor(tubularSegments));
  const rSegs = Math.max(3, Math.floor(radialSegments));

  const ringCount = tSegs + 1;
  const vertsPerRing = rSegs + 1;
  const positions = new Float32Array(ringCount * vertsPerRing * 3);
  const uvs = new Float32Array(ringCount * vertsPerRing * 2);
  const indices: number[] = [];

  const tangent = new Vector3();
  const prevTangent = curve.getTangentAt(0).normalize();
  const refAxis =
    Math.abs(prevTangent.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const normal = new Vector3().crossVectors(prevTangent, refAxis).normalize();
  const binormal = new Vector3();
  const rotQuat = new Quaternion();
  const crossAxis = new Vector3();
  const point = new Vector3();

  for (let i = 0; i <= tSegs; i += 1) {
    const t = i / tSegs;
    curve.getPointAt(t, point);
    curve.getTangentAt(t, tangent).normalize();

    if (i > 0) {
      crossAxis.crossVectors(prevTangent, tangent);
      const crossLen = crossAxis.length();
      if (crossLen > 1e-6) {
        crossAxis.divideScalar(crossLen);
        const dotVal = Math.max(-1, Math.min(1, prevTangent.dot(tangent)));
        const angle = Math.acos(dotVal);
        rotQuat.setFromAxisAngle(crossAxis, angle);
        normal.applyQuaternion(rotQuat).normalize();
      }
      prevTangent.copy(tangent);
    }

    binormal.crossVectors(tangent, normal).normalize();
    const radius = Math.max(0.002, radiusAtT(t));

    for (let j = 0; j <= rSegs; j += 1) {
      const u = j / rSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const vx = point.x + (normal.x * cosT + binormal.x * sinT) * radius;
      const vy = point.y + (normal.y * cosT + binormal.y * sinT) * radius;
      const vz = point.z + (normal.z * cosT + binormal.z * sinT) * radius;

      const idx = i * vertsPerRing + j;
      positions[idx * 3] = vx;
      positions[idx * 3 + 1] = vy;
      positions[idx * 3 + 2] = vz;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = t;
    }
  }

  for (let i = 0; i < tSegs; i += 1) {
    for (let j = 0; j < rSegs; j += 1) {
      const a = i * vertsPerRing + j;
      const b = (i + 1) * vertsPerRing + j;
      const c = (i + 1) * vertsPerRing + (j + 1);
      const d = i * vertsPerRing + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function deformPositions(
  geo: BufferGeometry,
  fn: (
    x: number,
    y: number,
    z: number,
    set: (nx: number, ny: number, nz: number) => void,
  ) => void,
): void {
  const pos = geo.attributes.position;
  if (pos === undefined) {
    return;
  }
  for (let i = 0; i < pos.count; i += 1) {
    fn(pos.getX(i), pos.getY(i), pos.getZ(i), (nx, ny, nz) => {
      pos.setXYZ(i, nx, ny, nz);
    });
  }
  geo.computeVertexNormals();
}

/** Half the thickness of a manta at `side` (0 = spine, 1 = wing tip) and `along` its chord. */
function mantaThickness(side: number, along: number): number {
  const chord = Math.sin(Math.PI * Math.min(1, Math.max(0, along)) ** 0.7);
  return (0.2 * Math.max(0, 1 - side) ** 1.8 + 0.018 * (1 - side)) * chord;
}

/**
 * Gliding manta ray, nose at +Z: a flat body that runs into swept, pointed wings, two horns
 * beside the mouth and a long thin tail. `uv.x` runs from wing tip to wing tip.
 */
export function createMantaGeometry(): BufferGeometry {
  const spanSteps = 12;
  const chordSteps = 6;
  const sheet = (sign: 1 | -1): BufferGeometry => {
    const geo = new PlaneGeometry(2, 1, spanSteps, chordSteps);
    deformPositions(geo, (x, y, _z, set) => {
      const side = Math.abs(x);
      const along = 0.5 - y;
      // The front edge sweeps back to the tip; the back edge curves in behind the wing.
      const front = 0.72 - 0.95 * side ** 1.7;
      const back = -0.62 + 0.42 * Math.sin(Math.PI * side ** 0.8) - 0.1 * side;
      set(
        x * 1.65,
        sign * mantaThickness(side, along) + 0.1 * side * side,
        front + (Math.min(back, front) - front) * along,
      );
    });
    if (sign < 0) {
      // Seen from below, so the triangles have to turn over.
      const index = geo.getIndex();
      for (let i = 0; index !== null && i < index.count; i += 3) {
        const first = index.getX(i);
        index.setX(i, index.getX(i + 1));
        index.setX(i + 1, first);
      }
      geo.computeVertexNormals();
    }
    return geo;
  };
  const horn = (side: 1 | -1): BufferGeometry =>
    createBishopLoftGeometry(
      new CatmullRomCurve3([
        new Vector3(side * 0.2, 0, 0.6),
        new Vector3(side * 0.24, -0.02, 0.82),
        new Vector3(side * 0.17, -0.04, 0.98),
      ]),
      3,
      4,
      (t) => 0.055 * (1 - t * 0.6),
    );
  const tail = createBishopLoftGeometry(
    new CatmullRomCurve3([
      new Vector3(0, 0, -0.55),
      new Vector3(0, 0.03, -1.3),
      new Vector3(0, -0.02, -2.1),
    ]),
    5,
    4,
    (t) => 0.045 * (1 - t * 0.85),
  );
  // Only the wings flap, so horns and tail sit on the spine.
  const spineParts = [horn(1), horn(-1), tail];
  spineParts.forEach(centreUv);
  return normalizeAndMergeGeometries([sheet(1), sheet(-1), ...spineParts]);
}

/** Give every corner `uv.x = 0.5`, the spine of an animal. */
function centreUv(geo: BufferGeometry): void {
  const uvs = geo.getAttribute("uv");
  for (let i = 0; i < uvs.count; i += 1) {
    uvs.setX(i, 0.5);
  }
}

/** Slim reef fish, nose at +Z: a body that tapers at both ends, a forked tail and fins. */
export function createReefFishGeometry(): BufferGeometry {
  const body = createBishopLoftGeometry(
    new CatmullRomCurve3([
      new Vector3(0, 0, 0.3),
      new Vector3(0, 0, 0),
      new Vector3(0, 0, -0.28),
    ]),
    7,
    6,
    (t) => 0.012 + 0.098 * Math.sin(Math.PI * t ** 0.72) ** 0.9,
  );
  // Taller than wide.
  body.scale(0.55, 1.05, 1);
  body.computeVertexNormals();

  // Flat fins, drawn from both sides.
  const fin = (points: readonly (readonly [number, number])[]): number[] => {
    const corners = points.map(([y, z]) => [0, y, z] as const);
    return [...corners, ...corners.toReversed()].flat();
  };
  const fins = new BufferGeometry();
  fins.setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        ...fin([
          [0, -0.24],
          [0.15, -0.44],
          [0.015, -0.34],
        ]),
        ...fin([
          [0, -0.24],
          [-0.015, -0.34],
          [-0.15, -0.44],
        ]),
        ...fin([
          [0.08, 0.1],
          [0.17, -0.08],
          [0.07, -0.13],
        ]),
      ],
      3,
    ),
  );
  fins.computeVertexNormals();
  return normalizeAndMergeGeometries([body, fins]);
}

/**
 * Fractured hexagonal basalt column rim framing the opened 3x3 molten magma caldera
 * beneath Abyssal Kraken without encroaching on walkable tiles at ±2.
 */
export function createCalderaRimGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const columnCount = 20;
  for (let i = 0; i < columnCount; i += 1) {
    const a = (i / columnCount) * Math.PI * 2 + 0.08;
    const isCorner = Math.abs(Math.sin(a * 2)) > 0.55;
    const rimDist = isCorner ? 1.56 : 1.44;
    const topRadius = 0.22 + (i % 3) * 0.045;
    const height = 0.42 + (i % 4) * 0.08;
    const col = new CylinderGeometry(
      topRadius * 0.86,
      topRadius * 1.16,
      height,
      6,
    );
    col.rotateY((i * Math.PI) / 5);
    col.rotateZ(Math.sin(a * 3) * 0.14);
    col.rotateX(Math.cos(a * 2) * 0.14);
    col.translate(
      Math.cos(a) * rimDist,
      -0.06 + (i % 3) * 0.065,
      Math.sin(a) * rimDist,
    );
    parts.push(col);
  }
  return normalizeAndMergeGeometries(parts);
}
