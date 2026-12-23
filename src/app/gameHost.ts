import { z } from "zod";
import {
  DEFAULT_AUDIO_SETTINGS,
  WebAudioSink,
  deriveAudioSyncState,
  resolveAudioSettings,
  trackFrozenEnemies,
  type AudioSettings,
  type AudioSink,
} from "../audio/index.js";
import {
  AgentRunAdapter,
  DEFAULT_STRATEGY_PROMPT,
  HttpAgentTransport,
  KeyboardController,
  isInteractiveControlTarget,
  MAX_REPLAY_JSON_BYTES,
  MAX_REPLAY_TICKS,
  PinnedAgentModelSchema,
  ReplayController,
  deserializeReplay,
  isReplayJsonWithinByteLimit,
  recordReplay,
  serializeReplay,
  type AgentPacingMode,
  type AgentTelemetrySnapshot,
  type AgentTransport,
  type AgentTransportResponse,
  type KeyInputEvent,
  type KeyboardListenerHost,
  type PinnedAgentModel,
  type ReasoningEffort,
  type ReplayArtifact,
} from "../controllers/index.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  advanceHitStop,
  createRenderer,
  nextCameraMode,
  planHitStopFrames,
  type Renderer,
  type RendererKind,
  type RendererOptions,
} from "../render/index.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  SIM_RULES_VERSION,
  SIM_TICK_RATE_HZ,
  createInitialRunState,
  hashRunState,
  stepSimulation,
  type GameMode,
  type InputController,
  type Intent,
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
  LevelShotPlayer,
  LevelShotRecorder,
  audibleShotEvents,
} from "./levelShot.js";
import { deriveReefRadarSnapshot } from "./reefRadar.js";
import {
  mountGameShell,
  type GameShellCallbacks,
  type GameShellHandle,
  type ReplaySpeed,
  type ShellUiSettings,
} from "./shell.js";

export const FIXED_TICK_MS = 1000 / SIM_TICK_RATE_HZ;
export const MAX_FRAME_DELTA_MS = 100;
export const MAX_SUBSTEPS_PER_FRAME = 5;
const TICK_EPSILON_MS = 1e-4;
const MAX_STATUS_TEXT_LENGTH = 140;
/** Some browsers read the blob after click() returns; revoking early cancels the download. */
const REPLAY_URL_REVOKE_DELAY_MS = 30_000;

export interface ExportedReplayResult {
  readonly filename: string;
  readonly json: string;
  readonly replay: ReplayArtifact;
}

export type ReplayLoadResult =
  | { readonly ok: true; readonly replay: ReplayArtifact }
  | { readonly ok: false; readonly error: string };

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
  readonly initialRenderer?: RendererKind;
  readonly initialScreen?: "title" | "playing";
  readonly seed?: number;
  readonly renderer?: Renderer;
  readonly createRendererImpl?: (kind: RendererKind) => Promise<Renderer>;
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
  readonly downloadReplay?: (filename: string, json: string) => void;
}

