import type { BonusMultiplier, RunState, SimEvent } from "../sim/index.js";
import type { AudioSettings, AudioSyncState } from "./audioSink.js";
import {
  bounceStepOf,
  cueForCallout,
  cueForEvent,
  cueForMultiplier,
  placeCue,
  type AudioCueKind,
  type CuePriority,
  type CueSpec,
  type PlannedSfxCue,
  type StingerId,
} from "./cues.js";
import {
  planDiveSound,
  type DiveSoundAction,
  type DiveSoundState,
} from "./diveSound.js";
import {
  computeDuckingProfile,
  computeMusicTempoBpm,
  type DuckingProfile,
  type PlannedMusicState,
} from "./musicPlanner.js";

export const MAX_SFX_VOICES = 12;
export const BOUNCE_CHAIN_WINDOW_MS = 900;
export const SFX_FAST_FORWARD_SUPPRESS_THRESHOLD = 2;

export const STINGER_DURATIONS_MS: Readonly<Record<StingerId, number>> =
  Object.freeze({
    ready: 1200,
    level_clear: 1600,
    run_won: 3000,
    game_over: 2000,
  });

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
  readonly dive: DiveSoundState | null;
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
  dive: null,
});

export interface AudioStepPlan {
  readonly nextState: AudioPlannerState;
  readonly cues: readonly PlannedSfxCue[];
  readonly stinger: StingerId | null;
  readonly dive: DiveSoundAction | null;
  readonly music: PlannedMusicState;
  readonly ducking: DuckingProfile;
}

const PRIORITY_RANK: Readonly<Record<CuePriority, number>> = {
  low: 0,
  normal: 1,
  high: 2,
};

const STINGER_BY_EVENT: Partial<Record<SimEvent["type"], StingerId>> = {
  runWon: "run_won",
  gameOver: "game_over",
  levelCleared: "level_clear",
};

function isStingerPhase(phase: RunState["phase"]): phase is StingerId {
  return phase in STINGER_DURATIONS_MS;
}

function chooseStinger(
  lastPhase: RunState["phase"] | null,
  phase: RunState["phase"],
  events: readonly SimEvent[],
): StingerId | null {
  if (phase !== lastPhase && isStingerPhase(phase)) {
    return phase;
  }
  // A phase without any Ticks only shows in the events.
  for (const { type } of events) {
    const stinger = STINGER_BY_EVENT[type];
    if (stinger !== undefined) {
      return stinger;
    }
  }
  return null;
}

/**
 * The voices that are playing and when each cue was last heard. A cue is dropped if it was
 * just played, or if all voices are busy with cues that matter as much.
 */
class VoicePool {
  readonly lastCueTimesMs: Record<string, number>;
  readonly voices: ActiveVoiceEntry[];
  nextVoiceId: number;
  private readonly nowMs: number;

  constructor(state: AudioPlannerState, nowMs: number) {
    this.nowMs = nowMs;
    this.lastCueTimesMs = { ...state.lastCueTimesMs };
    this.voices = state.activeVoices.filter((v) => v.endsAtMs > nowMs);
    this.nextVoiceId = state.nextVoiceId;
  }

  /** Take a voice for this cue, from a less important one if need be. */
  tryPlay({ kind, priority, durationMs, cooldownMs }: PlannedSfxCue): boolean {
    const lastAt = this.lastCueTimesMs[kind] ?? -Infinity;
    if (this.nowMs - lastAt < cooldownMs || !this.makeRoomFor(priority)) {
      return false;
    }
    this.voices.push({
      id: this.nextVoiceId,
      kind,
      priority,
      endsAtMs: this.nowMs + durationMs,
    });
    this.nextVoiceId += 1;
    this.lastCueTimesMs[kind] = this.nowMs;
    return true;
  }

