import type { SimEvent } from "../sim/index.js";
import {
  DEFAULT_AUDIO_SETTINGS,
  resolveAudioSettings,
  type AudioSettings,
  type AudioSink,
  type AudioSyncState,
} from "./audioSink.js";
import {
  INITIAL_AUDIO_PLANNER_STATE,
  planAudioStep,
  type AudioPlannerState,
  type PlannedMusicState,
} from "./cuePlanner.js";
import { RetroSoundBank } from "./retroSoundBank.js";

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
  readonly bank: RetroSoundBank;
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
 * lookahead music scheduler (25 ms poll / 100 ms lookahead), visibility suspend,
 * and procedural RetroSoundBank synthesis.
 */
export class WebAudioSink implements AudioSink {
  private readonly createAudioContext: () => AudioContext | null;
  private readonly nowMs: () => number;
  private readonly setIntervalFn: (cb: () => void, ms: number) => unknown;
  private readonly clearIntervalFn: (handle: unknown) => void;
  private readonly visibilityTarget: VisibilityTarget | null;

  private settings: AudioSettings;
  private plannerState: AudioPlannerState = INITIAL_AUDIO_PLANNER_STATE;
  private graph: AudioGraph | null = null;
  private unlocked = false;
  private disposed = false;
  private paused = false;
  private hidden = false;
  private musicState: PlannedMusicState = {
    active: false,
    track: "act1",
    tempoBpm: 116,
    freezeTimbre: false,
    lowTimePulse: false,
    ducked: false,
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
    this.settings = resolveAudioSettings(settings);
    if (this.graph !== null) {
      this.applySettingsToGraph(this.graph);
    }
    this.syncContextTransportState();
  }

  sync(context: AudioSyncState, events: readonly SimEvent[]): void {
    if (this.disposed) {
      return;
    }

    this.paused = context.paused;
    const prevPhase = this.plannerState.lastPhase;
    const prevTrack = this.musicState.track;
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
    if (plan.music.track !== prevTrack) {
      this.musicStepIndex = 0;
    }

    const graph = this.graph;
    if (graph !== null) {
      if (
        (context.phase === "ready" && prevPhase !== "ready") ||
        (!wasMusicActive && plan.music.active)
      ) {
        graph.bank.stopStinger();
      }

      this.applyFreezeFilter(graph, plan.music.freezeTimbre);
      this.syncContextTransportState();

      if (this.unlocked && !this.hidden && graph.ctx.state === "running") {
        const nowSec = graph.ctx.currentTime;
        if (plan.stinger !== null) {
          graph.bank.playStinger(plan.stinger, nowSec + 0.01);
          this.musicStepIndex = 0;
          this.nextMusicNoteTimeSec = nowSec + 0.05;
        }
        for (const cue of plan.cues) {
          graph.bank.playCue(cue, nowSec + 0.005);
        }
      }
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
        bank,
      } = this.graph;
      this.graph = null;
      bank.stopStinger();
      sfxGain.disconnect();
      musicFilter.disconnect();
      musicGain.disconnect();
      compressor.disconnect();
      masterGain.disconnect();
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

    const { ctx, bank } = this.graph;
    const stepDurationSec = 60 / this.musicState.tempoBpm / 4;
    if (this.nextMusicNoteTimeSec < ctx.currentTime) {
      this.nextMusicNoteTimeSec = ctx.currentTime + 0.01;
    }

    const horizonSec = ctx.currentTime + MUSIC_LOOKAHEAD_SEC;
    const stepCount = bank.getStepCount(this.musicState.track);
    while (this.nextMusicNoteTimeSec < horizonSec) {
      bank.scheduleMusicStep(
        this.musicStepIndex,
        this.nextMusicNoteTimeSec,
        stepDurationSec,
        this.musicState,
      );
      this.nextMusicNoteTimeSec += stepDurationSec;
      this.musicStepIndex = (this.musicStepIndex + 1) % stepCount;
    }
  }

  private isDisposed(): boolean {
    return this.disposed;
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
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = "lowpass";
    musicFilter.frequency.setValueAtTime(3600, ctx.currentTime);

    sfxGain.connect(compressor);
    musicFilter.connect(musicGain);
    musicGain.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    const bank = new RetroSoundBank(ctx, sfxGain, musicFilter);
    this.graph = {
      ctx,
      masterGain,
      compressor,
      sfxGain,
      musicGain,
      musicFilter,
      bank,
    };
    this.nextMusicNoteTimeSec = ctx.currentTime;
    this.applySettingsToGraph(this.graph);
    return this.graph;
  }

  private applySettingsToGraph(graph: AudioGraph): void {
    const now = graph.ctx.currentTime;
    const master = this.settings.muted ? 0 : this.settings.masterVolume;
    graph.masterGain.gain.setValueAtTime(master, now);
    graph.sfxGain.gain.setValueAtTime(this.settings.sfxVolume, now);
    graph.musicGain.gain.setValueAtTime(this.settings.musicVolume, now);
  }

  private applyFreezeFilter(graph: AudioGraph, freezeTimbre: boolean): void {
    const now = graph.ctx.currentTime;
    if (freezeTimbre) {
      graph.musicFilter.type = "highpass";
      graph.musicFilter.frequency.setValueAtTime(680, now);
    } else {
      graph.musicFilter.type = "lowpass";
      graph.musicFilter.frequency.setValueAtTime(3600, now);
    }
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
