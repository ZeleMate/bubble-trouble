import {
  DEFAULT_AUDIO_SETTINGS,
  WebAudioSink,
  deriveAudioSyncState,
  resolveAudioSettings,
  type AudioSettings,
  type AudioSink,
} from "../audio/index.js";
import {
  KeyboardController,
  type KeyInputEvent,
  type KeyboardListenerHost,
} from "../controllers/index.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  RetroRenderer,
  advanceHitStop,
  planHitStopFrames,
  type Renderer,
  type RendererOptions,
} from "../render/index.js";
import {
  ACT1_CLASSIC_LEVELS,
  SIM_TICK_RATE_HZ,
  createInitialRunState,
  stepSimulation,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../sim/index.js";
import {
  deriveHudSnapshot,
  readHighScore,
  writeHighScore,
  type StorageLike,
} from "./hudState.js";
import {
  mountClassicMacShell,
  type ClassicMacShellHandle,
  type ShellUiSettings,
} from "./shell.js";

export const FIXED_TICK_MS = 1000 / SIM_TICK_RATE_HZ;
export const MAX_FRAME_DELTA_MS = 100;
export const MAX_SUBSTEPS_PER_FRAME = 5;
const TICK_EPSILON_MS = 1e-4;

export interface HostWindowTarget extends KeyboardListenerHost {
  addEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyInputEvent) => void,
  ): void;
  addEventListener(type: "blur" | "pointerdown", listener: () => void): void;
  removeEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyInputEvent) => void,
  ): void;
  removeEventListener(type: "blur" | "pointerdown", listener: () => void): void;
}

export interface ClassicMacHostConfig {
  readonly container: HTMLElement;
  readonly levels?: readonly LevelDefinition[];
  readonly seed?: number;
  readonly renderer?: Renderer;
  readonly audioSink?: AudioSink;
  readonly inputController?: KeyboardController;
  readonly storage?: StorageLike | null;
  readonly requestFrame?: (cb: (timestampMs: number) => void) => number;
  readonly cancelFrame?: (handle: number) => void;
  readonly matchReducedMotion?: () => boolean;
  readonly windowTarget?: HostWindowTarget | null;
}

export interface ClassicMacHostHandle {
  start(): Promise<void>;
  stepFrame(timestampMs: number): void;
  togglePause(): void;
  toggleMute(): void;
  restartRun(seed?: number): void;
  getState(): Readonly<RunState>;
  isPaused(): boolean;
  isMuted(): boolean;
  dispose(): void;
}

function isEditableEventTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) {
    return false;
  }
  const candidate = target as {
    readonly tagName?: unknown;
    readonly isContentEditable?: unknown;
  };
  if (candidate.isContentEditable === true) {
    return true;
  }
  const tag =
    typeof candidate.tagName === "string"
      ? candidate.tagName.toUpperCase()
      : "";
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function defaultMatchReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function defaultWindowTarget(): HostWindowTarget | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window;
}

/**
 * Create the M2b Classic Mac OS 7 playable browser host connecting KeyboardController,
 * pure 60 Hz stepSimulation, RetroRenderer, WebAudioSink, and 2-frame hit-stop.
 */
