import {
  AGENT_REASONING_EFFORTS,
  MAX_REPLAY_JSON_BYTES,
  MAX_STRATEGY_PROMPT_LENGTH,
  PINNED_AGENT_MODELS,
  isReplayJsonWithinByteLimit,
  type AgentPacingMode,
  type PinnedAgentModel,
  isReasoningEffortSupported,
  type ReasoningEffort,
} from "../controllers/index.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type CameraMode,
  type RendererKind,
} from "../render/index.js";
import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "../render/retro/layoutPlanner.js";
import { getSimBootstrapInfo, type GameMode } from "../sim/index.js";
import {
  AGENT_STRATEGY_PRESETS,
  createDefaultAgentHudSnapshot,
  type AgentHudSnapshot,
  type HudSnapshot,
} from "./hudState.js";
import {
  drawAstrolabeRadar,
  type EdgeFlareSide,
  type ReefRadarSnapshot,
} from "./reefRadar.js";
import { mountTitleScreen, type TitleScreenHandle } from "./titleScreen.js";

export type ReducedMotionPreference = "auto" | "on" | "off";
export type ReplaySpeed = 1 | 2 | 4;

export interface ReplayUiState {
  readonly active: boolean;
  readonly speed: ReplaySpeed;
  readonly statusText: string;
}

export interface ShellUiSettings {
  readonly scaling: "integer" | "fit";
  readonly scanlines: boolean;
  readonly reducedMotion: ReducedMotionPreference;
  readonly masterVolume: number;
  readonly musicVolume: number;
  readonly sfxVolume: number;
  readonly renderer?: RendererKind;
  readonly cameraMode?: CameraMode;
  readonly quality?: "high" | "balanced";
  readonly showRadar?: boolean;
}

export interface ClassicMacShellCallbacks {
  readonly onTogglePause?: () => void;
  readonly onToggleMute?: () => void;
  readonly onRestartRun?: () => void;
  readonly onBannerAction?: () => void;
  readonly onSkipShot?: () => void;
  readonly onCycleCamera?: () => void;
  readonly onSelectMode?: (mode: GameMode) => void;
  readonly onSelectRenderer?: (kind: RendererKind) => void;
  readonly onChangeSettings?: (patch: Partial<ShellUiSettings>) => void;
  readonly onToggleAgentDrawer?: (open: boolean) => void;
  readonly onAgentStart?: () => void;
  readonly onAgentPauseToggle?: () => void;
  readonly onAgentStep?: () => void;
  readonly onAgentStop?: () => void;
  readonly onAgentTakeOver?: () => void;
  readonly onAgentChangeModel?: (model: PinnedAgentModel) => void;
  readonly onAgentChangeReasoning?: (effort: ReasoningEffort) => void;
  readonly onAgentChangePacing?: (pacing: AgentPacingMode) => void;
  readonly onAgentChangeStrategyPrompt?: (prompt: string) => void;
  readonly onAgentChangeMaxRunUsd?: (maxRunUsd: number) => void;
  readonly onExportReplay?: () => void;
  readonly onLoadReplayJson?: (json: string) => void;
  readonly onLoadReplayError?: (message: string) => void;
  readonly onChangeReplaySpeed?: (speed: ReplaySpeed) => void;
  readonly onStopReplay?: () => void;
  readonly onTitleStartClassic?: () => void;
  readonly onTitleStartShowcase?: () => void;
  readonly onTitleOpenReplay?: () => void;
  readonly onTitleOpenAgent?: () => void;
  readonly onTitleOpenSettings?: () => void;
}

export type GameShellCallbacks = ClassicMacShellCallbacks;

export interface ClassicMacShellHandle {
  readonly root: HTMLElement;
  readonly arenaMount: HTMLElement;
  updateHud(snapshot: HudSnapshot): void;
  updateRadar?(
    snapshot: ReefRadarSnapshot,
    visible: boolean,
    reducedMotion: boolean,
  ): void;
  updateAgentHud(snapshot: AgentHudSnapshot): void;
  updateSettings(settings: ShellUiSettings): void;
  updateReplay(replay: ReplayUiState): void;
  setSettingsOpen(open: boolean): void;
  isSettingsOpen(): boolean;
  setAgentDrawerOpen(open: boolean): void;
  isAgentDrawerOpen(): boolean;
  setReplayOpen(open: boolean): void;
  isReplayOpen(): boolean;
  setTitleScreenVisible(visible: boolean): void;
  isTitleScreenVisible(): boolean;
  /**
   * Clear the picture for a shot of the Level: black bars and a way to skip it. While
   * paused, the HUD with its Resume button is back.
   */
  setShotVisible(visible: boolean, paused?: boolean): void;
  stepTitleAnimation(): void;
  dispose(): void;
}

export type GameShellHandle = ClassicMacShellHandle;

interface ShellThemeClasses {
  readonly prefix: "mac" | "modern";
  readonly agentOpenClass: string;
  readonly pearlCollectedClass: string;
  readonly timeUrgentClass: string;
  readonly bannerBaseClass: string;
  readonly settingsHiddenClass: string;
  readonly agentHiddenClass: string;
  readonly replayHiddenClass: string;
  readonly healthWarnClass: string;
  readonly takeoverAlertClass: string;
  readonly planStepClass: string;
  readonly planStepActiveClass: string;
  readonly planEmptyClass: string;
}

interface SharedControlsBundle {
  readonly doc: Document;
  readonly titleText: string;
  readonly classes: ShellThemeClasses;
  readonly arenaStage: HTMLElement;
  readonly banner: HTMLElement;
  readonly bannerTitle: HTMLElement;
  readonly bannerSubtitle: HTMLElement;
  readonly bannerAction: HTMLButtonElement;
  readonly scoreEl: HTMLElement;
  readonly highScoreEl: HTMLElement;
  readonly livesEl: HTMLElement;
  readonly bonusEl: HTMLElement;
  readonly pearlStrip: HTMLElement;
  readonly pearlSlotEls: Map<string, HTMLElement>;
  readonly actEl: HTMLElement;
  readonly levelEl: HTMLElement;
  readonly levelNameEl: HTMLElement;
  readonly timeValueEl: HTMLElement;
  readonly timeTrack: HTMLElement;
  readonly timeFill: HTMLElement;
  readonly modeSelect: HTMLSelectElement;
  readonly rendererSelect: HTMLSelectElement;
  readonly bossPanel: HTMLElement;
  readonly bossValueEl: HTMLElement;
  readonly bossFillEl: HTMLElement;
  readonly bossArmorPips: readonly HTMLElement[];
  readonly lifeDiamonds: readonly HTMLElement[];
  readonly cameraBtn: HTMLButtonElement;
  readonly pauseBtn: HTMLButtonElement;
  readonly muteBtn: HTMLButtonElement;
  readonly settingsBtn: HTMLButtonElement;
  readonly restartBtn: HTMLButtonElement;
  readonly replayBtn: HTMLButtonElement;
  readonly agentToggleBtn: HTMLButtonElement;
  readonly replayDrawer: HTMLElement;
  readonly exportReplayBtn: HTMLButtonElement;
  readonly loadReplayBtn: HTMLButtonElement;
  readonly replayFileInput: HTMLInputElement;
  readonly replaySpeedButtons: Map<ReplaySpeed, HTMLButtonElement>;
  readonly stopReplayBtn: HTMLButtonElement;
  readonly replayStatusEl: HTMLElement;
  readonly settingsDrawer: HTMLElement;
  readonly cameraSelect: HTMLSelectElement;
  readonly qualitySelect: HTMLSelectElement;
  readonly scalingSelect: HTMLSelectElement;
  readonly scanlinesRow: HTMLLabelElement;
  readonly scanlinesInput: HTMLInputElement;
  readonly radarRow: HTMLLabelElement;
  readonly radarInput: HTMLInputElement;
  readonly motionSelect: HTMLSelectElement;
  readonly masterRange: {
    readonly row: HTMLLabelElement;
    readonly input: HTMLInputElement;
  };
  readonly musicRange: {
    readonly row: HTMLLabelElement;
    readonly input: HTMLInputElement;
  };
  readonly sfxRange: {
    readonly row: HTMLLabelElement;
    readonly input: HTMLInputElement;
  };
  readonly agentDrawer: HTMLElement;
  readonly agentStatusEl: HTMLElement;
  readonly agentHealthEl: HTMLElement;
  readonly modelSelect: HTMLSelectElement;
  readonly reasoningSelect: HTMLSelectElement;
  readonly tacticalBtn: HTMLButtonElement;
  readonly arcadeBtn: HTMLButtonElement;
  readonly capRow: HTMLLabelElement;
  readonly capInput: HTMLInputElement;
  readonly capValueEl: HTMLElement;
  readonly presetSelect: HTMLSelectElement;
  readonly strategyTextarea: HTMLTextAreaElement;
  readonly startAgentBtn: HTMLButtonElement;
  readonly pauseAgentBtn: HTMLButtonElement;
  readonly stepAgentBtn: HTMLButtonElement;
  readonly stopAgentBtn: HTMLButtonElement;
  readonly takeOverBtn: HTMLButtonElement;
  readonly spendEl: HTMLElement;
  readonly latencyEl: HTMLElement;
  readonly decisionsEl: HTMLElement;
  readonly haltReasonEl: HTMLElement;
  readonly thoughtEl: HTMLElement;
  readonly planListEl: HTMLOListElement;
}

