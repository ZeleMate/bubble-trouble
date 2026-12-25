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
  HttpAgentTransport,
  KeyboardController,
  type AgentTelemetrySnapshot,
  type AgentTransport,
  type KeyInputEvent,
} from "../controllers/index.js";
import {
  CalloutWatcher,
  DIVE_CLOSE_SEC,
  DEFAULT_RENDERER_OPTIONS,
  advanceHitStop,
  createRenderer,
  nextCameraMode,
  planHitStopFrames,
  type Callout,
  type GhostPip,
  type RenderFrame,
  type Renderer,
  type RendererKind,
  type RendererOptions,
} from "../render/index.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  stepSimulation,
  type GameMode,
  type InputController,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../sim/index.js";
import { AgentSession } from "./host/agentSession.js";
import {
  resolveHostEnvironment,
  type HostEnvironment,
} from "./host/browserEnvironment.js";
import { hostCommandForKey, type HostCommand } from "./host/hotkeys.js";
import { RendererSlot } from "./host/rendererSlot.js";
import {
  ReplaySession,
  type ExportedReplayResult,
  type ReplayLoadResult,
} from "./host/replaySession.js";
import { captureShellCarryOver } from "./host/shellCarryOver.js";
import { TickClock } from "./host/tickClock.js";
import type { AgentHealthStatus, ControlMode } from "./agentHud.js";
import { HighScore } from "./highScore.js";
import { deriveHudSnapshot } from "./hudState.js";
import {
  LevelShotPlayer,
  LevelShotRecorder,
  audibleShotEvents,
} from "./levelShot.js";
import { AGENT_GHOSTS_STORAGE_KEY, GhostRuns } from "./ghostRuns.js";
import type { Course } from "./course.js";
import { createDailyReef, reefDateOf } from "./dailyLevels.js";
import { DailyRecords, reefDateAt, type DailyStanding } from "./dailyReef.js";
import { deriveLevelBoard } from "./levelBoard.js";
import { MedalCase } from "./medals.js";
import { deriveReefRadarSnapshot } from "./reefRadar.js";
import { StoredIds } from "./storage.js";
import { TRICK_COURSE, trickPushesOf } from "./trickLevels.js";
import { TrickShots } from "./trickShots.js";
import {
  mountGameShell,
  type GameShellCallbacks,
  type GameShellHandle,
  type ReplaySpeed,
  type ShellUiSettings,
} from "./shell.js";

const REACHED_LEVELS_STORAGE_KEY = "tide_poppers_levels_v1";
const MAX_TICKS_PER_FRAME = 5;
const QUARTER_TURN_RAD = Math.PI * 0.5;

export interface GameHostConfig extends Partial<HostEnvironment> {
  readonly container: HTMLElement;
  /** Levels of a single mode. Prefer `classicLevels` and `showcaseLevels` for both. */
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
}

