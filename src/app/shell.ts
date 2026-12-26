import type { RendererKind } from "../render/index.js";
import { AgentDrawer } from "./shell/agentDrawer.js";
import type {
  GameShellCallbacks,
  GameShellHandle,
  ShellUiSettings,
} from "./shell/contract.js";
import { ControlKit, blurFocusedElement } from "./shell/controlKit.js";
import { formatDailyNote, formatMedalCount } from "./levelBoard.js";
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
 * Mount the shell around the Arena: the HUD, the toolbar, the Settings, Replay and Agent Run
 * drawers and the title screen. Retro and Modern have the same parts and lay them out
 * differently.
 */
export function mountGameShell(
  kind: RendererKind,
  container: HTMLElement,
  callbacks: GameShellCallbacks = {},
): GameShellHandle {
  const doc = container.ownerDocument;
  const kit = new ControlKit(doc, kind === "modern" ? "modern" : "mac");
  const parts: ShellParts = {
    title: GAME_TITLE,
    arena: kit.tagged("div", "arena-stage", `${kit.prefix}-arena-stage`),
    hud: new HudView(kit, callbacks),
    settings: new SettingsDrawer(kit, callbacks),
    replay: new ReplayDrawer(kit, callbacks),
    agent: new AgentDrawer(kit, callbacks, (open) => {
      root.classList.toggle(`${kind}-shell--agent-open`, open);
    }),
  };
  const { arena, hud, settings, replay, agent } = parts;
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

  const levelBoard = new LevelBoardView(kit, callbacks);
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
      root.classList.toggle(`${kind}-shell--title-open`, visible);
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
