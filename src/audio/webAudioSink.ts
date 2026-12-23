import type { MusicTrackId, SimEvent } from "../sim/index.js";
import {
  DEFAULT_AUDIO_SETTINGS,
  resolveAudioSettings,
  type AudioSettings,
  type AudioSink,
  type AudioSyncState,
  type SoundBankProfile,
} from "./audioSink.js";
import {
  INITIAL_AUDIO_PLANNER_STATE,
  INITIAL_CROSSFADE_STATE,
  planAudioStep,
  planMusicCrossfade,
  type AudioPlannerState,
  type MusicCrossfadeState,
  type PlannedMusicState,
  type SoundBank,
} from "./cuePlanner.js";
import { ModernSoundBank } from "./modernSoundBank.js";
import { RetroSoundBank } from "./retroSoundBank.js";
import { SmoothedParam } from "./smoothedParam.js";

export const MUSIC_POLL_INTERVAL_MS = 25;
export const MUSIC_LOOKAHEAD_SEC = 0.1;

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

interface AudioGraph {
  readonly ctx: AudioContext;
  readonly masterGain: GainNode;
  readonly compressor: DynamicsCompressorNode;
  readonly sfxGain: GainNode;
  readonly musicGain: GainNode;
  readonly musicFilter: BiquadFilterNode;
  readonly duckFilter: BiquadFilterNode;
  readonly duckGain: GainNode;
  readonly musicLaneA: GainNode;
  readonly musicLaneB: GainNode;
  readonly laneARamp: SmoothedParam;
  readonly laneBRamp: SmoothedParam;
  readonly duckGainRamp: SmoothedParam;
  readonly duckFreqRamp: SmoothedParam;
  retroBank: RetroSoundBank | null;
  modernBank: ModernSoundBank | null;
  activeBank: SoundBank;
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

/**
 * Browser Web Audio implementation of AudioSink with master DynamicsCompressorNode,
 * lookahead music scheduler (25 ms poll / 100 ms lookahead), dual-lane ~300 ms
 * music crossfades, Agent Run waiting ducking, visibility suspend, and hot-swappable
 * RetroSoundBank <-> ModernSoundBank synthesis.
 */
export class WebAudioSink implements AudioSink {
  private readonly createAudioContext: () => AudioContext | null;
  private readonly nowMs: () => number;
  private readonly setIntervalFn: (cb: () => void, ms: number) => unknown;
  private readonly clearIntervalFn: (handle: unknown) => void;
  private readonly visibilityTarget: VisibilityTarget | null;

  private settings: AudioSettings;
  private plannerState: AudioPlannerState = INITIAL_AUDIO_PLANNER_STATE;
  private crossfadeState: MusicCrossfadeState = INITIAL_CROSSFADE_STATE;
  private graph: AudioGraph | null = null;
  private unlocked = false;
  private disposed = false;
  private paused = false;
  private hidden = false;
  private lastDucked = false;
  private lastFreezeTimbre: boolean | null = null;
  private musicState: PlannedMusicState = {
    active: false,
    track: "act1",
    tempoBpm: 116,
    freezeTimbre: false,
    lowTimePulse: false,
    ducked: false,
    bossPhase: 0,
    bonusMultiplier: 1,
  };
  private nextMusicNoteTimeSec = 0;
  private musicStepIndex = 0;
  private timerHandle: unknown = null;
  private readonly onVisibilityChange: () => void;

  constructor(config?: WebAudioSinkConfig) {
    this.settings = resolveAudioSettings(
      config?.settings ?? DEFAULT_AUDIO_SETTINGS,
    );
    this.createAudioContext =
      config?.createAudioContext ?? defaultCreateAudioContext;
    this.nowMs = config?.nowMs ?? defaultNowMs;
    this.setIntervalFn =
      config?.setIntervalFn ?? ((cb, ms) => globalThis.setInterval(cb, ms));
    this.clearIntervalFn =
      config?.clearIntervalFn ??
      ((handle) => {
        globalThis.clearInterval(handle as ReturnType<typeof setInterval>);
      });
    this.visibilityTarget =
      config?.visibilityTarget !== undefined
        ? config.visibilityTarget
        : defaultVisibilityTarget();
    this.hidden = this.visibilityTarget?.visibilityState === "hidden";

    this.onVisibilityChange = () => {
      this.hidden = this.visibilityTarget?.visibilityState === "hidden";
      this.syncContextTransportState();
    };
    this.visibilityTarget?.addEventListener(
      "visibilitychange",
      this.onVisibilityChange,
    );
  }