export interface GameHostHandle {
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

function createAgentSession(
  config: GameHostConfig,
  env: HostEnvironment,
  hooks: {
    readonly onTelemetry: () => void;
    readonly onHealthChange: () => void;
  },
): AgentSession {
  // An injected transport has no proxy behind it, unless the caller says where it is.
  const hasProxy =
    config.agentTransport === undefined ||
    config.fetchImpl !== undefined ||
    config.agentHealthEndpoint !== undefined;
  return new AgentSession({
    transport:
      config.agentTransport ??
      new HttpAgentTransport({
        endpoint: config.agentActEndpoint ?? "/api/agent/act",
        fetchImpl: (input, init) => env.fetchImpl(input, init),
      }),
    health: hasProxy
      ? {
          endpoint: config.agentHealthEndpoint ?? "/api/agent/health",
          fetchImpl: env.fetchImpl,
        }
      : null,
    ...hooks,
  });
}

function resolveLevels(
  config: GameHostConfig,
): Readonly<Record<GameMode, readonly LevelDefinition[]>> {
  const levelsOf = (
    mode: GameMode,
    fallback: readonly LevelDefinition[],
  ): readonly LevelDefinition[] =>
    config.levels?.[0]?.mode === mode ? config.levels : fallback;
  return {
    classic:
      config.classicLevels ?? levelsOf("classic", CLASSIC_CAMPAIGN_LEVELS),
    showcase: config.showcaseLevels ?? levelsOf("showcase", SHOWCASE_LEVELS),
  };
}

function isRunOver(state: Readonly<RunState>): boolean {
  return state.phase === "run_won" || state.phase === "game_over";
}

/**
 * Create the playable browser host. It owns the Run and the Frame loop, and connects the
 * pure simulation to whoever drives it (keyboard, Agent or Replay) and to what presents it
 * (the Retro or Modern Renderer, its shell and the AudioSink).
 */
export function createGameHost(config: GameHostConfig): GameHostHandle {
  const env = resolveHostEnvironment(config);
  const levels = resolveLevels(config);
  const baseSeed = config.seed ?? 1;
  const audioSink = config.audioSink ?? new WebAudioSink();
  const keyboard = config.inputController ?? new KeyboardController();
  const clock = new TickClock();
  const replay = new ReplaySession();
  const shotRecorder = new LevelShotRecorder();
  const calloutWatcher = new CalloutWatcher();
  const medalCase = new MedalCase(env.storage);
  const ghostRuns = new GhostRuns(env.storage);
  const agentRuns = new GhostRuns(env.storage, AGENT_GHOSTS_STORAGE_KEY);
  const highScore = new HighScore(env.storage);
  const reachedLevels = new StoredIds(env.storage, REACHED_LEVELS_STORAGE_KEY);
  const dailyRecords = new DailyRecords(env.storage);
  const trickShots = new TrickShots(env.storage);

  let started = false;
  let disposed = false;
  let rafId: number | null = null;

  // The Run
  let currentMode: GameMode =
    config.initialMode ?? config.levels?.[0]?.mode ?? "classic";
  /** Where a new Run starts: the Level that the player picked last. */
  let startLevelIndex = 0;
  /** Set while the Run goes through other Levels than the mode's own. */
  let course: Course | null = null;
  /** How the player stood when this Run of the Daily Reef ended. */
  let dailyResult: DailyStanding | null = null;
  /** The day that the menu and the Level Board were filled in for. */
  let boardDate = "";
  /** No Agent and no Replay has had a hand in this Run so far. */
  let drivenByPlayer = true;
  let runCount = 0;
  let activeSeed = baseSeed;
  let prevState = createInitialRunState(levels[currentMode], {
    mode: currentMode,
    seed: activeSeed,
  });
  let currState = prevState;
  let paused = false;
  let titleScreenVisible = config.initialScreen === "title";
  /** The controller had no Intent for the last Tick, for example at the end of a Replay. */
  let isRunWaiting = false;
  let hitStopRemainingFrames = 0;
  let shotPlayer: LevelShotPlayer | null = null;

  // The presentation
  const initialRendererKind = config.initialRenderer ?? "retro";
  let cameraYawSteps = 0;
  let frozenEnemyIds: ReadonlySet<number> = new Set<number>();
  let lastRadarInputs: readonly unknown[] = [];
  let uiSettings: ShellUiSettings = {
    scaling: "fit",
    scanlines: false,
    reducedMotion: "auto",
    masterVolume: DEFAULT_AUDIO_SETTINGS.masterVolume,
    musicVolume: DEFAULT_AUDIO_SETTINGS.musicVolume,
    sfxVolume: DEFAULT_AUDIO_SETTINGS.sfxVolume,
    renderer: initialRendererKind,
    cameraMode: DEFAULT_RENDERER_OPTIONS.cameraMode,
    quality: DEFAULT_RENDERER_OPTIONS.quality,
    showRadar: true,
    ghost: "best",
  };
  let audioSettings: AudioSettings = resolveAudioSettings({
    ...DEFAULT_AUDIO_SETTINGS,
    profile: initialRendererKind,
  });

  const agent = createAgentSession(config, env, {
    // Audio is left to the Frame's syncPresentation(): telemetry can arrive between two
    // Ticks, where a sync would play a phase stinger before the Frame's events do.
    onTelemetry: () => {
      if (started && !disposed) {
        syncAgentHud();
        syncHud();
      }
    },
    onHealthChange: () => {
      if (started && !disposed) {
        syncAgentHud();
      }
    },
  });

  const activeController = (): InputController =>
    replay.controller ?? (agent.inControl ? agent.adapter : keyboard);

  const runLevels = (): readonly LevelDefinition[] =>
    course?.levels ?? levels[currentMode];

  const today = (): string => reefDateAt(env.now());

  const isPlayerDriving = (): boolean => !replay.active && !agent.inControl;

  /** Trick Shots are about pushes only: no Medals, times, ghosts or high score. */
  const isTrickShot = (): boolean => course?.kind === "tricks";

  // --- Camera and renderer options ---

  const isReducedMotion = (): boolean =>
    uiSettings.reducedMotion === "auto"
      ? env.matchReducedMotion()
      : uiSettings.reducedMotion === "on";

  const cameraMode = (): RendererOptions["cameraMode"] =>
    uiSettings.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode;

  const isModernThirdPerson = (): boolean =>
    slot.kind === "modern" && cameraMode() === "third_person";

  /** Only the 3rd-person camera orbits. The others always look north. */
  const effectiveYawSteps = (): number =>
    isModernThirdPerson() ? cameraYawSteps : 0;

  const setCameraYaw = (steps: number): void => {
    cameraYawSteps = steps;
    keyboard.setCameraYawSteps(effectiveYawSteps());
  };

  const rendererOptions = (): RendererOptions => ({
    ...DEFAULT_RENDERER_OPTIONS,
    reducedMotion: isReducedMotion(),
    cameraMode: cameraMode(),
    cameraYawSteps: effectiveYawSteps(),
    quality: uiSettings.quality ?? DEFAULT_RENDERER_OPTIONS.quality,
    scanlines: uiSettings.scanlines,
    retroScaling: uiSettings.scaling,
  });

  /** The ghost to race, for a picture between the last two Ticks. */
  const ghostCue = (alpha: number): { ghost?: GhostPip } => {
    const choice = uiSettings.ghost ?? "best";
    if (choice === "off") {
      return {};
    }
    const chosen = choice === "agent" ? agentRuns : ghostRuns;
    const other = choice === "agent" ? ghostRuns : agentRuns;
    const opponent =
      chosen.bestTicksOf(currState.levelId) === null ? other : chosen;
    const ghost = ghostRuns.ghostAt(
      currState,
      alpha,
      isPlayerDriving(),
      opponent,
    );
    return ghost === null
      ? {}
      : { ghost: { ...ghost, byAgent: opponent === agentRuns } };
  };

  /** The current state as a picture without motion. */
  const stillFrame = (): RenderFrame => ({
    prevState,
    currState,
    alpha: 0,
    events: [],
    simSpeedMultiplier: replay.speedMultiplier,
    ...ghostCue(0),
  });

  // --- Keeping the shell and the sound in step with the Run ---

  const syncAgentHud = (): void => {
    shell.updateAgentHud(agent.hudSnapshot(currState.phase));
  };

  const syncHud = (): void => {
    shell.updateHud(
      deriveHudSnapshot(currState, highScore.value, {
        paused,
        muted: audioSettings.muted,
        agentThinking: agent.holdsTheRun,
        agentModel: agent.telemetry.model,
        medals: isTrickShot()
          ? []
          : medalCase.view(currState, isPlayerDriving()),
        levelTime: isTrickShot()
          ? null
          : ghostRuns.timeOf(currState, isPlayerDriving()),
        agentTicks: agentRuns.bestTicksOf(currState.levelId),
        daily: dailyResult,
        trick: agent.inControl ? null : trickShots.view(currState),
      }),
    );
  };

  const syncLevelBoard = (): void => {
    boardDate = today();
    shell.updateLevelBoard(
      deriveLevelBoard(
        levels,
        {
          hasReached: (id) => reachedLevels.has(id),
          medalsOf: (id) => medalCase.heldIn(id),
          bestTicksOf: (id) => ghostRuns.bestTicksOf(id),
          hasSolved: (id) => trickShots.hasSolved(id),
        },
        titleScreenVisible ? null : currState.levelId,
        dailyRecords.standingOn(boardDate),
      ),
    );
  };

  const syncReplayUi = (): void => {
    shell.updateReplay(replay.uiState(currState.tick));
  };

  const syncRadar = (): void => {
    if (slot.kind !== "modern") {
      return;
    }
    const showRadar = uiSettings.showRadar ?? true;
    const yawSteps = effectiveYawSteps();
    const reducedMotion = isReducedMotion();
    const inputs = [currState, yawSteps, showRadar, reducedMotion];
    if (inputs.every((input, i) => input === lastRadarInputs[i])) {
      return;
    }
    lastRadarInputs = inputs;
    shell.updateRadar(
      deriveReefRadarSnapshot(currState, yawSteps * QUARTER_TURN_RAD, {
        includeMap: showRadar,
      }),
      showRadar,
      reducedMotion,
    );
  };

  /** A shot is heard from where Pip stood then, by a camera that looks north. */
  const syncAudio = (
    events: readonly SimEvent[],
    callouts: readonly Callout[] = [],
    {
      shot,
      hasLevelChanged = false,
    }: {
      readonly shot?: Readonly<RunState>;
      readonly hasLevelChanged?: boolean;
    } = {},
  ): void => {
    const { pip } = (shot ?? currState).arena;
    audioSink.sync(
      deriveAudioSyncState(currState, {
        paused,
        simSpeedMultiplier: replay.speedMultiplier,
        agentWaiting: agent.holdsTheRun,
        frozenEnemyIds,
        callouts,
        listener: {
          x: pip.x,
          y: pip.y,
          cameraYawRad:
            shot === undefined ? effectiveYawSteps() * QUARTER_TURN_RAD : 0,
          thirdPerson: isModernThirdPerson(),
        },
        ...diveCue(hasLevelChanged),
      }),
      events,
    );
  };

  const syncPresentation = (
    events: readonly SimEvent[] = [],
    callouts: readonly Callout[] = [],
    hasLevelChanged = false,
  ): void => {
    if (!replay.active && !isTrickShot()) {
      highScore.offer(currState.score);
    }
    syncHud();
    syncAgentHud();
    frozenEnemyIds = trackFrozenEnemies(frozenEnemyIds, currState, events);
    if (shotPlayer !== null) {
      shell.setShotVisible(true, paused);
    }
    syncAudio(events, callouts, { hasLevelChanged });
    syncRadar();
    syncReplayUi();
  };

  // --- Shot of the Level ---

  /** Shots need the Modern camera, and are motion that nobody asked for. */
  const canShowShot = (): boolean =>
    slot.kind === "modern" &&
    !isReducedMotion() &&
    replay.speedMultiplier === 1;

  /** For the picture only: when the next Level comes, once a shot can't come first. */
  const nextLevelCue = (): { nextLevelInSec?: number } => {
    const { phase, phaseTicksRemaining, levelIndex, levels } = currState;
    if (
      phase !== "level_clear" ||
      levelIndex + 1 >= levels.length ||
      // A Replay can end before the next Level.
      replay.endsBefore(currState.tick + phaseTicksRemaining)
    ) {
      return {};
    }
    if (shotPlayer !== null) {
      return { nextLevelInSec: shotPlayer.remainingSec };
    }
    if (isRunWaiting || (canShowShot() && shotRecorder.hasShot)) {
      return {};
    }
    return { nextLevelInSec: clock.msUntilTick(phaseTicksRemaining) / 1000 };
  };

  /** For the sound of the dive. It needs what a shot needs: Modern, with motion, at 1×. */
  const diveCue = (hasLevelChanged: boolean): { diveInSec?: number } => {
    // After a skipped shot the next Level can be there before anything announced it.
    const nextLevelInSec = hasLevelChanged ? 0 : nextLevelCue().nextLevelInSec;
    return nextLevelInSec !== undefined &&
      nextLevelInSec < DIVE_CLOSE_SEC &&
      canShowShot()
      ? { diveInSec: nextLevelInSec }
      : {};
  };

  const endShot = (): void => {
    if (shotPlayer !== null) {
      shotPlayer = null;
      clock.dropBacklog();
      shell.setShotVisible(false);
    }
  };

  /** Forget the Level so far, for example because another Run starts. */
  const resetShots = (): void => {
    endShot();
    shotRecorder.reset();
  };

  /** The last Tick of a cleared Level waits until its best hit has been shown again. */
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
    shell.setShotVisible(true);
    return true;
  };