interface ShellLayoutRefs extends SharedControlsBundle {
  readonly root: HTMLElement;
  readonly shellFrame: HTMLElement;
  readonly titleMount: HTMLElement;
  readonly titleVariant: "retro" | "modern";
  readonly titleOpenClass: string;
  readonly shotFrame: HTMLElement | null;
  readonly skipShotBtn: HTMLButtonElement | null;
  readonly focusBlurTarget: HTMLElement;
  readonly timePanel: HTMLElement;
  readonly extraRestartButtons: readonly HTMLButtonElement[];
  readonly extraSettingsButtons: readonly HTMLButtonElement[];
  readonly radarCanvas: HTMLCanvasElement | null;
  readonly edgeFlareEls: ReadonlyMap<EdgeFlareSide, HTMLElement>;
}

const CONTROLS_HINT_TEXT =
  "Arrows / WASD: Move · Space / Z: Push · P: Pause · M: Mute · V: Camera";
const MODERN_CONTROLS_HINT_TEXT =
  "Arrows / WASD: Move · Space / Z: Push · V: Camera · Q / E: Orbit in 3rd-Person · P: Pause · M: Mute";

function createEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  textContent?: string,
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  el.className = className;
  if (textContent !== undefined) {
    el.textContent = textContent;
  }
  return el;
}

function blurOnPointerClick(event: MouseEvent, el: HTMLElement): void {
  if (event.detail > 0) {
    el.blur();
  }
}

function blurFocusedElement(doc: Document): void {
  const active = doc.activeElement;
  if (active instanceof HTMLElement && active !== doc.body) {
    active.blur();
  }
}

function isPinnedModel(value: string): value is PinnedAgentModel {
  return (PINNED_AGENT_MODELS as readonly string[]).includes(value);
}

function isReasoningEffort(value: string): value is ReasoningEffort {
  return (AGENT_REASONING_EFFORTS as readonly string[]).includes(value);
}

function findPresetIdForPrompt(prompt: string): string {
  const trimmed = prompt.trim();
  const match = AGENT_STRATEGY_PRESETS.find(
    (preset) => preset.prompt.trim() === trimmed,
  );
  return match?.id ?? "custom";
}

function buildThemeClasses(prefix: "mac" | "modern"): ShellThemeClasses {
  return {
    prefix,
    agentOpenClass:
      prefix === "mac" ? "retro-shell--agent-open" : "modern-shell--agent-open",
    pearlCollectedClass: `${prefix}-pearl-chip--collected`,
    timeUrgentClass: `${prefix}-hud-panel--urgent`,
    bannerBaseClass: `${prefix}-banner`,
    settingsHiddenClass:
      prefix === "mac"
        ? "mac-settings-drawer--hidden"
        : "modern-drawer--hidden",
    agentHiddenClass:
      prefix === "mac" ? "mac-agent-drawer--hidden" : "modern-drawer--hidden",
    replayHiddenClass:
      prefix === "mac" ? "mac-replay-drawer--hidden" : "modern-drawer--hidden",
    healthWarnClass: `${prefix}-agent-health--warn`,
    takeoverAlertClass: `${prefix}-agent-takeover--alert`,
    planStepClass: `${prefix}-agent-plan-step`,
    planStepActiveClass: `${prefix}-agent-plan-step--active`,
    planEmptyClass: `${prefix}-agent-plan-empty`,
  };
}

