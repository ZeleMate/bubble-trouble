import {
  ARENA_WIDTH,
  initialBouncesForKind,
  type BonusMultiplier,
  type MusicTrackId,
  type RunState,
  type SimEvent,
} from "../sim/index.js";
import type {
  AudioListenerPose,
  AudioSettings,
  AudioSyncState,
  SoundBankProfile,
} from "./audioSink.js";

export const MAX_SFX_VOICES = 12;
export const DEFAULT_SFX_COOLDOWN_MS = 40;
export const LOW_PRIORITY_SFX_COOLDOWN_MS = 80;
export const BOUNCE_CHAIN_WINDOW_MS = 900;
export const SFX_FAST_FORWARD_SUPPRESS_THRESHOLD = 2;
export const MAX_STEREO_PAN = 0.65;
export const MUSIC_CROSSFADE_DURATION_SEC = 0.3;

export const PENTATONIC_BOUNCE_FREQS_HZ: readonly [
  number,
  number,
  number,
  number,
] = [523.25, 587.33, 659.25, 783.99];

export const PENTATONIC_CRUSH_FREQS_HZ: readonly [
  number,
  number,
  number,
  number,
  number,
] = [523.25, 587.33, 659.25, 783.99, 1046.5];

export const STINGER_DURATIONS_MS: Readonly<Record<StingerId, number>> =
  Object.freeze({
    ready: 1200,
    level_clear: 1600,
    run_won: 3000,
    game_over: 2000,
  });

const BASE_TEMPO_BPM: Readonly<Record<MusicTrackId, number>> = Object.freeze({
  act1: 116,
  act2: 122,
  act3: 112,
  act4: 128,
  kraken: 126,
});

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

export interface ActiveVoiceEntry {
  readonly id: number;
  readonly kind: AudioCueKind;
  readonly priority: CuePriority;
  readonly endsAtMs: number;
}

export interface AudioPlannerState {
  readonly lastPhase: RunState["phase"] | null;
  readonly lastCueTimesMs: Readonly<Record<string, number>>;
  readonly activeVoices: readonly ActiveVoiceEntry[];
  readonly nextVoiceId: number;
  readonly bounceChainStep: number;
  readonly lastBounceAtMs: number;
  readonly stingerUntilMs: number;
  readonly lastMultiplier: BonusMultiplier;
}

export const INITIAL_AUDIO_PLANNER_STATE: AudioPlannerState = Object.freeze({
  lastPhase: null,
  lastCueTimesMs: {},
  activeVoices: [],
  nextVoiceId: 1,
  bounceChainStep: 0,
  lastBounceAtMs: -Infinity,
  stingerUntilMs: 0,
  lastMultiplier: 1,
});

export interface PlannedMusicState {
  readonly active: boolean;
  readonly track: MusicTrackId;
  readonly tempoBpm: number;
  readonly freezeTimbre: boolean;
  readonly lowTimePulse: boolean;
  readonly ducked: boolean;
  readonly bossPhase?: 0 | 1 | 2 | 3;
  /** Every step adds a layer to the music. */
  readonly bonusMultiplier: BonusMultiplier;
}

export type MusicLaneId = "A" | "B";

export interface MusicCrossfadeState {
  readonly initialized: boolean;
  readonly activeLane: MusicLaneId;
  readonly track: MusicTrackId;
  readonly profile: SoundBankProfile;
}

export const INITIAL_CROSSFADE_STATE: MusicCrossfadeState = Object.freeze({
  initialized: false,
  activeLane: "A",
  track: "act1",
  profile: "retro",
});

export interface PlannedMusicCrossfade {
  readonly nextState: MusicCrossfadeState;
  readonly switched: boolean;
  readonly resetStepIndex: boolean;
  readonly fadeDurationSec: number;
  readonly incomingLane: MusicLaneId;
  readonly outgoingLane: MusicLaneId;
  readonly laneATargetGain: number;
  readonly laneBTargetGain: number;
}

export interface SoundBank {
  readonly profile: SoundBankProfile;
  getStepCount(track?: MusicTrackId): number;
  playCue(cue: PlannedSfxCue, startTime: number): void;
  playStinger(stinger: StingerId, startTime: number): void;
  stopStinger(): void;
  scheduleMusicStep(
    stepIndex: number,
    startTime: number,
    stepDurationSec: number,
    state: PlannedMusicState,
    musicBusOverride?: AudioNode,
  ): void;
  dispose(): void;
}

export interface DuckingProfile {
  readonly gainLinear: number;
  readonly lowPassHz: number;
  readonly sweepSeconds: number;
}

