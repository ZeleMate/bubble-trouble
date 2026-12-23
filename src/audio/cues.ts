import {
  ARENA_WIDTH,
  initialBouncesForKind,
  type BonusMultiplier,
  type GridCoord,
  type SimEvent,
} from "../sim/index.js";
import type {
  AudioCallout,
  AudioListenerPose,
  SoundBankProfile,
} from "./audioSink.js";

export const DEFAULT_SFX_COOLDOWN_MS = 40;
export const LOW_PRIORITY_SFX_COOLDOWN_MS = 80;
export const MAX_STEREO_PAN = 0.65;
const CALLOUT_DURATIONS_MS: Readonly<Record<AudioCallout["kind"], number>> = {
  close_call: 380,
  friendly_fire: 620,
};
const FUSION_STEPS = { edge: 0, interior_l: 1, interior_line: 2 } as const;

export type CuePriority = "low" | "normal" | "high";

export type StingerId = "ready" | "level_clear" | "run_won" | "game_over";

export type AudioCueKind =
  | "bubble_push"
  | "bubble_blocked"
  | "bubble_bounce"
  | "bubble_stop"
  | "bubble_pop"
  | "dynamite_fuse"
  | "dynamite_blast"
  | "enemy_crushed"
  | "enemy_trapped"
  | "enemy_freed"
  | "ink_trap_fired"
  | "jewel_fused"
  | "drifter_spawned"
  | "drifter_collected"
  | "extra_life"
  | "pip_died"
  | "multiplier_up"
  | "multiplier_lost"
  | "close_call"
  | "friendly_fire"
  | "pip_respawned"
  | "ammo_respawned"
  | "current_deflect"
  | "boss_telegraph"
  | "boss_slam"
  | "boss_damaged"
  | "boss_defeated";

export interface PlannedSfxCue {
  readonly kind: AudioCueKind;
  readonly priority: CuePriority;
  readonly durationMs: number;
  readonly cooldownMs: number;
  readonly pan: number;
  readonly step: number;
  readonly variant: string;
}

/** A cue before it is placed in the stereo field. What is left out has a usual value. */
export interface CueSpec {
  readonly kind: AudioCueKind;
  readonly durationMs: number;
  readonly priority?: CuePriority;
  readonly cooldownMs?: number;
  readonly step?: number;
  readonly variant?: string;
  /** Where it happens. Without a place it is heard in the middle. */
  readonly at?: GridCoord | undefined;
}

/** Compute mono-centered (retro) or spatialized (modern) stereo pan in [-0.65, +0.65]. */
export function panFromArenaX(x: number, profile: SoundBankProfile): number {
  if (profile === "retro" || !Number.isFinite(x)) {
    return 0;
  }
  const maxX = ARENA_WIDTH - 1;
  const clamped = Math.max(0, Math.min(maxX, x));
  const normalized = (clamped / maxX) * 2 - 1;
  return Math.round(normalized * MAX_STEREO_PAN * 1000) / 1000;
}

/**
 * Compute camera-relative stereo pan in [-0.65, +0.65] for 3D Modern mode (falling back
 * to arena-X panning when no 3rd-person listener pose is supplied, or 0 for Retro).
 */
export function panFromCameraRelative(
  x: number,
  y: number,
  profile: SoundBankProfile,
  listener?: AudioListenerPose,
): number {
  if (profile === "retro" || !Number.isFinite(x)) {
    return 0;
  }
  if (
    listener === undefined ||
    !listener.thirdPerson ||
    !Number.isFinite(y) ||
    !Number.isFinite(listener.x) ||
    !Number.isFinite(listener.y) ||
    !Number.isFinite(listener.cameraYawRad)
  ) {
    return panFromArenaX(x, profile);
  }
  const dx = x - listener.x;
  const dz = y - listener.y;
  const rightDot =
    dx * Math.cos(listener.cameraYawRad) - dz * Math.sin(listener.cameraYawRad);
  const normalized = Math.max(-1, Math.min(1, rightDot / 6.5));
  return Math.round(normalized * MAX_STEREO_PAN * 1000) / 1000;
}

export function placeCue(
  spec: CueSpec,
  profile: SoundBankProfile,
  listener?: AudioListenerPose,
): PlannedSfxCue {
  const { at } = spec;
  return {
    kind: spec.kind,
    priority: spec.priority ?? "normal",
    durationMs: spec.durationMs,
    cooldownMs: spec.cooldownMs ?? DEFAULT_SFX_COOLDOWN_MS,
    pan:
      at === undefined
        ? 0
        : panFromCameraRelative(at.x, at.y, profile, listener),
    step: spec.step ?? 0,
    variant: spec.variant ?? "",
  };
}

/** How often this Bubble has bounced so far, from 0 for the first time. */
export function bounceStepOf(
  event: Extract<SimEvent, { type: "bubbleBounced" }>,
): number {
  const bounces = initialBouncesForKind(event.kind) - event.remainingBounces;
  return Math.max(0, Math.min(3, bounces - 1));
}