function createSharedControls(
  doc: Document,
  prefix: "mac" | "modern",
): SharedControlsBundle {
  const info = getSimBootstrapInfo();
  const classes = buildThemeClasses(prefix);
  const p = prefix;

  const arenaStage = createEl(doc, "div", `${p}-arena-stage`);
  arenaStage.setAttribute("data-testid", "arena-stage");

  const banner = createEl(doc, "div", `${p}-banner ${p}-banner--hidden`);
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  const bannerBox = createEl(doc, "div", `${p}-banner-box`);
  const bannerTitle = createEl(doc, "div", `${p}-banner-title`);
  const bannerSubtitle = createEl(doc, "div", `${p}-banner-subtitle`);
  const bannerAction = createEl(
    doc,
    "button",
    `${p}-button ${p}-banner-action`,
  );
  bannerAction.type = "button";
  bannerAction.setAttribute("data-testid", "banner-action");
  bannerBox.append(bannerTitle, bannerSubtitle, bannerAction);
  banner.append(bannerBox);

  const mkVal = (testId: string, initial: string): HTMLElement => {
    const el = createEl(doc, "div", `${p}-hud-value`, initial);
    el.setAttribute("data-testid", testId);
    return el;
  };

  const scoreEl = mkVal("hud-score", "0");
  const highScoreEl = mkVal("hud-high-score", "0");
  const livesEl = mkVal("hud-lives", "x3");
  const bonusEl = mkVal("hud-multiplier", "x1");

  const pearlStrip = createEl(doc, "div", `${p}-pearl-strip`);
  pearlStrip.setAttribute("data-testid", "hud-pearl");
  const pearlSlotEls = new Map<string, HTMLElement>();
  for (const letter of ["P", "E", "A", "R", "L"]) {
    const chip = createEl(doc, "span", `${p}-pearl-chip`, letter);
    chip.setAttribute("data-letter", letter);
    pearlSlotEls.set(letter, chip);
    pearlStrip.append(chip);
  }

  const badgeClass = p === "mac" ? "mac-hud-badge" : "modern-badge";
  const actEl = createEl(doc, "span", badgeClass, "ACT 1");
  actEl.setAttribute("data-testid", "hud-act");
  const levelEl = createEl(doc, "span", badgeClass, "LV 1/3");
  levelEl.setAttribute("data-testid", "hud-level");
  const levelNameEl = createEl(doc, "div", `${p}-level-name`, "");
  levelNameEl.setAttribute("data-testid", "hud-level-name");

  const timeValueEl = createEl(doc, "span", `${p}-time-text`, "60s");
  timeValueEl.setAttribute("data-testid", "hud-time");
  const timeTrack = createEl(doc, "div", `${p}-time-track`);
  const timeFill = createEl(doc, "div", `${p}-time-fill`);
  timeFill.setAttribute("data-testid", "hud-time-bar");
  timeTrack.append(timeFill);

  const selectModeClass =
    p === "mac" ? "mac-select mac-mode-select" : "modern-select";
  const modeSelect = createEl(doc, "select", selectModeClass);
  modeSelect.setAttribute("data-testid", "setting-mode");
  modeSelect.setAttribute("aria-label", "Game Mode");
  const optClassic = createEl(doc, "option", "", "Classic");
  optClassic.value = "classic";
  const optShowcase = createEl(doc, "option", "", "Showcase");
  optShowcase.value = "showcase";
  modeSelect.append(optClassic, optShowcase);

  const rendererSelect = createEl(doc, "select", selectModeClass);
  rendererSelect.setAttribute("data-testid", "setting-renderer");
  rendererSelect.setAttribute("aria-label", "Renderer");
  const optRetro = createEl(doc, "option", "", "Retro");
  optRetro.value = "retro";
  const optModern = createEl(doc, "option", "", "Modern");
  optModern.value = "modern";
  rendererSelect.append(optRetro, optModern);

  const bossPanel = createEl(
    doc,
    "div",
    p === "mac" ? "mac-hud-panel mac-boss-panel" : "modern-boss-editorial",
  );
  bossPanel.setAttribute("data-testid", "hud-boss-panel");
  bossPanel.hidden = true;
  const bossLabel = createEl(
    doc,
    "div",
    p === "mac" ? "mac-hud-label" : "modern-boss-title",
    p === "mac" ? "KRAKEN HP" : "ABYSSAL KRAKEN",
  );
  const bossFillEl = createEl(doc, "div", "modern-boss-fill");
  bossFillEl.setAttribute("data-testid", "hud-boss-fill");
  const bossArmorPips: HTMLElement[] = [];
  for (let i = 0; i < 3; i += 1) {
    const pipEl = createEl(
      doc,
      "span",
      "modern-boss-pip modern-boss-pip--intact",
    );
    bossArmorPips.push(pipEl);
  }
  const bossValueEl = createEl(
    doc,
    "div",
    p === "mac" ? "mac-hud-value" : "modern-boss-hp-text",
    "3/3",
  );
  bossValueEl.setAttribute("data-testid", "hud-boss-hp");
  if (p === "mac") {
    bossPanel.append(bossLabel, bossValueEl);
  } else {
    const bossTrack = createEl(doc, "div", "modern-boss-track");
    bossTrack.append(bossFillEl);
    const bossMeta = createEl(doc, "div", "modern-boss-meta");
    const bossPipsWrap = createEl(doc, "div", "modern-boss-pips");
    bossPipsWrap.append(...bossArmorPips);
    bossMeta.append(bossPipsWrap, bossValueEl);
    bossPanel.append(bossLabel, bossTrack, bossMeta);
  }

  const lifeDiamonds: HTMLElement[] = [];
  for (let i = 0; i < 3; i += 1) {
    const diamond = createEl(
      doc,
      "span",
      "modern-life-diamond modern-life-diamond--active",
    );
    lifeDiamonds.push(diamond);
  }

  const mkBtn = (
    label: string,
    testId: string,
    extraClass = "",
  ): HTMLButtonElement => {
    const cls = extraClass ? `${p}-button ${extraClass}` : `${p}-button`;
    const btn = createEl(doc, "button", cls, label);
    btn.type = "button";
    btn.setAttribute("data-testid", testId);
    return btn;
  };

  const cameraBtn = mkBtn("View", "btn-camera", "modern-util-btn");
  const pauseBtn = mkBtn(
    "Pause",
    "btn-pause",
    p === "modern" ? "modern-util-btn" : "",
  );
  pauseBtn.setAttribute("aria-pressed", "false");
  const muteBtn = mkBtn(
    "Mute",
    "btn-mute",
    p === "modern" ? "modern-util-btn" : "",
  );
  muteBtn.setAttribute("aria-pressed", "false");
  const settingsBtn = mkBtn(
    "Settings",
    "btn-settings",
    p === "modern" ? "modern-util-btn" : "",
  );
  settingsBtn.setAttribute("aria-expanded", "false");
  const restartBtn = mkBtn(
    "New Run",
    "btn-restart",
    p === "modern" ? "modern-util-btn" : "",
  );
  const replayBtn = mkBtn(
    "Replay",
    "btn-replay",
    p === "mac" ? `${p}-button--wide` : "modern-util-btn",
  );
  replayBtn.setAttribute("aria-expanded", "false");
  const agentToggleBtn = mkBtn(
    "Agent Run",
    "btn-agent",
    p === "mac" ? "mac-agent-toggle-btn" : "modern-util-btn",
  );
  agentToggleBtn.setAttribute("aria-expanded", "false");

  // Replay Drawer
  const replayDrawer = createEl(
    doc,
    "section",
    p === "mac"
      ? "mac-replay-drawer mac-replay-drawer--hidden"
      : "modern-glass modern-drawer modern-drawer--hidden",
  );
  replayDrawer.setAttribute("data-testid", "replay-drawer");
  replayDrawer.setAttribute("aria-label", "Replay Controls");
  if (p === "modern") {
    replayDrawer.append(createEl(doc, "h2", "modern-drawer-title", "Replay"));
  }

  const replayActions = createEl(doc, "div", `${p}-replay-actions`);
  const exportReplayBtn = mkBtn("Export", "btn-export-replay");
  exportReplayBtn.setAttribute("aria-label", "Export Replay");
  const loadReplayBtn = mkBtn("Load", "btn-load-replay");
  loadReplayBtn.setAttribute("aria-label", "Load Replay");
  const replayFileInput = createEl(doc, "input", `${p}-replay-file-input`);
  replayFileInput.type = "file";
  replayFileInput.accept = ".json,.replay.json,application/json";
  replayFileInput.hidden = true;
  replayFileInput.setAttribute("data-testid", "replay-file-input");
  replayActions.append(exportReplayBtn, loadReplayBtn, replayFileInput);

  const replaySpeedRow = createEl(doc, "div", `${p}-setting-row`);
  const replaySpeedLabel = createEl(doc, "span", `${p}-setting-label`, "Speed");
  const replaySpeedGroup = createEl(doc, "div", `${p}-replay-speeds`);
  const replaySpeedButtons = new Map<ReplaySpeed, HTMLButtonElement>();
  for (const speed of [1, 2, 4] as const) {
    const btn = mkBtn(
      `${String(speed)}×`,
      `replay-speed-${String(speed)}`,
      `${p}-replay-speed-btn`,
    );
    btn.setAttribute("aria-pressed", speed === 1 ? "true" : "false");
    replaySpeedButtons.set(speed, btn);
    replaySpeedGroup.append(btn);
  }
  replaySpeedRow.append(replaySpeedLabel, replaySpeedGroup);

  const stopReplayBtn = mkBtn("Stop Replay", "btn-stop-replay");
  stopReplayBtn.hidden = true;
  const replayStatusEl = createEl(doc, "div", `${p}-replay-status`, "Live run");
  replayStatusEl.setAttribute("data-testid", "replay-status");
  replayStatusEl.setAttribute("role", "status");
  replayStatusEl.setAttribute("aria-live", "polite");
  replayDrawer.append(
    replayActions,
    replaySpeedRow,
    stopReplayBtn,
    replayStatusEl,
  );

  // Settings Drawer
  const settingsDrawer = createEl(
    doc,
    "section",
    p === "mac"
      ? "mac-settings-drawer mac-settings-drawer--hidden"
      : "modern-glass modern-drawer modern-drawer--hidden",
  );
  settingsDrawer.setAttribute("data-testid", "settings-drawer");
  settingsDrawer.setAttribute(
    "aria-label",
    p === "mac" ? "Classic Mac Settings" : "Modern Settings",
  );
  if (p === "modern") {
    settingsDrawer.append(
      createEl(doc, "h2", "modern-drawer-title", "Settings"),
    );
  }

  const mkSelectRow = (
    labelText: string,
    testId: string,
    ariaLabel: string | null,
    options: readonly { readonly value: string; readonly label: string }[],
  ): { readonly row: HTMLLabelElement; readonly select: HTMLSelectElement } => {
    const row = createEl(doc, "label", `${p}-setting-row`);
    const label = createEl(doc, "span", `${p}-setting-label`, labelText);
    const select = createEl(doc, "select", `${p}-select`);
    select.setAttribute("data-testid", testId);
    if (ariaLabel !== null) {
      select.setAttribute("aria-label", ariaLabel);
    }
    for (const optDef of options) {
      const opt = createEl(doc, "option", "", optDef.label);
      opt.value = optDef.value;
      select.append(opt);
    }
    row.append(label, select);
    return { row, select };
  };

  const cameraCtrl = mkSelectRow("Camera", "setting-camera", "Camera Mode", [
    { value: "diorama", label: "Raised 40°" },
    { value: "overhead", label: "Overhead 85°" },
    { value: "third_person", label: "3rd-Person" },
  ]);
  const qualityCtrl = mkSelectRow(
    "Quality",
    "setting-quality",
    "Render Quality",
    [
      { value: "high", label: "High" },
      { value: "balanced", label: "Balanced" },
    ],
  );
  const scalingCtrl = mkSelectRow("Zoom", "setting-scaling", null, [
    { value: "integer", label: "Integer" },
    { value: "fit", label: "Fit" },
  ]);

  const scanlinesRow = createEl(doc, "label", `${p}-setting-row`);
  const scanlinesText = createEl(
    doc,
    "span",
    `${p}-setting-label`,
    "Scanlines",
  );
  const scanlinesInput = createEl(doc, "input", `${p}-checkbox`);
  scanlinesInput.type = "checkbox";
  scanlinesInput.setAttribute("data-testid", "setting-scanlines");
  scanlinesRow.append(scanlinesText, scanlinesInput);

  const radarRow = createEl(doc, "label", `${p}-setting-row`);
  const radarText = createEl(doc, "span", `${p}-setting-label`, "Reef Radar");
  const radarInput = createEl(doc, "input", `${p}-checkbox`);
  radarInput.type = "checkbox";
  radarInput.checked = true;
  radarInput.setAttribute("data-testid", "setting-radar");
  radarRow.append(radarText, radarInput);
  if (p === "mac") {
    radarRow.hidden = true;
  }

  const motionCtrl = mkSelectRow("Motion", "setting-motion", null, [
    { value: "auto", label: "Auto" },
    { value: "off", label: "Full" },
    { value: "on", label: "Reduced" },
  ]);

  const createRangeRow = (
    label: string,
    testId: string,
  ): { readonly row: HTMLLabelElement; readonly input: HTMLInputElement } => {
    const row = createEl(doc, "label", `${p}-setting-row`);
    const text = createEl(doc, "span", `${p}-setting-label`, label);
    const input = createEl(doc, "input", `${p}-range`);
    input.type = "range";
    input.min = "0";
    input.max = "100";
    input.step = "5";
    input.setAttribute("data-testid", testId);
    row.append(text, input);
    return { row, input };
  };

  const masterRange = createRangeRow("Master", "setting-master-vol");
  const musicRange = createRangeRow("Music", "setting-music-vol");
  const sfxRange = createRangeRow("SFX", "setting-sfx-vol");

  settingsDrawer.append(
    cameraCtrl.row,
    qualityCtrl.row,
    scalingCtrl.row,
    scanlinesRow,
    radarRow,
    motionCtrl.row,
    masterRange.row,
    musicRange.row,
    sfxRange.row,
  );

  // Agent Run Drawer
  const agentDrawer = createEl(
    doc,
    "section",
    p === "mac"
      ? "mac-agent-drawer mac-agent-drawer--hidden"
      : "modern-glass modern-drawer modern-agent-drawer modern-drawer--hidden",
  );
  agentDrawer.setAttribute("data-testid", "agent-drawer");
  agentDrawer.setAttribute("aria-label", "Agent Run Controls");

  const agentHeader = createEl(doc, "div", `${p}-agent-header`);
  const agentTitle = createEl(doc, "span", `${p}-agent-title`, "AGENT RUN");
  const agentStatusEl = createEl(
    doc,
    "span",
    `${p}-agent-status-badge`,
    "Human Control",
  );
  agentStatusEl.setAttribute("data-testid", "agent-status");
  agentHeader.append(agentTitle, agentStatusEl);

  const agentHealthEl = createEl(
    doc,
    "div",
    `${p}-agent-health`,
    "BFF: Local Proxy",
  );
  agentHealthEl.setAttribute("data-testid", "agent-health-status");

  const modelRow = createEl(doc, "label", `${p}-agent-field`);
  const modelLabel = createEl(doc, "span", `${p}-setting-label`, "Model");
  const modelSelect = createEl(doc, "select", `${p}-select ${p}-agent-select`);
  modelSelect.setAttribute("data-testid", "agent-model");
  for (const modelId of PINNED_AGENT_MODELS) {
    const opt = createEl(doc, "option", "", modelId);
    opt.value = modelId;
    modelSelect.append(opt);
  }
  modelRow.append(modelLabel, modelSelect);

  const reasoningRow = createEl(doc, "label", `${p}-agent-field`);
  const reasoningLabel = createEl(
    doc,
    "span",
    `${p}-setting-label`,
    "Reasoning",
  );
  const reasoningSelect = createEl(
    doc,
    "select",
    `${p}-select ${p}-agent-select`,
  );
  reasoningSelect.setAttribute("data-testid", "agent-reasoning");
  for (const effort of AGENT_REASONING_EFFORTS) {
    const opt = createEl(doc, "option", "", effort === "none" ? "off" : effort);
    opt.value = effort;
    reasoningSelect.append(opt);
  }
  reasoningRow.append(reasoningLabel, reasoningSelect);

  const pacingRow = createEl(doc, "div", `${p}-agent-field`);
  const pacingLabel = createEl(doc, "span", `${p}-setting-label`, "Pacing");
  const pacingGroup = createEl(doc, "div", `${p}-agent-segmented`);
  const tacticalBtn = mkBtn("Tactical", "agent-pacing-tactical");
  tacticalBtn.setAttribute("aria-pressed", "true");
  const arcadeBtn = mkBtn("Arcade Live", "agent-pacing-arcade");
  arcadeBtn.setAttribute("aria-pressed", "false");
  pacingGroup.append(tacticalBtn, arcadeBtn);
  pacingRow.append(pacingLabel, pacingGroup);

  const capRow = createEl(doc, "label", `${p}-agent-field`);
  const capHead = createEl(doc, "div", `${p}-stage-row`);
  const capLabel = createEl(doc, "span", `${p}-setting-label`, "Run USD Cap");
  const capValueEl = createEl(doc, "span", `${p}-agent-cap-val`, "$0.25");
  capValueEl.setAttribute("data-testid", "agent-max-usd-value");
  capHead.append(capLabel, capValueEl);
  const capInput = createEl(doc, "input", `${p}-range ${p}-agent-cap-range`);
  capInput.type = "range";
  capInput.min = "0.05";
  capInput.max = "1.00";
  capInput.step = "0.05";
  capInput.value = "0.25";
  capInput.setAttribute("data-testid", "agent-max-usd");
  capRow.append(capHead, capInput);

  const promptField = createEl(doc, "div", `${p}-agent-field`);
  const promptHead = createEl(doc, "div", `${p}-stage-row`);
  const promptLabel = createEl(
    doc,
    "span",
    `${p}-setting-label`,
    "Strategy Prompt",
  );
  const presetSelect = createEl(doc, "select", `${p}-select ${p}-agent-preset`);
  presetSelect.setAttribute("data-testid", "agent-preset");
  presetSelect.setAttribute("aria-label", "Strategy Preset");
  for (const preset of AGENT_STRATEGY_PRESETS) {
    const opt = createEl(doc, "option", "", preset.label);
    opt.value = preset.id;
    presetSelect.append(opt);
  }
  const customOpt = createEl(doc, "option", "", "Custom");
  customOpt.value = "custom";
  presetSelect.append(customOpt);
  promptHead.append(promptLabel, presetSelect);

  const strategyTextarea = createEl(doc, "textarea", `${p}-agent-textarea`);
  strategyTextarea.rows = 3;
  strategyTextarea.maxLength = MAX_STRATEGY_PROMPT_LENGTH;
  strategyTextarea.setAttribute("data-testid", "agent-strategy-prompt");
  strategyTextarea.setAttribute("aria-label", "Strategy Prompt");
  promptField.append(promptHead, strategyTextarea);

  const agentControls = createEl(doc, "div", `${p}-agent-controls`);
  const startAgentBtn = mkBtn("Start Agent", "agent-start");
  const pauseAgentBtn = mkBtn("Pause", "agent-pause");
  pauseAgentBtn.setAttribute("aria-pressed", "false");
  const stepAgentBtn = mkBtn("Step", "agent-step");
  const stopAgentBtn = mkBtn("Stop", "agent-stop");
  agentControls.append(
    startAgentBtn,
    pauseAgentBtn,
    stepAgentBtn,
    stopAgentBtn,
  );

  const takeOverBtn = mkBtn(
    "Take Over (Human)",
    "agent-takeover",
    `${p}-agent-takeover`,
  );

  const telemetryPanel = createEl(doc, "div", `${p}-agent-telemetry`);
  const metricsRow = createEl(doc, "div", `${p}-agent-metrics`);
  const spendEl = createEl(doc, "span", `${p}-agent-metric`, "$0.0000 / $0.25");
  spendEl.setAttribute("data-testid", "agent-spend");
  const latencyEl = createEl(doc, "span", `${p}-agent-metric`, "--");
  latencyEl.setAttribute("data-testid", "agent-latency");
  const decisionsEl = createEl(doc, "span", `${p}-agent-metric`, "0");
  decisionsEl.setAttribute("data-testid", "agent-decisions");
  metricsRow.append(spendEl, latencyEl, decisionsEl);

  const haltReasonEl = createEl(doc, "div", `${p}-agent-halt`);
  haltReasonEl.setAttribute("data-testid", "agent-halt-reason");
  haltReasonEl.hidden = true;

  const thoughtLabel = createEl(doc, "div", `${p}-hud-label`, "THOUGHT");
  const thoughtEl = createEl(
    doc,
    "div",
    `${p}-agent-thought`,
    "No active plan yet.",
  );
  thoughtEl.setAttribute("data-testid", "agent-thought");

  const planLabel = createEl(doc, "div", `${p}-hud-label`, "ACTIVE PLAN");
  const planListEl = createEl(doc, "ol", `${p}-agent-plan-list`);
  planListEl.setAttribute("data-testid", "agent-plan-list");

  telemetryPanel.append(
    metricsRow,
    haltReasonEl,
    thoughtLabel,
    thoughtEl,
    planLabel,
    planListEl,
  );

  agentDrawer.append(
    agentHeader,
    agentHealthEl,
    modelRow,
    reasoningRow,
    pacingRow,
    capRow,
    promptField,
    agentControls,
    takeOverBtn,
    telemetryPanel,
  );

  return {
    doc,
    titleText: info.title,
    classes,
    arenaStage,
    banner,
    bannerTitle,
    bannerSubtitle,
    bannerAction,
    scoreEl,
    highScoreEl,
    livesEl,
    bonusEl,
    pearlStrip,
    pearlSlotEls,
    actEl,
    levelEl,
    levelNameEl,
    timeValueEl,
    timeTrack,
    timeFill,
    modeSelect,
    rendererSelect,
    bossPanel,
    bossValueEl,
    bossFillEl,
    bossArmorPips,
    lifeDiamonds,
    cameraBtn,
    pauseBtn,
    muteBtn,
    settingsBtn,
    restartBtn,
    replayBtn,
    agentToggleBtn,
    replayDrawer,
    exportReplayBtn,
    loadReplayBtn,
    replayFileInput,
    replaySpeedButtons,
    stopReplayBtn,
    replayStatusEl,
    settingsDrawer,
    cameraSelect: cameraCtrl.select,
    qualitySelect: qualityCtrl.select,
    scalingSelect: scalingCtrl.select,
    scanlinesRow,
    scanlinesInput,
    radarRow,
    radarInput,
    motionSelect: motionCtrl.select,
    masterRange,
    musicRange,
    sfxRange,
    agentDrawer,
    agentStatusEl,
    agentHealthEl,
    modelSelect,
    reasoningSelect,
    tacticalBtn,
    arcadeBtn,
    capRow,
    capInput,
    capValueEl,
    presetSelect,
    strategyTextarea,
    startAgentBtn,
    pauseAgentBtn,
    stepAgentBtn,
    stopAgentBtn,
    takeOverBtn,
    spendEl,
    latencyEl,
    decisionsEl,
    haltReasonEl,
    thoughtEl,
    planListEl,
  };
}