export interface PlanAudioStepOptions {
  readonly agentWaiting?: boolean;
}

export interface AudioStepPlan {
  readonly nextState: AudioPlannerState;
  readonly cues: readonly PlannedSfxCue[];
  readonly stinger: StingerId | null;
  readonly music: PlannedMusicState;
  readonly ducking: DuckingProfile;
}

const PRIORITY_RANK: Readonly<Record<CuePriority, number>> = {
  low: 0,
  normal: 1,
  high: 2,
};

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

/** Compute effective music tempo (BPM) with boss phase escalation and low-time +10% urgency. */
export function computeMusicTempoBpm(
  track: MusicTrackId,
  bossPhase: 0 | 1 | 2 | 3,
  lowTime: boolean,
): number {
  let base = BASE_TEMPO_BPM[track];
  if (track === "kraken") {
    base = bossPhase === 3 ? 142 : bossPhase === 2 ? 134 : 126;
  }
  return lowTime ? Math.round(base * 1.1 * 100) / 100 : base;
}

/** Compute equal-power crossfade gain pair for progress in [0, 1]. */
export function computeCrossfadeCurve(progress01: number): {
  readonly outGain: number;
  readonly inGain: number;
} {
  const clamped = !Number.isFinite(progress01)
    ? 1
    : Math.max(0, Math.min(1, progress01));
  const angle = clamped * Math.PI * 0.5;
  return {
    outGain: Math.round(Math.cos(angle) * 10000) / 10000,
    inGain: Math.round(Math.sin(angle) * 10000) / 10000,
  };
}

/**
 * Plan dual-lane ~300 ms music crossfade transitions across motif track changes
 * and Retro <-> Modern SoundBank profile swaps.
 */
export function planMusicCrossfade(
  prev: MusicCrossfadeState,
  track: MusicTrackId,
  profile: SoundBankProfile,
  musicActive: boolean,
): PlannedMusicCrossfade {
  if (!prev.initialized) {
    return {
      nextState: {
        initialized: true,
        activeLane: "A",
        track,
        profile,
      },
      switched: false,
      resetStepIndex: true,
      fadeDurationSec: 0,
      incomingLane: "A",
      outgoingLane: "B",
      laneATargetGain: 1,
      laneBTargetGain: 0,
    };
  }

  const trackChanged = track !== prev.track;
  const profileChanged = profile !== prev.profile;
  if (!trackChanged && !profileChanged) {
    return {
      nextState: prev,
      switched: false,
      resetStepIndex: false,
      fadeDurationSec: 0,
      incomingLane: prev.activeLane,
      outgoingLane: prev.activeLane === "A" ? "B" : "A",
      laneATargetGain: prev.activeLane === "A" ? 1 : 0,
      laneBTargetGain: prev.activeLane === "B" ? 1 : 0,
    };
  }

  const incomingLane: MusicLaneId = prev.activeLane === "A" ? "B" : "A";
  const outgoingLane = prev.activeLane;
  return {
    nextState: {
      initialized: true,
      activeLane: incomingLane,
      track,
      profile,
    },
    switched: true,
    resetStepIndex: trackChanged,
    fadeDurationSec: musicActive ? MUSIC_CROSSFADE_DURATION_SEC : 0,
    incomingLane,
    outgoingLane,
    laneATargetGain: incomingLane === "A" ? 1 : 0,
    laneBTargetGain: incomingLane === "B" ? 1 : 0,
  };
}

/** Compute Agent Run waiting ducking target (-6 dB gain + 1,200 Hz low-pass sweep over 300 ms). */
export function computeDuckingProfile(waiting: boolean): DuckingProfile {
  if (waiting) {
    return {
      gainLinear: Math.pow(10, -6 / 20),
      lowPassHz: 1200,
      sweepSeconds: 0.3,
    };
  }
  return {
    gainLinear: 1,
    lowPassHz: 20_000,
    sweepSeconds: 0.3,
  };
}

function getStingerForTransition(
  prevPhase: RunState["phase"] | null,
  currPhase: RunState["phase"],
  events: readonly SimEvent[],
): StingerId | null {
  if (currPhase !== prevPhase) {
    if (currPhase === "ready") {
      return "ready";
    }
    if (currPhase === "level_clear") {
      return "level_clear";
    }
    if (currPhase === "run_won") {
      return "run_won";
    }
    if (currPhase === "game_over") {
      return "game_over";
    }
  }

  for (const event of events) {
    if (event.type === "runWon") {
      return "run_won";
    }
    if (event.type === "gameOver") {
      return "game_over";
    }
    if (event.type === "levelCleared") {
      return "level_clear";
    }
  }

  return null;
}

