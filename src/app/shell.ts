import {
  AGENT_REASONING_EFFORTS,
  MAX_REPLAY_JSON_BYTES,
  MAX_STRATEGY_PROMPT_LENGTH,
  PINNED_AGENT_MODELS,
  isReplayJsonWithinByteLimit,
  type AgentPacingMode,
  type PinnedAgentModel,
  type ReasoningEffort,
} from "../controllers/index.js";
import type { RendererKind } from "../render/index.js";
import { getSimBootstrapInfo, type GameMode } from "../sim/index.js";
import {
  AGENT_STRATEGY_PRESETS,
  createDefaultAgentHudSnapshot,
  type AgentHudSnapshot,
  type HudSnapshot,
} from "./hudState.js";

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
  readonly cameraMode?: "diorama" | "overhead";
  readonly quality?: "high" | "balanced";
}

export interface ClassicMacShellCallbacks {
  readonly onTogglePause?: () => void;
  readonly onToggleMute?: () => void;
  readonly onRestartRun?: () => void;
  readonly onBannerAction?: () => void;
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
}

export interface ClassicMacShellHandle {
  readonly root: HTMLElement;
  readonly arenaMount: HTMLElement;
  updateHud(snapshot: HudSnapshot): void;
  updateAgentHud(snapshot: AgentHudSnapshot): void;
  updateSettings(settings: ShellUiSettings): void;
  updateReplay(replay: ReplayUiState): void;
  setSettingsOpen(open: boolean): void;
  isSettingsOpen(): boolean;
  setAgentDrawerOpen(open: boolean): void;
  isAgentDrawerOpen(): boolean;
  setReplayOpen(open: boolean): void;
  isReplayOpen(): boolean;
  dispose(): void;
}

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

/**
 * Mount the 1996 Classic Mac OS 7 beveled window shell, 156 px right-hand HUD sidebar,
 * and collapsible Agent Run utility palette.
 * Uses textContent-only DOM mutations for XSS safety (LLM10).
 */