  // --- Runs ---

  const setTitleScreenVisible = (visible: boolean): void => {
    titleScreenVisible = visible;
    shell.setTitleScreenVisible(visible);
  };

  /** Go on from the current state, without the keys and the time from before. */
  const freshenInput = (): void => {
    clock.reset();
    keyboard.clear();
    keyboard.start(currState);
  };

  /** Let the Run go on, never behind the Level Board: Retro's toolbar is beside it. */
  const unpause = (): void => {
    paused = false;
    shell.setLevelBoardOpen(false);
  };

  /** Put a new Run on screen. Its driver has to be started by the caller. */
  const showNewRun = (initialState: RunState): void => {
    setTitleScreenVisible(false);
    drivenByPlayer = true;
    dailyResult = null;
    prevState = initialState;
    currState = initialState;
    hitStopRemainingFrames = 0;
    setCameraYaw(0);
    unpause();
    freshenInput();
  };

  const restartRun = (nextSeed?: number): void => {
    if (disposed) {
      return;
    }
    resetShots();
    replay.beginLiveRun();
    runCount += 1;
    if (course?.kind === "daily") {
      // It may be past midnight by now.
      course = createDailyReef(today());
    }
    // Everyone meets the same Enemies in the reef of the day.
    activeSeed = nextSeed ?? course?.seed ?? (baseSeed + runCount) >>> 0;
    showNewRun(
      createInitialRunState(runLevels(), {
        mode: currentMode,
        seed: activeSeed,
        startLevelIndex,
      }),
    );
    agent.beginRun(currState);
    slot.render(stillFrame());
    syncPresentation();
  };

