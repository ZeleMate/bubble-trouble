import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { DYNAMITE_HULLS, MODERN_ENTITY_COLORS } from "./palette3d.js";

/** Which of the shared materials a mesh wants, in `userData.toyMaterial`. */
export type ToyMaterial = "mine" | "bounceRing";

/**
 * What a point of a mine is made of, in `minePart`: how metallic it is (0 for the lacquered hull,
 * which has seams), how much it glows, and how far along the fuse it lies (-1 off the fuse).
 */
interface MinePart {
  readonly metal: number;
  readonly glow?: number;
  /** The fuse is a tube, whose `uv.x` runs along it. */
  readonly isFuse?: boolean;
}

const LACQUER: MinePart = { metal: 0 };
const CORD: MinePart = { metal: 0.3, isFuse: true };
const METAL: MinePart = { metal: 1 };
const light = (glow: number): MinePart => ({ metal: 0.3, glow });

const STEEL = "#3A4454";
const BRASS = "#D9A048";
const EMBER = "#FF9A3C";

const MINE_CENTER_Y = 0.385;
/** How far the seams and horns are turned, so that none of them faces the camera squarely. */
export const MINE_TURN = 0.32;
/** Share of the burning time in which the spark eats the cord, before the seams catch fire. */
export const CORD_BURNS = 0.35;

function paint(
  geometry: BufferGeometry,
  hex: string,
  { metal, glow = 0, isFuse = false }: MinePart,
): BufferGeometry {
  const color = new Color(hex);
  const count = geometry.getAttribute("position").count;
  const along = geometry.getAttribute("uv");
  const colors: number[] = [];
  const parts: number[] = [];
  for (let i = 0; i < count; i += 1) {
    colors.push(color.r, color.g, color.b);
    parts.push(metal, glow, isFuse ? along.getX(i) : -1);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("minePart", new Float32BufferAttribute(parts, 3));
  return geometry;
}

/** Join painted parts into one mesh, so that a whole mine is a single draw call. */
function weld(parts: readonly BufferGeometry[]): BufferGeometry {
  const whole = mergeGeometries([...parts], false);
  for (const part of parts) {
    part.dispose();
  }
  return whole;
}

function addToyMesh(
  parent: Object3D,
  name: string,
  geometry: BufferGeometry,
  toyMaterial: ToyMaterial,
  material: MeshStandardMaterial,
  hasShadow = false,
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = hasShadow;
  mesh.receiveShadow = hasShadow;
  mesh.userData.toyMaterial = toyMaterial;
  parent.add(mesh);
  return mesh;
}

const FUSE_CURL: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [0.03, 0.045, 0],
  [0.09, 0.065, 0.03],
  [0.08, 0.095, 0.1],
  [-0.01, 0.11, 0.09],
  [-0.03, 0.14, 0.01],
  [0.03, 0.185, -0.02],
];

function fuseCurve(hullRadius: number): CatmullRomCurve3 {
  const foot = MINE_CENTER_Y + hullRadius + 0.05;
  return new CatmullRomCurve3(
    FUSE_CURL.map(([x, y, z]) => new Vector3(x, foot + y, z)),
  );
}

const FUSES = {
  dynamite_std: fuseCurve(0.34),
  dynamite_super: fuseCurve(0.345),
} as const;

/** Where the spark sits once `burnt` (0 to 1) of the burning time is over. */
export function mineSparkPoint(
  id: keyof typeof FUSES,
  burnt: number,
  out: Vector3,
): Vector3 {
  const left = 1 - Math.min(1, Math.max(0, burnt) / CORD_BURNS);
  return FUSES[id].getPointAt(left, out);
}

const UP = new Vector3(0, 1, 0);

/** Thin rays in all directions around a hot core, like a sparkler. */
function createSparkGeometry(size: number): BufferGeometry {
  const RAYS = 13;
  const parts = [
    paint(new SphereGeometry(size * 0.3, 8, 6), "#FFF6C8", light(3)),
  ];
  for (let i = 0; i < RAYS; i += 1) {
    // Points of a Fibonacci sphere lie evenly spread.
    const y = 1 - (2 * (i + 0.5)) / RAYS;
    const around = i * Math.PI * (3 - Math.sqrt(5));
    const wide = Math.sqrt(1 - y * y);
    const outward = new Vector3(
      Math.cos(around) * wide,
      y,
      Math.sin(around) * wide,
    );
    const ray = size * (i % 2 === 0 ? 1 : 0.66);
    const spike = new ConeGeometry(size * 0.085, ray, 3, 1, true);
    spike.translate(0, ray / 2, 0);
    spike.applyQuaternion(new Quaternion().setFromUnitVectors(UP, outward));
    parts.push(paint(spike, i % 2 === 0 ? "#FFE27A" : "#FFB13D", light(2.4)));
  }
  return weld(parts);
}

