import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "../../render/index.js";
import type { AgentDrawer } from "./agentDrawer.js";
import type { ControlKit } from "./controlKit.js";
import type { GameMenu } from "./gameMenu.js";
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
  readonly menu: GameMenu;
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

function shellRoot(
  kit: ControlKit,
  kind: "retro" | "modern",
  title: string,
): HTMLElement {
  const root = kit.el("main", `shell ${kind}-shell`);
  root.setAttribute("data-shell", kind);
  root.setAttribute("aria-label", title);
  root.append(kit.el("h1", "sr-only", title));
  return root;
}

/** The readouts of the Run, from left to right. */
function hudBar(kit: ControlKit, { hud }: ShellParts): HTMLElement {
  const bar = kit.tagged("section", "hud-bar", "hud-bar");
  bar.setAttribute("aria-label", "Game HUD");
  bar.append(hud.tally, hud.pearls, hud.stakes);
  return bar;
}

function drawers(
  kit: ControlKit,
  { settings, replay, agent }: ShellParts,
): HTMLElement {
  const dock = kit.el("div", "drawers");
  dock.append(settings.drawer.panel, replay.drawer.panel, agent.drawer.panel);
  return dock;
}

/**
 * The borderless 640×480 arcade picture and nothing around it. The HUD lies on the strip
 * that the canvas keeps dark for it, under the playfield.
 */
export function layOutRetro(kit: ControlKit, parts: ShellParts): ShellLayout {
  const { title, arena, hud, menu } = parts;
  const screen = kit.tagged("section", "retro-frame", "retro-screen");
  screen.setAttribute("aria-label", title);
  screen.append(arena, hudBar(kit, parts), hud.banner, menu.root, hud.buttons);
  const root = shellRoot(kit, "retro", title);
  // The stylesheet sizes the picture from these, so the Arena size lives only in the renderer layout.
  root.style.setProperty("--retro-canvas-w", String(LOGICAL_CANVAS_WIDTH));
  root.style.setProperty("--retro-canvas-h", String(LOGICAL_CANVAS_HEIGHT));
  root.append(screen, drawers(kit, parts));
  return { root, titleMount: screen, playArea: arena };
}

/** The Arena fills the window, and the HUD and drawers float over it. */
export function layOutModern(
  kit: ControlKit,
  parts: ShellParts,
  { threats, shotFrame }: ModernParts,
): ShellLayout {
  const { title, arena, hud, menu } = parts;
  const hudLayer = kit.el("div", "modern-hud-layer");
  hudLayer.append(hudBar(kit, parts), hud.banner, threats.radar);
  const root = shellRoot(kit, "modern", title);
  root.append(
    arena,
    threats.flares,
    hudLayer,
    shotFrame,
    drawers(kit, parts),
    menu.root,
    hud.buttons,
  );
  return { root, titleMount: root, playArea: arena };
}
