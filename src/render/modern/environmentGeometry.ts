import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DodecahedronGeometry,
  Float32BufferAttribute,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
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
 * (zero Frenet twist flips at inflections). Reusable for coral branches, arches, and tentacles.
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

/** Stepped carved stone temple plinth descending beneath the 16 × 11 dais into the abyssal drop-off. */
export function createTemplePlinthGeometry(): BufferGeometry {
  const tier1 = new BoxGeometry(17.8, 0.55, 12.8);
  tier1.translate(0, -0.32, 0);

  const tier2 = new BoxGeometry(19.4, 0.85, 14.4);
  tier2.translate(0, -1.02, 0);

  const tier3 = new BoxGeometry(21.4, 1.4, 16.4);
  tier3.translate(0, -2.14, 0);

  const tier4 = new BoxGeometry(23.8, 1.4, 18.8);
  tier4.translate(0, -3.5, 0);

  return normalizeAndMergeGeometries([tier1, tier2, tier3, tier4]);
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

/** Sculpted 360° abyssal seabed bowl surrounding the sunken cathedral dais (radius ~42). */
export function createAbyssalSeabedBowlGeometry(): BufferGeometry {
  const geo = new PlaneGeometry(84, 84, 16, 16);
  geo.rotateX(-Math.PI / 2);
  deformPositions(geo, (x, _y, z, set) => {
    const dist = Math.hypot(x / 1.15, z);
    const bowlRise = Math.min(2.6, Math.max(0, (dist - 12) * 0.085));
    const ripple =
      Math.sin(x * 0.24) * Math.cos(z * 0.24) * 0.35 +
      Math.sin(x * 0.11 + z * 0.17) * 0.28;
    set(x, -4.25 + bowlRise + ripple, z);
  });
  return geo;
}

/** Fluted ancient stone column with carved stepped plinth base and capital (unit height 1, y ∈ [0, 1]). */
export function createFlutedColumnGeometry(): BufferGeometry {
  const baseLower = new BoxGeometry(2.5, 0.07, 2.5);
  baseLower.translate(0, 0.035, 0);

  const baseTorus = new CylinderGeometry(0.95, 1.15, 0.06, 8);
  baseTorus.translate(0, 0.1, 0);

  const shaft = new CylinderGeometry(0.68, 0.82, 0.78, 12, 2);
  deformPositions(shaft, (vx, vy, vz, set) => {
    const angle = Math.atan2(vz, vx);
    const flute = 1 - Math.max(0, Math.cos(angle * 10)) * 0.075;
    set(vx * flute, vy, vz * flute);
  });
  shaft.translate(0, 0.52, 0);

  const echinus = new CylinderGeometry(1.1, 0.74, 0.06, 8);
  echinus.translate(0, 0.94, 0);

  const abacus = new BoxGeometry(2.35, 0.06, 2.35);
  abacus.translate(0, 0.99, 0);

  return normalizeAndMergeGeometries([
    baseLower,
    baseTorus,
    shaft,
    echinus,
    abacus,
  ]);
}

/** Curved ancient stone cathedral arch span (unit span [-0.5, +0.5], rise [0, 1]). */
export function createBrokenArchGeometry(): BufferGeometry {
  const curve = new CatmullRomCurve3([
    new Vector3(-0.5, 0, 0),
    new Vector3(-0.34, 0.68, 0),
    new Vector3(0, 1.0, 0),
    new Vector3(0.34, 0.68, 0),
    new Vector3(0.5, 0, 0),
  ]);
  const archSpan = createBishopLoftGeometry(
    curve,
    10,
    6,
    (t) => 0.13 + Math.sin(t * Math.PI) * 0.04,
  );
  const keystone = new BoxGeometry(0.24, 0.34, 0.34);
  keystone.translate(0, 0.98, 0);
  return normalizeAndMergeGeometries([archSpan, keystone]);
}

export interface SanctuaryBrazierGeometries {
  readonly pedestalGeo: BufferGeometry;
  readonly bronzeRingGeo: BufferGeometry;
  readonly flameGeo: BufferGeometry;
}

/** Carved stone sanctuary brazier chalice, tarnished-bronze collar ring, and submerged crystal flame core. */
export function createSanctuaryBrazierGeometries(): SanctuaryBrazierGeometries {
  const foot = new CylinderGeometry(0.28, 0.42, 0.28, 8);
  foot.translate(0, 0.14, 0);
  const bowl = new CylinderGeometry(0.42, 0.24, 0.26, 8);
  bowl.translate(0, 0.39, 0);
  const pedestalGeo = normalizeAndMergeGeometries([foot, bowl]);

  const bronzeRingGeo = new TorusGeometry(0.38, 0.055, 8, 16);
  bronzeRingGeo.rotateX(Math.PI / 2);
  bronzeRingGeo.translate(0, 0.51, 0);

  const core = new DodecahedronGeometry(0.2, 0);
  core.scale(0.85, 1.45, 0.85);
  core.translate(0, 0.66, 0);
  const shardL = new DodecahedronGeometry(0.11, 0);
  shardL.scale(0.7, 1.35, 0.7);
  shardL.rotateZ(0.35);
  shardL.translate(-0.14, 0.6, 0.06);
  const shardR = new DodecahedronGeometry(0.11, 0);
  shardR.scale(0.7, 1.35, 0.7);
  shardR.rotateZ(-0.35);
  shardR.translate(0.14, 0.6, -0.06);
  const flameGeo = normalizeAndMergeGeometries([core, shardL, shardR]);

  return { pedestalGeo, bronzeRingGeo, flameGeo };
}

/**
 * Stratified tiered reef/basalt rock ledge whose top plateau sits flat at y = 0
 * so living flora seats cleanly on rock crests without floating or clipping.
 */
export function createStrataLedgeGeometry(): BufferGeometry {
  const tierTop = new CylinderGeometry(0.88, 1.02, 0.24, 7);
  tierTop.translate(0, -0.12, 0);

  const tierMid = new CylinderGeometry(1.06, 1.24, 0.42, 7);
  tierMid.rotateY(0.35);
  tierMid.translate(0.06, -0.45, -0.04);

  const tierBase = new CylinderGeometry(1.26, 1.44, 0.62, 8);
  tierBase.rotateY(-0.28);
  tierBase.translate(-0.04, -0.95, 0.05);

  return normalizeAndMergeGeometries([tierTop, tierMid, tierBase]);
}

/** Branching Bishop-frame lofted staghorn coral anchored at y = 0. */
export function createStaghornCoralGeometry(): BufferGeometry {
  const trunk = createBishopLoftGeometry(
    new CatmullRomCurve3([
      new Vector3(0, 0, 0),
      new Vector3(0.04, 0.45, 0.02),
      new Vector3(-0.06, 0.95, -0.04),
      new Vector3(-0.12, 1.42, 0.05),
    ]),
    5,
    4,
    (t) => 0.14 * (1 - t * 0.68),
  );
  const branchA = createBishopLoftGeometry(
    new CatmullRomCurve3([
      new Vector3(0.02, 0.36, 0.01),
      new Vector3(0.28, 0.72, 0.16),
      new Vector3(0.46, 1.18, 0.24),
    ]),
    4,
    4,
    (t) => 0.095 * (1 - t * 0.72),
  );
  const branchB = createBishopLoftGeometry(
    new CatmullRomCurve3([
      new Vector3(-0.03, 0.56, -0.02),
      new Vector3(-0.32, 0.92, -0.18),
      new Vector3(-0.44, 1.32, -0.26),
    ]),
    4,
    4,
    (t) => 0.085 * (1 - t * 0.72),
  );
  const branchC = createBishopLoftGeometry(
    new CatmullRomCurve3([
      new Vector3(0.16, 0.62, 0.1),
      new Vector3(0.24, 0.98, -0.22),
      new Vector3(0.3, 1.26, -0.34),
    ]),
    4,
    4,
    (t) => 0.075 * (1 - t * 0.75),
  );
  return normalizeAndMergeGeometries([trunk, branchA, branchB, branchC]);
}

/** Multi-tiered sculpted organic table coral with concentric growth ridges anchored at y = 0. */
export function createTableCoralGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const tiers = [
    { r: 0.78, y: 0.42, ox: 0, oz: 0 },
    { r: 0.58, y: 0.68, ox: 0.24, oz: -0.16 },
    { r: 0.44, y: 0.92, ox: -0.2, oz: 0.18 },
  ];
  for (const tier of tiers) {
    const stem = new CylinderGeometry(0.11, 0.18, tier.y, 6);
    stem.translate(tier.ox * 0.5, tier.y * 0.5, tier.oz * 0.5);
    parts.push(stem);

    const shelf = new SphereGeometry(
      tier.r,
      10,
      5,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.55,
    );
    shelf.scale(1, 0.24, 1);
    deformPositions(shelf, (vx, vy, vz, set) => {
      const radial = Math.hypot(vx, vz);
      const angle = Math.atan2(vz, vx);
      const scallop = 1 + Math.sin(angle * 7) * 0.11;
      const cupRim = (radial / tier.r) * (radial / tier.r) * 0.085;
      const growthRings = Math.sin(radial * 14) * 0.032;
      set(vx * scallop, vy + cupRim + growthRings, vz * scallop);
    });
    shelf.translate(tier.ox, tier.y - 0.04, tier.oz);
    parts.push(shelf);
  }
  return normalizeAndMergeGeometries(parts);
}

