import { describe, expect, it, vi } from "vitest";

import { createDefaultAgentHudSnapshot } from "../../src/app/agentHud.js";
import { deriveHudSnapshot } from "../../src/app/hudState.js";
import { deriveReefRadarSnapshot } from "../../src/app/reefRadar.js";
import { mountGameShell, type ShellUiSettings } from "../../src/app/shell.js";
import { mountTitleScreen } from "../../src/app/titleScreen.js";
import { MAX_REPLAY_JSON_BYTES } from "../../src/controllers/index.js";
import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "../../src/render/retro/layoutPlanner.js";
import {
  SHOWCASE_LEVELS,
  createInitialRunState,
  type RunState,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

function mustEl(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
}

function mustSelect(root: ParentNode, selector: string): HTMLSelectElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLSelectElement)) {
    throw new Error(`Expected HTMLSelectElement matching "${selector}"`);
  }
  return el;
}

function mustButton(root: ParentNode, selector: string): HTMLButtonElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLButtonElement)) {
    throw new Error(`Expected HTMLButtonElement matching "${selector}"`);
  }
  return el;
}

function mustInput(root: ParentNode, selector: string): HTMLInputElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLInputElement)) {
    throw new Error(`Expected HTMLInputElement matching "${selector}"`);
  }
  return el;
}