export function createClassicMacGameHost(
  config: ClassicMacHostConfig,
): ClassicMacHostHandle {
  const levels = config.levels ?? ACT1_CLASSIC_LEVELS;
  const baseSeed = config.seed ?? 1;
  const renderer = config.renderer ?? new RetroRenderer();
  const audioSink = config.audioSink ?? new WebAudioSink();
  const inputController = config.inputController ?? new KeyboardController();
  const storage =
    config.storage !== undefined ? config.storage : defaultStorage();
  const requestFrame =
    config.requestFrame ?? ((cb) => globalThis.requestAnimationFrame(cb));
  const cancelFrame =
    config.cancelFrame ??
    ((id) => {
      globalThis.cancelAnimationFrame(id);
    });
  const matchReducedMotion =
    config.matchReducedMotion ?? defaultMatchReducedMotion;
  const windowTarget =
    config.windowTarget !== undefined
      ? config.windowTarget
      : defaultWindowTarget();

  let runCount = 0;
  let highScore = readHighScore(storage);
  let prevState = createInitialRunState(levels, {
    mode: "classic",
    seed: baseSeed,
  });
  let currState = prevState;
  let paused = false;
  let disposed = false;
  let started = false;
  let rafId: number | null = null;
  let lastTimestampMs: number | null = null;
  let accumulatorMs = 0;
  let hitStopRemainingFrames = 0;

  let uiSettings: ShellUiSettings = {
    scaling: "integer",
    scanlines: false,
    reducedMotion: "auto",
    masterVolume: DEFAULT_AUDIO_SETTINGS.masterVolume,
    musicVolume: DEFAULT_AUDIO_SETTINGS.musicVolume,
    sfxVolume: DEFAULT_AUDIO_SETTINGS.sfxVolume,
  };
  let audioSettings: AudioSettings = DEFAULT_AUDIO_SETTINGS;

  const isReducedMotion = (): boolean => {
    if (uiSettings.reducedMotion === "on") {
      return true;
    }
    if (uiSettings.reducedMotion === "off") {
      return false;
    }
    return matchReducedMotion();
  };

  const buildRendererOptions = (): RendererOptions => ({
    ...DEFAULT_RENDERER_OPTIONS,
    reducedMotion: isReducedMotion(),
    scanlines: uiSettings.scanlines,
    retroScaling: uiSettings.scaling,
  });

  const syncHudAndAudio = (events: readonly SimEvent[]): void => {
    if (currState.score > highScore) {
      highScore = writeHighScore(currState.score, storage);
    }
    mountedShell.updateHud(
      deriveHudSnapshot(currState, highScore, {
        paused,
        muted: audioSettings.muted,
      }),
    );
    audioSink.sync(
      deriveAudioSyncState(currState, {
        paused,
        simSpeedMultiplier: 1,
      }),
      events,
    );
  };

  const togglePause = (): void => {
    if (
      disposed ||
      currState.phase === "run_won" ||
      currState.phase === "game_over"
    ) {
      return;
    }
    paused = !paused;
    accumulatorMs = 0;
    lastTimestampMs = null;
    if (paused) {
      inputController.clear();
    }
    syncHudAndAudio([]);
  };

  const toggleMute = (): void => {
    if (disposed) {
      return;
    }
    audioSettings = resolveAudioSettings({
      ...audioSettings,
      muted: !audioSettings.muted,
    });
    audioSink.setSettings(audioSettings);
    syncHudAndAudio([]);
  };

  const restartRun = (nextSeed?: number): void => {
    if (disposed) {
      return;
    }
    runCount += 1;
    const seedToUse = nextSeed ?? (baseSeed + runCount) >>> 0;
    prevState = createInitialRunState(levels, {
      mode: "classic",
      seed: seedToUse,
    });
    currState = prevState;
    paused = false;
    accumulatorMs = 0;
    lastTimestampMs = null;
    hitStopRemainingFrames = 0;
    inputController.clear();
    inputController.start(currState);
    renderer.render({
      prevState,
      currState,
      alpha: 0,
      events: [],
    });
    syncHudAndAudio([]);
  };

  const applyUiSettingsPatch = (patch: Partial<ShellUiSettings>): void => {
    uiSettings = {
      ...uiSettings,
      ...patch,
    };
    audioSettings = resolveAudioSettings({
      ...audioSettings,
      masterVolume: uiSettings.masterVolume,
      musicVolume: uiSettings.musicVolume,
      sfxVolume: uiSettings.sfxVolume,
    });
    renderer.setOptions(buildRendererOptions());
    audioSink.setSettings(audioSettings);
    mountedShell.updateSettings(uiSettings);
  };

  const mountedShell: ClassicMacShellHandle = mountClassicMacShell(
    config.container,
    {
      onTogglePause: () => {
        void audioSink.unlock();
        togglePause();
      },
      onToggleMute: () => {
        void audioSink.unlock();
        toggleMute();
      },
      onRestartRun: () => {
        void audioSink.unlock();
        restartRun();
      },
      onBannerAction: () => {
        void audioSink.unlock();
        if (currState.phase === "run_won" || currState.phase === "game_over") {
          restartRun();
        } else if (paused) {
          togglePause();
        }
      },
      onChangeSettings: (patch) => {
        void audioSink.unlock();
        applyUiSettingsPatch(patch);
      },
    },
  );

  const onHostKeyDown = (event: KeyInputEvent): void => {
    void audioSink.unlock();
    if (
      event.ctrlKey === true ||
      event.metaKey === true ||
      event.altKey === true ||
      isEditableEventTarget(event.target) ||
      event.repeat === true
    ) {
      return;
    }
    const keyLower =
      typeof event.key === "string" ? event.key.toLowerCase() : "";
    if (
      event.code === "KeyP" ||
      event.code === "Escape" ||
      keyLower === "p" ||
      keyLower === "escape"
    ) {
      event.preventDefault?.();
      togglePause();
      return;
    }
    if (event.code === "KeyM" || keyLower === "m") {
      event.preventDefault?.();
      toggleMute();
    }
  };

  const onHostPointerDown = (): void => {
    void audioSink.unlock();
  };

  let detachKeyboard: (() => void) | null = null;
  let listenersAttached = false;

  const attachListeners = (): void => {
    if (listenersAttached || windowTarget === null) {
      return;
    }
    listenersAttached = true;
    detachKeyboard = inputController.attach(windowTarget);
    windowTarget.addEventListener("keydown", onHostKeyDown);
    windowTarget.addEventListener("pointerdown", onHostPointerDown);
  };

  const detachListeners = (): void => {
    if (detachKeyboard !== null) {
      detachKeyboard();
      detachKeyboard = null;
    }
    if (listenersAttached && windowTarget !== null) {
      windowTarget.removeEventListener("keydown", onHostKeyDown);
      windowTarget.removeEventListener("pointerdown", onHostPointerDown);
      listenersAttached = false;
    }
  };

  const isDisposed = (): boolean => disposed;

  const stepFrame = (timestampMs: number): void => {
    if (disposed) {
      return;
    }

    lastTimestampMs ??= timestampMs;
    const rawDelta = timestampMs - lastTimestampMs;
    lastTimestampMs = timestampMs;
    const deltaMs =
      Number.isFinite(rawDelta) && rawDelta > 0
        ? Math.min(rawDelta, MAX_FRAME_DELTA_MS)
        : 0;

    if (paused) {
      return;
    }

    const hitStopCtx = {
      renderer: "retro" as const,
      reducedMotion: isReducedMotion(),
      speedMultiplier: 1,
    };

    const hitStopStep = advanceHitStop(hitStopRemainingFrames, [], hitStopCtx);
    hitStopRemainingFrames = hitStopStep.nextRemainingFrames;

    if (hitStopStep.freezeSim) {
      accumulatorMs = 0;
      renderer.render({
        prevState: currState,
        currState,
        alpha: 1,
        events: [],
      });
      syncHudAndAudio([]);
      return;
    }

    accumulatorMs += deltaMs;
    const frameEvents: SimEvent[] = [];
    let substeps = 0;

    while (
      accumulatorMs + TICK_EPSILON_MS >= FIXED_TICK_MS &&
      substeps < MAX_SUBSTEPS_PER_FRAME
    ) {
      const polled = inputController.pollIntent(currState, currState.tick);
      if (polled.kind === "waiting") {
        accumulatorMs = 0;
        break;
      }

      const stepped = stepSimulation(currState, polled.intent);
      prevState = currState;
      currState = stepped.state;
      frameEvents.push(...stepped.events);
      accumulatorMs = Math.max(0, accumulatorMs - FIXED_TICK_MS);
      substeps += 1;

      const triggered = planHitStopFrames(stepped.events, hitStopCtx);
      if (triggered > 0) {
        hitStopRemainingFrames = triggered;
        accumulatorMs = 0;
        break;
      }
    }

    const alpha =
      hitStopRemainingFrames > 0
        ? 1
        : Math.max(0, Math.min(1, accumulatorMs / FIXED_TICK_MS));

    renderer.render({
      prevState,
      currState,
      alpha,
      events: frameEvents,
    });
    syncHudAndAudio(frameEvents);
  };

  const scheduleNextFrame = (): void => {
    if (disposed) {
      return;
    }
    rafId = requestFrame((ts) => {
      rafId = null;
      if (disposed) {
        return;
      }
      stepFrame(ts);
      scheduleNextFrame();
    });
  };

  return {
    async start(): Promise<void> {
      if (isDisposed() || started) {
        return;
      }
      started = true;
      await renderer.mount(mountedShell.arenaMount);
      if (isDisposed()) {
        return;
      }

      renderer.setOptions(buildRendererOptions());
      inputController.start(currState);
      mountedShell.updateSettings(uiSettings);
      audioSink.setSettings(audioSettings);
      renderer.render({
        prevState,
        currState,
        alpha: 0,
        events: [],
      });
      syncHudAndAudio([]);
      attachListeners();
      scheduleNextFrame();
    },
    stepFrame,
    togglePause,
    toggleMute,
    restartRun,
    getState(): Readonly<RunState> {
      return currState;
    },
    isPaused(): boolean {
      return paused;
    },
    isMuted(): boolean {
      return audioSettings.muted;
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      if (rafId !== null) {
        cancelFrame(rafId);
        rafId = null;
      }
      detachListeners();
      inputController.dispose();
      renderer.dispose();
      audioSink.dispose();
      mountedShell.dispose();
    },
  };
}