function assembleClassicMacLayout(doc: Document): ShellLayoutRefs {
  const s = createSharedControls(doc, "mac");

  const shellRoot = createEl(doc, "main", "retro-shell");
  shellRoot.setAttribute("data-shell", "retro");
  shellRoot.setAttribute("aria-label", s.titleText);

  // Slim external utility bar keeps all controls cleanly outside the 640×480 arcade frame.
  const utilityBar = createEl(doc, "header", "retro-utility-bar");
  utilityBar.setAttribute("data-testid", "retro-utility-bar");

  const leftGroup = createEl(doc, "div", "retro-utility-group");
  const titleEl = createEl(doc, "h1", "retro-utility-title", s.titleText);

  const modeField = createEl(doc, "label", "retro-utility-field");
  modeField.append(
    createEl(doc, "span", "retro-utility-label", "Mode"),
    s.modeSelect,
  );
  const rendererField = createEl(doc, "label", "retro-utility-field");
  rendererField.append(
    createEl(doc, "span", "retro-utility-label", "Render"),
    s.rendererSelect,
  );
  leftGroup.append(titleEl, modeField, rendererField);

  const rightGroup = createEl(doc, "div", "retro-utility-group");
  rightGroup.append(
    s.pauseBtn,
    s.muteBtn,
    s.restartBtn,
    s.replayBtn,
    s.agentToggleBtn,
    s.settingsBtn,
  );
  utilityBar.append(leftGroup, rightGroup);

  const workspace = createEl(doc, "div", "retro-workspace");
  const arenaFrame = createEl(doc, "section", "retro-frame");
  arenaFrame.setAttribute("data-testid", "retro-frame");
  arenaFrame.setAttribute("aria-label", s.titleText);
  // macShell.css sizes the Arena stage from these, so the Arena size lives only in the renderer layout.
  arenaFrame.style.setProperty(
    "--retro-canvas-w",
    String(LOGICAL_CANVAS_WIDTH),
  );
  arenaFrame.style.setProperty(
    "--retro-canvas-h",
    String(LOGICAL_CANVAS_HEIGHT),
  );
  arenaFrame.append(s.arenaStage, s.banner);

  const drawers = createEl(doc, "div", "retro-drawers");
  drawers.append(s.settingsDrawer, s.replayDrawer, s.agentDrawer);
  workspace.append(arenaFrame, drawers);

  // Visually hidden, screen-reader- and E2E-synced HUD readouts mirroring the canvas HUD strip.
  const srHud = createEl(doc, "section", "retro-sr-hud");
  srHud.setAttribute("aria-label", "Game HUD");
  const wrapSrField = (label: string, valueEl: HTMLElement): HTMLElement => {
    const field = createEl(doc, "div", "mac-hud-panel");
    field.append(createEl(doc, "span", "mac-hud-label", label), valueEl);
    return field;
  };
  const stageSrPanel = createEl(doc, "div", "mac-hud-panel");
  stageSrPanel.append(
    createEl(doc, "span", "mac-hud-label", "STAGE"),
    s.actEl,
    s.levelEl,
    s.levelNameEl,
  );
  const timePanel = createEl(doc, "div", "mac-hud-panel");
  timePanel.append(
    createEl(doc, "span", "mac-hud-label", "TIME BONUS"),
    s.timeValueEl,
    s.timeTrack,
  );
  srHud.append(
    wrapSrField("SCORE", s.scoreEl),
    wrapSrField("HIGH SCORE", s.highScoreEl),
    wrapSrField("PIP LIVES", s.livesEl),
    wrapSrField("BONUS", s.bonusEl),
    wrapSrField("P-E-A-R-L", s.pearlStrip),
    stageSrPanel,
    s.bossPanel,
    timePanel,
  );

  const controlsFooter = createEl(
    doc,
    "p",
    "mac-controls-hint",
    CONTROLS_HINT_TEXT,
  );

  shellRoot.append(utilityBar, workspace, srHud, controlsFooter);

  return {
    ...s,
    root: shellRoot,
    shellFrame: shellRoot,
    titleMount: arenaFrame,
    titleVariant: "retro",
    titleOpenClass: "retro-shell--title-open",
    shotFrame: null,
    skipShotBtn: null,
    focusBlurTarget: arenaFrame,
    timePanel,
    extraRestartButtons: [],
    extraSettingsButtons: [],
    radarCanvas: null,
    edgeFlareEls: new Map(),
  };
}