  /** Start a Run at a Level that the player has got to before. */
  const startLevel = (mode: GameMode, levelIndex: number): void => {
    if (levels[mode][levelIndex] !== undefined) {
      agent.release();
      currentMode = mode;
      course = null;
      startLevelIndex = levelIndex;
      restartRun();
    }
  };

  const startDailyReef = (): void => {
    agent.release();
    currentMode = "classic";
    course = createDailyReef(today());
    startLevelIndex = 0;
    restartRun();
  };

  /** Start at one of the Trick Shots, or at the first that is still to be solved. */
  const startTrickShots = (index = trickShots.nextIndex()): void => {
    if (TRICK_COURSE.levels[index] !== undefined) {
      agent.release();
      currentMode = "classic";
      course = TRICK_COURSE;
      startLevelIndex = index;
      restartRun();
    }
  };

  /** Start the Trick Shot on screen again. */
  const retryTrickShot = (): void => {
    startTrickShots(currState.levelIndex);
  };

  const setMode = (mode: GameMode, nextSeed?: number): void => {
    if (!disposed) {
      currentMode = mode;
      course = null;
      startLevelIndex = 0;
      restartRun(nextSeed);
    }
  };

  /** The menu starts the Run that already waits behind it, or a new one. */
  const startFromTitle = (mode: GameMode): void => {
    setTitleScreenVisible(false);
    const untouched = currState.tick === 0;
    if (
      untouched &&
      currentMode === mode &&
      course === null &&
      currState.levelIndex === 0 &&
      !replay.active
    ) {
      freshenInput();
    } else {
      setMode(mode, untouched ? activeSeed : undefined);
    }
  };

