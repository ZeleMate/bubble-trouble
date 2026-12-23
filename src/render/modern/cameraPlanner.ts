import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type CardinalDir,
  type SimEvent,
} from "../../sim/index.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type ActionShotCue,
  type CameraMode,
  type RenderFrame,
  type ResolvedRendererOptions,
} from "../renderer.js";
import { clamp01, smoothstep } from "../scalar.js";
import { clearedLevel, isDiveInto } from "./divePlanner.js";

export const THIRD_PERSON_PITCH_DEG = 18;
export const THIRD_PERSON_FOV_DEG = 57;
export const THIRD_PERSON_DISTANCE = 6.2;
export const THIRD_PERSON_LOOK_AHEAD = 1.0;
export const ORBIT_EASE_DURATION_SEC = 0.28;
export const MAX_FOV_PUNCH_DEG = 2.8;
/** The default view: high enough to read the maze, low enough to keep its depth. */
export const DIORAMA_PITCH_DEG = 40;
export const OVERHEAD_PITCH_DEG = 85;
export const CAMERA_FOV_DEG = 32;
export const CAMERA_NEAR = 0.2;
export const CAMERA_FAR = 160;
export const FLY_IN_DURATION_SEC = 1.5;
export const CAMERA_TRANSITION_DURATION_SEC = 0.35;
/** How long the camera takes from the opening shot down to the Arena. Fits in the ready phase. */
export const OPENING_SWOOP_SEC = 1.4;
/** How far the camera sinks at the end of a dive, and how far its gaze sinks with it. */
const DIVE_DROP = 6;
const DIVE_LOOK_DROP = 3.4;
/** It arrives before play starts, so that Pip is in the picture in time. */
const DIVE_SINK_SEC = 1.2;
const OPENING_FOV_DEG = 52;
const SHOT_FOV_DEG = 46;
/** How far the camera of a shot stands from the action, before and during the hit. */
const SHOT_FAR = 5.6;
const SHOT_NEAR = 4;
/** Blasts need more room, and this is as far as the clear ground around the Arena goes. */
const SHOT_BLAST_DISTANCE = 6.4;
const SHOT_ELEVATION_DEG = 25;
/** It looks past the action, so that the arches and the water are in the picture. */
const SHOT_GAZE_DEG = 17;
const SHOT_SIDE_YAW_DEG = 34;
const SHOT_END_YAW_DEG = 20;
const SHOT_ORBIT_DEG = 16;

export const ARENA_WORLD_WIDTH = ARENA_WIDTH + 2;
export const ARENA_WORLD_DEPTH = ARENA_HEIGHT + 2;
/** Viewport size used before the container has a layout: the walled Arena at 32 px a tile. */
export const FALLBACK_VIEWPORT_WIDTH = ARENA_WORLD_WIDTH * 32;
export const FALLBACK_VIEWPORT_HEIGHT = ARENA_WORLD_DEPTH * 32;
/** How far the third-person camera follows Pip off the centre of the Arena. */
const FOLLOW_SHARE_X = 0.84;
const FOLLOW_SHARE_Z = 0.88;
const LOOK_AHEAD_SHARE = 0.55;
const WALL_CREST_HEIGHT = 0.9;
const FRAMING_PADDING = 1.06;
const TRAUMA_DECAY_PER_SEC = 1.8;
const FOV_PUNCH_DECAY_PER_SEC = 6.5;
const MAX_SHAKE_POS_OFFSET = 0.24;
const MAX_SHAKE_ROLL_RAD = 0.015;