  async unlock(): Promise<void> {
    if (this.disposed) {
      return;
    }
    const graph = this.ensureGraph();
    if (graph === null) {
      return;
    }

    if (
      graph.ctx.state === "suspended" &&
      !this.paused &&
      !this.hidden &&
      !this.settings.muted
    ) {
      try {
        await graph.ctx.resume();
      } catch {
        // Autoplay policy blocked resume before valid gesture; next gesture will retry.
        return;
      }
    }

    if (this.isDisposed() || this.graph !== graph) {
      return;
    }

    this.unlocked = true;
    this.applySettingsToGraph(graph);
    this.syncContextTransportState();
    this.startScheduler();
  }

  setSettings(settings: AudioSettings): void {
    if (this.disposed) {
      return;
    }
    const prevProfile = this.settings.profile;
    this.settings = resolveAudioSettings(settings);
    if (this.graph !== null) {
      if (this.settings.profile !== prevProfile) {
        this.graph.activeBank.stopStinger();
        this.switchBankAndCrossfade(
          this.graph,
          this.musicState.track,
          this.settings.profile,
          this.musicState.active,
        );
      }
      this.applySettingsToGraph(this.graph);
    }
    this.syncContextTransportState();
  }

  /** Return the currently active SoundBank profile ("retro" | "modern"). */
  getActiveProfile(): SoundBankProfile {
    return this.graph?.activeBank.profile ?? this.settings.profile;
  }