  const togglePause = (): void => {
    if (disposed || isRunOver(currState)) {
      return;
    }
    paused = !paused;
    clock.reset();
    if (!paused) {
      unpause();
      // Keys held across the pause stay held (keyup is still tracked while paused);
      // only a push tapped during the pause is dropped.
      keyboard.start(currState);
    }
    syncPresentation();
  };

  const startAgentRun = (): void => {
    if (disposed) {
      return;
    }
    agent.engage();
    if (replay.active || isRunOver(currState)) {
      restartRun();
    } else {
      setTitleScreenVisible(false);
      unpause();
      clock.reset();
      keyboard.clear();
      agent.beginRun(currState);
      syncPresentation();
    }
    void agent.refreshHealth();
  };

  const takeOverHuman = (): void => {
    if (disposed) {
      return;
    }
    if (isTrickShot() && agent.inControl) {
      // The Agent's pushes are gone, so the player gets a fresh Arena.
      retryTrickShot();
      return;
    }
    agent.release();
    unpause();
    freshenInput();
    syncPresentation();
  };

  // --- Replays ---

  const exportReplay = (): ExportedReplayResult => {
    const exported = replay.export({
      levels: runLevels(),
      startLevelIndex,
      mode: currentMode,
      seed: activeSeed,
    });
    syncReplayUi();
    env.downloadReplay(exported.filename, exported.json);
    return exported;
  };

  const loadReplayJson = (json: string): ReplayLoadResult => {
    if (disposed) {
      return { ok: false, error: "Game host is disposed." };
    }
    let loadedCourse: typeof course = null;
    const loaded = replay.load(json, ({ levelId, mode }) => {
      const date = reefDateOf(levelId);
      loadedCourse =
        date !== null
          ? createDailyReef(date)
          : trickPushesOf(levelId) !== null
            ? TRICK_COURSE
            : null;
      return loadedCourse?.levels ?? levels[mode];
    });
    if (!loaded.ok) {
      syncReplayUi();
      return loaded;
    }
    resetShots();
    agent.release();
    if (currentMode !== loaded.replay.mode || course !== loadedCourse) {
      startLevelIndex = 0;
    }
    currentMode = loaded.replay.mode;
    course = loadedCourse;
    if (isTrickShot()) {
      startLevelIndex = loaded.initialState.levelIndex;
    }
    showNewRun(loaded.initialState);
    slot.render(stillFrame());
    syncPresentation();
    return { ok: true, replay: loaded.replay };
  };

  const setReplaySpeed = (speed: ReplaySpeed): void => {
    if (disposed) {
      return;
    }
    replay.setSpeed(speed);
    if (replay.speedMultiplier > 1) {
      hitStopRemainingFrames = 0;
    }
    syncPresentation();
  };

  const stopReplay = (): void => {
    if (replay.active) {
      restartRun();
    }
  };

  // --- Settings ---

  const applyAudioSettings = (patch: Partial<AudioSettings>): void => {
    audioSettings = resolveAudioSettings({ ...audioSettings, ...patch });
    audioSink.setSettings(audioSettings);
  };

  const toggleMute = (): void => {
    if (!disposed) {
      applyAudioSettings({ muted: !audioSettings.muted });
      syncPresentation();
    }
  };

  const changeSettings = (patch: Partial<ShellUiSettings>): void => {
    uiSettings = { ...uiSettings, ...patch };
    const leavesOrbit =
      patch.cameraMode !== undefined && patch.cameraMode !== "third_person";
    setCameraYaw(leavesOrbit ? 0 : cameraYawSteps);
    slot.setOptions(rendererOptions());
    applyAudioSettings({
      masterVolume: uiSettings.masterVolume,
      musicVolume: uiSettings.musicVolume,
      sfxVolume: uiSettings.sfxVolume,
    });
    shell.updateSettings(uiSettings);
    syncRadar();
    if (
      patch.ghost !== undefined &&
      paused &&
      shotPlayer === null &&
      !titleScreenVisible
    ) {
      // No other picture comes until the Run goes on.
      slot.render(stillFrame());
    }
  };

  const orbitCamera = (steps: number): void => {
    setCameraYaw((cameraYawSteps + steps + 4) % 4);
    slot.setOptions(rendererOptions());
    syncRadar();
  };

  // --- Commands from the shell and the keyboard ---

