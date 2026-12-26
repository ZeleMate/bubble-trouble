import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
  StarTrail,
  TitlePainter,
} from "../render/index.js";
import { createEl } from "./dom.js";
import { TitleMenu, type TitleMenuActionId } from "./title/titleMenu.js";

/** Longest step the rising air bubbles take in one frame, e.g. after the tab was hidden. */
const MAX_AMBIENT_STEP_MS = 100;
const PLAQUE_TEXT =
  "TIDE POPPERS · 1996 ARCADE EDITION · ARROWS / WASD + SPACE TO PLAY";
const CONTROLS_ROWS: readonly (readonly [string, string])[] = [
  ["Move", "Arrow Keys / WASD"],
  ["Push Bubble", "Space / Z"],
  ["Pause", "P"],
  ["Menu", "Escape"],
  ["Sound", "M"],
  ["Camera (Modern)", "V"],
  ["Orbit (3rd-Person)", "Q / E"],
];

export interface TitleScreenCallbacks {
  readonly onStartClassic?: () => void;
  readonly onStartShowcase?: () => void;
  readonly onOpenReplay?: () => void;
  readonly onOpenAgent?: () => void;
  readonly onOpenSettings?: () => void;
  readonly onOpenLevels?: () => void;
  readonly onStartDaily?: () => void;
}

export interface MountTitleScreenOptions {
  readonly variant: "retro" | "modern";
  readonly callbacks?: TitleScreenCallbacks;
}

export interface TitleScreenHandle {
  readonly root: HTMLElement;
  setVisible(visible: boolean): void;
  isVisible(): boolean;
  /** Put the keyboard on the first item of the menu. */
  focusMenu(): void;
  setReducedMotion(reduced: boolean): void;
  /** A few characters beside an item of the menu, or none. */
  setMenuNote(id: TitleMenuActionId, text: string): void;
  /** Call once per Frame. It does nothing while the title screen is hidden. */
  stepAnimation(): void;
  dispose(): void;
}

function buildControlsPanel(
  doc: Document,
  closeButton: HTMLElement,
): HTMLElement {
  const panel = createEl(
    doc,
    "section",
    "title-controls-panel title-controls-panel--hidden",
  );
  panel.setAttribute("data-testid", "title-controls-panel");
  panel.setAttribute("aria-label", "Game Controls");
  panel.hidden = true;
  const list = createEl(doc, "dl", "title-controls-list");
  for (const [action, keys] of CONTROLS_ROWS) {
    const row = createEl(doc, "div", "title-controls-row");
    row.append(
      createEl(doc, "dt", "title-controls-key", action),
      createEl(doc, "dd", "title-controls-val", keys),
    );
    list.append(row);
  }
  panel.append(
    createEl(doc, "h2", "title-controls-heading", "Controls"),
    list,
    closeButton,
  );
  return panel;
}

/**
 * Mount the 1996-inspired full-bleed Tide Poppers Title Screen with sculpted 3D emblem,
 * dense dark-purple foam cluster, rising air bubbles, two-column yellow menu, gold-outlined
 * plaque, and star cursor trail.
 */