function assembleModernGlassLayout(doc: Document): ShellLayoutRefs {
  const s = createSharedControls(doc, "modern");

  const shellRoot = createEl(doc, "main", "modern-shell");
  shellRoot.setAttribute("data-shell", "modern");
  shellRoot.setAttribute("aria-label", s.titleText);

  // Screen-Edge Caustic Threat Flares (pointer-events: none)
  const edgeFlaresWrap = createEl(doc, "div", "modern-edge-flares");
  edgeFlaresWrap.setAttribute("data-testid", "modern-edge-flares");
  const edgeFlareEls = new Map<EdgeFlareSide, HTMLElement>();
  for (const side of ["top", "bottom", "left", "right"] as const) {
    const strip = createEl(
      doc,
      "div",
      `modern-edge-flare modern-edge-flare--${side}`,
    );
    strip.setAttribute("data-edge", side);
    edgeFlareEls.set(side, strip);
    edgeFlaresWrap.append(strip);
  }

  const hudLayer = createEl(doc, "div", "modern-hud-layer");
  const topbar = createEl(doc, "header", "modern-topbar");

  // Top-left: Frameless Editorial Title, Bare Ivory/Gold Numerals, 3 Diamond Life Pips & 5 PEARL Beads
  const leftGroup = createEl(doc, "section", "modern-hud-left");
  leftGroup.setAttribute("aria-label", "Game HUD");
  const brandRow = createEl(doc, "div", "modern-brand-editorial");
  const titleEl = createEl(doc, "h1", "modern-title", s.titleText);
  const stageMeta = createEl(doc, "div", "modern-stage-meta");
  stageMeta.append(s.actEl, s.levelEl, s.levelNameEl);
  brandRow.append(titleEl, stageMeta);

  const statsRow = createEl(doc, "div", "modern-stats-editorial");
  const mkStat = (
    label: string,
    valEl: HTMLElement,
    extraEl?: HTMLElement,
  ): HTMLElement => {
    const item = createEl(doc, "div", "modern-stat-item");
    if (extraEl !== undefined) {
      const valWrap = createEl(doc, "div", "modern-stat-val-row");
      valWrap.append(extraEl, valEl);
      item.append(createEl(doc, "span", "modern-hud-label", label), valWrap);
    } else {
      item.append(createEl(doc, "span", "modern-hud-label", label), valEl);
    }
    return item;
  };

  const lifePipsWrap = createEl(doc, "div", "modern-life-pips");
  lifePipsWrap.append(...s.lifeDiamonds);

  const pearlItem = createEl(doc, "div", "modern-stat-item");
  pearlItem.append(
    createEl(doc, "span", "modern-hud-label", "P·E·A·R·L"),
    s.pearlStrip,
  );

  statsRow.append(
    mkStat("Score", s.scoreEl),
    mkStat("High", s.highScoreEl),
    mkStat("Lives", s.livesEl, lifePipsWrap),
    mkStat("Bonus", s.bonusEl),
    pearlItem,
  );
  leftGroup.append(brandRow, statsRow);

  // Top-center: Frameless Boss Header & Hairline Health Bar
  const centerGroup = createEl(doc, "div", "modern-hud-center");
  centerGroup.append(s.bossPanel);

  // Top-right: Hairline Timer Filament + Unobtrusive Editorial Utility Links
  const rightGroup = createEl(doc, "div", "modern-hud-right");
  const timeItem = createEl(doc, "div", "modern-time-editorial");
  const timeHead = createEl(doc, "div", "modern-stage-row");
  timeHead.append(
    createEl(doc, "span", "modern-hud-label", "Time"),
    s.timeValueEl,
  );
  timeItem.append(timeHead, s.timeTrack);

  const selectorsRow = createEl(doc, "div", "modern-utility-row");
  const modeWrap = createEl(doc, "label", "modern-inline-field");
  modeWrap.append(
    createEl(doc, "span", "modern-hud-label", "Mode"),
    s.modeSelect,
  );
  const rendererWrap = createEl(doc, "label", "modern-inline-field");
  rendererWrap.append(
    createEl(doc, "span", "modern-hud-label", "Render"),
    s.rendererSelect,
  );
  selectorsRow.append(
    modeWrap,
    rendererWrap,
    s.cameraBtn,
    s.pauseBtn,
    s.muteBtn,
    s.restartBtn,
    s.replayBtn,
    s.agentToggleBtn,
    s.settingsBtn,
  );
  rightGroup.append(timeItem, selectorsRow);

  topbar.append(leftGroup, centerGroup, rightGroup);

  const hudStage = createEl(doc, "div", "modern-hud-stage");
  hudStage.setAttribute("data-testid", "modern-hud-stage");

  const drawersDock = createEl(doc, "div", "modern-drawers-dock");
  drawersDock.append(s.settingsDrawer, s.replayDrawer, s.agentDrawer);

  // Ghostly Circular Wireframe Astrolabe Reef Radar (bottom-right, transparent canvas)
  const radarCanvas = createEl(doc, "canvas", "modern-reef-radar");
  radarCanvas.width = 156;
  radarCanvas.height = 156;
  radarCanvas.setAttribute("data-testid", "modern-reef-radar");
  radarCanvas.setAttribute("aria-label", "Reef Radar");

  hudStage.append(s.banner, drawersDock, radarCanvas);

  const footerBar = createEl(doc, "footer", "modern-footer-bar");
  const controlsHint = createEl(
    doc,
    "p",
    "modern-controls-hint",
    MODERN_CONTROLS_HINT_TEXT,
  );
  footerBar.append(controlsHint);

  hudLayer.append(topbar, hudStage, footerBar);

  // Letterbox and caption of the slow-motion shot after a Level
  const shotFrame = createEl(doc, "div", "modern-shot");
  shotFrame.setAttribute("data-testid", "modern-shot");
  shotFrame.hidden = true;
  const skipShotBtn = createEl(
    doc,
    "button",
    "modern-shot-skip",
    "Skip · Space",
  );
  skipShotBtn.type = "button";
  skipShotBtn.setAttribute("data-testid", "btn-skip-shot");
  shotFrame.append(
    createEl(doc, "p", "modern-shot-title", "Shot of the level"),
    skipShotBtn,
  );

  shellRoot.append(s.arenaStage, edgeFlaresWrap, hudLayer, shotFrame);

  return {
    ...s,
    root: shellRoot,
    shellFrame: shellRoot,
    titleMount: shellRoot,
    titleVariant: "modern",
    titleOpenClass: "modern-shell--title-open",
    shotFrame,
    skipShotBtn,
    focusBlurTarget: s.arenaStage,
    timePanel: timeItem,
    extraRestartButtons: [],
    extraSettingsButtons: [],
    radarCanvas,
    edgeFlareEls,
  };
}

