import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "../../render/retro/layoutPlanner.js";
import type { AgentDrawer } from "./agentDrawer.js";
import type { ControlKit } from "./controlKit.js";
import type { HudView } from "./hudView.js";
import type { ReplayDrawer } from "./replayDrawer.js";
import type { SettingsDrawer } from "./settingsDrawer.js";
import type { ThreatView } from "./threatView.js";

/** The parts that both shells have. */
export interface ShellParts {
  readonly title: string;
  /** The Renderer draws in here. */
  readonly arena: HTMLElement;
  readonly hud: HudView;
  readonly settings: SettingsDrawer;
  readonly replay: ReplayDrawer;
  readonly agent: AgentDrawer;
}

/** The parts that only Modern has. */
export interface ModernParts {
  readonly threats: ThreatView;
  /** Letterbox and caption of the slow-motion shot after a Level. */
  readonly shotFrame: HTMLElement;
}

export interface ShellLayout {
  readonly root: HTMLElement;
  /** What the title screen covers. */
  readonly titleMount: HTMLElement;
  /** A press in here means that the player wants to play. */
  readonly playArea: HTMLElement;
}

const RETRO_CONTROLS_HINT =
  "Arrows / WASD: Move · Space / Z: Push · P: Pause · M: Mute · V: Camera";
const MODERN_CONTROLS_HINT =
  "Arrows / WASD: Move · Space / Z: Push · V: Camera · Q / E: Orbit in 3rd-Person · P: Pause · M: Mute";

function shellRoot(
  kit: ControlKit,
  kind: "retro" | "modern",
  title: string,
): HTMLElement {
  const root = kit.el("main", `${kind}-shell`);
  root.setAttribute("data-shell", kind);
  root.setAttribute("aria-label", title);
  return root;
}

/**
 * The borderless 640×480 arcade frame, with every control in a slim bar outside it. The
 * canvas draws its own HUD, so the readouts here are only for screen readers and tests.
 */
export function layOutRetro(
  kit: ControlKit,
  { title, arena, hud, settings, replay, agent }: ShellParts,
): ShellLayout {
  const toolbarField = (label: string, control: HTMLElement): HTMLElement => {
    const field = kit.el("label", "retro-utility-field");
    field.append(kit.el("span", "retro-utility-label", label), control);
    return field;
  };
  const left = kit.el("div", "retro-utility-group");
  left.append(
    kit.el("h1", "retro-utility-title", title),
    toolbarField("Mode", hud.modeSelect),
    toolbarField("Render", settings.rendererSelect),
    hud.pushPanel,
  );
  const right = kit.el("div", "retro-utility-group");
  right.append(
    hud.pauseButton,
    hud.muteButton,
    hud.restartButton,
    replay.drawer.toggle,
    agent.drawer.toggle,
    settings.drawer.toggle,
  );
  const toolbar = kit.tagged(
    "header",
    "retro-utility-bar",
    "retro-utility-bar",
  );
  toolbar.append(left, right);

  const arenaFrame = kit.tagged("section", "retro-frame", "retro-frame");
  arenaFrame.setAttribute("aria-label", title);
  // macShell.css sizes the Arena stage from these, so the Arena size lives only in the renderer layout.
  arenaFrame.style.setProperty(
    "--retro-canvas-w",
    String(LOGICAL_CANVAS_WIDTH),
  );
  arenaFrame.style.setProperty(
    "--retro-canvas-h",
    String(LOGICAL_CANVAS_HEIGHT),
  );
  arenaFrame.append(arena, hud.banner);
  const drawers = kit.el("div", "retro-drawers");
  drawers.append(
    settings.drawer.panel,
    replay.drawer.panel,
    agent.drawer.panel,
  );
  const workspace = kit.el("div", "retro-workspace");
  workspace.append(arenaFrame, drawers);

  const readout = (
    label: string,
    ...values: readonly HTMLElement[]
  ): HTMLElement => {
    const panel = kit.el("div", "mac-hud-panel");
    panel.append(kit.el("span", "mac-hud-label", label), ...values);
    return panel;
  };
  const readouts = kit.el("section", "retro-sr-hud");
  readouts.setAttribute("aria-label", "Game HUD");
  readouts.append(
    readout("SCORE", hud.score),
    readout("HIGH SCORE", hud.highScore),
    readout("PIP LIVES", hud.lives),
    readout("BONUS", hud.bonus),
    readout("P-E-A-R-L", hud.pearls),
    readout("STAGE", hud.act, hud.level, hud.levelName),
    hud.bossPanel,
    hud.timePanel,
  );

  const root = shellRoot(kit, "retro", title);
  root.append(
    toolbar,
    workspace,
    readouts,
    kit.el("p", "mac-controls-hint", RETRO_CONTROLS_HINT),
  );
  return { root, titleMount: arenaFrame, playArea: arenaFrame };
}