  sync(context: AudioSyncState, events: readonly SimEvent[]): void {
    if (this.disposed) {
      return;
    }

    this.paused = context.paused;
    const prevPlannerState = this.plannerState;
    const prevPhase = prevPlannerState.lastPhase;
    const wasMusicActive = this.musicState.active;
    const plan = planAudioStep(
      this.plannerState,
      context,
      events,
      this.nowMs(),
      this.settings,
    );
    this.plannerState = plan.nextState;
    this.musicState = plan.music;

    const graph = this.graph;
    if (graph !== null) {
      if (
        (context.phase === "ready" && prevPhase !== "ready") ||
        (!wasMusicActive && plan.music.active)
      ) {
        graph.activeBank.stopStinger();
      }

      this.switchBankAndCrossfade(
        graph,
        plan.music.track,
        this.settings.profile,
        plan.music.active || wasMusicActive,
      );
      this.applyFreezeFilter(graph, plan.music.freezeTimbre);
      this.applyDucking(graph, plan.music.ducked, plan.ducking);
      this.syncContextTransportState();

      if (this.isAudible(graph)) {
        const nowSec = graph.ctx.currentTime;
        if (plan.stinger !== null) {
          graph.activeBank.playStinger(plan.stinger, nowSec + 0.01);
          this.musicStepIndex = 0;
          this.nextMusicNoteTimeSec = nowSec + 0.05;
        }
        for (const cue of plan.cues) {
          graph.activeBank.playCue(cue, nowSec + 0.005);
        }
      }
    } else if (plan.music.track !== this.crossfadeState.track) {
      this.musicStepIndex = 0;
      this.crossfadeState = {
        ...this.crossfadeState,
        track: plan.music.track,
      };
    }

    // The context is still locked before the first gesture, and resumes asynchronously
    // after a pause. Keep the last phase the player could hear, so the stinger of the
    // current phase plays as soon as audio runs. Muting drops it on purpose.
    if (
      !this.settings.muted &&
      (context.paused || graph === null || !this.isAudible(graph))
    ) {
      this.plannerState = {
        ...plan.nextState,
        lastPhase: prevPhase,
        ...(plan.stinger !== null
          ? { stingerUntilMs: prevPlannerState.stingerUntilMs }
          : {}),
      };
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopScheduler();
    this.visibilityTarget?.removeEventListener(
      "visibilitychange",
      this.onVisibilityChange,
    );
    if (this.graph !== null) {
      const {
        ctx,
        masterGain,
        compressor,
        sfxGain,
        musicGain,
        musicFilter,
        duckFilter,
        duckGain,
        musicLaneA,
        musicLaneB,
        retroBank,
        modernBank,
      } = this.graph;
      this.graph = null;
      retroBank?.dispose();
      modernBank?.dispose();
      musicLaneA.disconnect();
      musicLaneB.disconnect();
      sfxGain.disconnect();
      musicFilter.disconnect();
      duckFilter.disconnect();
      duckGain.disconnect();
      musicGain.disconnect();
      compressor.disconnect();
      masterGain.disconnect();
      this.lastFreezeTimbre = null;
      void ctx.close().catch(() => undefined);
    }
  }

  /** Advance lookahead music scheduler (exposed cleanly for deterministic unit tests). */
  tickMusicScheduler(): void {
    if (
      this.disposed ||
      !this.unlocked ||
      this.hidden ||
      this.graph === null ||
      !this.musicState.active ||
      this.graph.ctx.state !== "running"
    ) {
      return;
    }

    const { ctx, activeBank, musicLaneA, musicLaneB } = this.graph;
    const activeLaneNode =
      this.crossfadeState.activeLane === "B" ? musicLaneB : musicLaneA;
    const stepDurationSec = 60 / this.musicState.tempoBpm / 4;
    if (this.nextMusicNoteTimeSec < ctx.currentTime) {
      this.nextMusicNoteTimeSec = ctx.currentTime + 0.01;
    }

    const horizonSec = ctx.currentTime + MUSIC_LOOKAHEAD_SEC;
    const stepCount = activeBank.getStepCount(this.musicState.track);
    while (this.nextMusicNoteTimeSec < horizonSec) {
      activeBank.scheduleMusicStep(
        this.musicStepIndex,
        this.nextMusicNoteTimeSec,
        stepDurationSec,
        this.musicState,
        activeLaneNode,
      );
      this.nextMusicNoteTimeSec += stepDurationSec;
      this.musicStepIndex = (this.musicStepIndex + 1) % stepCount;
    }
  }

  private isDisposed(): boolean {
    return this.disposed;
  }

  private isAudible(graph: AudioGraph): boolean {
    return this.unlocked && !this.hidden && graph.ctx.state === "running";
  }

  private ensureBankForProfile(
    graph: AudioGraph,
    profile: SoundBankProfile,
  ): SoundBank {
    if (profile === "modern") {
      graph.modernBank ??= new ModernSoundBank(
        graph.ctx,
        graph.sfxGain,
        graph.musicFilter,
      );
      return graph.modernBank;
    }
    graph.retroBank ??= new RetroSoundBank(
      graph.ctx,
      graph.sfxGain,
      graph.musicFilter,
    );
    return graph.retroBank;
  }

  private switchBankAndCrossfade(
    graph: AudioGraph,
    track: MusicTrackId,
    profile: SoundBankProfile,
    musicActive: boolean,
  ): void {
    graph.activeBank = this.ensureBankForProfile(graph, profile);
    const cf = planMusicCrossfade(
      this.crossfadeState,
      track,
      profile,
      musicActive,
    );
    this.crossfadeState = cf.nextState;

    if (!cf.switched) {
      return;
    }

    if (cf.resetStepIndex) {
      this.musicStepIndex = 0;
    }

    const now = graph.ctx.currentTime;
    graph.laneARamp.rampTo(cf.laneATargetGain, now, cf.fadeDurationSec);
    graph.laneBRamp.rampTo(cf.laneBTargetGain, now, cf.fadeDurationSec);

    if (graph.modernBank !== null) {
      graph.modernBank.setMusicReverbLevel(
        profile === "modern",
        cf.fadeDurationSec,
      );
    }
  }

  private ensureGraph(): AudioGraph | null {
    if (this.graph !== null) {
      return this.graph;
    }
    const ctx = this.createAudioContext();
    if (ctx === null) {
      return null;
    }

    const masterGain = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, ctx.currentTime);
    compressor.knee.setValueAtTime(12, ctx.currentTime);
    compressor.ratio.setValueAtTime(6, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.15, ctx.currentTime);

    const sfxGain = ctx.createGain();
    const musicGain = ctx.createGain();
    // musicFilter must remain filters[0] so freeze timbre highpass transitions stay observable.
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = "lowpass";
    musicFilter.frequency.setValueAtTime(3600, ctx.currentTime);

    const duckFilter = ctx.createBiquadFilter();
    duckFilter.type = "lowpass";

    const duckGain = ctx.createGain();

    const musicLaneA = ctx.createGain();
    const musicLaneB = ctx.createGain();

    musicLaneA.connect(musicFilter);
    musicLaneB.connect(musicFilter);
    sfxGain.connect(compressor);
    musicFilter.connect(duckFilter);
    duckFilter.connect(duckGain);
    duckGain.connect(musicGain);
    musicGain.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    const initialBank =
      this.settings.profile === "modern"
        ? new ModernSoundBank(ctx, sfxGain, musicFilter)
        : new RetroSoundBank(ctx, sfxGain, musicFilter);

    const graph: AudioGraph = {
      ctx,
      masterGain,
      compressor,
      sfxGain,
      musicGain,
      musicFilter,
      duckFilter,
      duckGain,
      musicLaneA,
      musicLaneB,
      laneARamp: new SmoothedParam(musicLaneA.gain, 1, ctx.currentTime),
      laneBRamp: new SmoothedParam(musicLaneB.gain, 0, ctx.currentTime),
      duckGainRamp: new SmoothedParam(duckGain.gain, 1, ctx.currentTime),
      duckFreqRamp: new SmoothedParam(
        duckFilter.frequency,
        20_000,
        ctx.currentTime,
      ),
      retroBank: initialBank instanceof RetroSoundBank ? initialBank : null,
      modernBank: initialBank instanceof ModernSoundBank ? initialBank : null,
      activeBank: initialBank,
    };
    this.graph = graph;
    this.crossfadeState = planMusicCrossfade(
      INITIAL_CROSSFADE_STATE,
      this.musicState.track,
      this.settings.profile,
      false,
    ).nextState;
    this.nextMusicNoteTimeSec = ctx.currentTime;
    this.applySettingsToGraph(graph);
    return graph;
  }