function mapEventToCue(
  event: SimEvent,
  bounceChainStep: number,
  lastBounceAtMs: number,
  nowMs: number,
  profile: SoundBankProfile,
  listener?: AudioListenerPose,
): {
  readonly cue: PlannedSfxCue | null;
  readonly nextBounceChainStep: number;
  readonly nextLastBounceAtMs: number;
} {
  const noBounceChange = {
    nextBounceChainStep: bounceChainStep,
    nextLastBounceAtMs: lastBounceAtMs,
  };
  const panAt = (x: number, y: number): number =>
    panFromCameraRelative(x, y, profile, listener);

  switch (event.type) {
    case "bubblePushed":
      return {
        ...noBounceChange,
        cue: {
          kind: "bubble_push",
          priority: "normal",
          durationMs: 100,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.kind,
        },
      };
    case "bubblePushBlocked":
      return {
        ...noBounceChange,
        cue: {
          kind: "bubble_blocked",
          priority: "normal",
          durationMs: 75,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.kind,
        },
      };
    case "bubbleBounced": {
      const progressStep = Math.max(
        0,
        Math.min(
          3,
          initialBouncesForKind(event.kind) - event.remainingBounces - 1,
        ),
      );
      const chainStep =
        nowMs - lastBounceAtMs <= BOUNCE_CHAIN_WINDOW_MS
          ? Math.min(3, Math.max(progressStep, bounceChainStep + 1))
          : progressStep;
      return {
        nextBounceChainStep: chainStep,
        nextLastBounceAtMs: nowMs,
        cue: {
          kind: "bubble_bounce",
          priority: "normal",
          durationMs: 95,
          cooldownMs: 30,
          pan: panAt(event.x, event.y),
          step: chainStep,
          variant: event.kind,
        },
      };
    }
    case "bubbleStopped":
      return {
        ...noBounceChange,
        cue: {
          kind: "bubble_stop",
          priority: "low",
          durationMs: 50,
          cooldownMs: 50,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.kind,
        },
      };
    case "bubblePopped":
      return {
        ...noBounceChange,
        cue: {
          kind: "bubble_pop",
          priority: "normal",
          durationMs: 90,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.points >= 50 ? "high_bonus" : event.reason,
        },
      };
    case "dynamiteFuseLit":
      return {
        ...noBounceChange,
        cue: {
          kind: "dynamite_fuse",
          priority: "normal",
          durationMs: 110,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.kind,
        },
      };
    case "dynamiteDetonated":
      return {
        ...noBounceChange,
        cue: {
          kind: "dynamite_blast",
          priority: "high",
          durationMs: event.kind === "dynamite_super" ? 420 : 280,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.kind === "dynamite_super" ? "super" : "std",
        },
      };
    case "enemyCrushed":
      return {
        ...noBounceChange,
        cue: {
          kind: "enemy_crushed",
          priority: "high",
          durationMs: 220,
          cooldownMs: 30,
          pan: panAt(event.x, event.y),
          step: Math.max(0, Math.min(4, event.comboCount - 1)),
          variant: event.archetype,
        },
      };
    case "enemyTrapped":
      return {
        ...noBounceChange,
        cue: {
          kind: "enemy_trapped",
          priority: "normal",
          durationMs: 150,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.source,
        },
      };
    case "enemyFreed":
      return {
        ...noBounceChange,
        cue: {
          kind: "enemy_freed",
          priority: "normal",
          durationMs: 140,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.archetype,
        },
      };
    case "inkTrapFired":
      return {
        ...noBounceChange,
        cue: {
          kind: "ink_trap_fired",
          priority: "normal",
          durationMs: 140,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: "ink",
        },
      };
    case "jewelFused": {
      const tier =
        event.pattern === "interior_line"
          ? 2
          : event.pattern === "interior_l"
            ? 1
            : 0;
      return {
        ...noBounceChange,
        cue: {
          kind: "jewel_fused",
          priority: "high",
          durationMs: 340,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.tiles[0]?.x ?? 7, event.tiles[0]?.y ?? 6),
          step: tier,
          variant: event.pattern,
        },
      };
    }
    case "drifterSpawned":
      return {
        ...noBounceChange,
        cue: {
          kind: "drifter_spawned",
          priority: "low",
          durationMs: 120,
          cooldownMs: 50,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.kind,
        },
      };
    case "drifterCollected":
      return {
        ...noBounceChange,
        cue: {
          kind: "drifter_collected",
          priority: "high",
          durationMs: event.pearlCompleted === true ? 380 : 200,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant:
            event.pearlCompleted === true ? "pearl_complete" : event.kind,
        },
      };
    case "extraLife":
      return {
        ...noBounceChange,
        cue: {
          kind: "extra_life",
          priority: "high",
          durationMs: 420,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: 0,
          step: 0,
          variant: event.reason,
        },
      };
    case "pipDied":
      return {
        ...noBounceChange,
        cue: {
          kind: "pip_died",
          priority: "high",
          durationMs: 480,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.cause,
        },
      };
    case "pipRespawned":
      return {
        ...noBounceChange,
        cue: {
          kind: "pip_respawned",
          priority: "normal",
          durationMs: 150,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: "respawn",
        },
      };
    case "ammoRespawned":
      return {
        ...noBounceChange,
        cue: {
          kind: "ammo_respawned",
          priority: "low",
          durationMs: 80,
          cooldownMs: LOW_PRIORITY_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 0,
          variant: event.kind,
        },
      };
    case "currentDeflect":
      return {
        ...noBounceChange,
        cue: {
          kind: "current_deflect",
          priority: "low",
          durationMs: 70,
          cooldownMs: 50,
          pan: panAt(event.x, event.y),
          step: Math.min(3, event.deflections),
          variant: event.toDir,
        },
      };
    case "bossTelegraph":
      return {
        ...noBounceChange,
        cue: {
          kind: "boss_telegraph",
          priority: "normal",
          durationMs: 180,
          cooldownMs: 50,
          pan: 0,
          step: 0,
          variant: "telegraph",
        },
      };
    case "bossSlam":
      return {
        ...noBounceChange,
        cue: {
          kind: "boss_slam",
          priority: "high",
          durationMs: 260,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: 0,
          step: 0,
          variant: "slam",
        },
      };
    case "bossDamaged":
      return {
        ...noBounceChange,
        cue: {
          kind: "boss_damaged",
          priority: "high",
          durationMs: 320,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: panAt(event.x, event.y),
          step: 3 - event.hpRemaining,
          variant: event.source,
        },
      };
    case "bossDefeated":
      return {
        ...noBounceChange,
        cue: {
          kind: "boss_defeated",
          priority: "high",
          durationMs: 500,
          cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
          pan: 0,
          step: 0,
          variant: "defeated",
        },
      };
    case "pipMoved":
    case "levelCleared":
    case "runWon":
    case "gameOver":
    case "currentsShifted":
    case "bossPhaseChanged":
      return { ...noBounceChange, cue: null };
  }
}

