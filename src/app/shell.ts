import { getSimBootstrapInfo } from "../sim/index.js";
import type { HudSnapshot } from "./hudState.js";

export type ReducedMotionPreference = "auto" | "on" | "off";

export interface ShellUiSettings {
  readonly scaling: "integer" | "fit";
  readonly scanlines: boolean;
  readonly reducedMotion: ReducedMotionPreference;
  readonly masterVolume: number;
  readonly musicVolume: number;
  readonly sfxVolume: number;
}

export interface ClassicMacShellCallbacks {
  readonly onTogglePause?: () => void;
  readonly onToggleMute?: () => void;
  readonly onRestartRun?: () => void;
  readonly onBannerAction?: () => void;
  readonly onChangeSettings?: (patch: Partial<ShellUiSettings>) => void;
}

export interface ClassicMacShellHandle {
  readonly root: HTMLElement;
  readonly arenaMount: HTMLElement;
  updateHud(snapshot: HudSnapshot): void;
  updateSettings(settings: ShellUiSettings): void;
  setSettingsOpen(open: boolean): void;
  isSettingsOpen(): boolean;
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

/**
 * Mount the 1996 Classic Mac OS 7 beveled window shell and 156 px right-hand HUD sidebar.
 * Uses textContent-only DOM mutations for XSS safety.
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

  // Window body: left Arena viewport + right 156 px HUD sidebar.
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
    "Arrows / WASD: Move · Space / Z: Push · P: Pause · M: Mute",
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

  actionsBox.append(pauseBtn, muteBtn, settingsBtn, restartBtn);

  // Collapsible Classic Mac Utility / Settings Palette
  const settingsDrawer = createEl(
    doc,
    "section",
    "mac-settings-drawer mac-settings-drawer--hidden",
  );
  settingsDrawer.setAttribute("data-testid", "settings-drawer");
  settingsDrawer.setAttribute("aria-label", "Classic Mac Settings");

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
    scalingRow,
    scanlinesRow,
    motionRow,
    masterRange.row,
    musicRange.row,
    sfxRange.row,
  );

  sidebar.append(
    scorePanel.panel,
    highScorePanel.panel,
    livesPanel.panel,
    pearlPanel,
    bonusPanel.panel,
    stagePanel,
    timePanel,
    actionsBox,
    settingsDrawer,
  );

  body.append(arenaColumn, sidebar);
  windowFrame.append(titleBar, body);
  desktop.append(windowFrame);
  container.replaceChildren(desktop);

  let settingsOpen = false;
  const setSettingsOpen = (open: boolean): void => {
    settingsOpen = open;
    settingsDrawer.classList.toggle("mac-settings-drawer--hidden", !open);
    settingsBtn.setAttribute("aria-expanded", open ? "true" : "false");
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
    onValue: (normalized: number) => void,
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
      onValue(Number(input.value) / 100);
    };
    const onChange = (): void => {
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

  arenaBevel.addEventListener("pointerdown", onArenaPointerDown);
  pauseBtn.addEventListener("click", onPauseClick);
  muteBtn.addEventListener("click", onMuteClick);
  settingsBtn.addEventListener("click", onSettingsClick);
  settingsBox.addEventListener("click", onSettingsBoxClick);
  restartBtn.addEventListener("click", onRestartClick);
  closeBox.addEventListener("click", onCloseBoxClick);
  bannerAction.addEventListener("click", onBannerActionClick);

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
  bindRangeControl(masterRange.row, masterRange.input, (masterVolume) => {
    callbacks.onChangeSettings?.({ masterVolume });
  });
  bindRangeControl(musicRange.row, musicRange.input, (musicVolume) => {
    callbacks.onChangeSettings?.({ musicVolume });
  });
  bindRangeControl(sfxRange.row, sfxRange.input, (sfxVolume) => {
    callbacks.onChangeSettings?.({ sfxVolume });
  });
  doc.addEventListener("pointerup", onDocumentPointerUp);
  doc.addEventListener("pointercancel", onDocumentPointerUp);

  return {
    root: desktop,
    arenaMount: arenaStage,
    updateHud(snapshot: HudSnapshot): void {
      scorePanel.valueEl.textContent = snapshot.scoreText;
      highScorePanel.valueEl.textContent = snapshot.highScoreText;
      livesPanel.valueEl.textContent = snapshot.livesText;
      bonusPanel.valueEl.textContent = snapshot.bonusMultiplierText;
      actEl.textContent = snapshot.actLabel;
      levelEl.textContent = snapshot.levelLabel;
      levelNameEl.textContent = snapshot.levelName;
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
    updateSettings(settings: ShellUiSettings): void {
      scalingSelect.value = settings.scaling;
      scanlinesInput.checked = settings.scanlines;
      motionSelect.value = settings.reducedMotion;
      masterRange.input.value = String(Math.round(settings.masterVolume * 100));
      musicRange.input.value = String(Math.round(settings.musicVolume * 100));
      sfxRange.input.value = String(Math.round(settings.sfxVolume * 100));
    },
    setSettingsOpen,
    isSettingsOpen(): boolean {
      return settingsOpen;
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