  const runCommand = (command: HostCommand): void => {
    switch (command) {
      case "skipShot":
        endShot();
        break;
      case "togglePause":
        togglePause();
        break;
      case "retry":
        retryTrickShot();
        break;
      case "toggleMute":
        toggleMute();
        break;
      case "cycleCamera":
        changeSettings({ cameraMode: nextCameraMode(cameraMode()) });
        break;
      case "orbitLeft":
        orbitCamera(1);
        break;
      case "orbitRight":
        orbitCamera(-1);
        break;
    }
  };

  /** Browsers allow sound only after a gesture, so every click on a control may unlock it. */
  const onGesture =
    <Args extends readonly unknown[]>(action: (...args: Args) => void) =>
    (...args: Args): void => {
      void audioSink.unlock();
      action(...args);
    };

  const shellCallbacks: GameShellCallbacks = {
    onTogglePause: onGesture(togglePause),
    onToggleMute: onGesture(toggleMute),
    onRestartRun: onGesture(() => {
      if (isTrickShot() && isPlayerDriving()) {
        retryTrickShot();
      } else {
        restartRun();
      }
    }),
    onCycleCamera: onGesture(() => {
      runCommand("cycleCamera");
    }),
    onSkipShot: endShot,
    onBannerAction: onGesture(() => {
      if (isRunOver(currState) && isTrickShot() && isPlayerDriving()) {
        startTrickShots();
      } else if (isRunOver(currState)) {
        restartRun();
      } else if (paused) {
        togglePause();
      }
    }),
    onSelectMode: onGesture((mode) => {
      setMode(mode);
    }),
    onSelectRenderer: onGesture((kind) => {
      void setRenderer(kind);
    }),
    onChangeSettings: onGesture(changeSettings),
    onToggleAgentDrawer: onGesture((open) => {
      if (open) {
        void agent.refreshHealth();
      }
    }),
    onAgentStart: onGesture(startAgentRun),
    onAgentPauseToggle: onGesture(() => {
      if (!agent.inControl) {
        return;
      }
      const { status } = agent.adapter.getTelemetry();
      if (status === "paused" || status === "halted") {
        unpause();
        agent.adapter.resume();
      } else {
        agent.adapter.pause();
      }
      syncPresentation();
    }),
    onAgentStep: onGesture(() => {
      if (agent.inControl) {
        unpause();
        agent.adapter.stepDecision();
        syncPresentation();
      }
    }),
    onAgentStop: onGesture(() => {
      if (agent.inControl) {
        agent.adapter.stop();
        syncPresentation();
      }
    }),
    onAgentTakeOver: onGesture(takeOverHuman),
    onAgentChangeModel: (model) => {
      agent.adapter.setModel(model);
    },
    onAgentChangeReasoning: (effort) => {
      agent.adapter.setReasoningEffort(effort);
    },
    onAgentChangePacing: (pacing) => {
      agent.adapter.setPacing(pacing);
    },
    onAgentChangeStrategyPrompt: (prompt) => {
      agent.setStrategyPrompt(prompt);
    },
    onAgentChangeMaxRunUsd: (maxRunUsd) => {
      agent.adapter.setMaxRunUsd(maxRunUsd);
    },
    onExportReplay: onGesture(() => {
      exportReplay();
    }),
    onLoadReplayJson: onGesture((json) => {
      loadReplayJson(json);
    }),
    onLoadReplayError: (message) => {
      replay.fail(message);
      syncReplayUi();
    },
    onChangeReplaySpeed: onGesture(setReplaySpeed),
    onStopReplay: onGesture(stopReplay),
    onOpenLevelBoard: onGesture(() => {
      syncLevelBoard();
      shell.setLevelBoardOpen(true);
    }),
    onStartDaily: onGesture(startDailyReef),
    onStartTrickShots: onGesture(startTrickShots),
    onStartLevel: onGesture(startLevel),
    onTitleStartClassic: onGesture(() => {
      startFromTitle("classic");
    }),
    onTitleStartShowcase: onGesture(() => {
      startFromTitle("showcase");
    }),
    onTitleOpenReplay: onGesture(() => {
      setTitleScreenVisible(false);
      shell.setReplayOpen(true);
      freshenInput();
    }),
    onTitleOpenAgent: onGesture(() => {
      setTitleScreenVisible(false);
      shell.setAgentDrawerOpen(true);
      void agent.refreshHealth();
      freshenInput();
    }),
    onTitleOpenSettings: onGesture(() => {
      shell.setSettingsOpen(!shell.isSettingsOpen());
    }),
  };

  const onHostKeyDown = (event: KeyInputEvent): void => {
    void audioSink.unlock();
    if (shell.isLevelBoardOpen()) {
      // The board has the keyboard to itself. It handles Escape while it has the focus.
      if (event.code === "Escape") {
        event.preventDefault?.();
        shell.setLevelBoardOpen(false);
      }
      return;
    }
    const command = hostCommandForKey(event, {
      titleScreenVisible,
      shotSkippable: shotPlayer !== null && !paused,
      cameraOrbits: isModernThirdPerson(),
      canRetry: isTrickShot() && isPlayerDriving() && !paused,
    });
    if (command !== null) {
      event.preventDefault?.();
      runCommand(command);
    }
  };