  private applySettingsToGraph(graph: AudioGraph): void {
    const now = graph.ctx.currentTime;
    const master = this.settings.muted ? 0 : this.settings.masterVolume;
    graph.masterGain.gain.setValueAtTime(master, now);
    graph.sfxGain.gain.setValueAtTime(this.settings.sfxVolume, now);
    graph.musicGain.gain.setValueAtTime(this.settings.musicVolume, now);
  }

  private applyFreezeFilter(graph: AudioGraph, freezeTimbre: boolean): void {
    if (this.lastFreezeTimbre === freezeTimbre) {
      return;
    }
    this.lastFreezeTimbre = freezeTimbre;
    const now = graph.ctx.currentTime;
    if (freezeTimbre) {
      graph.musicFilter.type = "highpass";
      graph.musicFilter.frequency.setValueAtTime(680, now);
    } else {
      graph.musicFilter.type = "lowpass";
      graph.musicFilter.frequency.setValueAtTime(3600, now);
    }
  }

  private applyDucking(
    graph: AudioGraph,
    ducked: boolean,
    profile: {
      readonly gainLinear: number;
      readonly lowPassHz: number;
      readonly sweepSeconds: number;
    },
  ): void {
    if (ducked === this.lastDucked) {
      return;
    }
    this.lastDucked = ducked;
    const now = graph.ctx.currentTime;
    graph.duckGainRamp.rampTo(profile.gainLinear, now, profile.sweepSeconds);
    graph.duckFreqRamp.rampTo(profile.lowPassHz, now, profile.sweepSeconds);
  }

  private syncContextTransportState(): void {
    const graph = this.graph;
    if (graph === null || !this.unlocked) {
      return;
    }

    const shouldSuspend = this.paused || this.hidden || this.settings.muted;
    if (shouldSuspend && graph.ctx.state === "running") {
      void graph.ctx.suspend().catch(() => undefined);
    } else if (!shouldSuspend && graph.ctx.state === "suspended") {
      void graph.ctx.resume().catch(() => undefined);
    }
  }

  private startScheduler(): void {
    if (this.timerHandle !== null) {
      return;
    }
    this.timerHandle = this.setIntervalFn(() => {
      this.tickMusicScheduler();
    }, MUSIC_POLL_INTERVAL_MS);
  }

  private stopScheduler(): void {
    if (this.timerHandle !== null) {
      this.clearIntervalFn(this.timerHandle);
      this.timerHandle = null;
    }
  }
}