/** Build Dynamite: a lacquered sea mine with horns and a curly fuse on top. */
export function buildDynamite(
  id: "dynamite_std" | "dynamite_super",
  makeSubGroup: (name: string, parent: Group) => Group,
): Group {
  const isSuper = id === "dynamite_super";
  const root = new Group();
  root.name = id;
  const body = makeSubGroup("body", root);
  const limbs = makeSubGroup("limbs", root);
  const telegraph = makeSubGroup("telegraph", root);
  const hullRadius = isSuper ? 0.345 : 0.34;
  const trim = isSuper ? BRASS : STEEL;

  const parts = [
    paint(new SphereGeometry(hullRadius, 26, 14), DYNAMITE_HULLS[id], LACQUER),
  ];
  const band = new TorusGeometry(hullRadius, 0.022, 4, 26);
  band.rotateX(Math.PI / 2);
  parts.push(paint(band, trim, METAL));

  // Contact horns, six between the seams, high and low by turns: two at the same height would look
  // like eyes. A Super has six more under the ring that swings around it.
  for (let i = 0; i < (isSuper ? 12 : 6); i += 1) {
    const isLow = i >= 6;
    const around = ((i + 0.5) * Math.PI) / 3 - MINE_TURN;
    const rise = isLow ? -0.55 : i % 2 === 0 ? 0.36 : 0.74;
    const outward = new Vector3(
      Math.cos(around) * Math.cos(rise),
      Math.sin(rise),
      Math.sin(around) * Math.cos(rise),
    );
    const turn = new Quaternion().setFromUnitVectors(UP, outward);
    const stub = new CylinderGeometry(0.026, 0.052, 0.07, 6, 1, true);
    const tip = new SphereGeometry(0.034, 6, 4);
    tip.translate(0, 0.045, 0);
    for (const [part, hex, made] of [
      [stub, STEEL, METAL],
      [tip, EMBER, light(0.8)],
    ] as const) {
      part.translate(0, hullRadius + 0.02, 0);
      part.applyQuaternion(turn);
      parts.push(paint(part, hex, made));
    }
  }
  const cap = new SphereGeometry(
    hullRadius + 0.014,
    16,
    3,
    0,
    Math.PI * 2,
    0,
    0.5,
  );
  parts.push(paint(cap, trim, METAL));
  const collar = new CylinderGeometry(0.05, 0.075, 0.07, 10);
  collar.translate(0, hullRadius + 0.03, 0);
  parts.push(paint(collar, BRASS, METAL));
  for (const part of parts) {
    part.translate(0, MINE_CENTER_Y, 0);
  }
  parts.push(paint(new TubeGeometry(FUSES[id], 16, 0.017, 5), "#E8D2A0", CORD));

  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.3,
  });
  addToyMesh(body, "mine_hull", weld(parts), "mine", material, true);

  const spark = addToyMesh(
    limbs,
    "mine_spark",
    createSparkGeometry(isSuper ? 0.16 : 0.15),
    "mine",
    material,
  );
  mineSparkPoint(id, 0, spark.position);

  if (isSuper) {
    const ring = new TorusGeometry(0.42, 0.02, 5, 28);
    ring.rotateX(Math.PI / 2);
    addToyMesh(
      limbs,
      "mine_super_ring",
      paint(ring, BRASS, METAL),
      "mine",
      material,
    ).position.y = MINE_CENTER_Y;
  }

  const danger = new TorusGeometry(0.425, 0.022, 3, 36);
  danger.rotateX(Math.PI / 2);
  addToyMesh(
    telegraph,
    "telegraph_ring",
    paint(danger, MODERN_ENTITY_COLORS.telegraphDanger, light(1.3)),
    "mine",
    material,
  ).position.y = 0.05;
  telegraph.visible = false;
  return root;
}

/** Thickness of the rings around a Bounce Bubble. */
export const BOUNCE_RING_TUBE = 0.016;

/** Colours of the rings by bounces left: paler than the shell, to stand out in front of it. */
export const RING_COLORS = Object.freeze({
  1: "#9FE0FF",
  2: "#EBB8FF",
  3: "#FFE79A",
});

const RING_TILTS = [0.95, 0.7, 0.55] as const;

/** Add a slim ring of light per bounce, which cross over the poles like the paths of an atom. */
export function addBounceRings(parent: Object3D, count: 1 | 2 | 3): void {
  const geometry = new TorusGeometry(0.432, BOUNCE_RING_TUBE, 5, 42);
  const material = new MeshStandardMaterial({
    color: RING_COLORS[count],
    roughness: 0.3,
  });
  for (let i = 0; i < count; i += 1) {
    const ring = addToyMesh(
      parent,
      `bounce_pip_${String(i + 1)}`,
      geometry,
      "bounceRing",
      material,
    );
    ring.userData.tier = count;
    // Turning a ring in its own plane only moves the spark that runs around it.
    ring.rotation.set(
      RING_TILTS[count - 1] ?? RING_TILTS[0],
      (i * Math.PI * 2) / count + 0.5,
      i * 2.1,
      "YXZ",
    );
  }
}