  const onHostPointerDown = (): void => {
    void audioSink.unlock();
  };

  let detachListeners = (): void => undefined;
  const attachListeners = (): void => {
    const { windowTarget } = env;
    if (windowTarget === null) {
      return;
    }
    const detachKeyboard = keyboard.attach(windowTarget);
    windowTarget.addEventListener("keydown", onHostKeyDown);
    windowTarget.addEventListener("pointerdown", onHostPointerDown);
    detachListeners = () => {
      detachKeyboard();
      windowTarget.removeEventListener("keydown", onHostKeyDown);
      windowTarget.removeEventListener("pointerdown", onHostPointerDown);
    };
  };

  // --- Shell and renderer ---

  let shellKind: RendererKind = initialRendererKind;
  let shell: GameShellHandle = mountGameShell(
    shellKind,
    config.container,
    shellCallbacks,
  );

  const showShell = (kind: RendererKind): void => {
    setCameraYaw(0);
    if (disposed || kind === shellKind) {
      return;
    }
    const carryOver = captureShellCarryOver(shell, config.container);
    if (carryOver.promptDraft !== null) {
      agent.setStrategyPrompt(carryOver.promptDraft);
    }
    shell.dispose();
    shellKind = kind;
    shell = mountGameShell(kind, config.container, shellCallbacks);
    lastRadarInputs = [];
    shell.setTitleScreenVisible(titleScreenVisible);
    syncLevelBoard();
    carryOver.reopenDrawers(shell);
    shell.updateSettings(uiSettings);
    syncPresentation();
    carryOver.restoreFocus();
  };

  const slot: RendererSlot = new RendererSlot(
    initialRendererKind,
    config.renderer ?? null,
    {
      createRenderer:
        config.createRendererImpl ?? ((kind) => createRenderer(kind)),
      showShell,
      arenaMount: () => shell.arenaMount,
      onKindSettled: (kind) => {
        uiSettings = { ...uiSettings, renderer: kind };
        if (audioSettings.profile !== kind) {
          applyAudioSettings({ profile: kind });
        }
        shell.arenaMount.setAttribute("data-renderer", kind);
        shell.updateSettings(uiSettings);
      },
      firstFrame: () => ({
        options: rendererOptions(),
        frame: {
          ...stillFrame(),
          ...(titleScreenVisible && slot.kind === "modern"
            ? { openingShot: true }
            : {}),
        },
      }),
    },
  );

  shell.setTitleScreenVisible(titleScreenVisible);
  syncLevelBoard();
  shell.updateSettings(uiSettings);

  const setRenderer = async (kind: RendererKind): Promise<void> => {
    if (!disposed) {
      await slot.select(kind);
    }
  };

  // --- The Frame loop ---

  const stepTitleFrame = (): void => {
    clock.reset();
    if (boardDate !== today()) {
      // Midnight: the menu has a new reef to offer.
      syncLevelBoard();
    }
    shell.stepTitleAnimation();
    if (slot.kind === "modern") {
      // The reef lives on behind the menu. The simulation stays where it is.
      slot.render({
        prevState: currState,
        currState,
        alpha: 1,
        events: [],
        openingShot: true,
      });
    }
  };

  /** Show the next picture of a running shot. False if there is none, or it just ended. */
  const stepShotFrame = (deltaMs: number): boolean => {
    if (shotPlayer === null) {
      return false;
    }
    if (!canShowShot() || shotPlayer.done) {
      endShot();
      return false;
    }
    const frame = shotPlayer.advance(deltaMs);
    slot.render({ ...frame, ...nextLevelCue() });
    syncAudio(audibleShotEvents(frame.events), [], { shot: frame.currState });
    return true;
  };