describe("Borderless Retro shell and slim outer utility bar", () => {
  it("renders slim utility bar, borderless 640x480 frame, screen-reader-synced HUD counters, P-E-A-R-L chips, and non-obscuring banners", () => {
    const container = document.createElement("div");
    const callbacks = {
      onTogglePause: vi.fn(),
      onToggleMute: vi.fn(),
      onRestartRun: vi.fn(),
      onBannerAction: vi.fn(),
      onChangeSettings: vi.fn(),
    };

    const shell = mountGameShell("retro", container, callbacks);

    expect(container.contains(shell.root)).toBe(true);
    expect(shell.root.querySelector("h1")?.textContent).toBe("Tide Poppers");
    expect(shell.arenaMount.getAttribute("data-testid")).toBe("arena-stage");
    expect(container.querySelector(".mac-window")).toBeNull();
    expect(container.querySelector(".mac-sidebar")).toBeNull();
    expect(container.querySelector(".mac-titlebar")).toBeNull();
    expect(container.querySelector(".mac-close-box")).toBeNull();
    expect(container.querySelector(".mac-zoom-box")).toBeNull();

    const utilityBar = mustEl(container, '[data-testid="retro-utility-bar"]');
    expect(utilityBar.contains(shell.arenaMount)).toBe(false);
    const srHudText = mustEl(container, ".retro-sr-hud").textContent;
    expect(srHudText).toContain("SCORE");
    expect(srHudText).toContain("HIGH SCORE");
    expect(srHudText).toContain("PIP LIVES");
    expect(srHudText).toContain("BONUS");
    expect(srHudText).toContain("P-E-A-R-L");
    expect(srHudText).toContain("TIME BONUS");

    // macShell.css sizes the Arena stage from these two values (640x480).
    const retroFrame = mustEl(shell.root, '[data-testid="retro-frame"]');
    expect(retroFrame.style.getPropertyValue("--retro-canvas-w")).toBe(
      String(LOGICAL_CANVAS_WIDTH),
    );
    expect(retroFrame.style.getPropertyValue("--retro-canvas-h")).toBe(
      String(LOGICAL_CANVAS_HEIGHT),
    );
    expect(LOGICAL_CANVAS_WIDTH).toBe(640);
    expect(LOGICAL_CANVAS_HEIGHT).toBe(480);

    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });

    // Safe textContent-only rendering of level name (no HTML injection).
    const xssPayload = '<img src=x onerror="alert(1)">';
    const state: RunState = {
      ...base,
      phase: "playing",
      score: 2450,
      lives: 4,
      bonusMultiplier: 2,
      pearlProgress: ["P", "R"],
      levels: base.levels.map((lvl, idx) =>
        idx === 0 ? { ...lvl, name: xssPayload } : lvl,
      ),
      arena: {
        ...base.arena,
        levelTicksRemaining: 10 * 60,
      },
    };

    shell.updateHud(
      deriveHudSnapshot(state, 3000, { paused: false, muted: true }),
    );

    expect(mustEl(container, '[data-testid="hud-score"]').textContent).toBe(
      "2,450",
    );
    expect(
      mustEl(container, '[data-testid="hud-high-score"]').textContent,
    ).toBe("3,000");
    expect(mustEl(container, '[data-testid="hud-lives"]').textContent).toBe(
      "x4",
    );
    expect(
      mustEl(container, '[data-testid="hud-multiplier"]').textContent,
    ).toBe("x2");
    expect(mustEl(container, '[data-testid="hud-act"]').textContent).toBe(
      "ACT 1",
    );
    expect(mustEl(container, '[data-testid="hud-level"]').textContent).toBe(
      "LV 1/3",
    );
    expect(
      mustEl(container, '[data-testid="hud-level-name"]').textContent,
    ).toBe(xssPayload);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(mustEl(container, '[data-testid="hud-time"]').textContent).toBe(
      "10s",
    );

    const collected = container.querySelectorAll(".mac-pearl-chip--collected");
    expect(collected).toHaveLength(2);
    expect(collected[0]?.textContent).toBe("P");
    expect(collected[1]?.textContent).toBe("R");

    const muteBtn = mustEl(container, '[data-testid="btn-mute"]');
    expect(muteBtn.textContent).toBe("Unmute");
    expect(muteBtn.getAttribute("aria-pressed")).toBe("true");

    // Ready / level_clear banners render at top strip so center lane stays unobstructed.
    shell.updateHud(
      deriveHudSnapshot({ ...state, phase: "level_clear" }, 3000, {
        paused: false,
        muted: false,
      }),
    );
    const banner = mustEl(container, '[role="status"]');
    expect(banner.className).toContain("mac-banner--top_strip");

    // Paused / game_over renders center modal with interactive action button.
    shell.updateHud(
      deriveHudSnapshot({ ...state, phase: "game_over" }, 3000, {
        paused: false,
        muted: false,
      }),
    );
    expect(banner.className).toContain("mac-banner--center_modal");

    mustEl(container, '[data-testid="btn-pause"]').click();
    muteBtn.click();
    mustEl(container, '[data-testid="btn-restart"]').click();
    mustEl(container, ".mac-banner-action").click();

    expect(callbacks.onTogglePause).toHaveBeenCalledTimes(1);
    expect(callbacks.onToggleMute).toHaveBeenCalledTimes(1);
    expect(callbacks.onRestartRun).toHaveBeenCalledTimes(1);
    expect(callbacks.onBannerAction).toHaveBeenCalledTimes(1);

    shell.dispose();
    expect(container.children).toHaveLength(0);
  });

  it("toggles Settings drawer and dispatches scaling, scanlines, motion, and volume updates", () => {
    const container = document.createElement("div");
    const onChangeSettings = vi.fn();
    const shell = mountGameShell("retro", container, { onChangeSettings });

    const initial: ShellUiSettings = {
      scaling: "integer",
      scanlines: false,
      reducedMotion: "auto",
      masterVolume: 0.85,
      musicVolume: 0.6,
      sfxVolume: 0.85,
    };
    shell.updateSettings(initial);

    const drawer = mustEl(container, '[data-testid="settings-drawer"]');
    const settingsBtn = mustEl(container, '[data-testid="btn-settings"]');

    expect(shell.isSettingsOpen()).toBe(false);
    expect(drawer.className).toContain("mac-settings-drawer--hidden");

    settingsBtn.click();
    expect(shell.isSettingsOpen()).toBe(true);
    expect(drawer.className).not.toContain("mac-settings-drawer--hidden");

    settingsBtn.click();
    expect(shell.isSettingsOpen()).toBe(false);

    const scaling = mustSelect(container, '[data-testid="setting-scaling"]');
    scaling.dispatchEvent(new Event("pointerdown"));
    scaling.value = "fit";
    scaling.dispatchEvent(new Event("change"));
    scaling.value = "integer";
    scaling.dispatchEvent(new Event("change"));

    const scanlines = mustInput(container, '[data-testid="setting-scanlines"]');
    scanlines.dispatchEvent(new MouseEvent("click", { detail: 1 }));
    scanlines.dispatchEvent(new Event("change"));

    const motion = mustSelect(container, '[data-testid="setting-motion"]');
    motion.dispatchEvent(new Event("pointerdown"));
    motion.value = "on";
    motion.dispatchEvent(new Event("change"));
    motion.value = "off";
    motion.dispatchEvent(new Event("change"));
    motion.value = "auto";
    motion.dispatchEvent(new Event("change"));

    // Pointer click (detail > 0) triggers blur safely
    const pauseBtn = mustEl(container, '[data-testid="btn-pause"]');
    pauseBtn.dispatchEvent(new MouseEvent("click", { detail: 1 }));

    const masterVol = mustInput(
      container,
      '[data-testid="setting-master-vol"]',
    );
    masterVol.value = "50";
    masterVol.dispatchEvent(new Event("input"));
    masterVol.dispatchEvent(new Event("pointerup"));

    const musicVol = mustInput(container, '[data-testid="setting-music-vol"]');
    musicVol.value = "40";
    musicVol.dispatchEvent(new Event("input"));

    const sfxVol = mustInput(container, '[data-testid="setting-sfx-vol"]');
    sfxVol.value = "70";
    sfxVol.dispatchEvent(new Event("input"));

    // Clicking the arena returns focus from any focused utility control
    document.body.append(container);
    musicVol.focus();
    expect(document.activeElement).toBe(musicVol);
    mustEl(container, '[data-testid="retro-frame"]').dispatchEvent(
      new Event("pointerdown"),
    );
    expect(document.activeElement).not.toBe(musicVol);

    // Clicking the <label> row of Scanlines fires synthetic click with detail === 0; pointerdown + change still blurs it.
    const scanlinesRow = scanlines.closest("label");
    if (!(scanlinesRow instanceof HTMLLabelElement)) {
      throw new Error("Expected scanlines label row");
    }
    scanlines.focus();
    expect(document.activeElement).toBe(scanlines);
    scanlinesRow.dispatchEvent(new Event("pointerdown"));
    scanlines.dispatchEvent(new MouseEvent("click", { detail: 0 }));
    scanlines.dispatchEvent(new Event("change"));
    expect(document.activeElement).not.toBe(scanlines);

    // Dragging a range input past its track edge (pointerup on document) blurs the range input.
    masterVol.focus();
    expect(document.activeElement).toBe(masterVol);
    masterVol.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    document.dispatchEvent(new Event("pointerup"));
    expect(document.activeElement).not.toBe(masterVol);

    // Pointer-initiated change on range input also blurs it, while keyboard-initiated change preserves focus.
    sfxVol.focus();
    sfxVol.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    sfxVol.dispatchEvent(new Event("change"));
    expect(document.activeElement).not.toBe(sfxVol);

    // Also test Music slider pointerdown -> pointercancel & pointerup when no range active.
    musicVol.focus();
    musicVol.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    document.dispatchEvent(new Event("pointercancel"));
    expect(document.activeElement).not.toBe(musicVol);
    document.dispatchEvent(new Event("pointerup"));

    sfxVol.focus();
    sfxVol.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    sfxVol.dispatchEvent(new Event("keydown"));
    sfxVol.dispatchEvent(new Event("keydown"));
    sfxVol.dispatchEvent(new Event("change"));
    expect(document.activeElement).toBe(sfxVol);

    // Clicking label text for range blurs on change too; keyboard on scanlines preserves focus.
    scanlines.focus();
    scanlines.dispatchEvent(new Event("keydown"));
    scanlines.dispatchEvent(new Event("change"));
    expect(document.activeElement).toBe(scanlines);

    container.remove();

    expect(onChangeSettings).toHaveBeenCalledWith({ scaling: "fit" });
    expect(onChangeSettings).toHaveBeenCalledWith({ scaling: "integer" });
    expect(onChangeSettings).toHaveBeenCalledWith({ scanlines: true });
    expect(onChangeSettings).toHaveBeenCalledWith({ reducedMotion: "on" });
    expect(onChangeSettings).toHaveBeenCalledWith({ reducedMotion: "off" });
    expect(onChangeSettings).toHaveBeenCalledWith({ reducedMotion: "auto" });
    expect(onChangeSettings).toHaveBeenCalledWith({ masterVolume: 0.5 });
    expect(onChangeSettings).toHaveBeenCalledWith({ musicVolume: 0.4 });
    expect(onChangeSettings).toHaveBeenCalledWith({ sfxVolume: 0.7 });

    shell.dispose();
  });

  it("renders Showcase mode selector, Kraken boss HUD panel, shield indicator, and setMode sync", () => {
    const container = document.createElement("div");
    const onSelectMode = vi.fn();
    const onSelectRenderer = vi.fn();
    const onChangeSettings = vi.fn();
    const shell = mountGameShell("retro", container, {
      onTogglePause: vi.fn(),
      onToggleMute: vi.fn(),
      onRestartRun: vi.fn(),
      onBannerAction: vi.fn(),
      onChangeSettings,
      onSelectMode,
      onSelectRenderer,
    });

    const modeSelect = mustSelect(container, '[data-testid="setting-mode"]');
    const rendererSelect = mustSelect(
      container,
      '[data-testid="setting-renderer"]',
    );
    const cameraSelect = mustSelect(
      container,
      '[data-testid="setting-camera"]',
    );
    const qualitySelect = mustSelect(
      container,
      '[data-testid="setting-quality"]',
    );
    const bossPanel = mustEl(container, '[data-testid="hud-boss-panel"]');
    const bossHp = mustEl(container, '[data-testid="hud-boss-hp"]');
    expect(bossPanel.hidden).toBe(true);

    // Renderer, Camera, and Quality controls emit cleanly and sync via updateSettings
    rendererSelect.dispatchEvent(new Event("pointerdown"));
    rendererSelect.value = "modern";
    rendererSelect.dispatchEvent(new Event("change"));
    rendererSelect.value = "retro";
    rendererSelect.dispatchEvent(new Event("change"));
    expect(onSelectRenderer).toHaveBeenNthCalledWith(1, "modern");
    expect(onSelectRenderer).toHaveBeenNthCalledWith(2, "retro");

    cameraSelect.dispatchEvent(new Event("pointerdown"));
    cameraSelect.value = "overhead";
    cameraSelect.dispatchEvent(new Event("change"));
    expect(onChangeSettings).toHaveBeenCalledWith({ cameraMode: "overhead" });

    qualitySelect.dispatchEvent(new Event("pointerdown"));
    qualitySelect.value = "balanced";
    qualitySelect.dispatchEvent(new Event("change"));
    expect(onChangeSettings).toHaveBeenCalledWith({ quality: "balanced" });

    shell.updateSettings({
      scaling: "integer",
      scanlines: false,
      reducedMotion: "auto",
      masterVolume: 0.85,
      musicVolume: 0.6,
      sfxVolume: 0.85,
      renderer: "modern",
      cameraMode: "overhead",
      quality: "balanced",
    });
    expect(rendererSelect.value).toBe("modern");
    expect(cameraSelect.value).toBe("overhead");
    expect(qualitySelect.value).toBe("balanced");

    // Selecting Showcase emits onSelectMode("showcase") and classic emits "classic"
    modeSelect.dispatchEvent(new Event("pointerdown"));
    modeSelect.value = "showcase";
    modeSelect.dispatchEvent(new Event("change"));
    modeSelect.value = "classic";
    modeSelect.dispatchEvent(new Event("change"));
    expect(onSelectMode).toHaveBeenNthCalledWith(1, "showcase");
    expect(onSelectMode).toHaveBeenNthCalledWith(2, "classic");

    // Boss panel displays when Kraken boss is present and updates SHIELD tag
    const bossRun = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 1,
      startLevelIndex: 2,
    });
    if (bossRun.mode !== "showcase" || bossRun.arena.boss === undefined) {
      throw new Error("Expected boss on showcase-03");
    }

    shell.updateHud(
      deriveHudSnapshot({ ...bossRun, phase: "playing" }, 0, {
        paused: false,
        muted: false,
      }),
    );
    expect(bossPanel.hidden).toBe(false);
    expect(bossHp.textContent).toBe("3/3");

    shell.updateHud(
      deriveHudSnapshot(
        {
          ...bossRun,
          phase: "playing",
          arena: {
            ...bossRun.arena,
            boss: { ...bossRun.arena.boss, hp: 2, phase: 2, shieldTicks: 40 },
          },
        },
        0,
        { paused: false, muted: false },
      ),
    );
    expect(bossHp.textContent).toBe("2/3 SHIELD");
    expect(modeSelect.value).toBe("showcase");

    shell.dispose();
  });

  it("toggles Replay drawer, handles Export/Load/Speed/Stop callbacks, enforces byte limits, and coexists with Agent drawer", async () => {
    const container = document.createElement("div");
    const callbacks = {
      onExportReplay: vi.fn(),
      onLoadReplayJson: vi.fn(),
      onLoadReplayError: vi.fn(),
      onChangeReplaySpeed: vi.fn(),
      onStopReplay: vi.fn(),
    };

    const shell = mountGameShell("retro", container, callbacks);
    const replayDrawer = mustEl(container, '[data-testid="replay-drawer"]');
    const replayBtn = mustButton(container, '[data-testid="btn-replay"]');
    const agentBtn = mustButton(container, '[data-testid="btn-agent"]');
    const settingsBtn = mustButton(container, '[data-testid="btn-settings"]');

    expect(shell.isReplayOpen()).toBe(false);
    expect(replayDrawer.className).toContain("mac-replay-drawer--hidden");
    expect(replayBtn.getAttribute("aria-expanded")).toBe("false");

    replayBtn.click();
    expect(shell.isReplayOpen()).toBe(true);
    expect(replayDrawer.className).not.toContain("mac-replay-drawer--hidden");
    expect(replayBtn.getAttribute("aria-expanded")).toBe("true");

    // Coexistence: Replay, Settings, and Agent drawers can all toggle independently
    settingsBtn.click();
    agentBtn.click();
    expect(shell.isReplayOpen()).toBe(true);
    expect(shell.isSettingsOpen()).toBe(true);
    expect(shell.isAgentDrawerOpen()).toBe(true);
    expect(shell.root.className).toContain("retro-shell--agent-open");

    shell.setReplayOpen(false);
    expect(shell.isReplayOpen()).toBe(false);
    shell.setReplayOpen(true);

    mustButton(container, '[data-testid="btn-export-replay"]').click();
    expect(callbacks.onExportReplay).toHaveBeenCalledTimes(1);

    // Speed buttons 1x / 2x / 4x
    mustButton(container, '[data-testid="replay-speed-2"]').click();
    mustButton(container, '[data-testid="replay-speed-4"]').click();
    mustButton(container, '[data-testid="replay-speed-1"]').click();
    expect(callbacks.onChangeReplaySpeed).toHaveBeenNthCalledWith(1, 2);
    expect(callbacks.onChangeReplaySpeed).toHaveBeenNthCalledWith(2, 4);
    expect(callbacks.onChangeReplaySpeed).toHaveBeenNthCalledWith(3, 1);

    // XSS-safe textContent-only status updates and Stop Replay visibility
    const xssStatus = '<img src=x onerror="alert(1)">Replay active';
    shell.updateReplay({
      active: true,
      speed: 4,
      statusText: xssStatus,
    });
    const statusEl = mustEl(container, '[data-testid="replay-status"]');
    expect(statusEl.textContent).toBe(xssStatus);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(
      mustButton(container, '[data-testid="replay-speed-4"]').getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
    expect(
      mustButton(container, '[data-testid="replay-speed-1"]').getAttribute(
        "aria-pressed",
      ),
    ).toBe("false");

    const stopBtn = mustButton(container, '[data-testid="btn-stop-replay"]');
    expect(stopBtn.hidden).toBe(false);
    stopBtn.click();
    expect(callbacks.onStopReplay).toHaveBeenCalledTimes(1);

    // Load Replay file input click & file change paths
    const fileInput = mustInput(container, '[data-testid="replay-file-input"]');
    const fileClickSpy = vi.spyOn(fileInput, "click");
    mustButton(container, '[data-testid="btn-load-replay"]').click();
    expect(fileClickSpy).toHaveBeenCalledTimes(1);

    const dispatchFiles = (files: readonly File[]): void => {
      Object.defineProperty(fileInput, "files", {
        configurable: true,
        value: files,
      });
      fileInput.dispatchEvent(new Event("change"));
    };

    // Empty file selection is a clean no-op
    dispatchFiles([]);
    await Promise.resolve();

    // Valid small file
    const validFile = new File(['{"schemaVersion":1}'], "demo.replay.json", {
      type: "application/json",
    });
    dispatchFiles([validFile]);
    await vi.waitFor(() => {
      expect(callbacks.onLoadReplayJson).toHaveBeenCalledWith(
        '{"schemaVersion":1}',
      );
    });

    // Oversized by file.size
    const oversizedSizeFile = {
      size: MAX_REPLAY_JSON_BYTES + 1,
      text: () => Promise.resolve(""),
    } as unknown as File;
    dispatchFiles([oversizedSizeFile]);
    await Promise.resolve();
    expect(callbacks.onLoadReplayError).toHaveBeenCalledWith(
      `Replay file exceeds ${String(MAX_REPLAY_JSON_BYTES)} bytes.`,
    );

    // Oversized by decoded UTF-8 byte length (multi-byte payload with .length < MAX_REPLAY_JSON_BYTES)
    const oversizedTextFile = {
      size: 100,
      text: () => Promise.resolve("é".repeat(MAX_REPLAY_JSON_BYTES / 2 + 1)),
    } as unknown as File;
    dispatchFiles([oversizedTextFile]);
    await vi.waitFor(() => {
      expect(callbacks.onLoadReplayError).toHaveBeenCalledTimes(2);
    });

    // File read rejection
    const brokenFile = {
      size: 16,
      text: () => Promise.reject(new Error("disk error")),
    } as unknown as File;
    dispatchFiles([brokenFile]);
    await vi.waitFor(() => {
      expect(callbacks.onLoadReplayError).toHaveBeenLastCalledWith(
        "Failed to read replay file.",
      );
    });

    shell.dispose();
  });

  it("mounts Modern full-bleed glassmorphic shell with all controls, drawers, focus blur, reduced motion attr, and textContent-only XSS safety", () => {
    const container = document.createElement("div");
    const callbacks = {
      onTogglePause: vi.fn(),
      onToggleMute: vi.fn(),
      onRestartRun: vi.fn(),
      onBannerAction: vi.fn(),
      onCycleCamera: vi.fn(),
      onSelectMode: vi.fn(),
      onSelectRenderer: vi.fn(),
      onChangeSettings: vi.fn(),
      onToggleAgentDrawer: vi.fn(),
    };

    const shell = mountGameShell("modern", container, callbacks);
    expect(shell.root.getAttribute("data-shell")).toBe("modern");
    expect(shell.root.className).toContain("modern-shell");
    expect(shell.arenaMount.className).toContain("modern-arena-stage");
    expect(mustEl(container, "h1.modern-title").textContent).toBe(
      "Tide Poppers",
    );

    // Drawers dock and banner sit inside .modern-hud-stage between .modern-topbar and .modern-footer-bar
    // so wrapped topbars (e.g. 1280x720) are never overlapped or click-intercepted.
    const hudLayer = mustEl(container, ".modern-hud-layer");
    const topbar = mustEl(hudLayer, ".modern-topbar");
    const hudStage = mustEl(hudLayer, '[data-testid="modern-hud-stage"]');
    const footerBar = mustEl(hudLayer, ".modern-footer-bar");
    expect(Array.from(hudLayer.children)).toEqual([
      topbar,
      hudStage,
      footerBar,
    ]);
    const drawersDock = mustEl(hudStage, ".modern-drawers-dock");
    const bannerEl = mustEl(hudStage, '[role="status"]');
    expect(topbar.contains(drawersDock)).toBe(false);
    expect(topbar.contains(bannerEl)).toBe(false);

    const xssPayload = '<img src=x onerror="alert(1)">Modern Reef';
    const bossRun = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 2,
      startLevelIndex: 2,
    });
    if (bossRun.mode !== "showcase" || bossRun.arena.boss === undefined) {
      throw new Error("Expected boss on showcase-03");
    }

    shell.updateHud(
      deriveHudSnapshot(
        {
          ...bossRun,
          phase: "playing",
          score: 7750,
          lives: 5,
          bonusMultiplier: 4,
          pearlProgress: ["P", "E", "L"],
          levels: bossRun.levels.map((lvl, idx) =>
            idx === 2 ? { ...lvl, name: xssPayload } : lvl,
          ),
          arena: {
            ...bossRun.arena,
            levelTicksRemaining: 9 * 60,
            boss: { ...bossRun.arena.boss, hp: 1, phase: 3, shieldTicks: 20 },
          },
        },
        9000,
        { paused: false, muted: false },
      ),
    );

    expect(mustEl(container, '[data-testid="hud-score"]').textContent).toBe(
      "7,750",
    );
    expect(
      mustEl(container, '[data-testid="hud-level-name"]').textContent,
    ).toBe(xssPayload);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(
      container.querySelectorAll(".modern-pearl-chip--collected"),
    ).toHaveLength(3);
    expect(
      container.querySelectorAll(".modern-life-diamond--active"),
    ).toHaveLength(3);
    expect(container.querySelectorAll(".modern-boss-pip--intact")).toHaveLength(
      1,
    );
    expect(
      container.querySelectorAll(".modern-boss-pip--shielded"),
    ).toHaveLength(1);
    expect(mustEl(container, '[data-testid="hud-boss-hp"]').textContent).toBe(
      "1/3 SHIELD",
    );

    mustButton(container, '[data-testid="btn-camera"]').click();
    expect(callbacks.onCycleCamera).toHaveBeenCalledTimes(1);

    const radarCanvas = mustEl(container, '[data-testid="modern-reef-radar"]');
    expect(radarCanvas.hidden).toBe(false);
    const radarInput = mustEl(
      container,
      '[data-testid="setting-radar"]',
    ) as HTMLInputElement;
    radarInput.dispatchEvent(new Event("pointerdown"));
    radarInput.checked = false;
    radarInput.dispatchEvent(new Event("change"));
    expect(callbacks.onChangeSettings).toHaveBeenCalledWith({
      showRadar: false,
    });
    const ghostInput = mustSelect(container, '[data-testid="setting-ghost"]');
    expect(ghostInput.value).toBe("best");
    ghostInput.dispatchEvent(new Event("pointerdown"));
    ghostInput.value = "agent";
    ghostInput.dispatchEvent(new Event("change"));
    expect(callbacks.onChangeSettings).toHaveBeenCalledWith({
      ghost: "agent",
    });
    shell.updateRadar(
      deriveReefRadarSnapshot(
        {
          ...bossRun,
          arena: {
            ...bossRun.arena,
            pip: { ...bossRun.arena.pip, x: 7, y: 7, facing: "up" },
            enemies: [
              {
                entityId: 911,
                archetype: "crab",
                state: "active",
                x: 7,
                y: 9,
                dir: "up",
                stateTicks: 0,
                cooldownTicks: 0,
              },
            ],
          },
        },
        0,
      ),
      true,
      false,
    );
    expect(
      mustEl(container, '[data-edge="bottom"]').getAttribute("data-color"),
    ).toBe("crimson");
    shell.updateRadar(deriveReefRadarSnapshot(bossRun, 0), false, true);
    expect(radarCanvas.hidden).toBe(true);

    // Top-strip ready banner & center-modal pause banner
    shell.updateHud(
      deriveHudSnapshot({ ...bossRun, phase: "ready" }, 9000, {
        paused: false,
        muted: false,
      }),
    );
    expect(mustEl(container, '[role="status"]').className).toContain(
      "modern-banner--top_strip",
    );

    shell.updateHud(
      deriveHudSnapshot({ ...bossRun, phase: "playing" }, 9000, {
        paused: true,
        muted: true,
      }),
    );
    expect(mustEl(container, '[role="status"]').className).toContain(
      "modern-banner--center_modal",
    );
    mustButton(container, '[data-testid="banner-action"]').click();
    expect(callbacks.onBannerAction).toHaveBeenCalledTimes(1);

    // Drawers toggle independently with .modern-drawer--hidden
    const settingsDrawer = mustEl(container, '[data-testid="settings-drawer"]');
    const replayDrawer = mustEl(container, '[data-testid="replay-drawer"]');
    const agentDrawer = mustEl(container, '[data-testid="agent-drawer"]');
    expect(settingsDrawer.className).toContain("modern-drawer--hidden");
    expect(replayDrawer.className).toContain("modern-drawer--hidden");
    expect(agentDrawer.className).toContain("modern-drawer--hidden");

    mustButton(container, '[data-testid="btn-settings"]').click();
    mustButton(container, '[data-testid="btn-replay"]').click();
    mustButton(container, '[data-testid="btn-agent"]').click();
    expect(shell.isSettingsOpen()).toBe(true);
    expect(shell.isReplayOpen()).toBe(true);
    expect(shell.isAgentDrawerOpen()).toBe(true);
    expect(shell.root.className).toContain("modern-shell--agent-open");

    // Reduced motion attribute tracks "on" / "off" / "auto"
    shell.updateSettings({
      scaling: "fit",
      scanlines: false,
      reducedMotion: "on",
      masterVolume: 0.8,
      musicVolume: 0.5,
      sfxVolume: 0.9,
      renderer: "modern",
      cameraMode: "diorama",
      quality: "high",
    });
    expect(shell.root.getAttribute("data-reduced-motion")).toBe("true");
    shell.updateSettings({
      scaling: "fit",
      scanlines: false,
      reducedMotion: "off",
      masterVolume: 0.8,
      musicVolume: 0.5,
      sfxVolume: 0.9,
      renderer: "modern",
    });
    expect(shell.root.getAttribute("data-reduced-motion")).toBe("false");
    shell.updateSettings({
      scaling: "fit",
      scanlines: false,
      reducedMotion: "auto",
      masterVolume: 0.8,
      musicVolume: 0.5,
      sfxVolume: 0.9,
      renderer: "modern",
    });
    expect(shell.root.hasAttribute("data-reduced-motion")).toBe(false);

    // Clicking the full-bleed arena surface blurs focused HUD controls
    document.body.append(container);
    try {
      const pauseBtn = mustButton(container, '[data-testid="btn-pause"]');
      pauseBtn.focus();
      expect(document.activeElement).toBe(pauseBtn);
      shell.arenaMount.dispatchEvent(new Event("pointerdown"));
      expect(document.activeElement).not.toBe(pauseBtn);
    } finally {
      container.remove();
    }

    shell.dispose();
    const standalone = mountGameShell("modern", container);
    expect(standalone.root.getAttribute("data-shell")).toBe("modern");
    standalone.dispose();
    expect(container.children).toHaveLength(0);
  });

  it("frames a shot of the Level in Modern only", () => {
    const container = document.createElement("div");
    const onSkipShot = vi.fn();
    const modern = mountGameShell("modern", container, { onSkipShot });
    const frame = mustEl(container, '[data-testid="modern-shot"]');
    expect(frame.hidden).toBe(true);
    modern.setShotVisible(true);
    expect(frame.hidden).toBe(false);
    expect(modern.root.className).toContain("modern-shell--shot");
    mustButton(container, '[data-testid="btn-skip-shot"]').click();
    expect(onSkipShot).toHaveBeenCalledOnce();
    modern.setShotVisible(false);
    expect(frame.hidden).toBe(true);
    expect(modern.root.className).not.toContain("modern-shell--shot");
    modern.dispose();

    const retro = mountGameShell("retro", container);
    retro.setShotVisible(true);
    expect(container.querySelector('[data-testid="modern-shot"]')).toBeNull();
    retro.dispose();
  });

  it("mounts the 1996 Title Screen in Retro and Modern shells, handles menu/keyboard/Controls/star trail, and respects reducedMotion", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const callbacks = {
      onTitleStartClassic: vi.fn(),
      onTitleStartShowcase: vi.fn(),
      onTitleOpenReplay: vi.fn(),
      onTitleOpenAgent: vi.fn(),
      onTitleOpenSettings: vi.fn(),
    };

    try {
      const retroShell = mountGameShell("retro", container, callbacks);
      retroShell.setTitleScreenVisible(true);
      expect(retroShell.isTitleScreenVisible()).toBe(true);
      const titleRoot = mustEl(container, '[data-testid="title-screen"]');
      expect(titleRoot.getAttribute("data-title-variant")).toBe("retro");
      expect(
        mustEl(container, '[data-testid="title-plaque"]').textContent,
      ).toContain("TIDE POPPERS");

      mustButton(container, '[data-testid="title-btn-classic"]').click();
      mustButton(container, '[data-testid="title-btn-showcase"]').click();
      mustButton(container, '[data-testid="title-btn-replay"]').click();
      mustButton(container, '[data-testid="title-btn-agent"]').click();
      mustButton(container, '[data-testid="title-btn-settings"]').click();
      expect(callbacks.onTitleStartClassic).toHaveBeenCalledTimes(1);
      expect(callbacks.onTitleStartShowcase).toHaveBeenCalledTimes(1);
      expect(callbacks.onTitleOpenReplay).toHaveBeenCalledTimes(1);
      expect(callbacks.onTitleOpenAgent).toHaveBeenCalledTimes(1);
      expect(callbacks.onTitleOpenSettings).toHaveBeenCalledTimes(1);

      // Controls modal toggles and closes with Escape
      const controlsPanel = mustEl(
        container,
        '[data-testid="title-controls-panel"]',
      );
      expect(controlsPanel.hidden).toBe(true);
      mustButton(container, '[data-testid="title-btn-controls"]').click();
      expect(controlsPanel.hidden).toBe(false);
      titleRoot.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      expect(controlsPanel.hidden).toBe(true);

      // Keyboard arrow navigation across the 2-column grid
      const classicBtn = mustButton(
        container,
        '[data-testid="title-btn-classic"]',
      );
      classicBtn.focus();
      titleRoot.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
      expect(document.activeElement).toBe(
        mustButton(container, '[data-testid="title-btn-replay"]'),
      );

      // Star trail pointermove + animation step, cleared on reducedMotion
      titleRoot.dispatchEvent(
        new PointerEvent("pointermove", { clientX: 80, clientY: 90 }),
      );
      retroShell.stepTitleAnimation();
      retroShell.updateSettings({
        scaling: "integer",
        scanlines: false,
        reducedMotion: "on",
        masterVolume: 0.8,
        musicVolume: 0.5,
        sfxVolume: 0.9,
      });
      retroShell.setTitleScreenVisible(false);
      expect(retroShell.isTitleScreenVisible()).toBe(false);
      retroShell.dispose();

      const modernShell = mountGameShell("modern", container, callbacks);
      modernShell.setTitleScreenVisible(true);
      expect(
        mustEl(container, '[data-testid="title-screen"]').getAttribute(
          "data-title-variant",
        ),
      ).toBe("modern");
      expect(modernShell.root.className).toContain("modern-shell--title-open");
      modernShell.dispose();

      // Stub HTMLCanvasElement.getContext to exercise 2D canvas drawing, buffer caching, and trail stars
      const drawImageSpy = vi.fn();
      const putImageDataSpy = vi.fn();
      const fake2d = {
        imageSmoothingEnabled: true,
        globalAlpha: 1,
        save: vi.fn(),
        restore: vi.fn(),
        clearRect: vi.fn(),
        drawImage: drawImageSpy,
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
        putImageData: putImageDataSpy,
        fillRect: vi.fn(),
        createRadialGradient: () => ({ addColorStop: vi.fn() }),
        createLinearGradient: () => ({ addColorStop: vi.fn() }),
      } as unknown as CanvasRenderingContext2D;
      const getContextSpy = vi
        .spyOn(HTMLCanvasElement.prototype, "getContext")
        .mockImplementation((kind: string) => (kind === "2d" ? fake2d : null));
      try {
        const title = mountTitleScreen(container, {
          variant: "retro",
          callbacks: {
            onStartClassic: callbacks.onTitleStartClassic,
          },
        });
        // Reduced motion draws the still picture: the emblem and the backdrop.
        title.setReducedMotion(true);
        title.setVisible(true);
        title.root.dispatchEvent(new KeyboardEvent("keydown", { key: "Home" }));
        expect(document.activeElement).toBe(
          mustButton(container, '[data-testid="title-btn-classic"]'),
        );
        expect(drawImageSpy).toHaveBeenCalled();
        expect(putImageDataSpy).toHaveBeenCalledTimes(2);

        // Otherwise air bubbles rise over the backdrop as time passes.
        const nowSpy = vi.spyOn(performance, "now").mockReturnValue(1000);
        title.setReducedMotion(false);
        title.stepAnimation();
        const airBubbleTops = (): unknown[] =>
          drawImageSpy.mock.calls
            .slice(-10)
            .map((call: readonly unknown[]) => call[2]);
        const topsBefore = airBubbleTops();
        nowSpy.mockReturnValue(1100);
        title.stepAnimation();
        expect(putImageDataSpy.mock.calls.length).toBeGreaterThan(10);
        expect(airBubbleTops()).not.toEqual(topsBefore);
        nowSpy.mockRestore();

        const showcaseBtn = mustButton(
          container,
          '[data-testid="title-btn-showcase"]',
        );
        showcaseBtn.dispatchEvent(new Event("pointerenter"));

        // Pointer movement spawns star trail and draws star PixelBuffer
        const lastSprite = (): unknown => drawImageSpy.mock.lastCall?.[0];
        const lastAirBubble = lastSprite();
        title.root.dispatchEvent(
          new PointerEvent("pointermove", { clientX: 120, clientY: 160 }),
        );
        title.root.dispatchEvent(
          new PointerEvent("pointermove", { clientX: 160, clientY: 200 }),
        );
        expect(lastSprite()).not.toBe(lastAirBubble);
        title.stepAnimation();
        const controls = mustEl(
          container,
          '[data-testid="title-controls-panel"]',
        );
        mustButton(container, '[data-testid="title-btn-controls"]').click();
        expect(controls.hidden).toBe(false);
        mustButton(container, '[data-testid="title-controls-close"]').click();
        expect(controls.hidden).toBe(true);

        // Reduced motion takes the stars away again.
        title.setReducedMotion(true);
        const stillDraws = drawImageSpy.mock.calls.length;
        title.root.dispatchEvent(
          new PointerEvent("pointermove", { clientX: 300, clientY: 300 }),
        );
        title.stepAnimation();
        expect(drawImageSpy).toHaveBeenCalledTimes(stillDraws);
        title.dispose();

        // Once the manifest's Act 1 seabed has loaded, it is tiled over the backdrop.
        const images: HTMLImageElement[] = [];
        class FakeImage {
          onload: (() => void) | null = null;
          onerror: (() => void) | null = null;
          src = "";
          constructor() {
            images.push(this as unknown as HTMLImageElement);
          }
        }
        vi.stubGlobal("Image", FakeImage);
        vi.stubGlobal("fetch", () =>
          Promise.resolve(
            Response.json({
              schemaVersion: 1,
              tileSize: 40,
              sheets: {
                floor: { src: "/assets/floor.png", width: 256, height: 256 },
              },
              sprites: {},
              seabeds: { act1_shallows: "floor" },
            }),
          ),
        );
        const warnSpy = vi
          .spyOn(console, "warn")
          .mockImplementation(() => undefined);
        const mountSeabedTitle = async (index: number) => {
          const seabedTitle = mountTitleScreen(container, {
            variant: "retro",
            callbacks: { onStartClassic: callbacks.onTitleStartClassic },
          });
          seabedTitle.setVisible(true);
          await vi.waitFor(() => {
            expect(images).toHaveLength(index + 1);
          });
          const image = images[index];
          expect(image?.src).toBe("/assets/floor.png");
          const draws = (): number =>
            drawImageSpy.mock.calls.filter(([source]) => source === image)
              .length;
          return { seabedTitle, image, draws };
        };

        const loaded = await mountSeabedTitle(0);
        expect(loaded.draws()).toBe(0);
        loaded.image?.onload?.(new Event("load"));
        await vi.waitFor(() => {
          expect(loaded.draws()).toBe(6);
        });
        loaded.seabedTitle.stepAnimation();
        expect(loaded.draws()).toBe(6);
        loaded.seabedTitle.dispose();
        expect(warnSpy).not.toHaveBeenCalled();

        // A picture that fails is reported, and the procedural seabed stays.
        const failed = await mountSeabedTitle(1);
        failed.image?.onerror?.(new Event("error"));
        await vi.waitFor(() => {
          expect(warnSpy).toHaveBeenCalledWith(
            expect.stringContaining("using the procedural seabed"),
          );
        });
        expect(failed.draws()).toBe(0);
        failed.seabedTitle.dispose();

        // A picture that arrives after the screen has closed is ignored.
        const late = await mountSeabedTitle(2);
        late.seabedTitle.dispose();
        late.image?.onload?.(new Event("load"));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(late.draws()).toBe(0);
        warnSpy.mockRestore();
      } finally {
        vi.unstubAllGlobals();
        getContextSpy.mockRestore();
      }
    } finally {
      container.remove();
    }
  });

  it("reuses existing plan-list <li> nodes when updateAgentHud receives unchanged planSteps", () => {
    const container = document.createElement("div");
    const shell = mountGameShell("modern", container);
    const planList = mustEl(container, '[data-testid="agent-plan-list"]');

    const base = createDefaultAgentHudSnapshot();
    const first = {
      ...base,
      planSteps: [
        { label: "Move right", active: true },
        { label: "Push bubble", active: false },
      ],
    };
    shell.updateAgentHud(first);
    const firstNode = planList.children[0];
    expect(firstNode).toBeDefined();

    // New array with identical entries keeps the exact same DOM nodes.
    shell.updateAgentHud({
      ...base,
      planSteps: [
        { label: "Move right", active: true },
        { label: "Push bubble", active: false },
      ],
    });
    expect(planList.children[0]).toBe(firstNode);

    // Changing active state rebuilds the list cleanly.
    shell.updateAgentHud({
      ...base,
      planSteps: [
        { label: "Move right", active: false },
        { label: "Push bubble", active: true },
      ],
    });
    expect(planList.children[0]).not.toBe(firstNode);
    expect(planList.children[1]?.className).toContain(
      "modern-agent-plan-step--active",
    );

    shell.dispose();
  });
});