export interface ClassicMacHostHandle {
  start(): Promise<void>;
  stepFrame(timestampMs: number): void;
  togglePause(): void;
  toggleMute(): void;
  restartRun(seed?: number): void;
  setMode(mode: GameMode, seed?: number): void;
  getMode(): GameMode;
  exportReplay(): ExportedReplayResult;
  loadReplayJson(json: string): ReplayLoadResult;
  setReplaySpeed(speed: ReplaySpeed): void;
  getReplaySpeed(): ReplaySpeed;
  isReplayActive(): boolean;
  stopReplay(): void;
  setRenderer(kind: RendererKind): Promise<void>;
  getRendererKind(): RendererKind;
  getRendererOptions(): RendererOptions;
  getState(): Readonly<RunState>;
  isPaused(): boolean;
  isMuted(): boolean;
  getControlMode(): ControlMode;
  getAgentTelemetry(): AgentTelemetrySnapshot;
  startAgentRun(): void;
  takeOverHuman(): void;
  refreshAgentHealth(): Promise<AgentHealthStatus | null>;
  isTitleScreenVisible(): boolean;
  showTitleScreen(): void;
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

function defaultDownloadReplay(filename: string, json: string): void {
  if (
    typeof document === "undefined" ||
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return;
  }
  const blob = new Blob([json], { type: "application/json" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, REPLAY_URL_REVOKE_DELAY_MS);
  }
}

function sanitizeStatusText(text: string): string {
  const cleaned = text.replace(/[\r\n\t]+/g, " ").trim();
  if (cleaned.length <= MAX_STATUS_TEXT_LENGTH) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_STATUS_TEXT_LENGTH - 3)}...`;
}

export type GameHostConfig = ClassicMacHostConfig;
export type GameHostHandle = ClassicMacHostHandle;

/**
 * Create the playable browser host connecting KeyboardController,
 * AgentRunAdapter (via HttpAgentTransport or injected AgentTransport), ReplayController
 * playback/export, pure 60 Hz stepSimulation, Retro/Modern Renderer, WebAudioSink,
 * retro/modern outer HTML shells, and tiered host-side hit-stop across Classic and Showcase levels.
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
      : CLASSIC_CAMPAIGN_LEVELS);
  const showcaseLevels =
    config.showcaseLevels ??
    (config.levels?.[0]?.mode === "showcase" ? config.levels : SHOWCASE_LEVELS);
  let currentMode: GameMode = inferredMode;
  const getActiveLevels = (): readonly LevelDefinition[] =>
    currentMode === "showcase" ? showcaseLevels : classicLevels;
  const baseSeed = config.seed ?? 1;
  let currentRendererKind: RendererKind = config.initialRenderer ?? "retro";
  let targetRendererKind: RendererKind = currentRendererKind;
  let activeRenderer: Renderer | null = config.renderer ?? null;
  let inFlightRenderer: Renderer | null = null;
  const createRendererFn =
    config.createRendererImpl ?? ((kind: RendererKind) => createRenderer(kind));
  let rendererSwapToken = 0;

  const cancelInFlightRenderer = (): void => {
    if (inFlightRenderer !== null) {
      const pending = inFlightRenderer;
      inFlightRenderer = null;
      pending.dispose();
    }
  };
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
  const downloadReplay = config.downloadReplay ?? defaultDownloadReplay;

  let runCount = 0;
  let activeSeed = baseSeed;
  let highScore = readHighScore(storage);
  let prevState = createInitialRunState(getActiveLevels(), {
    mode: currentMode,
    seed: activeSeed,
  });
  let currState = prevState;
  let recordedIntents: Intent[] = [];
  let replayController: ReplayController | null = null;
  let replaySpeed: ReplaySpeed = 1;
  let replayCheckpointByTick = new Map<number, string>();
  let replayVisitedCheckpoints = new Set<number>();
  let replayStatusMessage = "Live run";
  let replayLoadError: string | null = null;
  let replayVerificationError: string | null = null;
  let paused = false;
  let titleScreenVisible = config.initialScreen === "title";
  let disposed = false;
  let started = false;
  let rafId: number | null = null;
  let lastTimestampMs: number | null = null;
  let accumulatorMs = 0;
  /** The controller had no Intent for the last Tick, for example at the end of a Replay. */
  let isRunWaiting = false;
  let hitStopRemainingFrames = 0;
  const shotRecorder = new LevelShotRecorder();
  let shotPlayer: LevelShotPlayer | null = null;
  let cameraYawSteps = 0;

  let controlMode: ControlMode = "human";
  let strategyPromptText = DEFAULT_STRATEGY_PROMPT;
  let agentHealth: AgentHealthStatus | null = null;
  let agentHealthState: AgentHealthCheckState = "unknown";
  let healthAbortController: AbortController | null = null;

  let uiSettings: ShellUiSettings = {
    scaling: "fit",
    scanlines: false,
    reducedMotion: "auto",
    masterVolume: DEFAULT_AUDIO_SETTINGS.masterVolume,
    musicVolume: DEFAULT_AUDIO_SETTINGS.musicVolume,
    sfxVolume: DEFAULT_AUDIO_SETTINGS.sfxVolume,
    renderer: currentRendererKind,
    cameraMode: DEFAULT_RENDERER_OPTIONS.cameraMode,
    quality: DEFAULT_RENDERER_OPTIONS.quality,
    showRadar: true,
  };
  let audioSettings: AudioSettings = resolveAudioSettings({
    ...DEFAULT_AUDIO_SETTINGS,
    profile: currentRendererKind,
  });

  let lastAgentTelemetry: AgentTelemetrySnapshot;

  const isAgentThinking = (): boolean =>
    controlMode === "agent" &&
    lastAgentTelemetry.pacing === "tactical" &&
    lastAgentTelemetry.status === "thinking";

  const applyAudioProfile = (kind: RendererKind): void => {
    if (audioSettings.profile === kind) {
      return;
    }
    audioSettings = resolveAudioSettings({
      ...audioSettings,
      profile: kind,
    });
    audioSink.setSettings(audioSettings);
  };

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
        const agentThinking = isAgentThinking();
        syncAgentHudOnly();
        mountedShell.updateHud(
          deriveHudSnapshot(currState, highScore, {
            paused,
            muted: audioSettings.muted,
            agentThinking,
            agentModel: telemetry.model,
          }),
        );
        // Audio is left to the frame's syncHudAndAudio(): telemetry can arrive between two
        // substeps, where a sync would play a phase stinger before the frame's events do.
      }
    },
  });
  lastAgentTelemetry = agentAdapter.getTelemetry();

  const activeController = (): InputController =>
    replayController ??
    (controlMode === "agent" ? agentAdapter : keyboardController);

  const isReducedMotion = (): boolean => {
    if (uiSettings.reducedMotion === "on") {
      return true;
    }
    if (uiSettings.reducedMotion === "off") {
      return false;
    }
    return matchReducedMotion();
  };

  const isModernThirdPerson = (): boolean =>
    currentRendererKind === "modern" &&
    (uiSettings.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode) ===
      "third_person";

  const getEffectiveYawSteps = (): number =>
    isModernThirdPerson() ? cameraYawSteps : 0;

  const syncCameraYawToControls = (): void => {
    keyboardController.setCameraYawSteps(getEffectiveYawSteps());
  };

  let lastRadarState: Readonly<RunState> | null = null;
  let lastRadarYawSteps = -1;
  let lastRadarVisible: boolean | null = null;
  let lastRadarReducedMotion: boolean | null = null;

  const syncRadarUi = (): void => {
    if (currentRendererKind !== "modern") {
      return;
    }
    const showRadar = uiSettings.showRadar ?? true;
    const effYawSteps = getEffectiveYawSteps();
    const reduced = isReducedMotion();
    if (
      lastRadarState === currState &&
      lastRadarYawSteps === effYawSteps &&
      lastRadarVisible === showRadar &&
      lastRadarReducedMotion === reduced
    ) {
      return;
    }
    lastRadarState = currState;
    lastRadarYawSteps = effYawSteps;
    lastRadarVisible = showRadar;
    lastRadarReducedMotion = reduced;
    mountedShell.updateRadar?.(
      deriveReefRadarSnapshot(currState, effYawSteps * (Math.PI * 0.5), {
        includeMap: showRadar,
      }),
      showRadar,
      reduced,
    );
  };

  const buildRendererOptions = (): RendererOptions => ({
    ...DEFAULT_RENDERER_OPTIONS,
    reducedMotion: isReducedMotion(),
    cameraMode: uiSettings.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode,
    cameraYawSteps: getEffectiveYawSteps(),
    quality: uiSettings.quality ?? DEFAULT_RENDERER_OPTIONS.quality,
    scanlines: uiSettings.scanlines,
    retroScaling: uiSettings.scaling,
  });

  const getActiveSpeedMultiplier = (): ReplaySpeed =>
    replayController !== null ? replaySpeed : 1;

  const computeReplayStatusText = (): string => {
    if (replayLoadError !== null) {
      return sanitizeStatusText(replayLoadError);
    }
    if (replayController === null) {
      return replayStatusMessage;
    }
    if (replayVerificationError !== null) {
      return sanitizeStatusText(replayVerificationError);
    }
    if (replayController.isFinished(currState.tick)) {
      return sanitizeStatusText(
        `Replay done (${String(currState.tick)}/${String(replayController.totalTicks)}) · ${String(replaySpeed)}×`,
      );
    }
    return sanitizeStatusText(
      `Replay ${String(currState.tick)}/${String(replayController.totalTicks)} · ${String(replaySpeed)}×`,
    );
  };

  const syncReplayUi = (): void => {
    mountedShell.updateReplay({
      active: replayController !== null,
      speed: replaySpeed,
      statusText: computeReplayStatusText(),
    });
  };

  let frozenEnemyIds: ReadonlySet<number> = new Set<number>();

  const syncHudAndAudio = (events: readonly SimEvent[]): void => {
    if (replayController === null && currState.score > highScore) {
      highScore = writeHighScore(currState.score, storage);
    }
    const agentThinking = isAgentThinking();
    mountedShell.updateHud(
      deriveHudSnapshot(currState, highScore, {
        paused,
        muted: audioSettings.muted,
        agentThinking,
        agentModel: lastAgentTelemetry.model,
      }),
    );
    syncAgentHudOnly();
    frozenEnemyIds = trackFrozenEnemies(frozenEnemyIds, currState, events);
    if (shotPlayer !== null) {
      mountedShell.setShotVisible(true, paused);
    }
    syncAudio(events);
    syncRadarUi();
    syncReplayUi();
  };

  /** A shot is heard from where Pip stood then, by a camera that looks north. */
  const syncAudio = (
    events: readonly SimEvent[],
    shot?: Readonly<RunState>,
  ): void => {
    const effYawRad =
      shot === undefined ? getEffectiveYawSteps() * (Math.PI * 0.5) : 0;
    const { pip } = (shot ?? currState).arena;
    audioSink.sync(
      deriveAudioSyncState(currState, {
        paused,
        simSpeedMultiplier: getActiveSpeedMultiplier(),
        agentWaiting: isAgentThinking(),
        frozenEnemyIds,
        listener: {
          x: pip.x,
          y: pip.y,
          cameraYawRad: effYawRad,
          thirdPerson: isModernThirdPerson(),
        },
      }),
      events,
    );
  };

  /** Shots need the Modern camera, and are motion that nobody asked for. */
  const canShowShot = (): boolean =>
    currentRendererKind === "modern" &&
    !isReducedMotion() &&
    getActiveSpeedMultiplier() === 1;

  /** For the picture only: when the next Level comes, once a shot can't come first. */
  const nextLevelCue = (): { nextLevelInSec?: number } => {
    const { phase, phaseTicksRemaining, levelIndex, levels } = currState;
    if (
      phase !== "level_clear" ||
      levelIndex + 1 >= levels.length ||
      // A Replay can end before the next Level.
      (replayController !== null &&
        replayController.totalTicks < currState.tick + phaseTicksRemaining)
    ) {
      return {};
    }
    if (shotPlayer !== null) {
      return { nextLevelInSec: shotPlayer.remainingSec };
    }
    if (isRunWaiting || (canShowShot() && shotRecorder.hasShot)) {
      return {};
    }
    const leftMs = phaseTicksRemaining * FIXED_TICK_MS - accumulatorMs;
    return { nextLevelInSec: Math.max(0, leftMs) / 1000 };
  };

  const endShot = (): void => {
    if (shotPlayer === null) {
      return;
    }
    shotPlayer = null;
    accumulatorMs = 0;
    mountedShell.setShotVisible(false);
  };

  /** Forget the Level so far, for example because another Run starts. */
  const resetShots = (): void => {
    endShot();
    shotRecorder.reset();
  };

  /** The last tick of a cleared Level waits until its best hit has been shown again. */
  const startShotIfDue = (): boolean => {
    if (
      currState.phase !== "level_clear" ||
      currState.phaseTicksRemaining > 1 ||
      !canShowShot()
    ) {
      return false;
    }
    const shot = shotRecorder.take();
    if (shot === null) {
      return false;
    }
    shotPlayer = new LevelShotPlayer(shot);
    mountedShell.setShotVisible(true);
    return true;
  };

  const clearReplayController = (): void => {
    if (replayController !== null) {
      replayController.dispose();
      replayController = null;
    }
    replayCheckpointByTick = new Map<number, string>();
    replayVisitedCheckpoints = new Set<number>();
    replayLoadError = null;
    replayVerificationError = null;
  };

  const verifyCurrentReplayTick = (state: Readonly<RunState>): void => {
    if (replayController === null || replayVerificationError !== null) {
      return;
    }
    const expectedHash = replayCheckpointByTick.get(state.tick);
    if (expectedHash !== undefined) {
      replayVisitedCheckpoints.add(state.tick);
      if (hashRunState(state) !== expectedHash) {
        replayVerificationError = `Hash mismatch at tick ${String(state.tick)}.`;
        return;
      }
    }

    if (replayController.isFinished(state.tick)) {
      for (const cp of replayController.artifact.checkpoints) {
        if (!replayVisitedCheckpoints.has(cp.tick)) {
          replayVerificationError = `Missing checkpoint at tick ${String(cp.tick)}.`;
          return;
        }
      }
      const expected = replayController.artifact.expectedOutcome;
      if (
        state.phase !== expected.phase ||
        state.score !== expected.score ||
        state.lives !== expected.lives
      ) {
        replayVerificationError = "Replay outcome mismatch.";
      }
    }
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
    if (!paused) {
      // Keys held across the pause stay held (keyup is still tracked while paused);
      // only a push tapped during the pause is dropped.
      keyboardController.start(currState);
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
    titleScreenVisible = false;
    mountedShell.setTitleScreenVisible(false);
    resetShots();
    clearReplayController();
    replayStatusMessage = "Live run";
    runCount += 1;
    activeSeed = nextSeed ?? (baseSeed + runCount) >>> 0;
    recordedIntents = [];
    prevState = createInitialRunState(getActiveLevels(), {
      mode: currentMode,
      seed: activeSeed,
    });
    currState = prevState;
    paused = false;
    accumulatorMs = 0;
    lastTimestampMs = null;
    hitStopRemainingFrames = 0;
    cameraYawSteps = 0;
    syncCameraYawToControls();
    keyboardController.clear();
    keyboardController.start(currState);
    if (controlMode === "agent") {
      agentAdapter.start(currState);
      lastAgentTelemetry = agentAdapter.getTelemetry();
    }
    activeRenderer?.render({
      prevState,
      currState,
      alpha: 0,
      events: [],
      simSpeedMultiplier: getActiveSpeedMultiplier(),
    });
    syncHudAndAudio([]);
  };

  const startAgentRun = (): void => {
    if (disposed) {
      return;
    }
    titleScreenVisible = false;
    mountedShell.setTitleScreenVisible(false);
    if (
      replayController !== null ||
      currState.phase === "run_won" ||
      currState.phase === "game_over"
    ) {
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

  const exportReplay = (): ExportedReplayResult => {
    replayLoadError = null;
    let replay: ReplayArtifact;
    if (replayController !== null) {
      replay = replayController.artifact;
      syncReplayUi();
    } else {
      const activeLevels = getActiveLevels();
      const startLevel = activeLevels[0];
      if (startLevel === undefined) {
        throw new RangeError("Cannot export replay without loaded levels.");
      }
      replay = recordReplay(activeLevels, {
        levelId: startLevel.id,
        mode: currentMode,
        seed: activeSeed,
        intents: recordedIntents,
      }).replay;
      replayStatusMessage = sanitizeStatusText(
        `Exported ${replay.levelId} (${String(replay.totalTicks)}t)`,
      );
      syncReplayUi();
    }

    const json = serializeReplay(replay);
    const filename = `tide-poppers-${replay.levelId}-seed${String(replay.seed)}.replay.json`;
    downloadReplay(filename, json);
    return { filename, json, replay };
  };

  const loadReplayJson = (json: string): ReplayLoadResult => {
    if (disposed) {
      return { ok: false, error: "Game host is disposed." };
    }
    if (!isReplayJsonWithinByteLimit(json)) {
      const error = `Replay JSON exceeds ${String(MAX_REPLAY_JSON_BYTES)} bytes.`;
      replayStatusMessage = sanitizeStatusText(error);
      replayLoadError = replayStatusMessage;
      syncReplayUi();
      return { ok: false, error };
    }

    const parsed = deserializeReplay(json);
    if (!parsed.ok) {
      const firstIssue = parsed.issues[0];
      const error = sanitizeStatusText(
        firstIssue !== undefined
          ? `Invalid replay (${firstIssue.path}): ${firstIssue.message}`
          : "Invalid replay JSON.",
      );
      replayStatusMessage = error;
      replayLoadError = error;
      syncReplayUi();
      return { ok: false, error };
    }

    const replay = parsed.replay;
    if (replay.rulesVersion !== SIM_RULES_VERSION) {
      const error = sanitizeStatusText(
        `Rules mismatch: ${replay.rulesVersion} != ${SIM_RULES_VERSION}`,
      );
      replayStatusMessage = error;
      replayLoadError = error;
      syncReplayUi();
      return { ok: false, error };
    }

    const targetLevels =
      replay.mode === "showcase" ? showcaseLevels : classicLevels;
    const startLevelIndex = targetLevels.findIndex(
      (level) => level.id === replay.levelId && level.mode === replay.mode,
    );
    if (startLevelIndex < 0) {
      const error = sanitizeStatusText(
        `Level "${replay.levelId}" (${replay.mode}) not found.`,
      );
      replayStatusMessage = error;
      replayLoadError = error;
      syncReplayUi();
      return { ok: false, error };
    }

    const initialState = createInitialRunState(targetLevels, {
      mode: replay.mode,
      seed: replay.seed,
      startLevelIndex,
    });
    const checkpointMap = new Map<number, string>();
    for (const cp of replay.checkpoints) {
      checkpointMap.set(cp.tick, cp.stateHash);
    }

    const tickZeroHash = checkpointMap.get(0);
    if (
      tickZeroHash !== undefined &&
      hashRunState(initialState) !== tickZeroHash
    ) {
      const error = "Checkpoint hash mismatch at tick 0.";
      replayStatusMessage = error;
      replayLoadError = error;
      syncReplayUi();
      return { ok: false, error };
    }

    resetShots();
    clearReplayController();
    titleScreenVisible = false;
    mountedShell.setTitleScreenVisible(false);
    currentMode = replay.mode;
    if (controlMode === "agent") {
      agentAdapter.stop();
      lastAgentTelemetry = agentAdapter.getTelemetry();
      controlMode = "human";
    }
    replayController = new ReplayController(replay);
    replayCheckpointByTick = checkpointMap;
    replayVisitedCheckpoints = new Set<number>();
    replayVerificationError = null;
    replayController.start(initialState);
    verifyCurrentReplayTick(initialState);

    prevState = initialState;
    currState = initialState;
    paused = false;
    accumulatorMs = 0;
    lastTimestampMs = null;
    hitStopRemainingFrames = 0;
    cameraYawSteps = 0;
    syncCameraYawToControls();
    keyboardController.clear();

    activeRenderer?.render({
      prevState,
      currState,
      alpha: 0,
      events: [],
      simSpeedMultiplier: getActiveSpeedMultiplier(),
    });
    syncHudAndAudio([]);
    return { ok: true, replay };
  };

  const setReplaySpeed = (speed: ReplaySpeed): void => {
    if (disposed) {
      return;
    }
    replayLoadError = null;
    replaySpeed = speed;
    if (replayController !== null && speed > 1) {
      hitStopRemainingFrames = 0;
    }
    syncHudAndAudio([]);
  };

  const stopReplay = (): void => {
    if (disposed || replayController === null) {
      return;
    }
    restartRun();
  };

  const commitMountedRenderer = (
    rendererInstance: Renderer,
    kind: RendererKind,
  ): void => {
    activeRenderer = rendererInstance;
    currentRendererKind = kind;
    targetRendererKind = kind;
    uiSettings = { ...uiSettings, renderer: kind };
    applyAudioProfile(kind);
    mountedShell.arenaMount.setAttribute("data-renderer", kind);
    activeRenderer.setOptions(buildRendererOptions());
    activeRenderer.render({
      prevState,
      currState,
      alpha: 0,
      events: [],
      simSpeedMultiplier: getActiveSpeedMultiplier(),
      ...(kind === "modern" && titleScreenVisible ? { openingShot: true } : {}),
    });
    mountedShell.updateSettings(uiSettings);
  };

  const mountSingleRenderer = async (
    candidate: Renderer,
    token: number,
  ): Promise<boolean> => {
    if (activeRenderer !== null && activeRenderer !== candidate) {
      activeRenderer.dispose();
      activeRenderer = null;
    }
    inFlightRenderer = candidate;
    try {
      await candidate.mount(mountedShell.arenaMount);
    } catch (mountErr) {
      if (inFlightRenderer === candidate) {
        inFlightRenderer = null;
      }
      candidate.dispose();
      throw mountErr;
    }
    if (inFlightRenderer === candidate) {
      inFlightRenderer = null;
    }
    if (isDisposed() || token !== rendererSwapToken) {
      candidate.dispose();
      return false;
    }
    return true;
  };

  const swapShellIfNeeded = (kind: RendererKind): void => {
    cameraYawSteps = 0;
    syncCameraYawToControls();
    if (disposed || kind === mountedShellKind) {
      return;
    }
    const prevSettingsOpen = mountedShell.isSettingsOpen();
    const prevAgentOpen = mountedShell.isAgentDrawerOpen();
    const prevReplayOpen = mountedShell.isReplayOpen();
    const doc = config.container.ownerDocument;
    const activeEl = doc.activeElement;
    const focusedPrompt =
      activeEl instanceof HTMLTextAreaElement &&
      activeEl.getAttribute("data-testid") === "agent-strategy-prompt"
        ? {
            selectionStart: activeEl.selectionStart,
            selectionEnd: activeEl.selectionEnd,
            selectionDirection: activeEl.selectionDirection,
            scrollTop: activeEl.scrollTop,
            value: activeEl.value,
          }
        : null;
    if (focusedPrompt !== null) {
      strategyPromptText = focusedPrompt.value;
      agentAdapter.setStrategyPrompt(strategyPromptText);
    }
    mountedShell.dispose();
    mountedShellKind = kind;
    mountedShell = mountGameShell(kind, config.container, shellCallbacks);
    lastRadarState = null;
    lastRadarYawSteps = -1;
    lastRadarVisible = null;
    lastRadarReducedMotion = null;
    mountedShell.setTitleScreenVisible(titleScreenVisible);
    mountedShell.setSettingsOpen(prevSettingsOpen);
    mountedShell.setAgentDrawerOpen(prevAgentOpen);
    mountedShell.setReplayOpen(prevReplayOpen);
    mountedShell.updateSettings(uiSettings);
    syncHudAndAudio([]);
    if (focusedPrompt !== null) {
      const nextTextarea = config.container.querySelector(
        '[data-testid="agent-strategy-prompt"]',
      );
      if (nextTextarea instanceof HTMLTextAreaElement) {
        nextTextarea.focus();
        nextTextarea.setSelectionRange(
          focusedPrompt.selectionStart,
          focusedPrompt.selectionEnd,
          focusedPrompt.selectionDirection,
        );
        nextTextarea.scrollTop = focusedPrompt.scrollTop;
      }
    } else if (
      doc.activeElement instanceof HTMLElement &&
      doc.activeElement !== doc.body
    ) {
      doc.activeElement.blur();
    }
  };

  const mountKindWithFallback = async (
    kind: RendererKind,
    token: number,
    prebuilt?: Renderer,
  ): Promise<void> => {
    try {
      const nextRenderer = prebuilt ?? (await createRendererFn(kind));
      if (isDisposed() || token !== rendererSwapToken) {
        nextRenderer.dispose();
        return;
      }
      if (activeRenderer !== null && activeRenderer !== nextRenderer) {
        activeRenderer.dispose();
        activeRenderer = null;
      }
      swapShellIfNeeded(kind);
      if (!(await mountSingleRenderer(nextRenderer, token))) {
        return;
      }
      commitMountedRenderer(nextRenderer, kind);
    } catch {
      if (isDisposed() || token !== rendererSwapToken) {
        return;
      }
      if (activeRenderer === null) {
        const fallback = await createRendererFn("retro").catch(() => null);
        if (isDisposed() || token !== rendererSwapToken) {
          fallback?.dispose();
          return;
        }
        swapShellIfNeeded("retro");
        if (fallback !== null) {
          let mounted: boolean;
          try {
            mounted = await mountSingleRenderer(fallback, token);
          } catch {
            mounted = false;
          }
          if (mounted) {
            commitMountedRenderer(fallback, "retro");
            return;
          }
          if (isDisposed() || token !== rendererSwapToken) {
            return;
          }
        }
        currentRendererKind = "retro";
      }
      targetRendererKind = currentRendererKind;
      swapShellIfNeeded(currentRendererKind);
      applyAudioProfile(currentRendererKind);
      uiSettings = { ...uiSettings, renderer: currentRendererKind };
      mountedShell.arenaMount.setAttribute(
        "data-renderer",
        currentRendererKind,
      );
      mountedShell.updateSettings(uiSettings);
    }
  };

  const setRenderer = async (kind: RendererKind): Promise<void> => {
    if (disposed) {
      return;
    }
    if (
      kind === targetRendererKind &&
      (activeRenderer !== null || inFlightRenderer !== null) &&
      started
    ) {
      return;
    }
    targetRendererKind = kind;
    rendererSwapToken += 1;
    const token = rendererSwapToken;
    cancelInFlightRenderer();

    if (!started) {
      currentRendererKind = kind;
      if (activeRenderer !== null) {
        activeRenderer.dispose();
        activeRenderer = null;
      }
      uiSettings = { ...uiSettings, renderer: kind };
      swapShellIfNeeded(kind);
      applyAudioProfile(kind);
      mountedShell.updateSettings(uiSettings);
      return;
    }

    if (kind === currentRendererKind && activeRenderer !== null) {
      uiSettings = { ...uiSettings, renderer: kind };
      swapShellIfNeeded(kind);
      applyAudioProfile(kind);
      mountedShell.updateSettings(uiSettings);
      return;
    }

    await mountKindWithFallback(kind, token);
  };

  const applyUiSettingsPatch = (patch: Partial<ShellUiSettings>): void => {
    if (patch.cameraMode !== undefined && patch.cameraMode !== "third_person") {
      cameraYawSteps = 0;
    }
    uiSettings = {
      ...uiSettings,
      ...patch,
    };
    syncCameraYawToControls();
    audioSettings = resolveAudioSettings({
      ...audioSettings,
      masterVolume: uiSettings.masterVolume,
      musicVolume: uiSettings.musicVolume,
      sfxVolume: uiSettings.sfxVolume,
      profile: currentRendererKind,
    });
    activeRenderer?.setOptions(buildRendererOptions());
    audioSink.setSettings(audioSettings);
    mountedShell.updateSettings(uiSettings);
    syncRadarUi();
  };

  const cycleCameraMode = (): void => {
    const nextCam = nextCameraMode(
      uiSettings.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode,
    );
    applyUiSettingsPatch({ cameraMode: nextCam });
  };

  const shellCallbacks: GameShellCallbacks = {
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
    onCycleCamera: () => {
      void audioSink.unlock();
      cycleCameraMode();
    },
    onSkipShot: () => {
      endShot();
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
    onSelectRenderer: (kind) => {
      void audioSink.unlock();
      void setRenderer(kind);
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
    onExportReplay: () => {
      void audioSink.unlock();
      exportReplay();
    },
    onLoadReplayJson: (json) => {
      void audioSink.unlock();
      loadReplayJson(json);
    },
    onLoadReplayError: (message) => {
      replayStatusMessage = sanitizeStatusText(message);
      replayLoadError = replayStatusMessage;
      syncReplayUi();
    },
    onChangeReplaySpeed: (speed) => {
      void audioSink.unlock();
      setReplaySpeed(speed);
    },
    onStopReplay: () => {
      void audioSink.unlock();
      stopReplay();
    },
    onTitleStartClassic: () => {
      void audioSink.unlock();
      titleScreenVisible = false;
      mountedShell.setTitleScreenVisible(false);
      if (
        currentMode === "classic" &&
        currState.tick === 0 &&
        replayController === null
      ) {
        lastTimestampMs = null;
        accumulatorMs = 0;
        keyboardController.clear();
        keyboardController.start(currState);
        return;
      }
      setMode("classic", currState.tick === 0 ? activeSeed : undefined);
    },
    onTitleStartShowcase: () => {
      void audioSink.unlock();
      titleScreenVisible = false;
      mountedShell.setTitleScreenVisible(false);
      if (
        currentMode === "showcase" &&
        currState.tick === 0 &&
        replayController === null
      ) {
        lastTimestampMs = null;
        accumulatorMs = 0;
        keyboardController.clear();
        keyboardController.start(currState);
        return;
      }
      setMode("showcase", currState.tick === 0 ? activeSeed : undefined);
    },
    onTitleOpenReplay: () => {
      void audioSink.unlock();
      titleScreenVisible = false;
      mountedShell.setTitleScreenVisible(false);
      mountedShell.setReplayOpen(true);
      lastTimestampMs = null;
      accumulatorMs = 0;
      keyboardController.clear();
      keyboardController.start(currState);
    },
    onTitleOpenAgent: () => {
      void audioSink.unlock();
      titleScreenVisible = false;
      mountedShell.setTitleScreenVisible(false);
      mountedShell.setAgentDrawerOpen(true);
      void refreshAgentHealth();
      lastTimestampMs = null;
      accumulatorMs = 0;
      keyboardController.clear();
    },
    onTitleOpenSettings: () => {
      void audioSink.unlock();
      mountedShell.setSettingsOpen(!mountedShell.isSettingsOpen());
    },
  };

  let mountedShellKind: RendererKind = currentRendererKind;
  let mountedShell: GameShellHandle = mountGameShell(
    mountedShellKind,
    config.container,
    shellCallbacks,
  );
  mountedShell.setTitleScreenVisible(titleScreenVisible);
  mountedShell.updateSettings(uiSettings);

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
      shotPlayer !== null &&
      !paused &&
      (event.code === "Escape" ||
        ((event.code === "Space" || event.code === "Enter") &&
          !isInteractiveControlTarget(event.target)))
    ) {
      event.preventDefault?.();
      endShot();
      return;
    }
    if (
      !titleScreenVisible &&
      (event.code === "KeyP" ||
        event.code === "Escape" ||
        keyLower === "p" ||
        keyLower === "escape")
    ) {
      event.preventDefault?.();
      togglePause();
      return;
    }
    if (event.code === "KeyM" || keyLower === "m") {
      event.preventDefault?.();
      toggleMute();
      return;
    }
    if (event.code === "KeyV" || keyLower === "v") {
      event.preventDefault?.();
      cycleCameraMode();
      return;
    }
    if (
      !titleScreenVisible &&
      isModernThirdPerson() &&
      (event.code === "KeyQ" ||
        keyLower === "q" ||
        event.code === "KeyE" ||
        keyLower === "e")
    ) {
      event.preventDefault?.();
      const delta = event.code === "KeyQ" || keyLower === "q" ? 1 : -1;
      cameraYawSteps = (((cameraYawSteps + delta) % 4) + 4) % 4;
      syncCameraYawToControls();
      activeRenderer?.setOptions(buildRendererOptions());
      syncRadarUi();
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

    if (titleScreenVisible) {
      lastTimestampMs = null;
      accumulatorMs = 0;
      mountedShell.stepTitleAnimation();
      if (currentRendererKind === "modern") {
        // The reef lives on behind the menu. The simulation stays where it is.
        activeRenderer?.render({
          prevState: currState,
          currState,
          alpha: 1,
          events: [],
          openingShot: true,
        });
      }
      return;
    }

    if (paused) {
      return;
    }

    if (shotPlayer !== null) {
      if (canShowShot() && !shotPlayer.done) {
        const frame = shotPlayer.advance(deltaMs);
        activeRenderer?.render({ ...frame, ...nextLevelCue() });
        syncAudio(audibleShotEvents(frame.events), frame.currState);
        return;
      }
      endShot();
    }

    const speedMultiplier = getActiveSpeedMultiplier();
    const hitStopCtx = {
      renderer: currentRendererKind,
      reducedMotion: isReducedMotion(),
      speedMultiplier,
    };

    const hitStopStep = advanceHitStop(hitStopRemainingFrames, [], hitStopCtx);
    hitStopRemainingFrames = hitStopStep.nextRemainingFrames;

    if (hitStopStep.freezeSim) {
      accumulatorMs = 0;
      activeRenderer?.render({
        prevState: currState,
        currState,
        alpha: 1,
        events: [],
        simSpeedMultiplier: speedMultiplier,
        ...nextLevelCue(),
      });
      syncHudAndAudio([]);
      return;
    }

    accumulatorMs += deltaMs * speedMultiplier;
    const frameEvents: SimEvent[] = [];
    let substeps = 0;
    const maxSubsteps = MAX_SUBSTEPS_PER_FRAME * speedMultiplier;
    const controller = activeController();

    while (
      accumulatorMs + TICK_EPSILON_MS >= FIXED_TICK_MS &&
      substeps < maxSubsteps
    ) {
      if (startShotIfDue()) {
        accumulatorMs = 0;
        break;
      }
      const polled = controller.pollIntent(currState, currState.tick);
      isRunWaiting = polled.kind === "waiting";
      if (polled.kind === "waiting") {
        prevState = currState;
        accumulatorMs = 0;
        break;
      }

      const stepped = stepSimulation(currState, polled.intent);
      shotRecorder.record(currState, polled.intent, stepped);
      prevState = currState;
      currState = stepped.state;
      frameEvents.push(...stepped.events);
      if (replayController === null && controlMode === "agent") {
        agentAdapter.recordSimEvents(stepped.events);
      }
      accumulatorMs = Math.max(0, accumulatorMs - FIXED_TICK_MS);
      substeps += 1;

      if (replayController !== null) {
        verifyCurrentReplayTick(currState);
      } else if (recordedIntents.length < MAX_REPLAY_TICKS) {
        recordedIntents.push(polled.intent);
      }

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

    activeRenderer?.render({
      prevState,
      currState,
      alpha,
      events: frameEvents,
      simSpeedMultiplier: speedMultiplier,
      ...nextLevelCue(),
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
      rendererSwapToken += 1;
      const token = rendererSwapToken;
      const initialRenderer = activeRenderer ?? undefined;
      activeRenderer = null;

      await mountKindWithFallback(currentRendererKind, token, initialRenderer);
      if (isDisposed()) {
        return;
      }

      keyboardController.start(currState);
      audioSink.setSettings(audioSettings);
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
    exportReplay,
    loadReplayJson,
    setReplaySpeed,
    getReplaySpeed(): ReplaySpeed {
      return replaySpeed;
    },
    isReplayActive(): boolean {
      return replayController !== null;
    },
    stopReplay,
    setRenderer,
    getRendererKind(): RendererKind {
      return currentRendererKind;
    },
    getRendererOptions(): RendererOptions {
      return buildRendererOptions();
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
    isTitleScreenVisible(): boolean {
      return titleScreenVisible;
    },
    showTitleScreen(): void {
      if (disposed) {
        return;
      }
      resetShots();
      titleScreenVisible = true;
      lastTimestampMs = null;
      accumulatorMs = 0;
      mountedShell.setTitleScreenVisible(true);
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      rendererSwapToken += 1;
      cancelInFlightRenderer();
      if (rafId !== null) {
        cancelFrame(rafId);
        rafId = null;
      }
      healthAbortController?.abort();
      healthAbortController = null;
      clearReplayController();
      detachListeners();
      agentAdapter.dispose();
      keyboardController.dispose();
      activeRenderer?.dispose();
      activeRenderer = null;
      audioSink.dispose();
      mountedShell.dispose();
    },
  };
}

export const createGameHost = createClassicMacGameHost;