/** Luminous sea anemone rosette with Bishop-lofted curved petals anchored at y = 0. */
export function createAnemoneRosetteGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const base = new CylinderGeometry(0.28, 0.34, 0.22, 8);
  base.translate(0, 0.11, 0);
  parts.push(base);

  const petalCount = 6;
  for (let i = 0; i < petalCount; i += 1) {
    const a = (i / petalCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const petal = createBishopLoftGeometry(
      new CatmullRomCurve3([
        new Vector3(ca * 0.14, 0.16, sa * 0.14),
        new Vector3(ca * 0.38, 0.42, sa * 0.38),
        new Vector3(ca * 0.52, 0.68, sa * 0.52),
      ]),
      3,
      4,
      (t) => 0.065 * (1 - t * 0.65),
    );
    parts.push(petal);
  }
  return normalizeAndMergeGeometries(parts);
}

/** Giant fluted hinged pearl clam anchored at y = 0. */
export function createPearlClamGeometry(): BufferGeometry {
  const lower = new SphereGeometry(
    0.62,
    10,
    5,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.5,
  );
  lower.rotateX(Math.PI);
  lower.scale(1.15, 0.45, 0.92);
  lower.translate(0, 0.28, 0);

  const upper = new SphereGeometry(
    0.6,
    10,
    5,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.5,
  );
  upper.scale(1.12, 0.42, 0.9);
  upper.rotateX(-0.78);
  upper.translate(0, 0.38, -0.18);

  const pearl = new SphereGeometry(0.18, 8, 6);
  pearl.translate(0, 0.3, 0.04);

  return normalizeAndMergeGeometries([lower, upper, pearl]);
}

/**
 * Subdivided wavy tapered kelp blade (`y ∈ [0, 1]`, `uv.y = 0` at root → `1` at tip)
 * ready for anchored TSL `positionNode` current wave sway.
 */
export function createKelpRibbonGeometry(): BufferGeometry {
  const geo = new PlaneGeometry(0.42, 1.0, 1, 6);
  geo.translate(0, 0.5, 0);
  deformPositions(geo, (x, y, _z, set) => {
    const taper = 1 - y * 0.72;
    const waveZ = Math.sin(y * Math.PI * 3) * 0.08 * y;
    const waveX = Math.cos(y * Math.PI * 2) * 0.05 * y;
    set(x * taper + waveX, y, waveZ);
  });
  return geo;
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