export function mountTitleScreen(
  container: HTMLElement,
  { variant, callbacks = {} }: MountTitleScreenOptions,
): TitleScreenHandle {
  const doc = container.ownerDocument;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const painter = new TitlePainter(doc, variant === "modern");
  const trail = new StarTrail();
  let visible = false;
  let reducedMotion = false;
  let controlsOpen = false;
  let needsRedraw = true;
  let ambientFrames = 0;
  let lastStepMs: number | null = null;

  const activate = (id: TitleMenuActionId): void => {
    switch (id) {
      case "classic":
        callbacks.onStartClassic?.();
        break;
      case "showcase":
        callbacks.onStartShowcase?.();
        break;
      case "replay":
        callbacks.onOpenReplay?.();
        break;
      case "agent":
        callbacks.onOpenAgent?.();
        break;
      case "settings":
        callbacks.onOpenSettings?.();
        break;
      case "daily":
        callbacks.onStartDaily?.();
        break;
      case "levels":
        callbacks.onOpenLevels?.();
        break;
      case "controls":
        if (controlsOpen) {
          closeControls();
        } else {
          showControls(true);
          closeButton.focus();
        }
        break;
    }
  };

  const menu = new TitleMenu(doc, activate, signal);
  const plaque = createEl(doc, "div", "title-plaque", PLAQUE_TEXT);
  plaque.setAttribute("data-testid", "title-plaque");
  const overlay = createEl(doc, "div", "title-overlay");
  overlay.append(painter.emblem, menu.root, plaque);
  const closeButton = createEl(
    doc,
    "button",
    "text-button title-controls-close",
    "Close",
  );
  closeButton.type = "button";
  closeButton.setAttribute("data-testid", "title-controls-close");
  const controlsPanel = buildControlsPanel(doc, closeButton);

  const root = createEl(
    doc,
    "section",
    `title-screen title-screen--${variant} title-screen--hidden`,
  );
  root.setAttribute("data-testid", "title-screen");
  root.setAttribute("data-title-variant", variant);
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "Tide Poppers Title Screen");
  // A click beside the menu or the Controls leaves the focus in here, and so the keys.
  root.tabIndex = -1;
  root.hidden = true;
  root.append(painter.canvas, overlay, controlsPanel);
  container.append(root);

  const showControls = (open: boolean): void => {
    controlsOpen = open;
    controlsPanel.hidden = !open;
    controlsPanel.classList.toggle("title-controls-panel--hidden", !open);
  };
  const closeControls = (): void => {
    showControls(false);
    if (visible) {
      menu.focus("controls");
    }
  };

  /** Paint now if something changed, or remember it until the screen is visible. */
  const redraw = (): void => {
    if (visible && needsRedraw) {
      needsRedraw = false;
      painter.paint(
        reducedMotion ? null : { ambientFrames, trail: trail.stars },
      );
    }
  };

  void painter.loadSeabed(() => {
    needsRedraw = true;
    redraw();
  });

  closeButton.addEventListener("click", closeControls, { signal });
  root.addEventListener(
    "keydown",
    (event) => {
      if (!visible) {
        return;
      }
      if (event.repeat && event.key === "Enter") {
        // Held since before the menu had the focus, it would click an item.
        event.preventDefault();
        return;
      }
      if (controlsOpen) {
        if (event.key === "Escape") {
          event.preventDefault();
          // The host would open the menu.
          event.stopPropagation();
          closeControls();
        }
      } else if (menu.handleKey(event.key)) {
        event.preventDefault();
      }
    },
    { signal },
  );
  root.addEventListener(
    "pointermove",
    ({ clientX, clientY }) => {
      if (!visible || reducedMotion) {
        return;
      }
      const { left, top, width, height } =
        painter.canvas.getBoundingClientRect();
      const x =
        width > 0 ? ((clientX - left) / width) * LOGICAL_CANVAS_WIDTH : clientX;
      const y =
        height > 0
          ? ((clientY - top) / height) * LOGICAL_CANVAS_HEIGHT
          : clientY;
      if (trail.follow(x, y)) {
        needsRedraw = true;
        redraw();
      }
    },
    { signal },
  );

  return {
    root,
    setVisible(nextVisible) {
      if (visible === nextVisible) {
        return;
      }
      visible = nextVisible;
      root.hidden = !nextVisible;
      root.classList.toggle("title-screen--hidden", !nextVisible);
      if (nextVisible) {
        needsRedraw = true;
        redraw();
      } else {
        trail.clear();
        lastStepMs = null;
        showControls(false);
      }
    },
    isVisible: () => visible,
    focusMenu: () => {
      menu.focus("classic");
    },
    setReducedMotion(reduced) {
      if (reduced !== reducedMotion) {
        reducedMotion = reduced;
        needsRedraw = true;
      }
      if (reduced) {
        trail.clear();
      }
      redraw();
    },
    setMenuNote: (id, text) => {
      menu.setNote(id, text);
    },
    stepAnimation() {
      if (!visible) {
        return;
      }
      const nowMs = performance.now();
      if (!reducedMotion) {
        const stepMs = lastStepMs === null ? 0 : nowMs - lastStepMs;
        ambientFrames +=
          (Math.max(0, Math.min(MAX_AMBIENT_STEP_MS, stepMs)) * 60) / 1000;
        trail.step();
        needsRedraw = true;
      }
      lastStepMs = nowMs;
      redraw();
    },
    dispose() {
      lifetime.abort();
      painter.dispose();
      root.remove();
    },
  };
}