export interface Vec3Tuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Persistent camera animation, 3rd-person follow, Q/E orbit, and trauma state. */
export interface ModernCameraState {
  readonly levelId: string;
  readonly lastTick: number;
  readonly mode: CameraMode;
  readonly blendProgress: number; // 0 = raised diorama (40°), 1 = overhead (85°)
  readonly thirdPersonWeight: number; // 1 = 3rd-person (18°), 0 = diorama/overhead
  readonly orbitYawRad: number; // 0 = Fixed-North, Q(+90°) / E(-90°)
  readonly followPos: Vec3Tuple;
  readonly lookAhead: Vec3Tuple;
  readonly bossFocusWeight: number;
  readonly bossWorldPos: Vec3Tuple;
  readonly flyInElapsedSec: number;
  /** The Level that is cleared and about to end, if any. */
  readonly clearedLevel: number | null;
  /** The fly-in comes down from high above the Arena, after the dive from the last Level. */
  readonly isDive: boolean;
  readonly trauma: number;
  readonly fovPunchDeg: number;
  readonly shakeClockSec: number;
  /** 1 = opening shot behind the Title Screen, 0 = the camera of the current mode. */
  readonly openingWeight: number;
  /** How long the opening shot has been drifting. */
  readonly openingSec: number;
  /** The camera that films a hit again, or null during play. */
  readonly shot: ShotCameraState | null;
}

export interface ShotCameraState {
  readonly focus: Vec3Tuple;
  readonly yawRad: number;
  readonly distance: number;
}

/** Computed camera transform and optical focus parameters for a single frame. */
export interface CameraPose {
  readonly position: Vec3Tuple;
  readonly lookAt: Vec3Tuple;
  readonly fovDeg: number;
  readonly near: number;
  readonly far: number;
  readonly pitchDeg: number;
  readonly yawRad: number;
  readonly distance: number;
  readonly shakeRollRad: number;
}

export function createInitialCameraState(
  mode: CameraMode = DEFAULT_RENDERER_OPTIONS.cameraMode,
  reducedMotion = false,
): ModernCameraState {
  return {
    levelId: "",
    lastTick: -1,
    mode,
    blendProgress: mode === "overhead" ? 1 : 0,
    thirdPersonWeight: mode === "third_person" ? 1 : 0,
    orbitYawRad: 0,
    followPos: { x: 0, y: 0.45, z: 3 },
    lookAhead: { x: 0, y: 0, z: -THIRD_PERSON_LOOK_AHEAD },
    bossFocusWeight: 0,
    bossWorldPos: { x: 0, y: 0.8, z: 0 },
    flyInElapsedSec: reducedMotion ? FLY_IN_DURATION_SEC : 0,
    clearedLevel: null,
    isDive: false,
    trauma: 0,
    fovPunchDeg: 0,
    shakeClockSec: 0,
    openingWeight: 0,
    openingSec: 0,
    shot: null,
  };
}

/**
 * Whether the third-person camera can come within `margin` of a point on the ground, with
 * Pip anywhere in the Arena and the camera at any angle around Pip. Scenery in there has
 * to stay low, or it ends up in front of the lens.
 */
