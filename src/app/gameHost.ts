import { z } from "zod";
import {
  DEFAULT_AUDIO_SETTINGS,
  WebAudioSink,
  deriveAudioSyncState,
  resolveAudioSettings,
  type AudioSettings,
  type AudioSink,
} from "../audio/index.js";
import {
  AgentRunAdapter,
  DEFAULT_STRATEGY_PROMPT,
  HttpAgentTransport,
  KeyboardController,
  PinnedAgentModelSchema,
  type AgentPacingMode,
  type AgentTelemetrySnapshot,
  type AgentTransport,
  type AgentTransportResponse,
  type KeyInputEvent,
  type KeyboardListenerHost,
  type PinnedAgentModel,
  type ReasoningEffort,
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
  SHOWCASE_LEVELS,
  SIM_TICK_RATE_HZ,
  createInitialRunState,
  stepSimulation,
  type GameMode,
  type InputController,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../sim/index.js";
import {
  deriveAgentHudSnapshot,
  deriveHudSnapshot,
  readHighScore,
  writeHighScore,
  type AgentHealthCheckState,
  type AgentHealthStatus,
  type ControlMode,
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

const AgentHealthStatusSchema = z.object({
  configured: z.boolean(),
  allowlistedModels: z.array(PinnedAgentModelSchema),
  sessionSpendUsd: z.number().min(0),
  sessionCapUsd: z.number().positive(),
  keyRemainingUsd: z.number().min(0).optional(),
});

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

export interface HostFetchRequestInit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal: AbortSignal;
}

export type HostFetch = (
  input: string,
  init: HostFetchRequestInit,
) => Promise<AgentTransportResponse>;

export interface ClassicMacHostConfig {
  readonly container: HTMLElement;
  readonly levels?: readonly LevelDefinition[];
  readonly classicLevels?: readonly LevelDefinition[];
  readonly showcaseLevels?: readonly LevelDefinition[];
  readonly initialMode?: GameMode;
  readonly seed?: number;
  readonly renderer?: Renderer;
  readonly audioSink?: AudioSink;
  readonly inputController?: KeyboardController;
  readonly agentTransport?: AgentTransport;
  readonly agentActEndpoint?: string;
  readonly agentHealthEndpoint?: string;
  readonly fetchImpl?: HostFetch;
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
  setMode(mode: GameMode, seed?: number): void;
  getMode(): GameMode;
  getState(): Readonly<RunState>;
  isPaused(): boolean;
  isMuted(): boolean;
  getControlMode(): ControlMode;
  getAgentTelemetry(): AgentTelemetrySnapshot;
  startAgentRun(): void;
  takeOverHuman(): void;
  refreshAgentHealth(): Promise<AgentHealthStatus | null>;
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

function defaultHostFetch(
  input: string,
  init: HostFetchRequestInit,
): Promise<AgentTransportResponse> {
  return globalThis.fetch(input, {
    method: init.method,
    headers: { ...init.headers },
    ...(init.body !== undefined ? { body: init.body } : {}),
    signal: init.signal,
  });
}

/**
 * Create the Classic Mac OS 7 playable browser host connecting KeyboardController,
 * AgentRunAdapter (via HttpAgentTransport or injected AgentTransport), pure 60 Hz
 * stepSimulation, RetroRenderer, WebAudioSink, and 2-frame hit-stop.
 */
export function createClassicMacGameHost(
  config: ClassicMacHostConfig,
): ClassicMacHostHandle {
  const inferredMode: GameMode =
    config.initialMode ?? config.levels?.[0]?.mode ?? "classic";
  const classicLevels =
    config.classicLevels ??
    (config.levels?.[0]?.mode === "classic"
      ? config.levels
      : ACT1_CLASSIC_LEVELS);
  const showcaseLevels =
    config.showcaseLevels ??
    (config.levels?.[0]?.mode === "showcase" ? config.levels : SHOWCASE_LEVELS);
  let currentMode: GameMode = inferredMode;
  const getActiveLevels = (): readonly LevelDefinition[] =>
    currentMode === "showcase" ? showcaseLevels : classicLevels;

  const baseSeed = config.seed ?? 1;
  const renderer = config.renderer ?? new RetroRenderer();
  const audioSink = config.audioSink ?? new WebAudioSink();
  const keyboardController = config.inputController ?? new KeyboardController();
  const hostFetch = config.fetchImpl ?? defaultHostFetch;
  const agentActEndpoint = config.agentActEndpoint ?? "/api/agent/act";
  const agentHealthEndpoint = config.agentHealthEndpoint ?? "/api/agent/health";
  const agentTransport: AgentTransport =
    config.agentTransport ??
    new HttpAgentTransport({
      endpoint: agentActEndpoint,
      fetchImpl: (input, init) => hostFetch(input, init),
    });
  const canProbeDefaultHealth =
    config.agentTransport === undefined ||
    config.fetchImpl !== undefined ||
    config.agentHealthEndpoint !== undefined;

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
  let prevState = createInitialRunState(getActiveLevels(), {
    mode: currentMode,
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

  let controlMode: ControlMode = "human";
  let strategyPromptText = DEFAULT_STRATEGY_PROMPT;
  let agentHealth: AgentHealthStatus | null = null;
  let agentHealthState: AgentHealthCheckState = "unknown";
  let healthAbortController: AbortController | null = null;

  let uiSettings: ShellUiSettings = {
    scaling: "integer",
    scanlines: false,
    reducedMotion: "auto",
    masterVolume: DEFAULT_AUDIO_SETTINGS.masterVolume,
    musicVolume: DEFAULT_AUDIO_SETTINGS.musicVolume,
    sfxVolume: DEFAULT_AUDIO_SETTINGS.sfxVolume,
  };
  let audioSettings: AudioSettings = DEFAULT_AUDIO_SETTINGS;

  let lastAgentTelemetry: AgentTelemetrySnapshot;

  const syncAgentHudOnly = (): void => {
    mountedShell.updateAgentHud(
      deriveAgentHudSnapshot({
        controlMode,
        telemetry: lastAgentTelemetry,
        strategyPrompt: strategyPromptText,
        health: agentHealth,
        healthState: agentHealthState,
        runPhase: currState.phase,
      }),
    );
  };

  const agentAdapter = new AgentRunAdapter({
    transport: agentTransport,
    strategyPrompt: strategyPromptText,
    onTelemetry: (telemetry) => {
      lastAgentTelemetry = telemetry;
      if (!disposed && started) {
        syncAgentHudOnly();
        mountedShell.updateHud(
          deriveHudSnapshot(currState, highScore, {
            paused,
            muted: audioSettings.muted,
            agentThinking:
              controlMode === "agent" &&
              telemetry.pacing === "tactical" &&
              telemetry.status === "thinking",
            agentModel: telemetry.model,
          }),
        );
      }
    },
  });
  lastAgentTelemetry = agentAdapter.getTelemetry();

  const activeController = (): InputController =>
    controlMode === "agent" ? agentAdapter : keyboardController;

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
    const agentThinking =
      controlMode === "agent" &&
      lastAgentTelemetry.pacing === "tactical" &&
      lastAgentTelemetry.status === "thinking";
    mountedShell.updateHud(
      deriveHudSnapshot(currState, highScore, {
        paused,
        muted: audioSettings.muted,
        agentThinking,
        agentModel: lastAgentTelemetry.model,
      }),
    );
    syncAgentHudOnly();
    audioSink.sync(
      deriveAudioSyncState(currState, {
        paused,
        simSpeedMultiplier: 1,
      }),
      events,
    );
  };

  const refreshAgentHealth = async (): Promise<AgentHealthStatus | null> => {
    if (disposed || !canProbeDefaultHealth) {
      return agentHealth;
    }
    healthAbortController?.abort();
    const controller = new AbortController();
    healthAbortController = controller;
    agentHealthState = "checking";
    if (started) {
      syncAgentHudOnly();
    }

    try {
      const response = await hostFetch(agentHealthEndpoint, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (isDisposed() || controller.signal.aborted) {
        return agentHealth;
      }
      if (!response.ok) {
        agentHealthState = "error";
        if (started) {
          syncAgentHudOnly();
        }
        return agentHealth;
      }
      const body = await response.json();
      const parsed = AgentHealthStatusSchema.safeParse(body);
      if (!parsed.success) {
        agentHealthState = "error";
        if (started) {
          syncAgentHudOnly();
        }
        return agentHealth;
      }
      const data = parsed.data;
      agentHealth = {
        configured: data.configured,
        allowlistedModels: data.allowlistedModels,
        sessionSpendUsd: data.sessionSpendUsd,
        sessionCapUsd: data.sessionCapUsd,
        ...(data.keyRemainingUsd !== undefined
          ? { keyRemainingUsd: data.keyRemainingUsd }
          : {}),
      };
      agentHealthState = "ready";
      if (started) {
        syncAgentHudOnly();
      }
      return agentHealth;
    } catch {
      if (!isDisposed() && !controller.signal.aborted) {
        agentHealthState = "error";
        if (started) {
          syncAgentHudOnly();
        }
      }
      return agentHealth;
    } finally {
      if (healthAbortController === controller) {
        healthAbortController = null;
      }
    }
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
      keyboardController.clear();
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
    prevState = createInitialRunState(getActiveLevels(), {
      mode: currentMode,
      seed: seedToUse,
    });
    currState = prevState;
    paused = false;
    accumulatorMs = 0;
    lastTimestampMs = null;
    hitStopRemainingFrames = 0;
    keyboardController.clear();
    keyboardController.start(currState);
    if (controlMode === "agent") {
      agentAdapter.start(currState);
      lastAgentTelemetry = agentAdapter.getTelemetry();
    }
    renderer.render({
      prevState,
      currState,
      alpha: 0,
      events: [],
    });
    syncHudAndAudio([]);
  };

  const startAgentRun = (): void => {
    if (disposed) {
      return;
    }
    if (currState.phase === "run_won" || currState.phase === "game_over") {
      controlMode = "agent";
      restartRun();
      void refreshAgentHealth();
      return;
    }
    paused = false;
    accumulatorMs = 0;
    lastTimestampMs = null;
    keyboardController.clear();
    controlMode = "agent";
    agentAdapter.start(currState);
    lastAgentTelemetry = agentAdapter.getTelemetry();
    syncHudAndAudio([]);
    void refreshAgentHealth();
  };

  const takeOverHuman = (): void => {
    if (disposed) {
      return;
    }
    if (controlMode === "agent") {
      agentAdapter.stop();
      lastAgentTelemetry = agentAdapter.getTelemetry();
      controlMode = "human";
    }
    paused = false;
    accumulatorMs = 0;
    lastTimestampMs = null;
    keyboardController.clear();
    keyboardController.start(currState);
    syncHudAndAudio([]);
  };

  const setMode = (mode: GameMode, nextSeed?: number): void => {
    if (disposed) {
      return;
    }
    currentMode = mode;
    restartRun(nextSeed);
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
      onSelectMode: (mode) => {
        void audioSink.unlock();
        setMode(mode);
      },
      onChangeSettings: (patch) => {
        void audioSink.unlock();
        applyUiSettingsPatch(patch);
      },
      onToggleAgentDrawer: (open) => {
        void audioSink.unlock();
        if (open) {
          void refreshAgentHealth();
        }
      },
      onAgentStart: () => {
        void audioSink.unlock();
        startAgentRun();
      },
      onAgentPauseToggle: () => {
        void audioSink.unlock();
        if (controlMode !== "agent") {
          return;
        }
        const status = agentAdapter.getTelemetry().status;
        if (status === "paused" || status === "halted") {
          paused = false;
          agentAdapter.resume();
        } else {
          agentAdapter.pause();
        }
        syncHudAndAudio([]);
      },
      onAgentStep: () => {
        void audioSink.unlock();
        if (controlMode !== "agent") {
          return;
        }
        paused = false;
        agentAdapter.stepDecision();
        syncHudAndAudio([]);
      },
      onAgentStop: () => {
        void audioSink.unlock();
        if (controlMode !== "agent") {
          return;
        }
        agentAdapter.stop();
        syncHudAndAudio([]);
      },
      onAgentTakeOver: () => {
        void audioSink.unlock();
        takeOverHuman();
      },
      onAgentChangeModel: (model: PinnedAgentModel) => {
        agentAdapter.setModel(model);
      },
      onAgentChangeReasoning: (effort: ReasoningEffort) => {
        agentAdapter.setReasoningEffort(effort);
      },
      onAgentChangePacing: (pacing: AgentPacingMode) => {
        agentAdapter.setPacing(pacing);
      },
      onAgentChangeStrategyPrompt: (prompt: string) => {
        strategyPromptText = prompt;
        agentAdapter.setStrategyPrompt(prompt);
      },
      onAgentChangeMaxRunUsd: (maxRunUsd: number) => {
        agentAdapter.setMaxRunUsd(maxRunUsd);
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
    detachKeyboard = keyboardController.attach(windowTarget);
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
    const controller = activeController();

    while (
      accumulatorMs + TICK_EPSILON_MS >= FIXED_TICK_MS &&
      substeps < MAX_SUBSTEPS_PER_FRAME
    ) {
      const polled = controller.pollIntent(currState, currState.tick);
      if (polled.kind === "waiting") {
        accumulatorMs = 0;
        break;
      }

      const stepped = stepSimulation(currState, polled.intent);
      prevState = currState;
      currState = stepped.state;
      frameEvents.push(...stepped.events);
      if (controlMode === "agent") {
        agentAdapter.recordSimEvents(stepped.events);
      }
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
      keyboardController.start(currState);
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
    setMode,
    getMode(): GameMode {
      return currentMode;
    },
    getState(): Readonly<RunState> {
      return currState;
    },
    isPaused(): boolean {
      return paused;
    },
    isMuted(): boolean {
      return audioSettings.muted;
    },
    getControlMode(): ControlMode {
      return controlMode;
    },
    getAgentTelemetry(): AgentTelemetrySnapshot {
      return lastAgentTelemetry;
    },
    startAgentRun,
    takeOverHuman,
    refreshAgentHealth,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      if (rafId !== null) {
        cancelFrame(rafId);
        rafId = null;
      }
      healthAbortController?.abort();
      healthAbortController = null;
      detachListeners();
      agentAdapter.dispose();
      keyboardController.dispose();
      renderer.dispose();
      audioSink.dispose();
      mountedShell.dispose();
    },
  };
}
