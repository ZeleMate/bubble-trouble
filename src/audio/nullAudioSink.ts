import type { RunState, SimEvent } from "../sim/index.js";
import {
  DEFAULT_AUDIO_SETTINGS,
  resolveAudioSettings,
  type AudioSettings,
  type AudioSink,
  type AudioStatus,
  type AudioSyncState,
} from "./audioSink.js";
import { AudioStateTracker } from "./audioStateTracker.js";

/** Silent headless AudioSink adapter for Node tests, evals, and fallback hosts. */
export class NullAudioSink implements AudioSink {
  private readonly tracker = new AudioStateTracker();
  private settings: AudioSettings;
  private lastContext: AudioSyncState | null = null;
  private lastEvents: readonly SimEvent[] = [];
  private unlocked = false;
  private disposed = false;

  constructor(initialSettings?: Partial<AudioSettings>) {
    this.settings = resolveAudioSettings(
      initialSettings ?? DEFAULT_AUDIO_SETTINGS,
    );
  }

  sync(
    state: Readonly<RunState>,
    status: AudioStatus,
    events: readonly SimEvent[],
  ): void {
    if (this.disposed) {
      return;
    }
    this.lastContext = this.tracker.observe(state, status, events);
    this.lastEvents = events;
  }

  setSettings(settings: AudioSettings): void {
    if (this.disposed) {
      return;
    }
    this.settings = resolveAudioSettings(settings);
  }

  unlock(): void {
    if (!this.disposed) {
      this.unlocked = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.lastContext = null;
    this.lastEvents = [];
  }

  getSettings(): AudioSettings {
    return this.settings;
  }

  /** What the last sync would have sounded like. */
  getLastSync(): {
    readonly context: AudioSyncState | null;
    readonly events: readonly SimEvent[];
  } {
    return {
      context: this.lastContext,
      events: this.lastEvents,
    };
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  isDisposed(): boolean {
    return this.disposed;
  }
}
