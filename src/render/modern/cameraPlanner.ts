import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type CardinalDir,
  type SimEvent,
} from "../../sim/index.js";
import type { RenderFrame, ResolvedRendererOptions } from "../renderer.js";

export const DIORAMA_PITCH_DEG = 62;
export const OVERHEAD_PITCH_DEG = 85;
export const CAMERA_FOV_DEG = 32;
export const CAMERA_NEAR = 0.2;
export const CAMERA_FAR = 160;
export const FLY_IN_DURATION_SEC = 1.5;
export const CAMERA_TRANSITION_DURATION_SEC = 0.35;

export const ARENA_WORLD_WIDTH = ARENA_WIDTH + 2;
export const ARENA_WORLD_DEPTH = ARENA_HEIGHT + 2;
/** Viewport size used before the container has a layout: the walled Arena at 32 px a tile. */
export const FALLBACK_VIEWPORT_WIDTH = ARENA_WORLD_WIDTH * 32;
export const FALLBACK_VIEWPORT_HEIGHT = ARENA_WORLD_DEPTH * 32;
const WALL_CREST_HEIGHT = 0.9;
const FRAMING_PADDING = 1.06;
const TRAUMA_DECAY_PER_SEC = 1.8;
const MAX_SHAKE_POS_OFFSET = 0.24;
const MAX_SHAKE_ROLL_RAD = 0.015;

export interface Vec3Tuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Persistent camera animation, fly-in, and trauma state across rendered frames. */
export interface ModernCameraState {
  readonly levelId: string;
  readonly lastTick: number;
  readonly mode: "diorama" | "overhead";
  readonly blendProgress: number; // 0 = diorama (62°), 1 = overhead (85°)
  readonly flyInElapsedSec: number;
  readonly trauma: number;
  readonly shakeClockSec: number;
}

/** Computed camera transform and optical focus parameters for a single frame. */
export interface CameraPose {
  readonly position: Vec3Tuple;
  readonly lookAt: Vec3Tuple;
  readonly fovDeg: number;
  readonly near: number;
  readonly far: number;
  readonly pitchDeg: number;
  readonly distance: number;
  readonly focusDistance: number;
  readonly shakeRollRad: number;
}

export function createInitialCameraState(
  mode: "diorama" | "overhead" = "diorama",
  reducedMotion = false,
): ModernCameraState {
  return {
    levelId: "",
    lastTick: -1,
    mode,
    blendProgress: mode === "overhead" ? 1 : 0,
    flyInElapsedSec: reducedMotion ? FLY_IN_DURATION_SEC : 0,
    trauma: 0,
    shakeClockSec: 0,
  };
}

/** Convert interior Arena tile coordinates to right-handed Y-up world space (floor y = 0, forward +Z). */
export function arenaTileToWorld(
  tileX: number,
  tileY: number,
  elevation = 0,
): Vec3Tuple {
  return {
    x: tileX - (ARENA_WIDTH - 1) / 2,
    y: elevation,
    z: tileY - (ARENA_HEIGHT - 1) / 2,
  };
}

/** Convert right-handed world XZ coordinates back into interior tile space. */
export function worldToArenaTile(
  worldX: number,
  worldZ: number,
): { readonly x: number; readonly y: number } {
  return {
    x: worldX + (ARENA_WIDTH - 1) / 2,
    y: worldZ + (ARENA_HEIGHT - 1) / 2,
  };
}

