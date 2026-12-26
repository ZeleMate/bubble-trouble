import type { RendererKind } from "../render/index.js";
import { formatDailyNote, formatMedalCount } from "./levelBoard.js";
import { AgentDrawer } from "./shell/agentDrawer.js";
import type {
  GameShellCallbacks,
  GameShellHandle,
  ShellUiSettings,
} from "./shell/contract.js";
import { ControlKit, blurFocusedElement } from "./shell/controlKit.js";
import { GameMenu, type MenuPanel } from "./shell/gameMenu.js";
import { LevelBoardView } from "./shell/levelBoardView.js";
import { HudView } from "./shell/hudView.js";
import {
  layOutModern,
  layOutRetro,
  type ModernParts,
  type ShellLayout,
  type ShellParts,
} from "./shell/layouts.js";
import { ReplayDrawer } from "./shell/replayDrawer.js";
import { SettingsDrawer } from "./shell/settingsDrawer.js";
import { ThreatView } from "./shell/threatView.js";
import { mountTitleScreen } from "./titleScreen.js";

export type * from "./shell/contract.js";

const GAME_TITLE = "Tide Poppers";

function buildShotFrame(
  kit: ControlKit,
  callbacks: GameShellCallbacks,
): HTMLElement {
  const frame = kit.tagged("div", "modern-shot", "modern-shot");
  frame.hidden = true;
  frame.append(
    kit.el("p", "modern-shot-title", "Shot of the level"),
    kit.bareButton(
      "Skip · Space",
      "btn-skip-shot",
      () => {
        callbacks.onSkipShot?.();
      },
      "modern-shot-skip",
    ),
  );
  return frame;
}

function prefersReducedMotion(
  { reducedMotion }: ShellUiSettings,
  doc: Document,
): boolean {
  if (reducedMotion !== "auto") {
    return reducedMotion === "on";
  }
  const view = doc.defaultView;
  return (
    typeof view?.matchMedia === "function" &&
    view.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Mount the shell around the Arena: the HUD with its two buttons, the menu, the Settings,
 * Replay and Agent Run drawers and the title screen. Retro and Modern have the same parts and
 * lay them out differently.
 */
export function mountGameShell(
  kind: RendererKind,
  container: HTMLElement,
  callbacks: GameShellCallbacks = {},
): GameShellHandle {
  const doc = container.ownerDocument;
  const kit = new ControlKit(doc, kind);
  const hud = new HudView(kit, callbacks);
  const settings = new SettingsDrawer(kit, callbacks);
  const replay = new ReplayDrawer(kit, callbacks);
  const agent = new AgentDrawer(kit, callbacks);
  const setMenuOpen = (open: boolean): void => {
    menu.setOpen(open);
    hud.setMenuOpen(open);
    root.classList.toggle("shell--menu-open", open);
  };
  const openPanel = (panel: MenuPanel, byKeyboard: boolean): void => {
    const { drawer } = { settings, replay, agent }[panel];
    drawer.setOpen(true);
    if (panel === "agent") {
      callbacks.onOpenAgentDrawer?.();
    }
    setMenuOpen(false);
    if (byKeyboard) {
      drawer.focus();
    }
  };
  const menu = new GameMenu(kit, callbacks, hud.runInfo, openPanel);
  const arena = kit.tagged("div", "arena-stage", "arena-stage");
  const parts: ShellParts = {
    title: GAME_TITLE,
    arena,
    hud,
    menu,
    settings,
    replay,
    agent,
  };
  const modern: ModernParts | null =
    kind === "modern"
      ? {
          threats: new ThreatView(kit),
          shotFrame: buildShotFrame(kit, callbacks),
        }
      : null;
  const { root, titleMount, playArea }: ShellLayout =
    modern === null
      ? layOutRetro(kit, parts)
      : layOutModern(kit, parts, modern);
  container.replaceChildren(root);

  kit.listen(playArea, "pointerdown", () => {
    blurFocusedElement(doc);
  });

  const levelBoard = new LevelBoardView(kit, callbacks, () => {
    menu.focusLevels();
  });
  const titleScreen = mountTitleScreen(titleMount, {
    variant: kind,
    callbacks: {
      onStartClassic: () => callbacks.onTitleStartClassic?.(),
      onStartShowcase: () => callbacks.onTitleStartShowcase?.(),
      onOpenReplay: () => callbacks.onTitleOpenReplay?.(),
      onOpenAgent: () => callbacks.onTitleOpenAgent?.(),
      onOpenSettings: () => callbacks.onTitleOpenSettings?.(),
      onOpenLevels: () => callbacks.onOpenLevelBoard?.(),
      onStartDaily: () => callbacks.onStartDaily?.(),
    },
  });
  titleMount.append(levelBoard.root);

  return {
    root,
    arenaMount: arena,
    updateHud: (snapshot) => {
      hud.update(snapshot);
      menu.update(snapshot);
    },
    updateRadar: (snapshot, visible, reducedMotion) => {
      modern?.threats.update(snapshot, visible, reducedMotion);
    },
    updateAgentHud: (snapshot) => {
      agent.update(snapshot);
    },
    updateReplay: (state) => {
      replay.update(state);
    },
    updateSettings: (next) => {
      settings.update(next);
      menu.setLook(next.renderer ?? "retro");
      root.setAttribute("data-zoom", next.scaling);
      if (next.reducedMotion === "auto") {
        root.removeAttribute("data-reduced-motion");
      } else {
        root.setAttribute(
          "data-reduced-motion",
          String(next.reducedMotion === "on"),
        );
      }
      titleScreen.setReducedMotion(prefersReducedMotion(next, doc));
    },
    setSettingsOpen: (open) => {
      settings.drawer.setOpen(open);
    },
    isSettingsOpen: () => settings.drawer.open,
    setAgentDrawerOpen: (open) => {
      agent.drawer.setOpen(open);
    },
    isAgentDrawerOpen: () => agent.drawer.open,
    setReplayOpen: (open) => {
      replay.drawer.setOpen(open);
    },
    isReplayOpen: () => replay.drawer.open,
    setMenuOpen,
    isMenuOpen: () => menu.open,
    updateLevelBoard: (board) => {
      levelBoard.update(board);
      titleScreen.setMenuNote(
        "levels",
        board.medalsWon > 0 ? formatMedalCount(board) : "",
      );
      titleScreen.setMenuNote("daily", formatDailyNote(board.daily));
    },
    setLevelBoardOpen: (open) => {
      levelBoard.setOpen(open);
    },
    isLevelBoardOpen: () => levelBoard.open,
    setTitleScreenVisible: (visible) => {
      titleScreen.setVisible(visible);
      hud.setOnTitle(visible);
      menu.setOnTitle(visible);
      root.classList.toggle("shell--title-open", visible);
    },
    isTitleScreenVisible: () => titleScreen.isVisible(),
    focusTitleMenu: () => {
      titleScreen.focusMenu();
    },
    setShotVisible: (visible, paused = false) => {
      if (modern !== null) {
        modern.shotFrame.hidden = !visible;
        root.classList.toggle("modern-shell--shot", visible && !paused);
      }
    },
    stepTitleAnimation: () => {
      titleScreen.stepAnimation();
    },
    dispose: () => {
      titleScreen.dispose();
      kit.dispose();
      container.replaceChildren();
    },
  };
}