function tryAllocateVoice(
  voices: ActiveVoiceEntry[],
  cue: PlannedSfxCue,
  nowMs: number,
  nextVoiceId: number,
): { readonly accepted: boolean; readonly nextVoiceId: number } {
  if (voices.length < MAX_SFX_VOICES) {
    voices.push({
      id: nextVoiceId,
      kind: cue.kind,
      priority: cue.priority,
      endsAtMs: nowMs + cue.durationMs,
    });
    return { accepted: true, nextVoiceId: nextVoiceId + 1 };
  }

  // Low-priority cues (e.g. ammoRespawned bloop) never steal combat voices.
  if (cue.priority === "low") {
    return { accepted: false, nextVoiceId };
  }

  const cueRank = PRIORITY_RANK[cue.priority];
  let victimIndex = -1;
  let victimRank = cueRank;
  let victimEndsAtMs = Infinity;
  for (let i = 0; i < voices.length; i += 1) {
    const active = voices[i];
    if (active === undefined) {
      continue;
    }
    const activeRank = PRIORITY_RANK[active.priority];
    if (
      activeRank < victimRank ||
      (activeRank === victimRank &&
        activeRank < cueRank &&
        active.endsAtMs < victimEndsAtMs)
    ) {
      victimIndex = i;
      victimRank = activeRank;
      victimEndsAtMs = active.endsAtMs;
    }
  }

  if (victimIndex < 0) {
    return { accepted: false, nextVoiceId };
  }

  voices.splice(victimIndex, 1);
  voices.push({
    id: nextVoiceId,
    kind: cue.kind,
    priority: cue.priority,
    endsAtMs: nowMs + cue.durationMs,
  });
  return { accepted: true, nextVoiceId: nextVoiceId + 1 };
}

/**
 * The multiplier rises with a crushed Enemy and goes with Pip. Without such an event it only
 * differs because another Run has begun, and that is nothing to hear.
 */