function bindShellController(
  container: HTMLElement,
  refs: ShellLayoutRefs,
  callbacks: GameShellCallbacks,
): GameShellHandle {
  const { doc, classes } = refs;
  container.replaceChildren(refs.root);

  let settingsOpen = false;
  const setSettingsOpen = (open: boolean): void => {
    settingsOpen = open;
    refs.settingsDrawer.classList.toggle(classes.settingsHiddenClass, !open);
    refs.settingsBtn.setAttribute("aria-expanded", open ? "true" : "false");
  };

  let agentDrawerOpen = false;
  const setAgentDrawerOpen = (open: boolean): void => {
    agentDrawerOpen = open;
    refs.agentDrawer.classList.toggle(classes.agentHiddenClass, !open);
    refs.shellFrame.classList.toggle(classes.agentOpenClass, open);
    refs.agentToggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
    refs.agentToggleBtn.setAttribute("aria-pressed", open ? "true" : "false");
  };

  let replayOpen = false;
  const setReplayOpen = (open: boolean): void => {
    replayOpen = open;
    refs.replayDrawer.classList.toggle(classes.replayHiddenClass, !open);
    refs.replayBtn.setAttribute("aria-expanded", open ? "true" : "false");
  };

  const titleScreen: TitleScreenHandle = mountTitleScreen(refs.titleMount, {
    variant: refs.titleVariant,
    callbacks: {
      onStartClassic: () => {
        callbacks.onTitleStartClassic?.();
      },
      onStartShowcase: () => {
        callbacks.onTitleStartShowcase?.();
      },
      onOpenReplay: () => {
        callbacks.onTitleOpenReplay?.();
      },
      onOpenAgent: () => {
        callbacks.onTitleOpenAgent?.();
      },
      onOpenSettings: () => {
        callbacks.onTitleOpenSettings?.();
      },
    },
  });
  const setTitleScreenVisible = (visible: boolean): void => {
    titleScreen.setVisible(visible);
    refs.shellFrame.classList.toggle(refs.titleOpenClass, visible);
  };

  const cleanupListeners: (() => void)[] = [];
  const listen = (
    el: EventTarget,
    type: string,
    handler: (ev: Event) => void,
  ): void => {
    el.addEventListener(type, handler);
    cleanupListeners.push(() => {
      el.removeEventListener(type, handler);
    });
  };

  const bindBtn = (btn: HTMLButtonElement, fn: () => void): void => {
    listen(btn, "click", (ev) => {
      blurOnPointerClick(ev as MouseEvent, btn);
      fn();
    });
  };

  listen(refs.focusBlurTarget, "pointerdown", () => {
    blurFocusedElement(doc);
  });

  bindBtn(refs.cameraBtn, () => {
    callbacks.onCycleCamera?.();
  });
  bindBtn(refs.pauseBtn, () => {
    callbacks.onTogglePause?.();
  });
  bindBtn(refs.muteBtn, () => {
    callbacks.onToggleMute?.();
  });
  bindBtn(refs.settingsBtn, () => {
    setSettingsOpen(!settingsOpen);
  });
  for (const extraSettingsBtn of refs.extraSettingsButtons) {
    bindBtn(extraSettingsBtn, () => {
      setSettingsOpen(!settingsOpen);
    });
  }
  bindBtn(refs.restartBtn, () => {
    callbacks.onRestartRun?.();
  });
  for (const extraRestartBtn of refs.extraRestartButtons) {
    bindBtn(extraRestartBtn, () => {
      callbacks.onRestartRun?.();
    });
  }
  bindBtn(refs.bannerAction, () => {
    callbacks.onBannerAction?.();
  });
  if (refs.skipShotBtn !== null) {
    bindBtn(refs.skipShotBtn, () => {
      callbacks.onSkipShot?.();
    });
  }
  bindBtn(refs.agentToggleBtn, () => {
    const next = !agentDrawerOpen;
    setAgentDrawerOpen(next);
    callbacks.onToggleAgentDrawer?.(next);
  });
  bindBtn(refs.startAgentBtn, () => {
    callbacks.onAgentStart?.();
  });
  bindBtn(refs.pauseAgentBtn, () => {
    callbacks.onAgentPauseToggle?.();
  });
  bindBtn(refs.stepAgentBtn, () => {
    callbacks.onAgentStep?.();
  });
  bindBtn(refs.stopAgentBtn, () => {
    callbacks.onAgentStop?.();
  });
  bindBtn(refs.takeOverBtn, () => {
    blurFocusedElement(doc);
    callbacks.onAgentTakeOver?.();
  });
  bindBtn(refs.tacticalBtn, () => {
    callbacks.onAgentChangePacing?.("tactical");
  });
  bindBtn(refs.arcadeBtn, () => {
    callbacks.onAgentChangePacing?.("arcade_live");
  });
  bindBtn(refs.replayBtn, () => {
    setReplayOpen(!replayOpen);
  });
  bindBtn(refs.exportReplayBtn, () => {
    callbacks.onExportReplay?.();
  });
  bindBtn(refs.loadReplayBtn, () => {
    refs.replayFileInput.click();
  });
  bindBtn(refs.stopReplayBtn, () => {
    callbacks.onStopReplay?.();
  });

  for (const [speed, btn] of refs.replaySpeedButtons.entries()) {
    bindBtn(btn, () => {
      callbacks.onChangeReplaySpeed?.(speed);
    });
  }

  const handleReplayFileChange = async (): Promise<void> => {
    const file = refs.replayFileInput.files?.[0];
    refs.replayFileInput.value = "";
    if (file === undefined) {
      return;
    }
    if (file.size > MAX_REPLAY_JSON_BYTES) {
      callbacks.onLoadReplayError?.(
        `Replay file exceeds ${String(MAX_REPLAY_JSON_BYTES)} bytes.`,
      );
      return;
    }
    try {
      const text = await file.text();
      if (!isReplayJsonWithinByteLimit(text)) {
        callbacks.onLoadReplayError?.(
          `Replay file exceeds ${String(MAX_REPLAY_JSON_BYTES)} bytes.`,
        );
        return;
      }
      callbacks.onLoadReplayJson?.(text);
    } catch {
      callbacks.onLoadReplayError?.("Failed to read replay file.");
    }
  };
  listen(refs.replayFileInput, "change", () => {
    void handleReplayFileChange();
  });

  listen(refs.strategyTextarea, "input", () => {
    const val = refs.strategyTextarea.value;
    refs.presetSelect.value = findPresetIdForPrompt(val);
    callbacks.onAgentChangeStrategyPrompt?.(val);
  });

  let activePointerRange: HTMLInputElement | null = null;
  listen(doc, "pointerup", () => {
    if (activePointerRange !== null) {
      const target = activePointerRange;
      activePointerRange = null;
      target.blur();
    }
  });
  listen(doc, "pointercancel", () => {
    if (activePointerRange !== null) {
      const target = activePointerRange;
      activePointerRange = null;
      target.blur();
    }
  });

  const bindPointerBlurOnChange = (
    pointerTarget: HTMLElement,
    control: HTMLElement,
    onChangeValue: () => void,
  ): void => {
    let pointerOrigin = false;
    listen(pointerTarget, "pointerdown", () => {
      pointerOrigin = true;
    });
    listen(control, "keydown", () => {
      pointerOrigin = false;
    });
    listen(control, "change", () => {
      onChangeValue();
      if (pointerOrigin) {
        pointerOrigin = false;
        control.blur();
      }
    });
  };

  const bindRangeControl = (
    row: HTMLLabelElement,
    input: HTMLInputElement,
    onRawValue: (value: number) => void,
  ): void => {
    listen(row, "pointerdown", () => {
      activePointerRange = input;
    });
    listen(input, "keydown", () => {
      if (activePointerRange === input) {
        activePointerRange = null;
      }
    });
    listen(input, "input", () => {
      onRawValue(Number(input.value));
    });
    listen(input, "change", () => {
      onRawValue(Number(input.value));
      if (activePointerRange === input) {
        activePointerRange = null;
        input.blur();
      }
    });
  };

  listen(refs.scanlinesInput, "click", (ev) => {
    blurOnPointerClick(ev as MouseEvent, refs.scanlinesInput);
  });
  listen(refs.radarInput, "click", (ev) => {
    blurOnPointerClick(ev as MouseEvent, refs.radarInput);
  });

  bindPointerBlurOnChange(refs.modeSelect, refs.modeSelect, () => {
    const mode: GameMode =
      refs.modeSelect.value === "showcase" ? "showcase" : "classic";
    callbacks.onSelectMode?.(mode);
  });
  bindPointerBlurOnChange(refs.rendererSelect, refs.rendererSelect, () => {
    const kind: RendererKind =
      refs.rendererSelect.value === "modern" ? "modern" : "retro";
    callbacks.onSelectRenderer?.(kind);
  });
  bindPointerBlurOnChange(refs.cameraSelect, refs.cameraSelect, () => {
    const rawCam = refs.cameraSelect.value;
    const cameraMode: CameraMode =
      rawCam === "overhead"
        ? "overhead"
        : rawCam === "diorama"
          ? "diorama"
          : "third_person";
    callbacks.onChangeSettings?.({ cameraMode });
  });
  bindPointerBlurOnChange(refs.qualitySelect, refs.qualitySelect, () => {
    const quality =
      refs.qualitySelect.value === "balanced" ? "balanced" : "high";
    callbacks.onChangeSettings?.({ quality });
  });
  bindPointerBlurOnChange(refs.scalingSelect, refs.scalingSelect, () => {
    const val = refs.scalingSelect.value === "fit" ? "fit" : "integer";
    callbacks.onChangeSettings?.({ scaling: val });
  });
  bindPointerBlurOnChange(refs.scanlinesRow, refs.scanlinesInput, () => {
    callbacks.onChangeSettings?.({ scanlines: refs.scanlinesInput.checked });
  });
  bindPointerBlurOnChange(refs.radarRow, refs.radarInput, () => {
    callbacks.onChangeSettings?.({ showRadar: refs.radarInput.checked });
  });
  bindPointerBlurOnChange(refs.motionSelect, refs.motionSelect, () => {
    const raw = refs.motionSelect.value;
    const reducedMotion: ReducedMotionPreference =
      raw === "on" || raw === "off" ? raw : "auto";
    callbacks.onChangeSettings?.({ reducedMotion });
  });

  bindRangeControl(refs.masterRange.row, refs.masterRange.input, (val) => {
    callbacks.onChangeSettings?.({ masterVolume: val / 100 });
  });
  bindRangeControl(refs.musicRange.row, refs.musicRange.input, (val) => {
    callbacks.onChangeSettings?.({ musicVolume: val / 100 });
  });
  bindRangeControl(refs.sfxRange.row, refs.sfxRange.input, (val) => {
    callbacks.onChangeSettings?.({ sfxVolume: val / 100 });
  });

  bindPointerBlurOnChange(refs.modelSelect, refs.modelSelect, () => {
    if (isPinnedModel(refs.modelSelect.value)) {
      callbacks.onAgentChangeModel?.(refs.modelSelect.value);
    }
  });
  bindPointerBlurOnChange(refs.reasoningSelect, refs.reasoningSelect, () => {
    if (isReasoningEffort(refs.reasoningSelect.value)) {
      callbacks.onAgentChangeReasoning?.(refs.reasoningSelect.value);
    }
  });
  bindPointerBlurOnChange(refs.presetSelect, refs.presetSelect, () => {
    const matched = AGENT_STRATEGY_PRESETS.find(
      (p) => p.id === refs.presetSelect.value,
    );
    if (matched !== undefined) {
      refs.strategyTextarea.value = matched.prompt;
      callbacks.onAgentChangeStrategyPrompt?.(matched.prompt);
    }
  });
  bindRangeControl(refs.capRow, refs.capInput, (val) => {
    callbacks.onAgentChangeMaxRunUsd?.(val);
  });

  const setText = (el: HTMLElement, text: string): void => {
    if (el.textContent !== text) {
      el.textContent = text;
    }
  };

  const setAttr = (el: Element, name: string, value: string): void => {
    if (el.getAttribute(name) !== value) {
      el.setAttribute(name, value);
    }
  };

  const setStyleWidth = (el: HTMLElement, value: string): void => {
    if (el.style.width !== value) {
      el.style.width = value;
    }
  };

  const setClassName = (el: HTMLElement, className: string): void => {
    if (el.className !== className) {
      el.className = className;
    }
  };

  const setValue = (
    el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
    value: string,
  ): void => {
    if (el.value !== value) {
      el.value = value;
    }
  };

  const setHidden = (el: HTMLElement, hidden: boolean): void => {
    if (el.hidden !== hidden) {
      el.hidden = hidden;
    }
  };

  const setDisabled = (el: HTMLButtonElement, disabled: boolean): void => {
    if (el.disabled !== disabled) {
      el.disabled = disabled;
    }
  };

  let lastPlanSteps: AgentHudSnapshot["planSteps"] | null = null;
  const lastEdgeFlareState = new Map<
    EdgeFlareSide,
    { opacity: string; color: string | null }
  >();

  const samePlanSteps = (
    prev: AgentHudSnapshot["planSteps"] | null,
    next: AgentHudSnapshot["planSteps"],
  ): boolean => {
    if (prev?.length !== next.length) {
      return false;
    }
    for (let i = 0; i < prev.length; i += 1) {
      const a = prev[i];
      const b = next[i];
      if (a?.label !== b?.label || a?.active !== b?.active) {
        return false;
      }
    }
    return true;
  };

  const updateAgentHud = (snapshot: AgentHudSnapshot): void => {
    setText(refs.agentStatusEl, snapshot.statusLabel);
    setAttr(refs.agentStatusEl, "data-agent-status", snapshot.status);
    setText(refs.agentHealthEl, snapshot.healthText);
    refs.agentHealthEl.classList.toggle(
      classes.healthWarnClass,
      snapshot.healthConfigured === false,
    );

    setValue(refs.modelSelect, snapshot.model);
    for (const opt of refs.reasoningSelect.options) {
      const disabled =
        isReasoningEffort(opt.value) &&
        !isReasoningEffortSupported(snapshot.model, opt.value);
      if (opt.disabled !== disabled) {
        opt.disabled = disabled;
      }
    }
    setValue(refs.reasoningSelect, snapshot.reasoningEffort);

    setAttr(
      refs.tacticalBtn,
      "aria-pressed",
      snapshot.pacing === "tactical" ? "true" : "false",
    );
    setAttr(
      refs.arcadeBtn,
      "aria-pressed",
      snapshot.pacing === "arcade_live" ? "true" : "false",
    );

    setValue(refs.capInput, snapshot.maxRunUsd.toFixed(2));
    setText(refs.capValueEl, snapshot.maxRunUsdText);

    if (doc.activeElement !== refs.strategyTextarea) {
      setValue(refs.strategyTextarea, snapshot.strategyPrompt);
    }
    setValue(
      refs.presetSelect,
      findPresetIdForPrompt(refs.strategyTextarea.value),
    );

    setDisabled(refs.startAgentBtn, !snapshot.canStart);
    setDisabled(refs.pauseAgentBtn, !snapshot.canPauseResume);
    setText(refs.pauseAgentBtn, snapshot.pauseResumeLabel);
    setAttr(
      refs.pauseAgentBtn,
      "aria-pressed",
      snapshot.agentPaused ? "true" : "false",
    );
    setDisabled(refs.stepAgentBtn, !snapshot.canStep);
    setDisabled(refs.stopAgentBtn, !snapshot.canStop);
    setDisabled(refs.takeOverBtn, !snapshot.canTakeOver);
    refs.takeOverBtn.classList.toggle(
      classes.takeoverAlertClass,
      snapshot.requiresHumanTakeover,
    );

    setText(refs.spendEl, snapshot.spendText);
    setText(refs.latencyEl, snapshot.latencyText);
    setText(refs.decisionsEl, snapshot.decisionsText);

    setHidden(refs.haltReasonEl, snapshot.haltReason === null);
    setText(refs.haltReasonEl, snapshot.haltReason ?? "");

    setText(refs.thoughtEl, snapshot.thoughtText);

    if (!samePlanSteps(lastPlanSteps, snapshot.planSteps)) {
      lastPlanSteps = snapshot.planSteps.map((step) => ({
        label: step.label,
        active: step.active,
      }));
      if (snapshot.planSteps.length === 0) {
        const emptyLi = createEl(
          doc,
          "li",
          classes.planEmptyClass,
          "No planned actions",
        );
        refs.planListEl.replaceChildren(emptyLi);
      } else {
        const items = snapshot.planSteps.map((step) =>
          createEl(
            doc,
            "li",
            step.active
              ? `${classes.planStepClass} ${classes.planStepActiveClass}`
              : classes.planStepClass,
            step.label,
          ),
        );
        refs.planListEl.replaceChildren(...items);
      }
    }
  };

  updateAgentHud(createDefaultAgentHudSnapshot());

  return {
    root: refs.root,
    arenaMount: refs.arenaStage,
    updateHud(snapshot: HudSnapshot): void {
      setValue(refs.modeSelect, snapshot.mode);
      setText(refs.scoreEl, snapshot.scoreText);
      setText(refs.highScoreEl, snapshot.highScoreText);
      setText(refs.livesEl, snapshot.livesText);
      for (let i = 0; i < refs.lifeDiamonds.length; i += 1) {
        const pipEl = refs.lifeDiamonds[i];
        pipEl?.classList.toggle(
          "modern-life-diamond--active",
          i < snapshot.lives,
        );
      }
      setText(refs.bonusEl, snapshot.bonusMultiplierText);
      refs.bonusEl.classList.toggle(
        "modern-multiplier--boosted",
        snapshot.bonusMultiplier > 1,
      );
      setText(refs.actEl, snapshot.actLabel);
      setText(refs.levelEl, snapshot.levelLabel);
      setText(refs.levelNameEl, snapshot.levelName);
      if (snapshot.boss === null) {
        setHidden(refs.bossPanel, true);
      } else {
        setHidden(refs.bossPanel, false);
        const pct = Math.max(
          0,
          Math.min(
            100,
            (snapshot.boss.hp / Math.max(1, snapshot.boss.maxHp)) * 100,
          ),
        );
        setStyleWidth(refs.bossFillEl, `${String(pct)}%`);
        for (let i = 0; i < refs.bossArmorPips.length; i += 1) {
          const armorPip = refs.bossArmorPips[i];
          if (armorPip !== undefined) {
            armorPip.classList.toggle(
              "modern-boss-pip--intact",
              i < snapshot.boss.hp,
            );
            armorPip.classList.toggle(
              "modern-boss-pip--shielded",
              snapshot.boss.shielded && i < snapshot.boss.hp,
            );
          }
        }
        setText(
          refs.bossValueEl,
          snapshot.boss.shielded
            ? `${String(snapshot.boss.hp)}/${String(snapshot.boss.maxHp)} SHIELD`
            : `${String(snapshot.boss.hp)}/${String(snapshot.boss.maxHp)}`,
        );
      }
      setText(refs.timeValueEl, snapshot.timeText);
      setStyleWidth(refs.timeFill, `${String(snapshot.timePercent)}%`);
      refs.timePanel.classList.toggle(
        classes.timeUrgentClass,
        snapshot.lowTime,
      );

      for (const slot of snapshot.pearlSlots) {
        const chip = refs.pearlSlotEls.get(slot.letter);
        if (chip !== undefined) {
          chip.classList.toggle(classes.pearlCollectedClass, slot.collected);
        }
      }

      setText(refs.pauseBtn, snapshot.paused ? "Resume" : "Pause");
      setAttr(
        refs.pauseBtn,
        "aria-pressed",
        snapshot.paused ? "true" : "false",
      );

      setText(refs.muteBtn, snapshot.muted ? "Unmute" : "Mute");
      setAttr(refs.muteBtn, "aria-pressed", snapshot.muted ? "true" : "false");

      setClassName(
        refs.banner,
        snapshot.banner.position === "none"
          ? `${classes.bannerBaseClass} ${classes.bannerBaseClass}--hidden`
          : `${classes.bannerBaseClass} ${classes.bannerBaseClass}--${snapshot.banner.position}`,
      );
      setAttr(refs.banner, "data-banner-kind", snapshot.banner.kind);
      setText(refs.bannerTitle, snapshot.banner.title);
      setText(refs.bannerSubtitle, snapshot.banner.subtitle);
      setHidden(refs.bannerAction, !snapshot.banner.showAction);
      setText(refs.bannerAction, snapshot.banner.actionLabel);
    },
    updateRadar(
      snapshot: ReefRadarSnapshot,
      visible: boolean,
      reducedMotion: boolean,
    ): void {
      if (refs.radarCanvas !== null) {
        setHidden(refs.radarCanvas, !visible);
        if (visible) {
          drawAstrolabeRadar(refs.radarCanvas, snapshot, reducedMotion);
        }
      }
      const flareBySide = new Map<
        EdgeFlareSide,
        (typeof snapshot.edgeFlares)[number]
      >();
      for (const flare of snapshot.edgeFlares) {
        flareBySide.set(flare.side, flare);
      }
      for (const [side, strip] of refs.edgeFlareEls.entries()) {
        const active = flareBySide.get(side);
        const nextOpacity =
          active === undefined ? "0" : String(active.intensity);
        const nextColor = active === undefined ? null : active.color;
        const prev = lastEdgeFlareState.get(side);
        if (prev?.opacity === nextOpacity && prev.color === nextColor) {
          continue;
        }
        lastEdgeFlareState.set(side, {
          opacity: nextOpacity,
          color: nextColor,
        });
        strip.style.opacity = nextOpacity;
        if (nextColor === null) {
          strip.removeAttribute("data-color");
        } else {
          strip.setAttribute("data-color", nextColor);
        }
      }
    },
    updateAgentHud,
    updateSettings(settings: ShellUiSettings): void {
      refs.rendererSelect.value = settings.renderer ?? "retro";
      const camMode =
        settings.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode;
      refs.cameraSelect.value = camMode;
      refs.cameraBtn.textContent =
        camMode === "overhead"
          ? "Overhead"
          : camMode === "diorama"
            ? "Raised"
            : "3rd-Person";
      refs.qualitySelect.value = settings.quality ?? "high";
      refs.scalingSelect.value = settings.scaling;
      refs.scanlinesInput.checked = settings.scanlines;
      refs.radarInput.checked = settings.showRadar ?? true;
      refs.motionSelect.value = settings.reducedMotion;
      if (settings.reducedMotion === "auto") {
        refs.root.removeAttribute("data-reduced-motion");
      } else {
        refs.root.setAttribute(
          "data-reduced-motion",
          settings.reducedMotion === "on" ? "true" : "false",
        );
      }
      refs.masterRange.input.value = String(
        Math.round(settings.masterVolume * 100),
      );
      refs.musicRange.input.value = String(
        Math.round(settings.musicVolume * 100),
      );
      refs.sfxRange.input.value = String(Math.round(settings.sfxVolume * 100));
      const reduced =
        settings.reducedMotion === "on" ||
        (settings.reducedMotion === "auto" &&
          typeof doc.defaultView?.matchMedia === "function" &&
          doc.defaultView.matchMedia("(prefers-reduced-motion: reduce)")
            .matches);
      titleScreen.setReducedMotion(reduced);
    },
    updateReplay(replay: ReplayUiState): void {
      setHidden(refs.stopReplayBtn, !replay.active);
      setText(refs.replayStatusEl, replay.statusText);
      for (const [speed, btn] of refs.replaySpeedButtons.entries()) {
        setAttr(btn, "aria-pressed", speed === replay.speed ? "true" : "false");
      }
    },
    setSettingsOpen,
    isSettingsOpen(): boolean {
      return settingsOpen;
    },
    setAgentDrawerOpen,
    isAgentDrawerOpen(): boolean {
      return agentDrawerOpen;
    },
    setReplayOpen,
    isReplayOpen(): boolean {
      return replayOpen;
    },
    setTitleScreenVisible,
    isTitleScreenVisible(): boolean {
      return titleScreen.isVisible();
    },
    setShotVisible(visible: boolean, isPaused = false): void {
      if (refs.shotFrame === null) {
        return;
      }
      refs.shotFrame.hidden = !visible;
      refs.root.classList.toggle("modern-shell--shot", visible && !isPaused);
    },
    stepTitleAnimation(): void {
      titleScreen.stepAnimation();
    },
    dispose(): void {
      titleScreen.dispose();
      for (const cleanup of cleanupListeners) {
        cleanup();
      }
      container.replaceChildren();
    },
  };
}

