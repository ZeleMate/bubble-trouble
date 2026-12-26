import type { RunState, SimEvent } from "../sim/index.js";
import {
  DEFAULT_AUDIO_SETTINGS,
  resolveAudioSettings,
  type AudioSettings,
  type AudioSink,
  type AudioStatus,
  type AudioSyncState,
  type SoundBankProfile,
} from "./audioSink.js";
import { AudioStateTracker } from "./audioStateTracker.js";
import {
  INITIAL_AUDIO_PLANNER_STATE,
  planAudioStep,
  type AudioPlannerState,
  type AudioStepPlan,
} from "./cuePlanner.js";
import { Mixer } from "./mixer.js";
import type { PlannedMusicState } from "./musicPlanner.js";

const MUSIC_POLL_INTERVAL_MS = 25;

export interface VisibilityTarget {
  readonly visibilityState?: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface WebAudioSinkConfig {
  readonly settings?: Partial<AudioSettings>;
  readonly createAudioContext?: () => AudioContext | null;
  readonly nowMs?: () => number;
  readonly setIntervalFn?: (cb: () => void, ms: number) => unknown;
  readonly clearIntervalFn?: (handle: unknown) => void;
  readonly visibilityTarget?: VisibilityTarget | null;
}

function defaultCreateAudioContext(): AudioContext | null {
  const globalObj = globalThis as {
    readonly AudioContext?: typeof AudioContext;
    readonly webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = globalObj.AudioContext ?? globalObj.webkitAudioContext;
  if (typeof Ctor !== "function") {
    return null;
  }
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function defaultNowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function defaultVisibilityTarget(): VisibilityTarget | null {
  return typeof document !== "undefined" ? document : null;
}

const SILENT_MUSIC: PlannedMusicState = {
  active: false,
  track: "act1",
  tempoBpm: 116,
  freezeTimbre: false,
  lowTimePulse: false,
  ducked: false,
  bossPhase: 0,
  bonusMultiplier: 1,
};

/**
 * Browser Web Audio implementation of AudioSink. It decides when there may be sound at all:
 * after the first gesture, while the page is visible, and unless paused or muted. The Mixer
 * holds what is audible, and planAudioStep decides what that is.
 */
export class WebAudioSink implements AudioSink {
  private readonly createAudioContext: () => AudioContext | null;
  private readonly nowMs: () => number;
  private readonly setIntervalFn: (cb: () => void, ms: number) => unknown;
  private readonly clearIntervalFn: (handle: unknown) => void;
  private readonly visibilityTarget: VisibilityTarget | null;

  private readonly tracker = new AudioStateTracker();
  private settings: AudioSettings;
  private plannerState: AudioPlannerState = INITIAL_AUDIO_PLANNER_STATE;
  private music: PlannedMusicState = SILENT_MUSIC;
  private mixer: Mixer | null = null;
  private unlocked = false;
  private disposed = false;
  private paused = false;
  private hidden = false;
  private timerHandle: unknown = null;

  constructor(config: WebAudioSinkConfig = {}) {
    this.settings = resolveAudioSettings(
      config.settings ?? DEFAULT_AUDIO_SETTINGS,
    );
    this.createAudioContext =
      config.createAudioContext ?? defaultCreateAudioContext;
    this.nowMs = config.nowMs ?? defaultNowMs;
    this.setIntervalFn =
      config.setIntervalFn ?? ((cb, ms) => globalThis.setInterval(cb, ms));
    this.clearIntervalFn =
      config.clearIntervalFn ??
      ((handle) => {
        globalThis.clearInterval(handle as ReturnType<typeof setInterval>);
      });
    this.visibilityTarget =
      config.visibilityTarget !== undefined
        ? config.visibilityTarget
        : defaultVisibilityTarget();
    this.hidden = this.visibilityTarget?.visibilityState === "hidden";
    this.visibilityTarget?.addEventListener(
      "visibilitychange",
      this.onVisibilityChange,
    );
  }

  async unlock(): Promise<void> {
    if (this.disposed) {
      return;
    }
    const mixer = this.ensureMixer();
    if (mixer === null) {
      return;
    }
    if (mixer.context.state === "suspended" && !this.shouldBeSilent()) {
      try {
        await mixer.context.resume();
      } catch {
        // Autoplay policy blocked resume before valid gesture; next gesture will retry.
        return;
      }
    }
    // Disposed while the context was resuming.
    if (this.mixer !== mixer) {
      return;
    }

    this.unlocked = true;
    mixer.applySettings(this.settings);
    this.syncTransport();
    this.timerHandle ??= this.setIntervalFn(() => {
      this.tickMusicScheduler();
    }, MUSIC_POLL_INTERVAL_MS);
  }

  setSettings(settings: AudioSettings): void {
    if (this.disposed) {
      return;
    }
    const { mixer } = this;
    const lastProfile = this.settings.profile;
    this.settings = resolveAudioSettings(settings);
    if (mixer !== null) {
      const { profile } = this.settings;
      if (profile !== lastProfile) {
        mixer.bank.stopStinger();
        mixer.bank.stopDive();
        mixer.selectMusic(this.music.track, profile, this.music.active);
      }
      mixer.applySettings(this.settings);
    }
    this.syncTransport();
  }

  /** Return the currently active SoundBank profile ("retro" | "modern"). */
  getActiveProfile(): SoundBankProfile {
    return this.settings.profile;
  }

  sync(
    state: Readonly<RunState>,
    status: AudioStatus,
    events: readonly SimEvent[],
  ): void {
    if (this.disposed) {
      return;
    }
    const context = this.tracker.observe(state, status, events);
    this.paused = context.paused;
    const before = this.plannerState;
    const plan = planAudioStep(
      before,
      context,
      events,
      this.nowMs(),
      this.settings,
    );
    const { mixer } = this;
    if (mixer !== null) {
      this.play(mixer, context, plan);
    }
    this.music = plan.music;

    // The context is still locked before the first gesture, and resumes asynchronously
    // after a pause. Keep the last phase the player could hear, so the stinger of the
    // current phase plays as soon as audio runs. So does a dive. Muting drops it on purpose.
    const isMissed =
      !this.settings.muted && (context.paused || !this.isAudible());
    this.plannerState = isMissed
      ? {
          ...plan.nextState,
          lastPhase: before.lastPhase,
          dive: before.dive,
          ...(plan.stinger === null
            ? {}
            : { stingerUntilMs: before.stingerUntilMs }),
        }
      : plan.nextState;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.timerHandle !== null) {
      this.clearIntervalFn(this.timerHandle);
      this.timerHandle = null;
    }
    this.visibilityTarget?.removeEventListener(
      "visibilitychange",
      this.onVisibilityChange,
    );
    this.mixer?.dispose();
    this.mixer = null;
  }

  /** Advance lookahead music scheduler (exposed cleanly for deterministic unit tests). */
  tickMusicScheduler(): void {
    if (this.music.active && this.isAudible()) {
      this.mixer?.scheduleMusic(this.music);
    }
  }

  private readonly onVisibilityChange = (): void => {
    this.hidden = this.visibilityTarget?.visibilityState === "hidden";
    this.syncTransport();
  };

  private play(
    mixer: Mixer,
    context: AudioSyncState,
    plan: AudioStepPlan,
  ): void {
    const { music, ducking, stinger, dive, cues } = plan;
    const isNewLevel =
      context.phase === "ready" && this.plannerState.lastPhase !== "ready";
    if (isNewLevel || (music.active && !this.music.active)) {
      mixer.bank.stopStinger();
    }
    if (dive?.type === "stop") {
      mixer.bank.stopDive();
    }
    mixer.selectMusic(
      music.track,
      this.settings.profile,
      music.active || this.music.active,
    );
    mixer.setFrozen(music.freezeTimbre);
    mixer.setDucked(music.ducked, ducking);
    this.syncTransport();

    if (!this.isAudible()) {
      return;
    }
    const now = mixer.context.currentTime;
    if (stinger !== null) {
      mixer.bank.playStinger(stinger, now + 0.01);
      mixer.restartMusic(0.05);
    }
    if (dive?.type === "start") {
      mixer.bank.playDive(dive.swellSec, now + 0.005);
    }
    for (const cue of cues) {
      mixer.bank.playCue(cue, now + 0.005);
    }
  }

  private ensureMixer(): Mixer | null {
    if (this.mixer === null) {
      const context = this.createAudioContext();
      if (context !== null) {
        this.mixer = new Mixer(context, this.music.track, this.settings);
      }
    }
    return this.mixer;
  }

  private shouldBeSilent(): boolean {
    return this.paused || this.hidden || this.settings.muted;
  }

  private isAudible(): boolean {
    return (
      this.unlocked && !this.hidden && this.mixer?.context.state === "running"
    );
  }

  /** Suspend or resume the AudioContext. */
  private syncTransport(): void {
    if (this.mixer === null || !this.unlocked) {
      return;
    }
    const { context } = this.mixer;
    if (this.shouldBeSilent()) {
      if (context.state === "running") {
        void context.suspend().catch(() => undefined);
      }
    } else if (context.state === "suspended") {
      void context.resume().catch(() => undefined);
    }
  }
}
