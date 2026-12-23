import { planRisingAirBubbles } from "../render/retro/scene/planEffects.js";
import {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "../render/retro/layoutPlanner.js";
import {
  AMBIENT_BUBBLE_PADDING,
  getAmbientBubbleBuffer,
} from "../render/retro/retroVfx.js";
import { loadSeabedTile, type SeabedTile } from "../render/retro/sheetAtlas.js";
import {
  isPixelBuffer,
  type PixelBuffer,
} from "../render/retro/spriteManifest.js";
import {
  TITLE_EMBLEM_HEIGHT,
  TITLE_EMBLEM_WIDTH,
  getTitleStarBuffer,
  renderTitleBackdropBuffer,
  renderTitleEmblemBuffer,
} from "../render/retro/titleScreenArt.js";
import { canLetter, createMarkerLettering } from "./markerLettering.js";

export type TitleMenuActionId =
  "classic" | "showcase" | "replay" | "agent" | "settings" | "controls";

export interface TitleMenuItem {
  readonly id: TitleMenuActionId;
  readonly label: string;
  readonly testId: string;
  readonly column: 0 | 1;
  readonly row: 0 | 1 | 2;
}

export const TITLE_MENU_ITEMS: readonly TitleMenuItem[] = Object.freeze([
  {
    id: "classic",
    label: "CLASSIC",
    testId: "title-btn-classic",
    column: 0,
    row: 0,
  },
  {
    id: "showcase",
    label: "SHOWCASE",
    testId: "title-btn-showcase",
    column: 0,
    row: 1,
  },
  {
    id: "replay",
    label: "REPLAY",
    testId: "title-btn-replay",
    column: 0,
    row: 2,
  },
  {
    id: "agent",
    label: "AGENT RUN",
    testId: "title-btn-agent",
    column: 1,
    row: 0,
  },
  {
    id: "settings",
    label: "SETTINGS",
    testId: "title-btn-settings",
    column: 1,
    row: 1,
  },
  {
    id: "controls",
    label: "CONTROLS",
    testId: "title-btn-controls",
    column: 1,
    row: 2,
  },
]);

export const TITLE_TRAIL_MAX_STARS = 24;
export const TITLE_TRAIL_MIN_DISTANCE_PX = 10;
export const TITLE_TRAIL_DURATION_FRAMES = 24;
/** Longest step the rising air bubbles take in one frame, e.g. after the tab was hidden. */
const MAX_AMBIENT_STEP_MS = 100;

export interface TrailStarPoint {
  readonly x: number;
  readonly y: number;
}

export interface TrailStar {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly sizePx: 12 | 16 | 20;
  readonly ageFrames: number;
  readonly durationFrames: number;
}

export interface SpawnTrailStarResult {
  readonly trail: readonly TrailStar[];
  readonly spawned: boolean;
  readonly lastSpawn: TrailStarPoint | null;
}

/** Compute next focused menu index in the 2-column × 3-row Title Screen menu. */
export function nextTitleFocusIndex(
  currentIndex: number,
  key: string,
): number | null {
  const count = TITLE_MENU_ITEMS.length;
  const safeIndex =
    currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
  const col = Math.floor(safeIndex / 3);
  const row = safeIndex % 3;

  switch (key) {
    case "ArrowUp":
      return col * 3 + ((row + 2) % 3);
    case "ArrowDown":
      return col * 3 + ((row + 1) % 3);
    case "ArrowLeft":
    case "ArrowRight":
      return ((col + 1) % 2) * 3 + row;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** Spawn a 5-pointed yellow star trail particle when pointer moves >= 10 px (suppressed under reducedMotion). */
export function spawnTrailStar(
  trail: readonly TrailStar[],
  x: number,
  y: number,
  lastSpawn: TrailStarPoint | null,
  reducedMotion: boolean,
): SpawnTrailStarResult {
  if (reducedMotion || !Number.isFinite(x) || !Number.isFinite(y)) {
    return { trail: [], spawned: false, lastSpawn: null };
  }
  if (
    lastSpawn !== null &&
    Math.hypot(x - lastSpawn.x, y - lastSpawn.y) < TITLE_TRAIL_MIN_DISTANCE_PX
  ) {
    return { trail, spawned: false, lastSpawn };
  }
  const sizes: readonly (12 | 16 | 20)[] = [16, 12, 20];
  const idx = trail.length;
  const star: TrailStar = {
    x,
    y,
    vx: ((idx % 3) - 1) * 0.25,
    vy: 0.4 + (idx % 2) * 0.2,
    sizePx: sizes[idx % sizes.length] ?? 16,
    ageFrames: 0,
    durationFrames: TITLE_TRAIL_DURATION_FRAMES,
  };
  const next = [...trail, star];
  if (next.length > TITLE_TRAIL_MAX_STARS) {
    next.splice(0, next.length - TITLE_TRAIL_MAX_STARS);
  }
  return { trail: next, spawned: true, lastSpawn: { x, y } };
}

/** Advance star cursor trail particles by one rendered frame (empty under reducedMotion). */
export function advanceTrailStars(
  trail: readonly TrailStar[],
  reducedMotion: boolean,
): readonly TrailStar[] {
  if (reducedMotion || trail.length === 0) {
    return [];
  }
  const next: TrailStar[] = [];
  for (const star of trail) {
    const age = star.ageFrames + 1;
    if (age < star.durationFrames) {
      next.push({
        ...star,
        x: star.x + star.vx,
        y: star.y + star.vy,
        ageFrames: age,
      });
    }
  }
  return next;
}

export interface TitleScreenCallbacks {
  readonly onStartClassic?: () => void;
  readonly onStartShowcase?: () => void;
  readonly onOpenReplay?: () => void;
  readonly onOpenAgent?: () => void;
  readonly onOpenSettings?: () => void;
}

export interface MountTitleScreenOptions {
  readonly variant: "retro" | "modern";
  readonly callbacks?: TitleScreenCallbacks;
  readonly reducedMotion?: boolean;
}

export interface TitleScreenHandle {
  readonly root: HTMLElement;
  setVisible(visible: boolean): void;
  isVisible(): boolean;
  setReducedMotion(reduced: boolean): void;
  setControlsOpen(open: boolean): void;
  isControlsOpen(): boolean;
  stepAnimation(): void;
  focusDefault(): void;
  getTrailLength(): number;
  dispose(): void;
}

const CONTROLS_ROWS: readonly (readonly [string, string])[] = [
  ["Move", "Arrow Keys / WASD"],
  ["Push Bubble", "Space / Z"],
  ["Pause", "P / Escape"],
  ["Mute Audio", "M"],
  ["Camera (Modern)", "V"],
];

function createTitleEl<K extends keyof HTMLElementTagNameMap>(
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

/**
 * Mount the 1996-inspired full-bleed Tide Poppers Title Screen with sculpted 3D emblem,
 * dense dark-purple foam cluster, rising air bubbles, two-column yellow menu, gold-outlined
 * plaque, and star cursor trail.
 */
export function mountTitleScreen(
  container: HTMLElement,
  options: MountTitleScreenOptions,
): TitleScreenHandle {
  const doc = container.ownerDocument;
  const callbacks = options.callbacks ?? {};
  // In Modern the live reef shows behind the title, so nothing is painted over it.
  const showsReef = options.variant === "modern";
  const emblemScale = showsReef ? 2 : 1;
  let visible = false;
  let reducedMotion = options.reducedMotion ?? false;
  let controlsOpen = false;
  let activeIndex = 0;
  let trail: readonly TrailStar[] = [];
  let lastSpawn: TrailStarPoint | null = null;
  let needsRedraw = true;
  /** How long the air bubbles have been rising, in 60ths of a second. */
  let ambientFrames = 0;
  let lastStepMs: number | null = null;

  const root = createTitleEl(
    doc,
    "section",
    `title-screen title-screen--${options.variant} title-screen--hidden`,
  );
  root.setAttribute("data-testid", "title-screen");
  root.setAttribute("data-title-variant", options.variant);
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "Tide Poppers Title Screen");
  root.hidden = true;

  const canvas = createTitleEl(doc, "canvas", "title-canvas");
  canvas.width = LOGICAL_CANVAS_WIDTH;
  canvas.height = LOGICAL_CANVAS_HEIGHT;
  canvas.setAttribute("data-testid", "title-canvas");
  canvas.setAttribute("aria-hidden", "true");

  const overlay = createTitleEl(doc, "div", "title-overlay");
  const emblemCanvas = createTitleEl(doc, "canvas", "title-emblem-canvas");
  emblemCanvas.width = TITLE_EMBLEM_WIDTH * emblemScale;
  emblemCanvas.height = TITLE_EMBLEM_HEIGHT * emblemScale;
  emblemCanvas.setAttribute("data-testid", "title-emblem");
  emblemCanvas.setAttribute("aria-label", "Tide Poppers");

  const menuGrid = createTitleEl(doc, "nav", "title-menu-grid");
  menuGrid.setAttribute("aria-label", "Main Menu");

  const leftCol = createTitleEl(doc, "div", "title-menu-col");
  const rightCol = createTitleEl(doc, "div", "title-menu-col");
  const buttons: HTMLButtonElement[] = [];

  const updateActiveButtonMarker = (): void => {
    for (let i = 0; i < buttons.length; i += 1) {
      const btn = buttons[i];
      if (btn !== undefined) {
        btn.classList.toggle("title-menu-btn--active", i === activeIndex);
      }
    }
  };

  for (const item of TITLE_MENU_ITEMS) {
    const btn = createTitleEl(doc, "button", "title-menu-btn");
    btn.type = "button";
    btn.setAttribute("data-testid", item.testId);
    const star = createTitleEl(doc, "span", "title-menu-star", "★");
    star.setAttribute("aria-hidden", "true");
    const label = createTitleEl(doc, "span", "title-menu-label", item.label);
    btn.append(star, label);
    if (canLetter(item.label)) {
      // The drawing replaces the text on screen; the text stays for screen readers.
      label.classList.add("title-menu-label--read-only");
      btn.append(createMarkerLettering(doc, item.label));
    }
    buttons.push(btn);
    if (item.column === 0) {
      leftCol.append(btn);
    } else {
      rightCol.append(btn);
    }
  }
  updateActiveButtonMarker();
  menuGrid.append(leftCol, rightCol);

  const plaque = createTitleEl(
    doc,
    "div",
    "title-plaque",
    "TIDE POPPERS · 1996 ARCADE EDITION · ARROWS / WASD + SPACE TO PLAY",
  );
  plaque.setAttribute("data-testid", "title-plaque");

  // Controls modal card inside Title Screen
  const controlsPanel = createTitleEl(
    doc,
    "section",
    "title-controls-panel title-controls-panel--hidden",
  );
  controlsPanel.setAttribute("data-testid", "title-controls-panel");
  controlsPanel.setAttribute("aria-label", "Game Controls");
  controlsPanel.hidden = true;

  const controlsTitle = createTitleEl(
    doc,
    "h2",
    "title-controls-heading",
    "CONTROLS",
  );
  const controlsList = createTitleEl(doc, "dl", "title-controls-list");
  for (const [action, keys] of CONTROLS_ROWS) {
    const row = createTitleEl(doc, "div", "title-controls-row");
    row.append(
      createTitleEl(doc, "dt", "title-controls-key", action),
      createTitleEl(doc, "dd", "title-controls-val", keys),
    );
    controlsList.append(row);
  }
  const controlsCloseBtn = createTitleEl(
    doc,
    "button",
    "title-controls-close",
    "CLOSE",
  );
  controlsCloseBtn.type = "button";
  controlsCloseBtn.setAttribute("data-testid", "title-controls-close");
  controlsPanel.append(controlsTitle, controlsList, controlsCloseBtn);

  overlay.append(emblemCanvas, menuGrid, plaque);
  root.append(canvas, overlay, controlsPanel);
  container.append(root);

  const bufferCanvasCache = new WeakMap<PixelBuffer, HTMLCanvasElement>();
  const ctx =
    typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  const emblemCtx =
    typeof emblemCanvas.getContext === "function"
      ? emblemCanvas.getContext("2d")
      : null;
  let emblemPainted = false;
  let seabedTile: SeabedTile | null = null;
  let seabedBackdropCanvas: HTMLCanvasElement | null = null;
  let disposed = false;

  if (!showsReef && typeof Image !== "undefined") {
    void loadSeabedTile("act1_shallows", {
      onWarning: (message) => {
        if (!disposed) {
          console.warn(message);
        }
      },
    }).then((tile) => {
      if (tile === null || disposed) {
        return;
      }
      seabedTile = tile;
      needsRedraw = true;
      if (visible) {
        drawCanvas();
      }
    });
  }

  const getCustomSeabedBackdrop = (): HTMLCanvasElement | null => {
    if (seabedBackdropCanvas !== null) {
      return seabedBackdropCanvas;
    }
    if (seabedTile === null) {
      return null;
    }
    const { source, width: tw, height: th } = seabedTile;
    const image = isPixelBuffer(source) ? resolveBufferCanvas(source) : source;
    if (image === null) {
      return null;
    }
    const off = doc.createElement("canvas");
    off.width = LOGICAL_CANVAS_WIDTH;
    off.height = LOGICAL_CANVAS_HEIGHT;
    const offCtx =
      typeof off.getContext === "function" ? off.getContext("2d") : null;
    if (offCtx === null) {
      return null;
    }
    for (let y = 0; y < LOGICAL_CANVAS_HEIGHT; y += th) {
      for (let x = 0; x < LOGICAL_CANVAS_WIDTH; x += tw) {
        offCtx.drawImage(image, x, y);
      }
    }
    const rad = offCtx.createRadialGradient(
      LOGICAL_CANVAS_WIDTH * 0.5,
      LOGICAL_CANVAS_HEIGHT * 0.34,
      LOGICAL_CANVAS_WIDTH * 0.14,
      LOGICAL_CANVAS_WIDTH * 0.5,
      LOGICAL_CANVAS_HEIGHT * 0.44,
      LOGICAL_CANVAS_WIDTH * 0.62,
    );
    rad.addColorStop(0, "rgba(0, 0, 0, 0.08)");
    rad.addColorStop(1, "rgba(2, 6, 14, 0.54)");
    offCtx.fillStyle = rad;
    offCtx.fillRect(0, 0, LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT);
    const menuShade = offCtx.createLinearGradient(
      0,
      LOGICAL_CANVAS_HEIGHT * 0.42,
      0,
      LOGICAL_CANVAS_HEIGHT,
    );
    menuShade.addColorStop(0, "rgba(2, 6, 14, 0)");
    menuShade.addColorStop(1, "rgba(2, 6, 14, 0.48)");
    offCtx.fillStyle = menuShade;
    offCtx.fillRect(0, 0, LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT);
    seabedBackdropCanvas = off;
    return off;
  };

  const resolveBufferCanvas = (buf: PixelBuffer): HTMLCanvasElement | null => {
    const cached = bufferCanvasCache.get(buf);
    if (cached !== undefined) {
      return cached;
    }
    const off = doc.createElement("canvas");
    off.width = buf.width;
    off.height = buf.height;
    const offCtx =
      typeof off.getContext === "function" ? off.getContext("2d") : null;
    if (
      offCtx !== null &&
      typeof offCtx.createImageData === "function" &&
      typeof offCtx.putImageData === "function"
    ) {
      const imgData = offCtx.createImageData(buf.width, buf.height);
      imgData.data.set(buf.data);
      offCtx.putImageData(imgData, 0, 0);
      bufferCanvasCache.set(buf, off);
      return off;
    }
    return null;
  };

  const drawCanvas = (): void => {
    needsRedraw = false;
    if (!emblemPainted && emblemCtx !== null) {
      const emblem = resolveBufferCanvas(renderTitleEmblemBuffer(emblemScale));
      if (emblem !== null) {
        emblemCtx.imageSmoothingEnabled = false;
        emblemCtx.clearRect(0, 0, emblemCanvas.width, emblemCanvas.height);
        emblemCtx.drawImage(emblem, 0, 0);
        emblemPainted = true;
      }
    }
    if (ctx === null) {
      return;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOGICAL_CANVAS_WIDTH, LOGICAL_CANVAS_HEIGHT);

    const backdrop = showsReef
      ? null
      : (getCustomSeabedBackdrop() ??
        resolveBufferCanvas(
          renderTitleBackdropBuffer(
            LOGICAL_CANVAS_WIDTH,
            LOGICAL_CANVAS_HEIGHT,
          ),
        ));
    if (backdrop !== null) {
      ctx.drawImage(backdrop, 0, 0);
    }

    if (!reducedMotion) {
      const airBubbles = showsReef
        ? []
        : planRisingAirBubbles(ambientFrames, LOGICAL_CANVAS_HEIGHT);
      for (const air of airBubbles) {
        const airImg = resolveBufferCanvas(
          getAmbientBubbleBuffer(air.diameterPx, air.wobbleStep),
        );
        if (airImg === null) {
          continue;
        }
        ctx.save();
        ctx.globalAlpha = air.alpha;
        ctx.drawImage(
          airImg,
          air.x - AMBIENT_BUBBLE_PADDING,
          air.y - AMBIENT_BUBBLE_PADDING,
        );
        ctx.restore();
      }
      for (const star of trail) {
        const starImg = resolveBufferCanvas(getTitleStarBuffer(star.sizePx));
        if (starImg === null) {
          continue;
        }
        const alpha = Math.max(
          0,
          1 - star.ageFrames / Math.max(1, star.durationFrames),
        );
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(
          starImg,
          Math.round(star.x - star.sizePx * 0.5),
          Math.round(star.y - star.sizePx * 0.5),
        );
        ctx.restore();
      }
    }
  };

  const setControlsOpen = (open: boolean): void => {
    controlsOpen = open;
    controlsPanel.hidden = !open;
    controlsPanel.classList.toggle("title-controls-panel--hidden", !open);
    if (open) {
      controlsCloseBtn.focus();
    } else if (visible) {
      buttons[5]?.focus();
    }
  };

  const cleanups: (() => void)[] = [];
  const listen = (
    target: EventTarget,
    type: string,
    handler: (ev: Event) => void,
  ): void => {
    target.addEventListener(type, handler);
    cleanups.push(() => {
      target.removeEventListener(type, handler);
    });
  };

  const activateItem = (id: TitleMenuActionId): void => {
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
      case "controls":
        setControlsOpen(!controlsOpen);
        break;
    }
  };

  for (let i = 0; i < buttons.length; i += 1) {
    const btn = buttons[i];
    const item = TITLE_MENU_ITEMS[i];
    if (btn === undefined || item === undefined) {
      continue;
    }
    listen(btn, "focus", () => {
      activeIndex = i;
      updateActiveButtonMarker();
    });
    listen(btn, "pointerenter", () => {
      activeIndex = i;
      updateActiveButtonMarker();
    });
    listen(btn, "click", () => {
      activeIndex = i;
      updateActiveButtonMarker();
      activateItem(item.id);
    });
  }

  listen(controlsCloseBtn, "click", () => {
    setControlsOpen(false);
  });

  listen(root, "keydown", (ev) => {
    if (!visible) {
      return;
    }
    const ke = ev as KeyboardEvent;
    if (controlsOpen) {
      if (ke.key === "Escape") {
        ke.preventDefault();
        setControlsOpen(false);
      }
      return;
    }
    const nextIdx = nextTitleFocusIndex(activeIndex, ke.key);
    if (nextIdx !== null) {
      ke.preventDefault();
      activeIndex = nextIdx;
      updateActiveButtonMarker();
      buttons[activeIndex]?.focus();
    }
  });

  listen(root, "pointermove", (ev) => {
    if (!visible || reducedMotion) {
      return;
    }
    const pe = ev as PointerEvent;
    const rect = canvas.getBoundingClientRect();
    const x =
      rect.width > 0
        ? ((pe.clientX - rect.left) / rect.width) * LOGICAL_CANVAS_WIDTH
        : pe.clientX;
    const y =
      rect.height > 0
        ? ((pe.clientY - rect.top) / rect.height) * LOGICAL_CANVAS_HEIGHT
        : pe.clientY;
    const res = spawnTrailStar(trail, x, y, lastSpawn, reducedMotion);
    trail = res.trail;
    lastSpawn = res.lastSpawn;
    if (res.spawned) {
      needsRedraw = true;
      drawCanvas();
    }
  });

  return {
    root,
    setVisible(nextVisible: boolean): void {
      if (visible === nextVisible) {
        return;
      }
      visible = nextVisible;
      root.hidden = !nextVisible;
      root.classList.toggle("title-screen--hidden", !nextVisible);
      if (!nextVisible) {
        trail = [];
        lastSpawn = null;
        lastStepMs = null;
        if (controlsOpen) {
          controlsOpen = false;
          controlsPanel.hidden = true;
          controlsPanel.classList.add("title-controls-panel--hidden");
        }
      } else {
        needsRedraw = true;
        drawCanvas();
      }
    },
    isVisible(): boolean {
      return visible;
    },
    setReducedMotion(reduced: boolean): void {
      if (reduced !== reducedMotion) {
        needsRedraw = true;
      }
      reducedMotion = reduced;
      if (reduced) {
        trail = [];
        lastSpawn = null;
      }
      if (visible && needsRedraw) {
        drawCanvas();
      }
    },
    setControlsOpen,
    isControlsOpen(): boolean {
      return controlsOpen;
    },
    stepAnimation(): void {
      if (!visible) {
        return;
      }
      const nowMs = performance.now();
      if (!reducedMotion) {
        const stepMs = lastStepMs === null ? 0 : nowMs - lastStepMs;
        ambientFrames +=
          (Math.max(0, Math.min(MAX_AMBIENT_STEP_MS, stepMs)) * 60) / 1000;
        needsRedraw = true;
      }
      lastStepMs = nowMs;
      if (trail.length > 0) {
        trail = advanceTrailStars(trail, reducedMotion);
        needsRedraw = true;
      }
      if (needsRedraw) {
        drawCanvas();
      }
    },
    focusDefault(): void {
      activeIndex = 0;
      updateActiveButtonMarker();
      buttons[0]?.focus();
    },
    getTrailLength(): number {
      return trail.length;
    },
    dispose(): void {
      disposed = true;
      for (const cleanup of cleanups) {
        cleanup();
      }
      root.remove();
    },
  };
}
