import {
  Color,
  DoubleSide,
  InstancedMesh,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  type Group,
  type Object3D,
} from "three";

/** Pose inputs shared by every creature. Each creature ignores the ones it has no body part for. */
export interface CastPose {
  /** Direction in radians: 0 faces right, PI / 2 faces away from the viewer, -PI / 2 faces the viewer. */
  readonly heading: number;
  /** Position in the movement cycle. 0 and 1 are the same pose. */
  readonly phase: number;
  /** Strength of the movement cycle: 0 is still, 1 is full swimming. */
  readonly amplitude: number;
  /** Eyelid opening: 0 is shut, 1 is wide open. */
  readonly lid: number;
  /** Eyelid tilt in radians: positive looks worried, negative looks cross. */
  readonly lidTilt: number;
  /** Sideways gaze in radians; positive looks to the creature's left. */
  readonly gazeX: number;
  /** Upward gaze in radians. */
  readonly gazeY: number;
  /** Mouth or pincer opening: 0 is closed, 1 is wide. */
  readonly mouth: number;
  /** Cheek puff: 0 is relaxed, 1 is full. */
  readonly puff: number;
  /** Lifted claws or front tentacles: 0 is at rest, 1 is a full threat. */
  readonly raise: number;
  /** Light from inside the body, such as charging ink or electricity: 0 is off, 1 is full. */
  readonly glow: number;
  /** Stretch along the body: negative squashes, positive stretches. */
  readonly squash: number;
  /** Forward offset along the heading, in body radii. */
  readonly lunge: number;
  /** Extra roll in radians. */
  readonly roll: number;
  /** Overall size multiplier. */
  readonly scale: number;
}

export const NEUTRAL_CAST_POSE: CastPose = Object.freeze({
  heading: 0,
  phase: 0,
  amplitude: 1,
  lid: 0.62,
  lidTilt: 0,
  gazeX: 0,
  gazeY: 0,
  mouth: 0.35,
  puff: 0,
  raise: 0,
  glow: 0,
  squash: 0,
  lunge: 0,
  roll: 0,
  scale: 1,
});

/** A creature built once, then shown in any pose by either renderer. */
export interface CastModel {
  readonly root: Group;
  /** Apply a complete pose. Omitted inputs return to neutral, so poses never accumulate. */
  pose(pose: Partial<CastPose>): void;
  dispose(): void;
}

/** Renderer-neutral description of one surface. */
export interface CastSurface {
  readonly role:
    "skin" | "fin" | "eye" | "glint" | "spine" | "bubble" | "shell" | "glow";
  readonly color: string;
  /** Shininess from 0 (matte) to 1 (wet glass). */
  readonly gloss: number;
  /** Colour comes from the geometry instead of `color`. */
  readonly vertexColors?: boolean;
  /** See-through surfaces have less than 1, the default. */
  readonly opacity?: number;
}

/**
 * Turns a surface into a material, so Modern can swap in its own shading. It must
 * return a new material each time: models change and dispose the ones they get.
 */
export type CastMaterialFactory = (surface: CastSurface) => Material;

/** Glossy 1996-style Phong shading used for the baked Retro sprites. */
export const createPhongCastMaterial: CastMaterialFactory = (surface) => {
  const opacity = surface.opacity ?? 1;
  const blending = { opacity, transparent: opacity < 1 };
  if (surface.role === "glint" || surface.role === "glow") {
    return new MeshBasicMaterial({
      color: surface.vertexColors === true ? "#ffffff" : surface.color,
      vertexColors: surface.vertexColors === true,
      ...blending,
    });
  }
  return new MeshPhongMaterial({
    color: surface.vertexColors === true ? "#ffffff" : surface.color,
    vertexColors: surface.vertexColors === true,
    shininess: 10 + surface.gloss * 130,
    // Tinted highlights look like wet skin; pure white ones look like plastic.
    specular: new Color(surface.color)
      .lerp(new Color("#ffffff"), 0.3)
      .multiplyScalar(0.06 + surface.gloss * 0.6),
    side: DoubleSide,
    ...blending,
  });
};

/** Hermite step from 0 at `a` to 1 at `b`; `a` may be greater than `b`. */
export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Release every geometry and material under `root` once. */
export function disposeCastObject(root: Object3D): void {
  const seen = new Set<{ dispose(): void }>();
  root.traverse((object) => {
    if (object instanceof InstancedMesh) {
      object.dispose();
    }
    if (object instanceof Mesh) {
      const mesh = object as Mesh;
      seen.add(mesh.geometry);
      for (const material of [mesh.material].flat()) {
        seen.add(material);
      }
    }
  });
  for (const resource of seen) {
    resource.dispose();
  }
}