/** Convert a CardinalDir into a right-handed Y-axis rotation (yaw) where 0 faces +Z (down). */
export function yawForCardinalDir(dir: CardinalDir): number {
  switch (dir) {
    case "down":
      return 0;
    case "right":
      return Math.PI / 2;
    case "up":
      return Math.PI;
    case "left":
      return -Math.PI / 2;
  }
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

/** Compute trauma increment induced by heavy SimEvents. */
export function computeEventTrauma(events: readonly SimEvent[]): number {
  let added = 0;
  for (const event of events) {
    switch (event.type) {
      case "bossDefeated":
        added = Math.max(added, 0.75);
        break;
      case "dynamiteDetonated":
        added = Math.max(added, event.kind === "dynamite_super" ? 0.55 : 0.32);
        break;
      case "bossDamaged":
      case "bossSlam":
      case "pipDied":
        added = Math.max(added, 0.45);
        break;
      case "jewelFused":
        added = Math.max(added, 0.4);
        break;
      case "enemyCrushed":
        added = Math.max(added, event.comboCount >= 3 ? 0.38 : 0.16);
        break;
      default:
        break;
    }
  }
  return added;
}

/** Advance camera blend, 1.5s ready fly-in, and trauma shake state for one frame. */
export function advanceCameraState(
  prev: ModernCameraState,
  frame: RenderFrame,
  dtSec: number,
  options: ResolvedRendererOptions,
): ModernCameraState {
  const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(0.1, dtSec) : 0;
  const { currState, events } = frame;
  const reset =
    prev.levelId !== currState.levelId || currState.tick < prev.lastTick;

  const targetBlend = options.cameraMode === "overhead" ? 1 : 0;

  if (options.reducedMotion) {
    return {
      levelId: currState.levelId,
      lastTick: currState.tick,
      mode: options.cameraMode,
      blendProgress: targetBlend,
      flyInElapsedSec: FLY_IN_DURATION_SEC,
      trauma: 0,
      shakeClockSec: 0,
    };
  }

  let blendProgress = reset ? targetBlend : prev.blendProgress;
  if (!reset && blendProgress !== targetBlend) {
    const step = safeDt / CAMERA_TRANSITION_DURATION_SEC;
    if (blendProgress < targetBlend) {
      blendProgress = Math.min(targetBlend, blendProgress + step);
    } else {
      blendProgress = Math.max(targetBlend, blendProgress - step);
    }
  }

  const baseFlyIn = reset ? 0 : prev.flyInElapsedSec;
  const flyInElapsedSec =
    currState.phase === "ready" || baseFlyIn < FLY_IN_DURATION_SEC
      ? Math.min(FLY_IN_DURATION_SEC, baseFlyIn + safeDt)
      : FLY_IN_DURATION_SEC;

  const decayedTrauma = reset
    ? 0
    : Math.max(0, prev.trauma - safeDt * TRAUMA_DECAY_PER_SEC);
  const nextTrauma = Math.min(1, decayedTrauma + computeEventTrauma(events));

  return {
    levelId: currState.levelId,
    lastTick: currState.tick,
    mode: options.cameraMode,
    blendProgress,
    flyInElapsedSec,
    trauma: nextTrauma,
    shakeClockSec: reset ? 0 : prev.shakeClockSec + safeDt,
  };
}

/**
 * Compute camera distance along the view ray so the entire walled arena
 * fits cleanly inside both vertical and horizontal frustum for any aspect ratio.
 */
export function computeCameraDistance(
  aspect: number,
  pitchDeg: number,
  fovDeg = CAMERA_FOV_DEG,
): number {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.25 ? aspect : 16 / 9;
  const halfFovRad = degToRad(fovDeg) * 0.5;
  const tanHalfV = Math.tan(halfFovRad);
  const tanHalfH = tanHalfV * safeAspect;
  const theta = degToRad(pitchDeg);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  const halfW = ARENA_WORLD_WIDTH * 0.5;
  const halfD = ARENA_WORLD_DEPTH * 0.5;

  const dVertBottom = (halfD * sinT) / tanHalfV + halfD * cosT;
  const dVertTop =
    (halfD * sinT + WALL_CREST_HEIGHT * cosT) / tanHalfV -
    halfD * cosT +
    WALL_CREST_HEIGHT * sinT;
  const dHoriz = halfW / tanHalfH + halfD * cosT;

  return Math.max(dVertBottom, dVertTop, dHoriz) * FRAMING_PADDING;
}

/** Derive the exact 3D camera pose (position, lookAt, pitch, distance, shake) for a frame. */
export function computeCameraPose(
  state: ModernCameraState,
  aspect: number,
  reducedMotion: boolean,
): CameraPose {
  const basePitch =
    DIORAMA_PITCH_DEG +
    (OVERHEAD_PITCH_DEG - DIORAMA_PITCH_DEG) * clamp01(state.blendProgress);
  const baseDist = computeCameraDistance(aspect, basePitch, CAMERA_FOV_DEG);

  const flyT = reducedMotion
    ? 1
    : easeOutCubic(state.flyInElapsedSec / FLY_IN_DURATION_SEC);
  const flyRemaining = 1 - flyT;

  const pitchDeg = basePitch - flyRemaining * 14;
  const distance = baseDist * (1 + flyRemaining * 0.36);
  const lateralSweepX =
    Math.sin(flyRemaining * Math.PI * 0.5) * 2.2 * (1 - state.blendProgress);

  const theta = degToRad(pitchDeg);
  const camY = distance * Math.sin(theta);
  const camZ = distance * Math.cos(theta);

  let shakeX = 0;
  let shakeY = 0;
  let shakeRollRad = 0;
  if (!reducedMotion && state.trauma > 0) {
    const shakeMag = state.trauma * state.trauma;
    const t = state.shakeClockSec;
    shakeX = Math.sin(t * 53.1) * MAX_SHAKE_POS_OFFSET * shakeMag;
    shakeY = Math.cos(t * 67.7) * MAX_SHAKE_POS_OFFSET * 0.7 * shakeMag;
    shakeRollRad = Math.sin(t * 41.3) * MAX_SHAKE_ROLL_RAD * shakeMag;
  }

  const lookAt: Vec3Tuple = {
    x: shakeX * 0.35,
    y: 0.12 + shakeY * 0.25,
    z: 0.15,
  };

  return {
    position: {
      x: lateralSweepX + shakeX,
      y: camY + shakeY,
      z: camZ + lookAt.z,
    },
    lookAt,
    fovDeg: CAMERA_FOV_DEG,
    near: CAMERA_NEAR,
    far: CAMERA_FAR,
    pitchDeg,
    distance,
    focusDistance: distance,
    shakeRollRad,
  };
}

/**
 * Compute hero-tracking DoF focal distance along the camera view ray: projects
 * Pip's world position onto the camera forward axis plus a look-ahead offset so
 * active lanes stay razor-sharp while distant colonnades and foreground kelp soften.
 */
export function computeHeroFocusDistance(
  pose: CameraPose,
  pipWorldPos: Vec3Tuple,
  lookAheadTiles = 4,
): number {
  const fx = pose.lookAt.x - pose.position.x;
  const fy = pose.lookAt.y - pose.position.y;
  const fz = pose.lookAt.z - pose.position.z;
  const fLen = Math.hypot(fx, fy, fz);
  if (!Number.isFinite(fLen) || fLen <= 1e-5) {
    return pose.focusDistance;
  }
  const dx = pipWorldPos.x - pose.position.x;
  const dy = pipWorldPos.y - pose.position.y;
  const dz = pipWorldPos.z - pose.position.z;
  const depthAlongRay = (dx * fx + dy * fy + dz * fz) / fLen;
  const safeLookAhead = Number.isFinite(lookAheadTiles) ? lookAheadTiles : 4;
  const rawFocus = depthAlongRay + safeLookAhead;
  if (!Number.isFinite(rawFocus)) {
    return pose.focusDistance;
  }
  return Math.max(2, Math.min(pose.far * 0.8, rawFocus));
}

/**
 * Pure perspective projection of a world-space point into Normalized Device Coordinates [-1, 1]
 * matching Three.js PerspectiveCamera view/projection math.
 */
export function projectWorldPointToNdc(
  point: Vec3Tuple,
  pose: CameraPose,
  aspect: number,
): Vec3Tuple {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.25 ? aspect : 16 / 9;

  // Forward = normalize(lookAt - position)
  const fx = pose.lookAt.x - pose.position.x;
  const fy = pose.lookAt.y - pose.position.y;
  const fz = pose.lookAt.z - pose.position.z;
  const fLen = Math.hypot(fx, fy, fz) || 1;
  const fwdX = fx / fLen;
  const fwdY = fy / fLen;
  const fwdZ = fz / fLen;

  // Right = normalize(cross(fwd, worldUp(0,1,0)))
  const rx = -fwdZ;
  const ry = 0;
  const rz = fwdX;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  const rightX = rx / rLen;
  const rightY = ry / rLen;
  const rightZ = rz / rLen;

  // Up = cross(right, fwd)
  const upX = rightY * fwdZ - rightZ * fwdY;
  const upY = rightZ * fwdX - rightX * fwdZ;
  const upZ = rightX * fwdY - rightY * fwdX;

  const dx = point.x - pose.position.x;
  const dy = point.y - pose.position.y;
  const dz = point.z - pose.position.z;

  const camX = dx * rightX + dy * rightY + dz * rightZ;
  const camY = dx * upX + dy * upY + dz * upZ;
  const camDepth = dx * fwdX + dy * fwdY + dz * fwdZ;

  const tanHalfFov = Math.tan(degToRad(pose.fovDeg) * 0.5);
  const safeDepth = Math.max(pose.near, camDepth);

  return {
    x: camX / (safeDepth * tanHalfFov * safeAspect),
    y: camY / (safeDepth * tanHalfFov),
    z: camDepth,
  };
}