export function mountClassicMacShell(
  container: HTMLElement,
  callbacks: ClassicMacShellCallbacks = {},
): ClassicMacShellHandle {
  const doc = container.ownerDocument;
  const info = getSimBootstrapInfo();

  const desktop = createEl(doc, "main", "mac-desktop");
  const windowFrame = createEl(doc, "section", "mac-window");
  windowFrame.setAttribute("aria-label", info.title);

  // Title bar with horizontal pinstripes, cosmetic boxes, and centered title.
  const titleBar = createEl(doc, "header", "mac-titlebar");
  const closeBox = createEl(doc, "button", "mac-title-widget mac-close-box");
  closeBox.type = "button";
  closeBox.setAttribute("aria-label", "Restart Run");
  closeBox.title = "Restart Run";

  const titlePill = createEl(doc, "h1", "mac-title-pill", info.title);

  const settingsBox = createEl(doc, "button", "mac-title-widget mac-zoom-box");
  settingsBox.type = "button";
  settingsBox.setAttribute("aria-label", "Toggle Settings");
  settingsBox.title = "Toggle Settings";

  titleBar.append(closeBox, titlePill, settingsBox);

  // Window body: left Arena viewport + right 156 px HUD sidebar + collapsible Agent Run palette.
  const body = createEl(doc, "div", "mac-window-body");

  const arenaColumn = createEl(doc, "div", "mac-arena-column");
  const arenaBevel = createEl(doc, "div", "mac-arena-bevel");
  const arenaStage = createEl(doc, "div", "mac-arena-stage");
  arenaStage.setAttribute("data-testid", "arena-stage");

  const banner = createEl(doc, "div", "mac-banner mac-banner--hidden");
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  const bannerBox = createEl(doc, "div", "mac-banner-box");
  const bannerTitle = createEl(doc, "div", "mac-banner-title");
  const bannerSubtitle = createEl(doc, "div", "mac-banner-subtitle");
  const bannerAction = createEl(doc, "button", "mac-button mac-banner-action");
  bannerAction.type = "button";
  bannerBox.append(bannerTitle, bannerSubtitle, bannerAction);
  banner.append(bannerBox);

  arenaBevel.append(arenaStage, banner);

  const controlsFooter = createEl(
    doc,
    "p",
    "mac-controls-hint",
    "Arrows / WASD: Move · Space / Z: Push · P: Pause · M: Mute · V: Camera",
  );
  arenaColumn.append(arenaBevel, controlsFooter);

  // Right-hand HUD sidebar (156 px).
  const sidebar = createEl(doc, "aside", "mac-sidebar");
  sidebar.setAttribute("aria-label", "Game HUD");

  const createCounterPanel = (
    label: string,
    testId: string,
    initialValue: string,
  ): { readonly panel: HTMLElement; readonly valueEl: HTMLElement } => {
    const panel = createEl(doc, "div", "mac-hud-panel");
    const labelEl = createEl(doc, "div", "mac-hud-label", label);
    const valueEl = createEl(doc, "div", "mac-hud-value", initialValue);
    valueEl.setAttribute("data-testid", testId);
    panel.append(labelEl, valueEl);
    return { panel, valueEl };
  };

  const scorePanel = createCounterPanel("SCORE", "hud-score", "0");
  const highScorePanel = createCounterPanel(
    "HIGH SCORE",
    "hud-high-score",
    "0",
  );
  const livesPanel = createCounterPanel("PIP LIVES", "hud-lives", "x3");
  const bonusPanel = createCounterPanel("BONUS", "hud-multiplier", "x1");

  // P-E-A-R-L progress strip
  const pearlPanel = createEl(doc, "div", "mac-hud-panel");
  const pearlLabel = createEl(doc, "div", "mac-hud-label", "P-E-A-R-L");
  const pearlStrip = createEl(doc, "div", "mac-pearl-strip");
  pearlStrip.setAttribute("data-testid", "hud-pearl");
  const pearlSlotEls = new Map<string, HTMLElement>();
  for (const letter of ["P", "E", "A", "R", "L"]) {
    const chip = createEl(doc, "span", "mac-pearl-chip", letter);
    chip.setAttribute("data-letter", letter);
    pearlSlotEls.set(letter, chip);
    pearlStrip.append(chip);
  }
  pearlPanel.append(pearlLabel, pearlStrip);

  // Act / Level + Name
  const stagePanel = createEl(doc, "div", "mac-hud-panel");
  const stageTop = createEl(doc, "div", "mac-stage-row");
  const actEl = createEl(doc, "span", "mac-hud-badge", "ACT 1");
  actEl.setAttribute("data-testid", "hud-act");
  const levelEl = createEl(doc, "span", "mac-hud-badge", "LV 1/3");
  levelEl.setAttribute("data-testid", "hud-level");
  stageTop.append(actEl, levelEl);
  const levelNameEl = createEl(doc, "div", "mac-level-name", "");
  levelNameEl.setAttribute("data-testid", "hud-level-name");
  stagePanel.append(stageTop, levelNameEl);

  // Time Bonus bar
  const timePanel = createEl(doc, "div", "mac-hud-panel");
  const timeHead = createEl(doc, "div", "mac-stage-row");
  const timeLabel = createEl(doc, "span", "mac-hud-label", "TIME BONUS");
  const timeValueEl = createEl(doc, "span", "mac-time-text", "60s");
  timeValueEl.setAttribute("data-testid", "hud-time");
  timeHead.append(timeLabel, timeValueEl);
  const timeTrack = createEl(doc, "div", "mac-time-track");
  const timeFill = createEl(doc, "div", "mac-time-fill");
  timeFill.setAttribute("data-testid", "hud-time-bar");
  timeTrack.append(timeFill);
  timePanel.append(timeHead, timeTrack);

  // Mode Selector (Classic / Showcase)
  const modePanel = createEl(doc, "label", "mac-hud-panel mac-mode-row");
  const modeLabel = createEl(doc, "span", "mac-hud-label", "MODE");
  const modeSelect = createEl(doc, "select", "mac-select mac-mode-select");
  modeSelect.setAttribute("data-testid", "setting-mode");
  modeSelect.setAttribute("aria-label", "Game Mode");
  const optClassic = createEl(doc, "option", "", "Classic");
  optClassic.value = "classic";
  const optShowcase = createEl(doc, "option", "", "Showcase");
  optShowcase.value = "showcase";
  modeSelect.append(optClassic, optShowcase);
  modePanel.append(modeLabel, modeSelect);

  // Renderer Selector (Retro / Modern)
  const rendererPanel = createEl(doc, "label", "mac-hud-panel mac-mode-row");
  const rendererLabel = createEl(doc, "span", "mac-hud-label", "RENDER");
  const rendererSelect = createEl(doc, "select", "mac-select mac-mode-select");
  rendererSelect.setAttribute("data-testid", "setting-renderer");
  rendererSelect.setAttribute("aria-label", "Renderer");
  const optRetro = createEl(doc, "option", "", "Retro");
  optRetro.value = "retro";
  const optModern = createEl(doc, "option", "", "Modern");
  optModern.value = "modern";
  rendererSelect.append(optRetro, optModern);
  rendererPanel.append(rendererLabel, rendererSelect);

  // Kraken HP Panel (shown only on Showcase boss Arena)
  const bossPanel = createEl(doc, "div", "mac-hud-panel mac-boss-panel");
  bossPanel.setAttribute("data-testid", "hud-boss-panel");
  bossPanel.hidden = true;
  const bossLabel = createEl(doc, "div", "mac-hud-label", "KRAKEN HP");
  const bossValueEl = createEl(doc, "div", "mac-hud-value", "3/3");
  bossValueEl.setAttribute("data-testid", "hud-boss-hp");
  bossPanel.append(bossLabel, bossValueEl);

  // Sidebar Action Buttons
  const actionsBox = createEl(doc, "div", "mac-hud-actions");
  const pauseBtn = createEl(doc, "button", "mac-button", "Pause");
  pauseBtn.type = "button";
  pauseBtn.setAttribute("data-testid", "btn-pause");
  pauseBtn.setAttribute("aria-pressed", "false");

  const muteBtn = createEl(doc, "button", "mac-button", "Mute");
  muteBtn.type = "button";
  muteBtn.setAttribute("data-testid", "btn-mute");
  muteBtn.setAttribute("aria-pressed", "false");

  const settingsBtn = createEl(doc, "button", "mac-button", "Settings");
  settingsBtn.type = "button";
  settingsBtn.setAttribute("data-testid", "btn-settings");
  settingsBtn.setAttribute("aria-expanded", "false");

  const restartBtn = createEl(doc, "button", "mac-button", "New Run");
  restartBtn.type = "button";
  restartBtn.setAttribute("data-testid", "btn-restart");

  const replayBtn = createEl(
    doc,
    "button",
    "mac-button mac-button--wide",
    "Replay",
  );
  replayBtn.type = "button";
  replayBtn.setAttribute("data-testid", "btn-replay");
  replayBtn.setAttribute("aria-expanded", "false");

  actionsBox.append(pauseBtn, muteBtn, settingsBtn, restartBtn, replayBtn);

  // Collapsible Classic Mac Replay Utility Drawer
  const replayDrawer = createEl(
    doc,
    "section",
    "mac-replay-drawer mac-replay-drawer--hidden",
  );
  replayDrawer.setAttribute("data-testid", "replay-drawer");
  replayDrawer.setAttribute("aria-label", "Replay Controls");

  const replayActions = createEl(doc, "div", "mac-replay-actions");
  const exportReplayBtn = createEl(doc, "button", "mac-button", "Export");
  exportReplayBtn.type = "button";
  exportReplayBtn.setAttribute("data-testid", "btn-export-replay");
  exportReplayBtn.setAttribute("aria-label", "Export Replay");

  const loadReplayBtn = createEl(doc, "button", "mac-button", "Load");
  loadReplayBtn.type = "button";
  loadReplayBtn.setAttribute("data-testid", "btn-load-replay");
  loadReplayBtn.setAttribute("aria-label", "Load Replay");

  const replayFileInput = createEl(doc, "input", "mac-replay-file-input");
  replayFileInput.type = "file";
  replayFileInput.accept = ".json,.replay.json,application/json";
  replayFileInput.hidden = true;
  replayFileInput.setAttribute("data-testid", "replay-file-input");

  replayActions.append(exportReplayBtn, loadReplayBtn, replayFileInput);

  const replaySpeedRow = createEl(doc, "div", "mac-setting-row");
  const replaySpeedLabel = createEl(doc, "span", "mac-setting-label", "Speed");
  const replaySpeedGroup = createEl(doc, "div", "mac-replay-speeds");
  const replaySpeedButtons = new Map<ReplaySpeed, HTMLButtonElement>();
  for (const speed of [1, 2, 4] as const) {
    const btn = createEl(
      doc,
      "button",
      "mac-button mac-replay-speed-btn",
      `${String(speed)}×`,
    );
    btn.type = "button";
    btn.setAttribute("data-testid", `replay-speed-${String(speed)}`);
    btn.setAttribute("aria-pressed", speed === 1 ? "true" : "false");
    replaySpeedButtons.set(speed, btn);
    replaySpeedGroup.append(btn);
  }
  replaySpeedRow.append(replaySpeedLabel, replaySpeedGroup);

  const stopReplayBtn = createEl(doc, "button", "mac-button", "Stop Replay");
  stopReplayBtn.type = "button";
  stopReplayBtn.hidden = true;
  stopReplayBtn.setAttribute("data-testid", "btn-stop-replay");

  const replayStatusEl = createEl(doc, "div", "mac-replay-status", "Live run");
  replayStatusEl.setAttribute("data-testid", "replay-status");
  replayStatusEl.setAttribute("role", "status");
  replayStatusEl.setAttribute("aria-live", "polite");

  replayDrawer.append(
    replayActions,
    replaySpeedRow,
    stopReplayBtn,
    replayStatusEl,
  );

  const agentToggleBtn = createEl(
    doc,
    "button",
    "mac-button mac-agent-toggle-btn",
    "Agent Run",
  );
  agentToggleBtn.type = "button";
  agentToggleBtn.setAttribute("data-testid", "btn-agent");
  agentToggleBtn.setAttribute("aria-expanded", "false");

  // Collapsible Classic Mac Utility / Settings Palette
  const settingsDrawer = createEl(
    doc,
    "section",
    "mac-settings-drawer mac-settings-drawer--hidden",
  );
  settingsDrawer.setAttribute("data-testid", "settings-drawer");
  settingsDrawer.setAttribute("aria-label", "Classic Mac Settings");

  const cameraRow = createEl(doc, "label", "mac-setting-row");
  const cameraText = createEl(doc, "span", "mac-setting-label", "Camera");
  const cameraSelect = createEl(doc, "select", "mac-select");
  cameraSelect.setAttribute("data-testid", "setting-camera");
  cameraSelect.setAttribute("aria-label", "Camera Mode");
  const optCamDiorama = createEl(doc, "option", "", "Diorama");
  optCamDiorama.value = "diorama";
  const optCamOverhead = createEl(doc, "option", "", "Overhead");
  optCamOverhead.value = "overhead";
  cameraSelect.append(optCamDiorama, optCamOverhead);
  cameraRow.append(cameraText, cameraSelect);

  const qualityRow = createEl(doc, "label", "mac-setting-row");
  const qualityText = createEl(doc, "span", "mac-setting-label", "Quality");
  const qualitySelect = createEl(doc, "select", "mac-select");
  qualitySelect.setAttribute("data-testid", "setting-quality");
  qualitySelect.setAttribute("aria-label", "Render Quality");
  const optQualHigh = createEl(doc, "option", "", "High");
  optQualHigh.value = "high";
  const optQualBalanced = createEl(doc, "option", "", "Balanced");
  optQualBalanced.value = "balanced";
  qualitySelect.append(optQualHigh, optQualBalanced);
  qualityRow.append(qualityText, qualitySelect);

  const scalingRow = createEl(doc, "label", "mac-setting-row");
  const scalingText = createEl(doc, "span", "mac-setting-label", "Zoom");
  const scalingSelect = createEl(doc, "select", "mac-select");
  scalingSelect.setAttribute("data-testid", "setting-scaling");
  const optInt = createEl(doc, "option", "", "Integer");
  optInt.value = "integer";
  const optFit = createEl(doc, "option", "", "Fit");
  optFit.value = "fit";
  scalingSelect.append(optInt, optFit);
  scalingRow.append(scalingText, scalingSelect);

  const scanlinesRow = createEl(doc, "label", "mac-setting-row");
  const scanlinesText = createEl(doc, "span", "mac-setting-label", "Scanlines");
  const scanlinesInput = createEl(doc, "input", "mac-checkbox");
  scanlinesInput.type = "checkbox";
  scanlinesInput.setAttribute("data-testid", "setting-scanlines");
  scanlinesRow.append(scanlinesText, scanlinesInput);

  const motionRow = createEl(doc, "label", "mac-setting-row");
  const motionText = createEl(doc, "span", "mac-setting-label", "Motion");
  const motionSelect = createEl(doc, "select", "mac-select");
  motionSelect.setAttribute("data-testid", "setting-motion");
  const optMotionAuto = createEl(doc, "option", "", "Auto");
  optMotionAuto.value = "auto";
  const optMotionOff = createEl(doc, "option", "", "Full");
  optMotionOff.value = "off";
  const optMotionOn = createEl(doc, "option", "", "Reduced");
  optMotionOn.value = "on";
  motionSelect.append(optMotionAuto, optMotionOff, optMotionOn);
  motionRow.append(motionText, motionSelect);

  const createRangeRow = (
    label: string,
    testId: string,
  ): { readonly row: HTMLLabelElement; readonly input: HTMLInputElement } => {
    const row = createEl(doc, "label", "mac-setting-row");
    const text = createEl(doc, "span", "mac-setting-label", label);
    const input = createEl(doc, "input", "mac-range");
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
    cameraRow,
    qualityRow,
    scalingRow,
    scanlinesRow,
    motionRow,
    masterRange.row,
    musicRange.row,
    sfxRange.row,
  );

  sidebar.append(
    modePanel,
    rendererPanel,
    scorePanel.panel,
    highScorePanel.panel,
    livesPanel.panel,
    pearlPanel,
    bonusPanel.panel,
    stagePanel,
    bossPanel,
    timePanel,
    actionsBox,
    agentToggleBtn,
    replayDrawer,
    settingsDrawer,
  );

  // Collapsible Classic Mac Agent Run Utility Palette
  const agentDrawer = createEl(
    doc,
    "section",
    "mac-agent-drawer mac-agent-drawer--hidden",
  );
  agentDrawer.setAttribute("data-testid", "agent-drawer");
  agentDrawer.setAttribute("aria-label", "Agent Run Controls");

  const agentHeader = createEl(doc, "div", "mac-agent-header");
  const agentTitle = createEl(doc, "span", "mac-agent-title", "AGENT RUN");
  const agentStatusEl = createEl(
    doc,
    "span",
    "mac-agent-status-badge",
    "Human Control",
  );
  agentStatusEl.setAttribute("data-testid", "agent-status");
  agentHeader.append(agentTitle, agentStatusEl);

  const agentHealthEl = createEl(
    doc,
    "div",
    "mac-agent-health",
    "BFF: Local Proxy",
  );
  agentHealthEl.setAttribute("data-testid", "agent-health-status");

  // Pinned Model Picker
  const modelRow = createEl(doc, "label", "mac-agent-field");
  const modelLabel = createEl(doc, "span", "mac-setting-label", "Model");
  const modelSelect = createEl(doc, "select", "mac-select mac-agent-select");
  modelSelect.setAttribute("data-testid", "agent-model");
  for (const modelId of PINNED_AGENT_MODELS) {
    const opt = createEl(doc, "option", "", modelId);
    opt.value = modelId;
    modelSelect.append(opt);
  }
  modelRow.append(modelLabel, modelSelect);

  // Reasoning effort & USD cap row
  const reasoningRow = createEl(doc, "label", "mac-agent-field");
  const reasoningLabel = createEl(
    doc,
    "span",
    "mac-setting-label",
    "Reasoning",
  );
  const reasoningSelect = createEl(
    doc,
    "select",
    "mac-select mac-agent-select",
  );
  reasoningSelect.setAttribute("data-testid", "agent-reasoning");
  for (const effort of AGENT_REASONING_EFFORTS) {
    const opt = createEl(doc, "option", "", effort);
    opt.value = effort;
    reasoningSelect.append(opt);
  }
  reasoningRow.append(reasoningLabel, reasoningSelect);

  // Pacing Toggle
  const pacingRow = createEl(doc, "div", "mac-agent-field");
  const pacingLabel = createEl(doc, "span", "mac-setting-label", "Pacing");
  const pacingGroup = createEl(doc, "div", "mac-agent-segmented");
  const tacticalBtn = createEl(doc, "button", "mac-button", "Tactical");
  tacticalBtn.type = "button";
  tacticalBtn.setAttribute("data-testid", "agent-pacing-tactical");
  tacticalBtn.setAttribute("aria-pressed", "true");
  const arcadeBtn = createEl(doc, "button", "mac-button", "Arcade Live");
  arcadeBtn.type = "button";
  arcadeBtn.setAttribute("data-testid", "agent-pacing-arcade");
  arcadeBtn.setAttribute("aria-pressed", "false");
  pacingGroup.append(tacticalBtn, arcadeBtn);
  pacingRow.append(pacingLabel, pacingGroup);

  // Per-Run USD Cap
  const capRow = createEl(doc, "label", "mac-agent-field");
  const capHead = createEl(doc, "div", "mac-stage-row");
  const capLabel = createEl(doc, "span", "mac-setting-label", "Run USD Cap");
  const capValueEl = createEl(doc, "span", "mac-agent-cap-val", "$0.25");
  capValueEl.setAttribute("data-testid", "agent-max-usd-value");
  capHead.append(capLabel, capValueEl);
  const capInput = createEl(doc, "input", "mac-range mac-agent-cap-range");
  capInput.type = "range";
  capInput.min = "0.05";
  capInput.max = "1.00";
  capInput.step = "0.05";
  capInput.value = "0.25";
  capInput.setAttribute("data-testid", "agent-max-usd");
  capRow.append(capHead, capInput);

  // Strategy Prompt + Presets
  const promptField = createEl(doc, "div", "mac-agent-field");
  const promptHead = createEl(doc, "div", "mac-stage-row");
  const promptLabel = createEl(
    doc,
    "span",
    "mac-setting-label",
    "Strategy Prompt",
  );
  const presetSelect = createEl(doc, "select", "mac-select mac-agent-preset");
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

  const strategyTextarea = createEl(doc, "textarea", "mac-agent-textarea");
  strategyTextarea.rows = 3;
  strategyTextarea.maxLength = MAX_STRATEGY_PROMPT_LENGTH;
  strategyTextarea.setAttribute("data-testid", "agent-strategy-prompt");
  strategyTextarea.setAttribute("aria-label", "Strategy Prompt");
  promptField.append(promptHead, strategyTextarea);

  // Agent Execution Buttons
  const agentControls = createEl(doc, "div", "mac-agent-controls");
  const startAgentBtn = createEl(doc, "button", "mac-button", "Start Agent");
  startAgentBtn.type = "button";
  startAgentBtn.setAttribute("data-testid", "agent-start");

  const pauseAgentBtn = createEl(doc, "button", "mac-button", "Pause");
  pauseAgentBtn.type = "button";
  pauseAgentBtn.setAttribute("data-testid", "agent-pause");
  pauseAgentBtn.setAttribute("aria-pressed", "false");

  const stepAgentBtn = createEl(doc, "button", "mac-button", "Step");
  stepAgentBtn.type = "button";
  stepAgentBtn.setAttribute("data-testid", "agent-step");

  const stopAgentBtn = createEl(doc, "button", "mac-button", "Stop");
  stopAgentBtn.type = "button";
  stopAgentBtn.setAttribute("data-testid", "agent-stop");

  agentControls.append(
    startAgentBtn,
    pauseAgentBtn,
    stepAgentBtn,
    stopAgentBtn,
  );

  const takeOverBtn = createEl(
    doc,
    "button",
    "mac-button mac-agent-takeover",
    "Take Over (Human)",
  );
  takeOverBtn.type = "button";
  takeOverBtn.setAttribute("data-testid", "agent-takeover");

  // Live Telemetry (textContent-only!)
  const telemetryPanel = createEl(doc, "div", "mac-agent-telemetry");
  const metricsRow = createEl(doc, "div", "mac-agent-metrics");
  const spendEl = createEl(doc, "span", "mac-agent-metric", "$0.0000 / $0.25");
  spendEl.setAttribute("data-testid", "agent-spend");
  const latencyEl = createEl(doc, "span", "mac-agent-metric", "--");
  latencyEl.setAttribute("data-testid", "agent-latency");
  const decisionsEl = createEl(doc, "span", "mac-agent-metric", "0");
  decisionsEl.setAttribute("data-testid", "agent-decisions");
  metricsRow.append(spendEl, latencyEl, decisionsEl);

  const haltReasonEl = createEl(doc, "div", "mac-agent-halt");
  haltReasonEl.setAttribute("data-testid", "agent-halt-reason");
  haltReasonEl.hidden = true;

  const thoughtLabel = createEl(doc, "div", "mac-hud-label", "THOUGHT");
  const thoughtEl = createEl(
    doc,
    "div",
    "mac-agent-thought",
    "No active plan yet.",
  );
  thoughtEl.setAttribute("data-testid", "agent-thought");

  const planLabel = createEl(doc, "div", "mac-hud-label", "ACTIVE PLAN");
  const planListEl = createEl(doc, "ol", "mac-agent-plan-list");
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

  body.append(arenaColumn, sidebar, agentDrawer);
  windowFrame.append(titleBar, body);
  desktop.append(windowFrame);
  container.replaceChildren(desktop);

  let settingsOpen = false;
  const setSettingsOpen = (open: boolean): void => {
    settingsOpen = open;
    settingsDrawer.classList.toggle("mac-settings-drawer--hidden", !open);
    settingsBtn.setAttribute("aria-expanded", open ? "true" : "false");
  };

  let agentDrawerOpen = false;
  const setAgentDrawerOpen = (open: boolean): void => {
    agentDrawerOpen = open;
    agentDrawer.classList.toggle("mac-agent-drawer--hidden", !open);
    windowFrame.classList.toggle("mac-window--agent-open", open);
    agentToggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
    agentToggleBtn.setAttribute("aria-pressed", open ? "true" : "false");
  };

  let replayOpen = false;
  const setReplayOpen = (open: boolean): void => {
    replayOpen = open;
    replayDrawer.classList.toggle("mac-replay-drawer--hidden", !open);
    replayBtn.setAttribute("aria-expanded", open ? "true" : "false");
  };

  const onPauseClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, pauseBtn);
    callbacks.onTogglePause?.();
  };
  const onMuteClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, muteBtn);
    callbacks.onToggleMute?.();
  };
  const onSettingsClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, settingsBtn);
    setSettingsOpen(!settingsOpen);
  };
  const onSettingsBoxClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, settingsBox);
    setSettingsOpen(!settingsOpen);
  };
  const onRestartClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, restartBtn);
    callbacks.onRestartRun?.();
  };
  const onCloseBoxClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, closeBox);
    callbacks.onRestartRun?.();
  };
  const onBannerActionClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, bannerAction);
    callbacks.onBannerAction?.();
  };
  const onAgentToggleClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, agentToggleBtn);
    const next = !agentDrawerOpen;
    setAgentDrawerOpen(next);
    callbacks.onToggleAgentDrawer?.(next);
  };
  const onAgentStartClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, startAgentBtn);
    callbacks.onAgentStart?.();
  };
  const onAgentPauseClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, pauseAgentBtn);
    callbacks.onAgentPauseToggle?.();
  };
  const onAgentStepClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, stepAgentBtn);
    callbacks.onAgentStep?.();
  };
  const onAgentStopClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, stopAgentBtn);
    callbacks.onAgentStop?.();
  };
  const onAgentTakeOverClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, takeOverBtn);
    blurFocusedElement(doc);
    callbacks.onAgentTakeOver?.();
  };
  const onTacticalClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, tacticalBtn);
    callbacks.onAgentChangePacing?.("tactical");
  };
  const onArcadeClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, arcadeBtn);
    callbacks.onAgentChangePacing?.("arcade_live");
  };
  const onReplayToggleClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, replayBtn);
    setReplayOpen(!replayOpen);
  };
  const onExportReplayClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, exportReplayBtn);
    callbacks.onExportReplay?.();
  };
  const onLoadReplayClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, loadReplayBtn);
    replayFileInput.click();
  };
  const onStopReplayClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, stopReplayBtn);
    callbacks.onStopReplay?.();
  };
  const handleReplayFileChange = async (): Promise<void> => {
    const file = replayFileInput.files?.[0];
    replayFileInput.value = "";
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
  const onReplayFileChange = (): void => {
    void handleReplayFileChange();
  };

  let activePointerRange: HTMLInputElement | null = null;
  const cleanupSettingsListeners: (() => void)[] = [];

  const onArenaPointerDown = (): void => {
    blurFocusedElement(doc);
  };
  const onScanlinesClick = (ev: MouseEvent): void => {
    blurOnPointerClick(ev, scanlinesInput);
  };
  const onDocumentPointerUp = (): void => {
    if (activePointerRange !== null) {
      const target = activePointerRange;
      activePointerRange = null;
      target.blur();
    }
  };

  const bindPointerBlurOnChange = (
    pointerTarget: HTMLElement,
    control: HTMLElement,
    onChangeValue: () => void,
  ): void => {
    let pointerOrigin = false;
    const onPointerDown = (): void => {
      pointerOrigin = true;
    };
    const onKeyDown = (): void => {
      pointerOrigin = false;
    };
    const onChange = (): void => {
      onChangeValue();
      if (pointerOrigin) {
        pointerOrigin = false;
        control.blur();
      }
    };
    pointerTarget.addEventListener("pointerdown", onPointerDown);
    control.addEventListener("keydown", onKeyDown);
    control.addEventListener("change", onChange);
    cleanupSettingsListeners.push(() => {
      pointerTarget.removeEventListener("pointerdown", onPointerDown);
      control.removeEventListener("keydown", onKeyDown);
      control.removeEventListener("change", onChange);
    });
  };

  const bindRangeControl = (
    row: HTMLLabelElement,
    input: HTMLInputElement,
    onRawValue: (value: number) => void,
  ): void => {
    const onPointerDown = (): void => {
      activePointerRange = input;
    };
    const onKeyDown = (): void => {
      if (activePointerRange === input) {
        activePointerRange = null;
      }
    };
    const onInput = (): void => {
      onRawValue(Number(input.value));
    };
    const onChange = (): void => {
      onRawValue(Number(input.value));
      if (activePointerRange === input) {
        activePointerRange = null;
        input.blur();
      }
    };
    row.addEventListener("pointerdown", onPointerDown);
    input.addEventListener("keydown", onKeyDown);
    input.addEventListener("input", onInput);
    input.addEventListener("change", onChange);
    cleanupSettingsListeners.push(() => {
      row.removeEventListener("pointerdown", onPointerDown);
      input.removeEventListener("keydown", onKeyDown);
      input.removeEventListener("input", onInput);
      input.removeEventListener("change", onChange);
    });
  };

  const onStrategyInput = (): void => {
    const val = strategyTextarea.value;
    presetSelect.value = findPresetIdForPrompt(val);
    callbacks.onAgentChangeStrategyPrompt?.(val);
  };

  arenaBevel.addEventListener("pointerdown", onArenaPointerDown);
  pauseBtn.addEventListener("click", onPauseClick);
  muteBtn.addEventListener("click", onMuteClick);
  settingsBtn.addEventListener("click", onSettingsClick);
  settingsBox.addEventListener("click", onSettingsBoxClick);
  restartBtn.addEventListener("click", onRestartClick);
  closeBox.addEventListener("click", onCloseBoxClick);
  bannerAction.addEventListener("click", onBannerActionClick);
  agentToggleBtn.addEventListener("click", onAgentToggleClick);

  startAgentBtn.addEventListener("click", onAgentStartClick);
  pauseAgentBtn.addEventListener("click", onAgentPauseClick);
  stepAgentBtn.addEventListener("click", onAgentStepClick);
  stopAgentBtn.addEventListener("click", onAgentStopClick);
  takeOverBtn.addEventListener("click", onAgentTakeOverClick);
  tacticalBtn.addEventListener("click", onTacticalClick);
  arcadeBtn.addEventListener("click", onArcadeClick);
  strategyTextarea.addEventListener("input", onStrategyInput);
  replayBtn.addEventListener("click", onReplayToggleClick);
  exportReplayBtn.addEventListener("click", onExportReplayClick);
  loadReplayBtn.addEventListener("click", onLoadReplayClick);
  stopReplayBtn.addEventListener("click", onStopReplayClick);
  replayFileInput.addEventListener("change", onReplayFileChange);

  for (const [speed, btn] of replaySpeedButtons.entries()) {
    const onSpeedClick = (ev: MouseEvent): void => {
      blurOnPointerClick(ev, btn);
      callbacks.onChangeReplaySpeed?.(speed);
    };
    btn.addEventListener("click", onSpeedClick);
    cleanupSettingsListeners.push(() => {
      btn.removeEventListener("click", onSpeedClick);
    });
  }

  bindPointerBlurOnChange(modeSelect, modeSelect, () => {
    const mode: GameMode =
      modeSelect.value === "showcase" ? "showcase" : "classic";
    callbacks.onSelectMode?.(mode);
  });
  bindPointerBlurOnChange(rendererSelect, rendererSelect, () => {
    const kind: RendererKind =
      rendererSelect.value === "modern" ? "modern" : "retro";
    callbacks.onSelectRenderer?.(kind);
  });
  bindPointerBlurOnChange(cameraSelect, cameraSelect, () => {
    const cameraMode =
      cameraSelect.value === "overhead" ? "overhead" : "diorama";
    callbacks.onChangeSettings?.({ cameraMode });
  });
  bindPointerBlurOnChange(qualitySelect, qualitySelect, () => {
    const quality = qualitySelect.value === "balanced" ? "balanced" : "high";
    callbacks.onChangeSettings?.({ quality });
  });
  bindPointerBlurOnChange(scalingSelect, scalingSelect, () => {
    const val = scalingSelect.value === "fit" ? "fit" : "integer";
    callbacks.onChangeSettings?.({ scaling: val });
  });
  scanlinesInput.addEventListener("click", onScanlinesClick);
  bindPointerBlurOnChange(scanlinesRow, scanlinesInput, () => {
    callbacks.onChangeSettings?.({ scanlines: scanlinesInput.checked });
  });
  bindPointerBlurOnChange(motionSelect, motionSelect, () => {
    const raw = motionSelect.value;
    const reducedMotion: ReducedMotionPreference =
      raw === "on" || raw === "off" ? raw : "auto";
    callbacks.onChangeSettings?.({ reducedMotion });
  });
  bindRangeControl(masterRange.row, masterRange.input, (val) => {
    callbacks.onChangeSettings?.({ masterVolume: val / 100 });
  });
  bindRangeControl(musicRange.row, musicRange.input, (val) => {
    callbacks.onChangeSettings?.({ musicVolume: val / 100 });
  });
  bindRangeControl(sfxRange.row, sfxRange.input, (val) => {
    callbacks.onChangeSettings?.({ sfxVolume: val / 100 });
  });

  bindPointerBlurOnChange(modelSelect, modelSelect, () => {
    if (isPinnedModel(modelSelect.value)) {
      callbacks.onAgentChangeModel?.(modelSelect.value);
    }
  });
  bindPointerBlurOnChange(reasoningSelect, reasoningSelect, () => {
    if (isReasoningEffort(reasoningSelect.value)) {
      callbacks.onAgentChangeReasoning?.(reasoningSelect.value);
    }
  });
  bindPointerBlurOnChange(presetSelect, presetSelect, () => {
    const matched = AGENT_STRATEGY_PRESETS.find(
      (p) => p.id === presetSelect.value,
    );
    if (matched !== undefined) {
      strategyTextarea.value = matched.prompt;
      callbacks.onAgentChangeStrategyPrompt?.(matched.prompt);
    }
  });
  bindRangeControl(capRow, capInput, (val) => {
    callbacks.onAgentChangeMaxRunUsd?.(val);
  });

  doc.addEventListener("pointerup", onDocumentPointerUp);
  doc.addEventListener("pointercancel", onDocumentPointerUp);

  const updateAgentHud = (snapshot: AgentHudSnapshot): void => {
    agentStatusEl.textContent = snapshot.statusLabel;
    agentStatusEl.setAttribute("data-agent-status", snapshot.status);
    agentHealthEl.textContent = snapshot.healthText;
    agentHealthEl.classList.toggle(
      "mac-agent-health--warn",
      snapshot.healthConfigured === false,
    );

    modelSelect.value = snapshot.model;
    reasoningSelect.value = snapshot.reasoningEffort;

    tacticalBtn.setAttribute(
      "aria-pressed",
      snapshot.pacing === "tactical" ? "true" : "false",
    );
    arcadeBtn.setAttribute(
      "aria-pressed",
      snapshot.pacing === "arcade_live" ? "true" : "false",
    );

    capInput.value = snapshot.maxRunUsd.toFixed(2);
    capValueEl.textContent = snapshot.maxRunUsdText;

    if (
      doc.activeElement !== strategyTextarea &&
      strategyTextarea.value !== snapshot.strategyPrompt
    ) {
      strategyTextarea.value = snapshot.strategyPrompt;
    }
    presetSelect.value = findPresetIdForPrompt(strategyTextarea.value);

    startAgentBtn.disabled = !snapshot.canStart;
    pauseAgentBtn.disabled = !snapshot.canPauseResume;
    pauseAgentBtn.textContent = snapshot.pauseResumeLabel;
    pauseAgentBtn.setAttribute(
      "aria-pressed",
      snapshot.agentPaused ? "true" : "false",
    );
    stepAgentBtn.disabled = !snapshot.canStep;
    stopAgentBtn.disabled = !snapshot.canStop;
    takeOverBtn.disabled = !snapshot.canTakeOver;
    takeOverBtn.classList.toggle(
      "mac-agent-takeover--alert",
      snapshot.requiresHumanTakeover,
    );

    spendEl.textContent = snapshot.spendText;
    latencyEl.textContent = snapshot.latencyText;
    decisionsEl.textContent = snapshot.decisionsText;

    haltReasonEl.hidden = snapshot.haltReason === null;
    haltReasonEl.textContent = snapshot.haltReason ?? "";

    thoughtEl.textContent = snapshot.thoughtText;

    if (snapshot.planSteps.length === 0) {
      const emptyLi = createEl(
        doc,
        "li",
        "mac-agent-plan-empty",
        "No planned actions",
      );
      planListEl.replaceChildren(emptyLi);
    } else {
      const items = snapshot.planSteps.map((step) =>
        createEl(
          doc,
          "li",
          step.active
            ? "mac-agent-plan-step mac-agent-plan-step--active"
            : "mac-agent-plan-step",
          step.label,
        ),
      );
      planListEl.replaceChildren(...items);
    }
  };

  updateAgentHud(createDefaultAgentHudSnapshot());

  return {
    root: desktop,
    arenaMount: arenaStage,
    updateHud(snapshot: HudSnapshot): void {
      modeSelect.value = snapshot.mode;
      scorePanel.valueEl.textContent = snapshot.scoreText;
      highScorePanel.valueEl.textContent = snapshot.highScoreText;
      livesPanel.valueEl.textContent = snapshot.livesText;
      bonusPanel.valueEl.textContent = snapshot.bonusMultiplierText;
      actEl.textContent = snapshot.actLabel;
      levelEl.textContent = snapshot.levelLabel;
      levelNameEl.textContent = snapshot.levelName;
      if (snapshot.boss === null) {
        bossPanel.hidden = true;
      } else {
        bossPanel.hidden = false;
        bossValueEl.textContent = snapshot.boss.shielded
          ? `${String(snapshot.boss.hp)}/${String(snapshot.boss.maxHp)} SHIELD`
          : `${String(snapshot.boss.hp)}/${String(snapshot.boss.maxHp)}`;
      }
      timeValueEl.textContent = snapshot.timeText;
      timeFill.style.width = `${String(snapshot.timePercent)}%`;
      timePanel.classList.toggle("mac-hud-panel--urgent", snapshot.lowTime);

      for (const slot of snapshot.pearlSlots) {
        const chip = pearlSlotEls.get(slot.letter);
        if (chip !== undefined) {
          chip.classList.toggle("mac-pearl-chip--collected", slot.collected);
        }
      }

      pauseBtn.textContent = snapshot.paused ? "Resume" : "Pause";
      pauseBtn.setAttribute("aria-pressed", snapshot.paused ? "true" : "false");

      muteBtn.textContent = snapshot.muted ? "Unmute" : "Mute";
      muteBtn.setAttribute("aria-pressed", snapshot.muted ? "true" : "false");

      banner.className =
        snapshot.banner.position === "none"
          ? "mac-banner mac-banner--hidden"
          : `mac-banner mac-banner--${snapshot.banner.position}`;
      banner.setAttribute("data-banner-kind", snapshot.banner.kind);
      bannerTitle.textContent = snapshot.banner.title;
      bannerSubtitle.textContent = snapshot.banner.subtitle;
      bannerAction.hidden = !snapshot.banner.showAction;
      bannerAction.textContent = snapshot.banner.actionLabel;
    },
    updateAgentHud,
    updateSettings(settings: ShellUiSettings): void {
      rendererSelect.value = settings.renderer ?? "retro";
      cameraSelect.value = settings.cameraMode ?? "diorama";
      qualitySelect.value = settings.quality ?? "high";
      scalingSelect.value = settings.scaling;
      scanlinesInput.checked = settings.scanlines;
      motionSelect.value = settings.reducedMotion;
      masterRange.input.value = String(Math.round(settings.masterVolume * 100));
      musicRange.input.value = String(Math.round(settings.musicVolume * 100));
      sfxRange.input.value = String(Math.round(settings.sfxVolume * 100));
    },
    updateReplay(replay: ReplayUiState): void {
      stopReplayBtn.hidden = !replay.active;
      replayStatusEl.textContent = replay.statusText;
      for (const [speed, btn] of replaySpeedButtons.entries()) {
        btn.setAttribute(
          "aria-pressed",
          speed === replay.speed ? "true" : "false",
        );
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
    dispose(): void {
      arenaBevel.removeEventListener("pointerdown", onArenaPointerDown);
      pauseBtn.removeEventListener("click", onPauseClick);
      muteBtn.removeEventListener("click", onMuteClick);
      settingsBtn.removeEventListener("click", onSettingsClick);
      settingsBox.removeEventListener("click", onSettingsBoxClick);
      restartBtn.removeEventListener("click", onRestartClick);
      closeBox.removeEventListener("click", onCloseBoxClick);
      bannerAction.removeEventListener("click", onBannerActionClick);
      agentToggleBtn.removeEventListener("click", onAgentToggleClick);
      startAgentBtn.removeEventListener("click", onAgentStartClick);
      pauseAgentBtn.removeEventListener("click", onAgentPauseClick);
      stepAgentBtn.removeEventListener("click", onAgentStepClick);
      stopAgentBtn.removeEventListener("click", onAgentStopClick);
      takeOverBtn.removeEventListener("click", onAgentTakeOverClick);
      tacticalBtn.removeEventListener("click", onTacticalClick);
      arcadeBtn.removeEventListener("click", onArcadeClick);
      strategyTextarea.removeEventListener("input", onStrategyInput);
      replayBtn.removeEventListener("click", onReplayToggleClick);
      exportReplayBtn.removeEventListener("click", onExportReplayClick);
      loadReplayBtn.removeEventListener("click", onLoadReplayClick);
      stopReplayBtn.removeEventListener("click", onStopReplayClick);
      replayFileInput.removeEventListener("change", onReplayFileChange);
      scanlinesInput.removeEventListener("click", onScanlinesClick);
      for (const cleanup of cleanupSettingsListeners) {
        cleanup();
      }
      doc.removeEventListener("pointerup", onDocumentPointerUp);
      doc.removeEventListener("pointercancel", onDocumentPointerUp);
      container.replaceChildren();
    },
  };
}