/** The Arena fills the window, and the HUD and drawers float over it. */
export function layOutModern(
  kit: ControlKit,
  { title, arena, hud, settings, replay, agent }: ShellParts,
  { threats, shotFrame }: ModernParts,
): ShellLayout {
  const label = (text: string): HTMLElement =>
    kit.el("span", "modern-hud-label", text);
  const stat = (name: string, value: HTMLElement): HTMLElement => {
    const item = kit.el("div", "modern-stat-item");
    item.append(label(name), value);
    return item;
  };
  const stage = kit.el("div", "modern-stage-meta");
  stage.append(hud.act, hud.level, hud.levelName);
  const brand = kit.el("div", "modern-brand-editorial");
  brand.append(kit.el("h1", "modern-title", title), stage);
  const lives = kit.el("div", "modern-stat-val-row");
  lives.append(hud.lifePips, hud.lives);
  const stats = kit.el("div", "modern-stats-editorial");
  stats.append(
    stat("Score", hud.score),
    stat("High", hud.highScore),
    stat("Lives", lives),
    stat("Bonus", hud.bonus),
    stat("P·E·A·R·L", hud.pearls),
  );
  const left = kit.el("section", "modern-hud-left");
  left.setAttribute("aria-label", "Game HUD");
  left.append(brand, stats);

  const center = kit.el("div", "modern-hud-center");
  center.append(hud.bossPanel, hud.pushPanel);

  const toolbarField = (text: string, control: HTMLElement): HTMLElement => {
    const field = kit.el("label", "modern-inline-field");
    field.append(label(text), control);
    return field;
  };
  const toolbar = kit.el("div", "modern-utility-row");
  toolbar.append(
    toolbarField("Mode", hud.modeSelect),
    toolbarField("Render", settings.rendererSelect),
    settings.cameraButton,
    hud.pauseButton,
    hud.muteButton,
    hud.restartButton,
    replay.drawer.toggle,
    agent.drawer.toggle,
    settings.drawer.toggle,
  );
  const right = kit.el("div", "modern-hud-right");
  right.append(hud.timePanel, toolbar);

  const topbar = kit.el("header", "modern-topbar");
  topbar.append(left, center, right);
  const drawers = kit.el("div", "modern-drawers-dock");
  drawers.append(
    settings.drawer.panel,
    replay.drawer.panel,
    agent.drawer.panel,
  );
  const hudStage = kit.tagged("div", "modern-hud-stage", "modern-hud-stage");
  hudStage.append(hud.banner, drawers, threats.radar);
  const footer = kit.el("footer", "modern-footer-bar");
  footer.append(kit.el("p", "modern-controls-hint", MODERN_CONTROLS_HINT));
  const hudLayer = kit.el("div", "modern-hud-layer");
  hudLayer.append(topbar, hudStage, footer);

  const root = shellRoot(kit, "modern", title);
  root.append(arena, threats.flares, hudLayer, shotFrame);
  return { root, titleMount: root, playArea: arena };
}