/**
 * Mount the borderless 640×480 Retro arcade shell with a slim external utility bar,
 * screen-reader-synced HUD readouts, and collapsible Settings, Replay, and Agent Run drawers.
 * Uses textContent-only DOM mutations for XSS safety (LLM10).
 */
export function mountClassicMacShell(
  container: HTMLElement,
  callbacks: GameShellCallbacks = {},
): GameShellHandle {
  const refs = assembleClassicMacLayout(container.ownerDocument);
  return bindShellController(container, refs, callbacks);
}

/**
 * Mount the full-bleed widescreen glassmorphic Modern UI shell with translucent HUD bar
 * and floating glassmorphic Settings, Replay, and Agent Run drawers.
 * Uses textContent-only DOM mutations for XSS safety (LLM10).
 */
export function mountModernGlassShell(
  container: HTMLElement,
  callbacks: GameShellCallbacks = {},
): GameShellHandle {
  const refs = assembleModernGlassLayout(container.ownerDocument);
  return bindShellController(container, refs, callbacks);
}

/** Mount the outer UI shell matching the requested RendererKind ("retro" | "modern"). */
export function mountGameShell(
  kind: RendererKind,
  container: HTMLElement,
  callbacks: GameShellCallbacks = {},
): GameShellHandle {
  return kind === "modern"
    ? mountModernGlassShell(container, callbacks)
    : mountClassicMacShell(container, callbacks);
}