  /** Run every Tick that is due, up to a pause for thought, a shot or a hit-stop. */
  const stepDueTicks = (): {
    readonly events: readonly SimEvent[];
    readonly callouts: readonly Callout[];
  } => {
    const speedMultiplier = replay.speedMultiplier;
    const controller = activeController();
    const events: SimEvent[] = [];
    const callouts: Callout[] = [];
    for (
      let budget = MAX_TICKS_PER_FRAME * speedMultiplier;
      budget > 0 && clock.tickDue;
      budget -= 1
    ) {
      if (startShotIfDue()) {
        clock.dropBacklog();
        break;
      }
      const polled = controller.pollIntent(currState, currState.tick);
      isRunWaiting = polled.kind === "waiting";
      if (polled.kind === "waiting") {
        prevState = currState;
        clock.dropBacklog();
        break;
      }

      const stepped = stepSimulation(currState, polled.intent);
      shotRecorder.record(currState, polled.intent, stepped);
      if (isTrickShot()) {
        trickShots.observe(currState, stepped, isPlayerDriving());
      } else {
        medalCase.observe(currState, stepped, isPlayerDriving());
        ghostRuns.observe(currState, stepped, isPlayerDriving());
        agentRuns.observe(
          currState,
          stepped,
          !replay.active && agent.inControl,
        );
      }
      drivenByPlayer &&= isPlayerDriving();
      if (drivenByPlayer && course === null) {
        // This runs on every Tick, so only a new Level is written.
        if (!reachedLevels.has(stepped.state.levelId)) {
          reachedLevels.add(stepped.state.levelId);
        }
      } else if (
        drivenByPlayer &&
        course?.kind === "daily" &&
        !isRunOver(currState) &&
        isRunOver(stepped.state)
      ) {
        dailyResult = dailyRecords.finish(
          course.date,
          stepped.state.score,
          stepped.state.phase === "run_won",
          today(),
        );
      }
      callouts.push(
        ...calloutWatcher.observe(currState, stepped.state, stepped.events),
      );
      prevState = currState;
      currState = stepped.state;
      events.push(...stepped.events);
      clock.consumeTick();
      if (!replay.active && agent.inControl) {
        agent.adapter.recordSimEvents(stepped.events);
      }
      replay.observeTick(polled.intent, currState);

      hitStopRemainingFrames = planHitStopFrames(stepped.events, {
        renderer: slot.kind,
        reducedMotion: isReducedMotion(),
        speedMultiplier,
      });
      if (hitStopRemainingFrames > 0) {
        clock.dropBacklog();
        break;
      }
    }
    return { events, callouts };
  };

  const stepFrame = (timestampMs: number): void => {
    if (disposed) {
      return;
    }
    const deltaMs = clock.beginFrame(timestampMs);
    if (titleScreenVisible) {
      stepTitleFrame();
      return;
    }
    if (paused || stepShotFrame(deltaMs)) {
      return;
    }

    const simSpeedMultiplier = replay.speedMultiplier;
    const hitStop = advanceHitStop(hitStopRemainingFrames, [], {
      renderer: slot.kind,
      reducedMotion: isReducedMotion(),
      speedMultiplier: simSpeedMultiplier,
    });
    hitStopRemainingFrames = hitStop.nextRemainingFrames;
    if (hitStop.freezeSim) {
      clock.dropBacklog();
      slot.render({
        prevState: currState,
        currState,
        alpha: 1,
        events: [],
        simSpeedMultiplier,
        ...ghostCue(1),
        ...nextLevelCue(),
      });
      syncPresentation();
      return;
    }

    clock.accrue(deltaMs * simSpeedMultiplier);
    const { levelIndex } = currState;
    const { events, callouts } = stepDueTicks();
    const alpha = hitStopRemainingFrames > 0 ? 1 : clock.alpha;
    slot.render({
      prevState,
      currState,
      alpha,
      events,
      callouts,
      simSpeedMultiplier,
      ...ghostCue(alpha),
      ...nextLevelCue(),
    });
    syncPresentation(events, callouts, currState.levelIndex > levelIndex);
    if (
      isTrickShot() &&
      isPlayerDriving() &&
      trickShots.isRetryDue(currState)
    ) {
      retryTrickShot();
    }
  };

  const scheduleNextFrame = (): void => {
    if (disposed) {
      return;
    }
    rafId = env.requestFrame((timestampMs) => {
      rafId = null;
      stepFrame(timestampMs);
      scheduleNextFrame();
    });
  };

  const isDisposed = (): boolean => disposed;

  return {
    async start() {
      if (disposed || started) {
        return;
      }
      started = true;
      await slot.start();
      if (isDisposed()) {
        return;
      }
      keyboard.start(currState);
      audioSink.setSettings(audioSettings);
      syncPresentation();
      attachListeners();
      scheduleNextFrame();
    },
    stepFrame,
    togglePause,
    toggleMute,
    restartRun,
    setMode,
    getMode: () => currentMode,
    exportReplay,
    loadReplayJson,
    setReplaySpeed,
    getReplaySpeed: () => replay.speed,
    isReplayActive: () => replay.active,
    stopReplay,
    setRenderer,
    getRendererKind: () => slot.kind,
    getRendererOptions: rendererOptions,
    getState: () => currState,
    isPaused: () => paused,
    isMuted: () => audioSettings.muted,
    getControlMode: () => agent.controlMode,
    getAgentTelemetry: () => agent.telemetry,
    startAgentRun,
    takeOverHuman,
    refreshAgentHealth: () => agent.refreshHealth(),
    isTitleScreenVisible: () => titleScreenVisible,
    showTitleScreen() {
      if (!disposed) {
        resetShots();
        clock.reset();
        setTitleScreenVisible(true);
        syncLevelBoard();
      }
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      if (rafId !== null) {
        env.cancelFrame(rafId);
      }
      detachListeners();
      replay.stop();
      agent.dispose();
      keyboard.dispose();
      slot.dispose();
      audioSink.dispose();
      shell.dispose();
    },
  };
}