  private makeRoomFor(priority: CuePriority): boolean {
    if (this.voices.length < MAX_SFX_VOICES) {
      return true;
    }
    const [victim] = this.voices
      .filter(
        (voice) => PRIORITY_RANK[voice.priority] < PRIORITY_RANK[priority],
      )
      .sort(
        (a, b) =>
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
          a.endsAtMs - b.endsAtMs,
      );
    if (victim === undefined) {
      return false;
    }
    this.voices.splice(this.voices.indexOf(victim), 1);
    return true;
  }
}

/** Bounces that follow each other quickly climb the scale. */
function planEventCues(
  state: AudioPlannerState,
  events: readonly SimEvent[],
  nowMs: number,
): {
  readonly specs: readonly CueSpec[];
  readonly bounceChainStep: number;
  readonly lastBounceAtMs: number;
} {
  let { bounceChainStep, lastBounceAtMs } = state;
  const specs: CueSpec[] = [];
  for (const event of events) {
    if (event.type === "bubbleBounced") {
      const isChained = nowMs - lastBounceAtMs <= BOUNCE_CHAIN_WINDOW_MS;
      const step = bounceStepOf(event);
      bounceChainStep = isChained
        ? Math.min(3, Math.max(step, bounceChainStep + 1))
        : step;
      lastBounceAtMs = nowMs;
    }
    const spec = cueForEvent(event, bounceChainStep);
    if (spec !== null) {
      specs.push(spec);
    }
  }
  return { specs, bounceChainStep, lastBounceAtMs };
}

function planMusic(
  context: AudioSyncState,
  active: boolean,
): PlannedMusicState {
  const { musicTrack: track, bossPhase, lowTime } = context;
  return {
    active,
    track,
    tempoBpm: computeMusicTempoBpm(track, bossPhase, lowTime),
    freezeTimbre: context.freezeActive,
    lowTimePulse: lowTime,
    ducked: context.agentWaiting ?? false,
    bossPhase,
    bonusMultiplier: context.bonusMultiplier,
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
): AudioStepPlan {
  const isSilent = settings.muted || context.paused;
  const isFastForward =
    context.simSpeedMultiplier > SFX_FAST_FORWARD_SUPPRESS_THRESHOLD;
  const pool = new VoicePool(prevState, nowMs);
  let { bounceChainStep, lastBounceAtMs } = prevState;
  let cues: readonly PlannedSfxCue[] = [];

  if (!isSilent && !isFastForward) {
    const planned = planEventCues(prevState, events, nowMs);
    ({ bounceChainStep, lastBounceAtMs } = planned);
    const multiplier = cueForMultiplier(prevState.lastMultiplier, events);
    cues = [
      ...planned.specs,
      ...(multiplier === null ? [] : [multiplier]),
      ...(context.callouts ?? []).map(cueForCallout),
    ]
      .map((spec) => placeCue(spec, settings.profile, context.listener))
      .sort(
        (a, b) =>
          PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
          b.step - a.step,
      )
      .filter((cue) => pool.tryPlay(cue));
  }

  const stinger = isSilent
    ? null
    : chooseStinger(prevState.lastPhase, context.phase, events);
  const stingerUntilMs = isSilent
    ? 0
    : stinger === null
      ? prevState.stingerUntilMs
      : nowMs + STINGER_DURATIONS_MS[stinger];
  const dive = planDiveSound(
    prevState.dive,
    context,
    nowMs,
    !isSilent && !isFastForward,
  );
  const music = planMusic(
    context,
    !isSilent && context.phase === "playing" && nowMs >= stingerUntilMs,
  );

  return {
    nextState: {
      lastPhase: context.phase,
      lastCueTimesMs: pool.lastCueTimesMs,
      activeVoices: pool.voices,
      nextVoiceId: pool.nextVoiceId,
      bounceChainStep,
      lastBounceAtMs,
      stingerUntilMs,
      lastMultiplier: context.bonusMultiplier,
      dive: dive.nextState,
    },
    cues,
    stinger,
    dive: dive.action,
    music,
    ducking: computeDuckingProfile(music.ducked),
  };
}