function planMultiplierCue(
  before: BonusMultiplier,
  events: readonly SimEvent[],
): PlannedSfxCue | null {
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
    kind: died ? "multiplier_lost" : "multiplier_up",
    // The hit or the death itself goes first when voices are short.
    priority: "normal",
    // Until the last of its `peak + 1` notes has faded.
    durationMs: died ? 540 + peak * 75 : 520 + peak * 55,
    cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
    pan: 0,
    step: peak,
    variant: `x${String(peak)}`,
  };
}

/**
 * Pure audio cue, stinger, cooldown, <=12 voice-cap, music-tempo, and ducking planner.
 */
export function planAudioStep(
  prevState: AudioPlannerState,
  context: AudioSyncState,
  events: readonly SimEvent[],
  nowMs: number,
  settings: AudioSettings,
  options?: PlanAudioStepOptions,
): AudioStepPlan {
  const activeVoices = prevState.activeVoices.filter((v) => v.endsAtMs > nowMs);
  const lastCueTimesMs: Record<string, number> = {
    ...prevState.lastCueTimesMs,
  };
  let nextVoiceId = prevState.nextVoiceId;
  let bounceChainStep = prevState.bounceChainStep;
  let lastBounceAtMs = prevState.lastBounceAtMs;
  let stingerUntilMs = prevState.stingerUntilMs;

  const suppressAllAudio = settings.muted || context.paused;
  const suppressSfx =
    suppressAllAudio ||
    context.simSpeedMultiplier > SFX_FAST_FORWARD_SUPPRESS_THRESHOLD;

  const stinger = suppressAllAudio
    ? null
    : getStingerForTransition(prevState.lastPhase, context.phase, events);

  if (stinger !== null) {
    stingerUntilMs = nowMs + STINGER_DURATIONS_MS[stinger];
  } else if (suppressAllAudio) {
    stingerUntilMs = 0;
  }

  const acceptedCues: PlannedSfxCue[] = [];
  if (!suppressSfx) {
    const candidates: PlannedSfxCue[] = [];
    for (const event of events) {
      const mapped = mapEventToCue(
        event,
        bounceChainStep,
        lastBounceAtMs,
        nowMs,
        settings.profile,
        context.listener,
      );
      bounceChainStep = mapped.nextBounceChainStep;
      lastBounceAtMs = mapped.nextLastBounceAtMs;
      if (mapped.cue !== null) {
        candidates.push(mapped.cue);
      }
    }
    const multiplierCue = planMultiplierCue(prevState.lastMultiplier, events);
    if (multiplierCue !== null) {
      candidates.push(multiplierCue);
    }
    for (const { kind, x, y, ownGoal } of context.callouts ?? []) {
      candidates.push({
        kind,
        priority: "normal",
        durationMs: kind === "close_call" ? 380 : 620,
        cooldownMs: DEFAULT_SFX_COOLDOWN_MS,
        pan: panFromCameraRelative(x, y, settings.profile, context.listener),
        step: 0,
        variant: ownGoal === true ? "own_goal" : "",
      });
    }

    candidates.sort(
      (a, b) =>
        PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
        b.step - a.step,
    );

    for (const cue of candidates) {
      const lastAt = lastCueTimesMs[cue.kind] ?? -Infinity;
      if (nowMs - lastAt < cue.cooldownMs) {
        continue;
      }

      const allocated = tryAllocateVoice(activeVoices, cue, nowMs, nextVoiceId);
      nextVoiceId = allocated.nextVoiceId;
      if (allocated.accepted) {
        lastCueTimesMs[cue.kind] = nowMs;
        acceptedCues.push(cue);
      }
    }
  }

  const agentWaiting = options?.agentWaiting ?? context.agentWaiting ?? false;
  const musicActive =
    !suppressAllAudio && context.phase === "playing" && nowMs >= stingerUntilMs;

  const music: PlannedMusicState = {
    active: musicActive,
    track: context.musicTrack,
    tempoBpm: computeMusicTempoBpm(
      context.musicTrack,
      context.bossPhase,
      context.lowTime,
    ),
    freezeTimbre: context.freezeActive,
    lowTimePulse: context.lowTime,
    ducked: agentWaiting,
    bossPhase: context.bossPhase,
    bonusMultiplier: context.bonusMultiplier,
  };

  return {
    nextState: {
      lastPhase: context.phase,
      lastCueTimesMs,
      activeVoices,
      nextVoiceId,
      bounceChainStep,
      lastBounceAtMs,
      stingerUntilMs,
      lastMultiplier: context.bonusMultiplier,
    },
    cues: acceptedCues,
    stinger,
    music,
    ducking: computeDuckingProfile(agentWaiting),
  };
}