export function isWithinThirdPersonReach(
  x: number,
  z: number,
  margin: number,
): boolean {
  const lookAhead = THIRD_PERSON_LOOK_AHEAD * LOOK_AHEAD_SHARE;
  const halfX = ((ARENA_WIDTH - 1) / 2) * FOLLOW_SHARE_X + lookAhead;
  const halfZ = ((ARENA_HEIGHT - 1) / 2) * FOLLOW_SHARE_Z + lookAhead;
  const reach =
    THIRD_PERSON_DISTANCE * Math.cos(degToRad(THIRD_PERSON_PITCH_DEG));
  return (
    Math.hypot(
      Math.max(0, Math.abs(x) - halfX),
      Math.max(0, Math.abs(z) - halfZ),
    ) <
    reach + margin
  );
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

/** Compute FOV punch increment induced by major combat impacts & combos. */
export function computeEventFovPunch(events: readonly SimEvent[]): number {
  let punch = 0;
  for (const event of events) {
    switch (event.type) {
      case "bossDefeated":
        punch = Math.max(punch, MAX_FOV_PUNCH_DEG);
        break;
      case "dynamiteDetonated":
        punch = Math.max(
          punch,
          event.kind === "dynamite_super" ? MAX_FOV_PUNCH_DEG * 0.92 : 1.35,
        );
        break;
      case "bossDamaged":
      case "bossPhaseChanged":
        punch = Math.max(punch, 2.25);
        break;
      case "jewelFused":
        punch = Math.max(punch, 2.0);
        break;
      case "enemyCrushed":
        if (event.comboCount >= 3) {
          punch = Math.max(
            punch,
            Math.min(MAX_FOV_PUNCH_DEG, 1.4 + event.comboCount * 0.25),
          );
        }
        break;
      default:
        break;
    }
  }
  return punch;
}

function lookAheadForFacing(facing: CardinalDir): Vec3Tuple {
  switch (facing) {
    case "right":
      return { x: THIRD_PERSON_LOOK_AHEAD, y: 0, z: 0 };
    case "left":
      return { x: -THIRD_PERSON_LOOK_AHEAD, y: 0, z: 0 };
    case "down":
      return { x: 0, y: 0, z: THIRD_PERSON_LOOK_AHEAD };
    case "up":
      return { x: 0, y: 0, z: -THIRD_PERSON_LOOK_AHEAD };
  }
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function dampAlpha(dtSec: number, tauSec: number): number {
  if (dtSec <= 0 || tauSec <= 1e-5) {
    return 1;
  }
  return clamp01(1 - Math.exp(-dtSec / tauSec));
}

function normalizeAngleRad(rad: number): number {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

function stepLinearToward(
  current: number,
  target: number,
  maxDelta: number,
): number {
  if (current < target) {
    return Math.min(target, current + maxDelta);
  }
  if (current > target) {
    return Math.max(target, current - maxDelta);
  }
  return target;
}

/**
 * Where the camera of a shot turns. It always looks roughly north, where the arches and
 * the sunlit water are, and a little along the slide.
 */
function shotYawDeg({ dir, target }: ActionShotCue): number {
  switch (dir) {
    case "left":
      return SHOT_SIDE_YAW_DEG;
    case "right":
      return -SHOT_SIDE_YAW_DEG;
    case "up":
    case "down":
      return target.x >= (ARENA_WIDTH - 1) / 2
        ? SHOT_END_YAW_DEG
        : -SHOT_END_YAW_DEG;
  }
}

function advanceShotCamera(
  prev: ShotCameraState | null,
  cue: ActionShotCue,
  dtSec: number,
): ShotCameraState {
  const target = arenaTileToWorld(cue.target.x, cue.target.y);
  const subject = arenaTileToWorld(cue.subject.x, cue.subject.y);
  const apart = Math.hypot(target.x - subject.x, target.z - subject.z);
  // Inside the ground that the third-person camera covers, the scenery stays low.
  const limitX = ((ARENA_WIDTH - 1) / 2) * FOLLOW_SHARE_X;
  const limitZ = ((ARENA_HEIGHT - 1) / 2) * FOLLOW_SHARE_Z;
  const wanted = {
    x: Math.max(-limitX, Math.min(limitX, lerpNum(subject.x, target.x, 0.55))),
    z: Math.max(-limitZ, Math.min(limitZ, lerpNum(subject.z, target.z, 0.55))),
  };
  const wantedDistance = cue.blast
    ? SHOT_BLAST_DISTANCE
    : lerpNum(SHOT_NEAR, SHOT_FAR, apart / 6);
  const yaw = shotYawDeg(cue);
  const yawRad = degToRad(
    yaw + Math.sign(yaw) * (0.5 - clamp01(cue.progress)) * SHOT_ORBIT_DEG,
  );
  // The clock runs slow during a shot, so the camera has to catch up quickly in it.
  // Redrawing the same moment, for example after a changed setting, must not move it.
  const follow = prev === null ? 1 : dtSec === 0 ? 0 : dampAlpha(dtSec, 0.09);
  return {
    focus: {
      x: lerpNum(prev?.focus.x ?? wanted.x, wanted.x, follow),
      y: 0.5,
      z: lerpNum(prev?.focus.z ?? wanted.z, wanted.z, follow),
    },
    yawRad,
    distance: lerpNum(prev?.distance ?? wantedDistance, wantedDistance, follow),
  };
}

/** Advance camera blend, 3rd-person follow, Q/E orbit, 1.5s fly-in, and trauma shake state. */
export function advanceCameraState(
  prev: ModernCameraState,
  frame: RenderFrame,
  dtSec: number,
  options: ResolvedRendererOptions,
): ModernCameraState {
  const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(0.1, dtSec) : 0;
  const { currState, prevState, events } = frame;
  const alpha = clamp01(frame.alpha);
  const reset =
    prev.levelId !== currState.levelId || currState.tick < prev.lastTick;

  const pipX = lerpNum(prevState.arena.pip.x, currState.arena.pip.x, alpha);
  const pipY = lerpNum(prevState.arena.pip.y, currState.arena.pip.y, alpha);
  const targetFollow = arenaTileToWorld(pipX, pipY, 0.45);
  const targetLookAhead = lookAheadForFacing(currState.arena.pip.facing);

  const boss = currState.arena.boss;
  const bossAlive = boss !== undefined && boss.hp > 0;
  const targetBossPos =
    boss !== undefined
      ? arenaTileToWorld(
          boss.anchorX + (boss.width - 1) * 0.5,
          boss.anchorY + (boss.height - 1) * 0.5,
          0.95,
        )
      : prev.bossWorldPos;

  const targetOrbitYawRad = normalizeAngleRad(
    options.cameraYawSteps * (Math.PI * 0.5),
  );
  const targetThirdPerson = options.cameraMode === "third_person" ? 1 : 0;
  const targetBlend =
    options.cameraMode === "overhead"
      ? 1
      : options.cameraMode === "diorama"
        ? 0
        : prev.blendProgress;

  if (options.reducedMotion) {
    return {
      levelId: currState.levelId,
      lastTick: currState.tick,
      mode: options.cameraMode,
      blendProgress: targetBlend,
      thirdPersonWeight: targetThirdPerson,
      orbitYawRad: targetOrbitYawRad,
      followPos: targetFollow,
      lookAhead: targetLookAhead,
      bossFocusWeight: bossAlive ? 1 : 0,
      bossWorldPos: targetBossPos,
      flyInElapsedSec: FLY_IN_DURATION_SEC,
      clearedLevel: null,
      isDive: false,
      trauma: 0,
      fovPunchDeg: 0,
      shakeClockSec: 0,
      openingWeight: frame.openingShot === true ? 1 : 0,
      openingSec: 0,
      shot: null,
    };
  }

  const blendStep = safeDt / CAMERA_TRANSITION_DURATION_SEC;
  const blendProgress = reset
    ? options.cameraMode === "overhead"
      ? 1
      : 0
    : stepLinearToward(prev.blendProgress, targetBlend, blendStep);
  const thirdPersonWeight = reset
    ? targetThirdPerson
    : stepLinearToward(prev.thirdPersonWeight, targetThirdPerson, blendStep);

  const orbitAlpha = dampAlpha(safeDt, ORBIT_EASE_DURATION_SEC / 3.5);
  const orbitDelta = normalizeAngleRad(targetOrbitYawRad - prev.orbitYawRad);
  const orbitYawRad = reset
    ? targetOrbitYawRad
    : Math.abs(orbitDelta) < 1e-4
      ? targetOrbitYawRad
      : normalizeAngleRad(prev.orbitYawRad + orbitDelta * orbitAlpha);

  const followAlpha = dampAlpha(safeDt, 0.085);
  const lookAlpha = dampAlpha(safeDt, 0.14);
  const followPos = reset
    ? targetFollow
    : {
        x: lerpNum(prev.followPos.x, targetFollow.x, followAlpha),
        y: 0.45,
        z: lerpNum(prev.followPos.z, targetFollow.z, followAlpha),
      };
  const lookAhead = reset
    ? targetLookAhead
    : {
        x: lerpNum(prev.lookAhead.x, targetLookAhead.x, lookAlpha),
        y: 0,
        z: lerpNum(prev.lookAhead.z, targetLookAhead.z, lookAlpha),
      };

  const bossTargetW = bossAlive ? 1 : 0;
  const bossFocusWeight = reset
    ? bossTargetW
    : stepLinearToward(prev.bossFocusWeight, bossTargetW, safeDt / 0.45);

  const opening = frame.openingShot === true;
  const openingWeight = opening
    ? 1
    : Math.max(0, prev.openingWeight - safeDt / OPENING_SWOOP_SEC);

  // The swoop down from the opening shot takes the place of the fly-in, and a shot of the
  // Level cuts straight back to the camera of play.
  const baseFlyIn =
    openingWeight > 0 || frame.actionShot !== undefined
      ? FLY_IN_DURATION_SEC
      : reset
        ? 0
        : prev.flyInElapsedSec;
  const flyInElapsedSec =
    currState.phase === "ready" || baseFlyIn < FLY_IN_DURATION_SEC
      ? Math.min(FLY_IN_DURATION_SEC, baseFlyIn + safeDt)
      : FLY_IN_DURATION_SEC;

  const decayedTrauma = reset
    ? 0
    : Math.max(0, prev.trauma - safeDt * TRAUMA_DECAY_PER_SEC);
  const nextTrauma = Math.min(1, decayedTrauma + computeEventTrauma(events));

  const decayedPunch = reset
    ? 0
    : Math.max(0, prev.fovPunchDeg - safeDt * FOV_PUNCH_DECAY_PER_SEC);
  const nextFovPunch = Math.min(
    MAX_FOV_PUNCH_DEG,
    Math.max(decayedPunch, computeEventFovPunch(events)),
  );

  return {
    levelId: currState.levelId,
    lastTick: currState.tick,
    mode: options.cameraMode,
    blendProgress,
    thirdPersonWeight,
    orbitYawRad,
    followPos,
    lookAhead,
    bossFocusWeight,
    bossWorldPos: targetBossPos,
    flyInElapsedSec,
    clearedLevel: clearedLevel(prev.clearedLevel, frame),
    isDive: reset ? isDiveInto(prev.clearedLevel, frame) : prev.isDive,
    trauma: nextTrauma,
    fovPunchDeg: nextFovPunch,
    shakeClockSec: reset ? 0 : prev.shakeClockSec + safeDt,
    openingWeight,
    openingSec: openingWeight > 0 ? prev.openingSec + safeDt : 0,
    shot:
      frame.actionShot === undefined
        ? null
        : advanceShotCamera(prev.shot, frame.actionShot, safeDt),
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

/**
 * The opening shot: low over the near edge of the Arena, looking up at the arches and the
 * bright surface, and drifting slowly from side to side.
 */
function openingShotPose(sec: number): {
  readonly position: Vec3Tuple;
  readonly lookAt: Vec3Tuple;
} {
  const drift = Math.sin(sec * 0.13);
  const bob = Math.sin(sec * 0.21);
  return {
    position: { x: drift * 2.6, y: 2.0 + bob * 0.2, z: 10.7 },
    lookAt: { x: drift * -0.8, y: 2.75 + bob * 0.15, z: -4 },
  };
}

/** Derive the exact 3D camera pose (position, lookAt, pitch, yaw, fov, distance, shake) for a frame. */
export function computeCameraPose(
  state: ModernCameraState,
  aspect: number,
  reducedMotion: boolean,
): CameraPose {
  const tpW = clamp01(state.thirdPersonWeight);
  const orthoBlend = clamp01(state.blendProgress);

  const flyT = reducedMotion
    ? 1
    : easeOutCubic(state.flyInElapsedSec / FLY_IN_DURATION_SEC);
  const flyRemaining = 1 - flyT;
  // Sinking moves the camera and what it looks at, so the Arena rises into the picture.
  // It still sinks while the bubbles clear, so it eases in as well as out.
  const sink = state.isDive
    ? 1 - smoothstep(0, 1, state.flyInElapsedSec / DIVE_SINK_SEC)
    : 0;

  let shakeX = 0;
  let shakeY = 0;
  let shakeRollRad = 0;
  if (!reducedMotion && state.trauma > 0) {
    const shakeMag = state.trauma * state.trauma * (1 - tpW * 0.45);
    const t = state.shakeClockSec;
    shakeX = Math.sin(t * 53.1) * MAX_SHAKE_POS_OFFSET * shakeMag;
    shakeY = Math.cos(t * 67.7) * MAX_SHAKE_POS_OFFSET * 0.7 * shakeMag;
    shakeRollRad = Math.sin(t * 41.3) * MAX_SHAKE_ROLL_RAD * shakeMag;
  }

  // 1. Raised diorama (40°) & Overhead (85°) full-arena pose
  const basePitch =
    DIORAMA_PITCH_DEG + (OVERHEAD_PITCH_DEG - DIORAMA_PITCH_DEG) * orthoBlend;
  const baseDist = computeCameraDistance(aspect, basePitch, CAMERA_FOV_DEG);
  const orthoPitchDeg = basePitch - flyRemaining * 14;
  const orthoDistance = baseDist * (1 + flyRemaining * 0.36);
  const lateralSweepX =
    Math.sin(flyRemaining * Math.PI * 0.5) * 2.2 * (1 - orthoBlend);
  const orthoTheta = degToRad(orthoPitchDeg);
  const orthoLook: Vec3Tuple = {
    x: shakeX * 0.35,
    y: 0.12 + sink * DIVE_LOOK_DROP + shakeY * 0.25,
    z: 0.15,
  };
  const orthoPos: Vec3Tuple = {
    x: lateralSweepX + shakeX,
    y: orthoDistance * Math.sin(orthoTheta) + sink * DIVE_DROP + shakeY,
    z: orthoDistance * Math.cos(orthoTheta) + orthoLook.z,
  };

  // 2. Low-Angle Panoramic 3rd-Person (18° elevation, 57° wide FOV) around Pip
  const yawRad = tpW > 0.001 ? state.orbitYawRad : 0;
  const fwdX = -Math.sin(yawRad);
  const fwdZ = -Math.cos(yawRad);
  const rightX = Math.cos(yawRad);
  const rightZ = -Math.sin(yawRad);

  const tpTheta = degToRad(THIRD_PERSON_PITCH_DEG);
  const tpHorizDist = THIRD_PERSON_DISTANCE * Math.cos(tpTheta);
  const tpCamHeight = 0.45 + THIRD_PERSON_DISTANCE * Math.sin(tpTheta);

  // Subtle center pull & facing look-ahead keeps the arena majestic even near edges
  const baseAnchorX =
    state.followPos.x * FOLLOW_SHARE_X + state.lookAhead.x * LOOK_AHEAD_SHARE;
  const baseAnchorZ =
    state.followPos.z * FOLLOW_SHARE_Z + state.lookAhead.z * LOOK_AHEAD_SHARE;
  const bossPull = clamp01(state.bossFocusWeight) * 0.34;
  const anchorX = lerpNum(baseAnchorX, state.bossWorldPos.x, bossPull * 0.5);
  const anchorZ = lerpNum(baseAnchorZ, state.bossWorldPos.z, bossPull * 0.35);

  const tpPos: Vec3Tuple = {
    x:
      anchorX -
      fwdX * (tpHorizDist + flyRemaining * 3.2) +
      rightX * Math.sin(flyRemaining * Math.PI * 0.5) * 1.6 +
      shakeX,
    y: tpCamHeight + flyRemaining * 2.4 + sink * DIVE_DROP + shakeY,
    z:
      anchorZ -
      fwdZ * (tpHorizDist + flyRemaining * 3.2) +
      rightZ * Math.sin(flyRemaining * Math.PI * 0.5) * 1.6,
  };
  const tpLookForwardDist = 3.0;
  const tpLookBaseX = anchorX + fwdX * tpLookForwardDist;
  const tpLookBaseZ = anchorZ + fwdZ * tpLookForwardDist;
  const tpLook: Vec3Tuple = {
    x: lerpNum(tpLookBaseX, state.bossWorldPos.x, bossPull) + shakeX * 0.25,
    y: 1.98 + bossPull * 0.22 + sink * DIVE_LOOK_DROP + shakeY * 0.25,
    z: lerpNum(tpLookBaseZ, state.bossWorldPos.z, bossPull * 0.45),
  };

  // Blend cleanly between Diorama/Overhead and 3rd-Person
  const position: Vec3Tuple = {
    x: lerpNum(orthoPos.x, tpPos.x, tpW),
    y: lerpNum(orthoPos.y, tpPos.y, tpW),
    z: lerpNum(orthoPos.z, tpPos.z, tpW),
  };
  const lookAt: Vec3Tuple = {
    x: lerpNum(orthoLook.x, tpLook.x, tpW),
    y: lerpNum(orthoLook.y, tpLook.y, tpW),
    z: lerpNum(orthoLook.z, tpLook.z, tpW),
  };
  const fovPunch = reducedMotion ? 0 : Math.max(0, state.fovPunchDeg);
  const fovDeg = lerpNum(CAMERA_FOV_DEG, THIRD_PERSON_FOV_DEG, tpW) + fovPunch;
  const pitchDeg = lerpNum(orthoPitchDeg, THIRD_PERSON_PITCH_DEG, tpW);
  const distance = lerpNum(orthoDistance, THIRD_PERSON_DISTANCE, tpW);

  if (state.shot !== null) {
    const { focus, yawRad: shotYaw, distance: away } = state.shot;
    const elevation = degToRad(SHOT_ELEVATION_DEG);
    const ground = away * Math.cos(elevation);
    const height = focus.y + away * Math.sin(elevation);
    return {
      position: {
        x: focus.x + Math.sin(shotYaw) * ground + shakeX * 0.5,
        y: height + shakeY * 0.5,
        z: focus.z + Math.cos(shotYaw) * ground,
      },
      lookAt: {
        x: focus.x,
        y: height - ground * Math.tan(degToRad(SHOT_GAZE_DEG)),
        z: focus.z,
      },
      fovDeg: SHOT_FOV_DEG + fovPunch,
      near: CAMERA_NEAR,
      far: CAMERA_FAR,
      pitchDeg: SHOT_GAZE_DEG,
      yawRad: shotYaw,
      distance: away,
      shakeRollRad: shakeRollRad * 0.5,
    };
  }

  if (state.openingWeight > 0) {
    const w = clamp01(state.openingWeight);
    const ease = w * w * (3 - 2 * w);
    const shot = openingShotPose(state.openingSec);
    const toward = (from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple => ({
      x: lerpNum(from.x, to.x, ease),
      y: lerpNum(from.y, to.y, ease),
      z: lerpNum(from.z, to.z, ease),
    });
    return {
      position: toward(position, shot.position),
      lookAt: toward(lookAt, shot.lookAt),
      fovDeg: lerpNum(fovDeg, OPENING_FOV_DEG, ease),
      near: CAMERA_NEAR,
      far: CAMERA_FAR,
      pitchDeg: lerpNum(pitchDeg, 0, ease),
      yawRad,
      distance,
      shakeRollRad: shakeRollRad * (1 - ease),
    };
  }

  return {
    position,
    lookAt,
    fovDeg,
    near: CAMERA_NEAR,
    far: CAMERA_FAR,
    pitchDeg,
    yawRad,
    distance,
    shakeRollRad,
  };
}

/** How far a point is from the camera along its line of sight. */
export function viewDistance(point: Vec3Tuple, pose: CameraPose): number {
  const x = pose.lookAt.x - pose.position.x;
  const y = pose.lookAt.y - pose.position.y;
  const z = pose.lookAt.z - pose.position.z;
  return (
    ((point.x - pose.position.x) * x +
      (point.y - pose.position.y) * y +
      (point.z - pose.position.z) * z) /
    (Math.hypot(x, y, z) || 1)
  );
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
