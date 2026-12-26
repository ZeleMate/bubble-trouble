import {
  WebAudioSink,
  deriveAudioSyncState,
  trackFrozenEnemies,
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
  advanceHitStop,
  createRenderer,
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
  stepSimulation,
  type GameMode,
  type InputController,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../sim/index.js";
import type { AgentHealthStatus, ControlMode } from "./agentHud.js";
import { reefDateAt } from "./dailyReef.js";
import { AgentSession } from "./host/agentSession.js";
import {
  resolveHostEnvironment,
  type HostEnvironment,
} from "./host/browserEnvironment.js";
import { hostCommandForKey, type HostCommand } from "./host/hotkeys.js";
import { LevelEnding } from "./host/levelEnding.js";
import { PlayerRecords, type Driver } from "./host/playerRecords.js";
import { PlayerSettings } from "./host/playerSettings.js";
import { RendererSlot } from "./host/rendererSlot.js";
import {
  ReplaySession,
  type ExportedReplayResult,
  type ReplayLoadResult,
} from "./host/replaySession.js";
import { RunSelection } from "./host/runSelection.js";
import { captureShellCarryOver } from "./host/shellCarryOver.js";
import { TickClock } from "./host/tickClock.js";
import { deriveHudSnapshot } from "./hudState.js";
import { audibleShotEvents } from "./levelShot.js";
import { deriveReefRadarSnapshot } from "./reefRadar.js";
import {
  mountGameShell,
  type GameShellCallbacks,
  type GameShellHandle,
  type ReplaySpeed,
  type ShellUiSettings,
} from "./shell.js";

const MAX_TICKS_PER_FRAME = 5;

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
  const audioSink = config.audioSink ?? new WebAudioSink();
  const keyboard = config.inputController ?? new KeyboardController();
  const today = (): string => reefDateAt(env.now());
  const clock = new TickClock();
  const replay = new ReplaySession();
  const calloutWatcher = new CalloutWatcher();
  const records = new PlayerRecords(env.storage, today);
  const selection = new RunSelection({
    levels,
    mode: config.initialMode ?? config.levels?.[0]?.mode ?? "classic",
    baseSeed: config.seed ?? 1,
    today,
  });
  const initialRendererKind = config.initialRenderer ?? "retro";
  const settings = new PlayerSettings({
    initialRenderer: initialRendererKind,
    rendererKind: () => slot.kind,
    prefersReducedMotion: env.matchReducedMotion,
  });
  const ending = new LevelEnding({
    clock,
    replay,
    hasCameraMotion: () => slot.kind === "modern" && !settings.reducedMotion,
    isRunWaiting: () => isRunWaiting,
    onShotVisible: (visible) => {
      shell.setShotVisible(visible);
    },
  });

  let started = false;
  let disposed = false;
  let rafId: number | null = null;

  // The Run
  let prevState = selection.begin();
  let currState = prevState;
  let paused = false;
  let titleScreenVisible = config.initialScreen === "title";
  /** The controller had no Intent for the last Tick, for example at the end of a Replay. */
  let isRunWaiting = false;
  let hitStopRemainingFrames = 0;

  // The presentation
  let frozenEnemyIds: ReadonlySet<number> = new Set<number>();
  let lastRadarInputs: readonly unknown[] = [];
  /** The day that the menu and the Level Board were filled in for. */
  let boardDate = "";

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

  const driver = (): Driver => {
    if (replay.active) {
      return "replay";
    }
    return agent.inControl ? "agent" : "player";
  };

  /** A Trick Shot that the player may start again at any time. */
  const isOwnTrickShot = (): boolean =>
    selection.isTrickShot && driver() === "player";

  /** The ghost to race, for a picture between the last two Ticks. */
  const ghostCue = (alpha: number): { ghost?: GhostPip } => {
    const ghost = records.ghostAt(
      currState,
      alpha,
      driver(),
      settings.ui.ghost ?? "best",
    );
    return ghost === null ? {} : { ghost };
  };

  /** A picture of the Run with all its cues, `alpha` of the way between its last two Ticks. */
  const runFrame = (
    alpha: number,
    moment: Partial<
      Pick<RenderFrame, "prevState" | "events" | "callouts">
    > = {},
    { announcesNextLevel = true } = {},
  ): RenderFrame => ({
    prevState,
    currState,
    alpha,
    events: [],
    ...moment,
    simSpeedMultiplier: replay.speedMultiplier,
    ...ghostCue(alpha),
    ...(announcesNextLevel ? ending.nextLevelCue(currState) : {}),
  });

  /**
   * The current state as a picture without motion. It doesn't announce the next Level: in a
   * cleared Level, Modern would draw the wall of bubbles of the dive into it.
   */
  const stillFrame = (): RenderFrame =>
    runFrame(0, {}, { announcesNextLevel: false });

  // --- Keeping the shell and the sound in step with the Run ---

  const syncAgentHud = (): void => {
    shell.updateAgentHud(agent.hudSnapshot(currState.phase));
  };

  const syncHud = (): void => {
    shell.updateHud(
      deriveHudSnapshot(currState, records.highScore, {
        paused,
        muted: settings.audio.muted,
        agentThinking: agent.holdsTheRun,
        agentModel: agent.telemetry.model,
        ...records.levelView(currState, driver()),
      }),
    );
  };

  const syncLevelBoard = (): void => {
    boardDate = today();
    shell.updateLevelBoard(
      records.board(levels, titleScreenVisible ? null : currState.levelId),
    );
  };

  const syncReplayUi = (): void => {
    shell.updateReplay(replay.uiState(currState.tick));
  };

  const syncRadar = (): void => {
    if (slot.kind !== "modern") {
      return;
    }
    const showRadar = settings.ui.showRadar ?? true;
    const { yawRad, reducedMotion } = settings;
    const inputs = [currState, yawRad, showRadar, reducedMotion];
    if (inputs.every((input, i) => input === lastRadarInputs[i])) {
      return;
    }
    lastRadarInputs = inputs;
    shell.updateRadar(
      deriveReefRadarSnapshot(currState, yawRad, {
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
        // The Run behind the title screen is first heard when it starts.
        paused: paused || titleScreenVisible,
        simSpeedMultiplier: replay.speedMultiplier,
        agentWaiting: agent.holdsTheRun,
        frozenEnemyIds,
        callouts,
        listener: {
          x: pip.x,
          y: pip.y,
          cameraYawRad: shot === undefined ? settings.yawRad : 0,
          thirdPerson: settings.isThirdPerson,
        },
        ...ending.diveCue(currState, hasLevelChanged),
      }),
      events,
    );
  };

  const syncPresentation = (
    events: readonly SimEvent[] = [],
    callouts: readonly Callout[] = [],
    hasLevelChanged = false,
  ): void => {
    syncHud();
    syncAgentHud();
    frozenEnemyIds = trackFrozenEnemies(frozenEnemyIds, currState, events);
    if (ending.inShot) {
      shell.setShotVisible(true, paused);
    }
    syncAudio(events, callouts, { hasLevelChanged });
    syncRadar();
    syncReplayUi();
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

  /** Let the Run go on, never behind the menu or the Level Board. */
  const unpause = (): void => {
    paused = false;
    shell.setMenuOpen(false);
    shell.setLevelBoardOpen(false);
  };

  const lookNorth = (): void => {
    settings.lookNorth();
    keyboard.setCameraYawSteps(settings.yawSteps);
  };

  /** Put a new Run on screen. Its driver has to be started by the caller. */
  const showNewRun = (initialState: RunState, behindTitle = false): void => {
    setTitleScreenVisible(behindTitle);
    records.beginRun();
    prevState = initialState;
    currState = initialState;
    hitStopRemainingFrames = 0;
    lookNorth();
    unpause();
    freshenInput();
  };

  const restartRun = (nextSeed?: number, behindTitle = false): void => {
    if (disposed) {
      return;
    }
    ending.reset();
    replay.beginLiveRun();
    showNewRun(selection.begin(nextSeed), behindTitle);
    agent.beginRun(currState);
    slot.render(stillFrame());
    syncPresentation();
  };

  /** The player starts what was just selected. */
  const startSelected = (): void => {
    agent.release();
    restartRun();
  };

  /** Start a Run at a Level that the player has got to before. */
  const startLevel = (mode: GameMode, levelIndex: number): void => {
    if (selection.selectMode(mode, levelIndex)) {
      startSelected();
    }
  };

  const startDailyReef = (): void => {
    selection.selectDaily();
    startSelected();
  };

  /** Start at one of the Trick Shots, or at the first that is still to be solved. */
  const startTrickShots = (index = records.nextTrickIndex()): void => {
    if (selection.selectTricks(index)) {
      startSelected();
    }
  };

  /** Start the Trick Shot on screen again. */
  const retryTrickShot = (): void => {
    startTrickShots(currState.levelIndex);
  };

  const setMode = (mode: GameMode, nextSeed?: number): void => {
    if (disposed) {
      return;
    }
    if (!selection.selectMode(mode)) {
      throw new RangeError(`There are no ${mode} Levels.`);
    }
    restartRun(nextSeed);
  };

  /** Leave the Run, whoever drives it, for the menu. A new Run waits behind it. */
  const showTitleScreen = (): void => {
    if (disposed) {
      return;
    }
    agent.release();
    selection.selectMode(selection.mode);
    restartRun(undefined, true);
    shell.setSettingsOpen(false);
    shell.setReplayOpen(false);
    shell.setAgentDrawerOpen(false);
    syncLevelBoard();
    shell.focusTitleMenu();
  };

  /** Go from the menu to the Run that waits behind it. */
  const enterWaitingRun = (): void => {
    setTitleScreenVisible(false);
    freshenInput();
    // Still inside the click, or the browser may not let the sound start.
    syncPresentation();
  };

  /** The menu starts the Run that already waits behind it, or a new one. */
  const startFromTitle = (mode: GameMode): void => {
    const untouched = currState.tick === 0;
    if (
      untouched &&
      selection.isMode(mode) &&
      currState.levelIndex === 0 &&
      !replay.active
    ) {
      enterWaitingRun();
    } else {
      setMode(mode, untouched ? selection.seed : undefined);
    }
  };

  const togglePause = (): void => {
    if (disposed || titleScreenVisible || isRunOver(currState)) {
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

  /** The Run stands still while the menu is open, and goes on when it is closed. */
  const toggleMenu = (): void => {
    const opens = !shell.isMenuOpen();
    shell.setMenuOpen(opens);
    if (opens !== paused) {
      togglePause();
    }
    if (!opens && titleScreenVisible) {
      shell.focusTitleMenu();
    }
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
    if (selection.isTrickShot && agent.inControl) {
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
    const exported = replay.export(selection.liveRun);
    syncReplayUi();
    env.downloadReplay(exported.filename, exported.json);
    return exported;
  };

  const loadReplayJson = (json: string): ReplayLoadResult => {
    if (disposed) {
      return { ok: false, error: "Game host is disposed." };
    }
    const loaded = replay.load(json, (artifact) =>
      selection.levelsOf(artifact),
    );
    if (!loaded.ok) {
      syncReplayUi();
      return loaded;
    }
    ending.reset();
    agent.release();
    selection.selectReplay(loaded.replay, loaded.initialState);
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

  const toggleMute = (): void => {
    if (!disposed) {
      settings.toggleMute();
      audioSink.setSettings(settings.audio);
      syncPresentation();
    }
  };

  /** The camera has turned: steer by it, and show it. */
  const applyCamera = (): void => {
    keyboard.setCameraYawSteps(settings.yawSteps);
    slot.setOptions(settings.rendererOptions);
  };

  const changeSettings = (patch: Partial<ShellUiSettings>): void => {
    settings.change(patch);
    applyCamera();
    audioSink.setSettings(settings.audio);
    shell.updateSettings(settings.ui);
    syncRadar();
    if (
      patch.ghost !== undefined &&
      paused &&
      !ending.inShot &&
      !titleScreenVisible
    ) {
      // No other picture comes until the Run goes on.
      slot.render(stillFrame());
    }
  };

  const orbitCamera = (steps: number): void => {
    settings.orbit(steps);
    applyCamera();
    syncRadar();
  };

  // --- Commands from the shell and the keyboard ---

  const runCommand = (command: HostCommand): void => {
    switch (command) {
      case "skipShot":
        ending.endShot();
        break;
      case "togglePause":
        togglePause();
        break;
      case "toggleMenu":
        toggleMenu();
        break;
      case "retry":
        retryTrickShot();
        break;
      case "toggleMute":
        toggleMute();
        break;
      case "cycleCamera":
        changeSettings({ cameraMode: settings.nextCamera });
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
    onToggleMenu: onGesture(toggleMenu),
    onToggleMute: onGesture(toggleMute),
    onRestartRun: onGesture(() => {
      if (isOwnTrickShot()) {
        retryTrickShot();
      } else {
        restartRun();
      }
    }),
    onSkipShot: () => {
      ending.endShot();
    },
    onBannerAction: onGesture(() => {
      if (isRunOver(currState) && isOwnTrickShot()) {
        startTrickShots();
      } else if (isRunOver(currState)) {
        restartRun();
      } else if (paused) {
        togglePause();
      }
    }),
    onSelectRenderer: onGesture((kind) => {
      void setRenderer(kind);
    }),
    onChangeSettings: onGesture(changeSettings),
    onOpenAgentDrawer: onGesture(() => {
      void agent.refreshHealth();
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
    onOpenMainMenu: onGesture(showTitleScreen),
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
      enterWaitingRun();
      shell.setReplayOpen(true);
    }),
    onTitleOpenAgent: onGesture(() => {
      enterWaitingRun();
      shell.setAgentDrawerOpen(true);
      void agent.refreshHealth();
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
      shotSkippable: ending.inShot && !paused,
      cameraOrbits: settings.isThirdPerson,
      canRetry: isOwnTrickShot() && !paused,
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
    lookNorth();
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
    carryOver.reopen(shell);
    shell.updateSettings(settings.ui);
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
        if (settings.useRenderer(kind)) {
          audioSink.setSettings(settings.audio);
        }
        shell.arenaMount.setAttribute("data-renderer", kind);
        shell.updateSettings(settings.ui);
      },
      firstFrame: () => ({
        options: settings.rendererOptions,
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
  shell.updateSettings(settings.ui);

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
    const frame = ending.advanceShot(deltaMs);
    if (frame === null) {
      return false;
    }
    slot.render({ ...frame, ...ending.nextLevelCue(currState) });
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
      if (ending.startShotIfDue(currState)) {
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
      ending.record(currState, polled.intent, stepped);
      records.observe(currState, stepped, driver());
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
        reducedMotion: settings.reducedMotion,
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
      reducedMotion: settings.reducedMotion,
      speedMultiplier: simSpeedMultiplier,
    });
    hitStopRemainingFrames = hitStop.nextRemainingFrames;
    if (hitStop.freezeSim) {
      clock.dropBacklog();
      slot.render(runFrame(1, { prevState: currState }));
      syncPresentation();
      return;
    }

    clock.accrue(deltaMs * simSpeedMultiplier);
    const { levelIndex } = currState;
    const { events, callouts } = stepDueTicks();
    const alpha = hitStopRemainingFrames > 0 ? 1 : clock.alpha;
    slot.render(runFrame(alpha, { events, callouts }));
    syncPresentation(events, callouts, currState.levelIndex > levelIndex);
    if (isOwnTrickShot() && records.isTrickRetryDue(currState)) {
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
      audioSink.setSettings(settings.audio);
      syncPresentation();
      attachListeners();
      scheduleNextFrame();
    },
    stepFrame,
    togglePause,
    toggleMute,
    restartRun,
    setMode,
    getMode: () => selection.mode,
    exportReplay,
    loadReplayJson,
    setReplaySpeed,
    getReplaySpeed: () => replay.speed,
    isReplayActive: () => replay.active,
    stopReplay,
    setRenderer,
    getRendererKind: () => slot.kind,
    getRendererOptions: () => settings.rendererOptions,
    getState: () => currState,
    isPaused: () => paused,
    isMuted: () => settings.audio.muted,
    getControlMode: () => agent.controlMode,
    getAgentTelemetry: () => agent.telemetry,
    startAgentRun,
    takeOverHuman,
    refreshAgentHealth: () => agent.refreshHealth(),
    isTitleScreenVisible: () => titleScreenVisible,
    showTitleScreen,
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