/** What a Sim Event sounds like, or null if it is silent. */
export function cueForEvent(
  event: SimEvent,
  bounceChainStep: number,
): CueSpec | null {
  switch (event.type) {
    case "bubblePushed":
      return {
        kind: "bubble_push",
        durationMs: 100,
        variant: event.kind,
        at: event,
      };
    case "bubblePushBlocked":
      return {
        kind: "bubble_blocked",
        durationMs: 75,
        variant: event.kind,
        at: event,
      };
    case "bubbleBounced":
      return {
        kind: "bubble_bounce",
        durationMs: 95,
        cooldownMs: 30,
        step: bounceChainStep,
        variant: event.kind,
        at: event,
      };
    case "bubbleStopped":
      return {
        kind: "bubble_stop",
        priority: "low",
        durationMs: 50,
        cooldownMs: 50,
        variant: event.kind,
        at: event,
      };
    case "bubblePopped":
      return {
        kind: "bubble_pop",
        durationMs: 90,
        variant: event.points >= 50 ? "high_bonus" : event.reason,
        at: event,
      };
    case "dynamiteFuseLit":
      return {
        kind: "dynamite_fuse",
        durationMs: 110,
        variant: event.kind,
        at: event,
      };
    case "dynamiteDetonated": {
      const isSuper = event.kind === "dynamite_super";
      return {
        kind: "dynamite_blast",
        priority: "high",
        durationMs: isSuper ? 420 : 280,
        variant: isSuper ? "super" : "std",
        at: event,
      };
    }
    case "enemyCrushed":
      return {
        kind: "enemy_crushed",
        priority: "high",
        durationMs: 220,
        cooldownMs: 30,
        step: Math.max(0, Math.min(4, event.comboCount - 1 + event.bounces)),
        variant: event.archetype,
        at: event,
      };
    case "enemyTrapped":
      return {
        kind: "enemy_trapped",
        durationMs: 150,
        variant: event.source,
        at: event,
      };
    case "enemyFreed":
      return {
        kind: "enemy_freed",
        durationMs: 140,
        variant: event.archetype,
        at: event,
      };
    case "inkTrapFired":
      return {
        kind: "ink_trap_fired",
        durationMs: 140,
        variant: "ink",
        at: event,
      };
    case "jewelFused":
      return {
        kind: "jewel_fused",
        priority: "high",
        durationMs: 340,
        step: FUSION_STEPS[event.pattern],
        variant: event.pattern,
        at: event.tiles[0] ?? { x: 7, y: 6 },
      };
    case "drifterSpawned":
      return {
        kind: "drifter_spawned",
        priority: "low",
        durationMs: 120,
        cooldownMs: 50,
        variant: event.kind,
        at: event,
      };
    case "drifterCollected": {
      const isPearlComplete = event.pearlCompleted === true;
      return {
        kind: "drifter_collected",
        priority: "high",
        durationMs: isPearlComplete ? 380 : 200,
        variant: isPearlComplete ? "pearl_complete" : event.kind,
        at: event,
      };
    }
    case "extraLife":
      return {
        kind: "extra_life",
        priority: "high",
        durationMs: 420,
        variant: event.reason,
      };
    case "pipDied":
      return {
        kind: "pip_died",
        priority: "high",
        durationMs: 480,
        variant: event.cause,
        at: event,
      };
    case "pipRespawned":
      return {
        kind: "pip_respawned",
        durationMs: 150,
        variant: "respawn",
        at: event,
      };
    case "ammoRespawned":
      return {
        kind: "ammo_respawned",
        priority: "low",
        durationMs: 80,
        cooldownMs: LOW_PRIORITY_SFX_COOLDOWN_MS,
        variant: event.kind,
        at: event,
      };
    case "currentDeflect":
      return {
        kind: "current_deflect",
        priority: "low",
        durationMs: 70,
        cooldownMs: 50,
        step: Math.min(3, event.deflections),
        variant: event.toDir,
        at: event,
      };
    case "bossTelegraph":
      return {
        kind: "boss_telegraph",
        durationMs: 180,
        cooldownMs: 50,
        variant: "telegraph",
      };
    case "bossSlam":
      return {
        kind: "boss_slam",
        priority: "high",
        durationMs: 260,
        variant: "slam",
      };
    case "bossDamaged":
      return {
        kind: "boss_damaged",
        priority: "high",
        durationMs: 320,
        step: 3 - event.hpRemaining,
        variant: event.source,
        at: event,
      };
    case "bossDefeated":
      return {
        kind: "boss_defeated",
        priority: "high",
        durationMs: 500,
        variant: "defeated",
      };
    case "pipMoved":
    case "levelCleared":
    case "runWon":
    case "gameOver":
    case "currentsShifted":
    case "bossPhaseChanged":
      return null;
  }
}

/**
 * The multiplier rises with a crushed Enemy and goes with Pip. Without such an event it only
 * differs because another Run has begun, and that is nothing to hear.
 */
export function cueForMultiplier(
  before: BonusMultiplier,
  events: readonly SimEvent[],
): CueSpec | null {
  let peak = before;
  let died = false;
  for (const event of events) {
    if (event.type === "enemyCrushed" && event.multiplier > peak) {
      peak = event.multiplier;
    }
    died ||= event.type === "pipDied";
  }
  if (died ? peak === 1 : peak === before) {
    return null;
  }
  return {
    // Of normal priority: the hit or the death itself goes first when voices are short.
    kind: died ? "multiplier_lost" : "multiplier_up",
    // Until the last of its `peak + 1` notes has faded.
    durationMs: died ? 540 + peak * 75 : 520 + peak * 55,
    step: peak,
    variant: `x${String(peak)}`,
  };
}

export function cueForCallout(callout: AudioCallout): CueSpec {
  return {
    kind: callout.kind,
    durationMs: CALLOUT_DURATIONS_MS[callout.kind],
    variant: callout.ownGoal === true ? "own_goal" : "",
    at: callout,
  };
}
