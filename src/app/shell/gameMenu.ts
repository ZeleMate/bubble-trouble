import type { RendererKind } from "../../render/index.js";
import { setAttr, setHidden } from "../dom.js";
import type { HudSnapshot } from "../hudState.js";
import type { GameShellCallbacks } from "./contract.js";
import type { ControlKit, MenuRow } from "./controlKit.js";

const MOVE_HINT = "Arrows or WASD swim · Space or Z pushes · M sound";

/** What the menu opens beside the picture. */
export type MenuPanel = "replay" | "agent" | "settings";

/**
 * Everything that is not needed while playing, on one page over the picture. The host pauses
 * the Run while it is open. On the title screen, which is a menu itself, only the sound and
 * the look are left.
 */
export class GameMenu {
  readonly root: HTMLElement;
  private readonly rows: readonly HTMLElement[];
  /** Rows and texts that belong to a Run. */
  private readonly runOnly: readonly HTMLElement[];
  private readonly resume: MenuRow;
  private readonly levels: MenuRow;
  private readonly sound: MenuRow;
  private readonly look: MenuRow;
  private lookKind: RendererKind;
  private isOnTitle = false;
  private isRunOver = false;

  constructor(
    private readonly kit: ControlKit,
    private readonly callbacks: GameShellCallbacks,
    /** Where the Run stands: the Level, its Act and the high score. */
    runInfo: HTMLElement,
    openPanel: (panel: MenuPanel, byKeyboard: boolean) => void,
  ) {
    this.root = kit.tagged("section", "game-menu", "game-menu");
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Menu");
    // A click beside the rows leaves the focus in the menu, so its keys go on working.
    this.root.tabIndex = -1;
    this.root.hidden = true;

    this.lookKind = kit.kind;
    this.resume = kit.menuRow(
      "Resume",
      "btn-resume",
      () => {
        callbacks.onToggleMenu?.();
      },
      "P",
    );
    const restart = kit.menuRow("Restart", "btn-restart", () => {
      callbacks.onRestartRun?.();
    });
    this.levels = kit.menuRow("Levels", "btn-levels", () => {
      callbacks.onOpenLevelBoard?.();
    });
    const panelRow = (label: string, panel: MenuPanel): MenuRow => {
      const row = kit.menuRow(label, `btn-${panel}`, () => undefined);
      kit.listen(row.root, "click", (event) => {
        // `detail` counts mouse clicks. It is 0 for Enter and Space.
        openPanel(panel, (event as MouseEvent).detail === 0);
      });
      return row;
    };
    const replays = panelRow("Replays", "replay");
    const agent = panelRow("Agent run", "agent");
    this.sound = kit.menuRow("Sound", "btn-mute", () => {
      callbacks.onToggleMute?.();
    });
    this.look = kit.menuRow("Look", "setting-renderer", () => {
      callbacks.onSelectRenderer?.(
        this.lookKind === "modern" ? "retro" : "modern",
      );
    });
    const settings = panelRow("Settings", "settings");
    const mainMenu = kit.menuRow("Main menu", "btn-main-menu", () => {
      callbacks.onOpenMainMenu?.();
    });

    const rows = [
      this.resume,
      restart,
      this.levels,
      replays,
      agent,
      this.sound,
      this.look,
      settings,
      mainMenu,
    ];
    this.rows = rows.map((row) => row.root);
    this.runOnly = [
      runInfo,
      ...rows
        .filter((row) => row !== this.sound && row !== this.look)
        .map((row) => row.root),
    ];
    const list = kit.el("nav", "menu-rows");
    list.setAttribute("aria-label", "Game");
    list.append(...this.rows);
    const page = kit.el("div", "menu-page");
    page.append(
      runInfo,
      list,
      kit.el(
        "p",
        "menu-hint",
        kit.kind === "modern"
          ? `${MOVE_HINT} · V camera · Q and E turn it`
          : MOVE_HINT,
      ),
    );
    this.root.append(page);

    for (const row of this.rows) {
      // Not pointerenter: it also comes when the menu opens under a pointer at rest.
      kit.listen(row, "pointermove", () => {
        if (kit.doc.activeElement !== row) {
          row.focus();
        }
      });
    }
    kit.listen(this.root, "keydown", (event) => {
      if (event instanceof KeyboardEvent) {
        this.handleKey(event);
      }
    });
    this.setLook(this.lookKind);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  setOpen(open: boolean): void {
    if (open === this.open) {
      return;
    }
    const { activeElement } = this.kit.doc;
    if (
      !open &&
      activeElement instanceof HTMLElement &&
      this.root.contains(activeElement)
    ) {
      // Back to the game.
      activeElement.blur();
    }
    this.root.hidden = !open;
    if (open) {
      this.visibleRows()[0]?.focus();
    }
  }

  /** Take the keyboard back from the Level Board, if it was opened over the menu. */
  focusLevels(): void {
    if (this.open) {
      this.levels.root.focus();
    }
  }

  setOnTitle(isOnTitle: boolean): void {
    this.isOnTitle = isOnTitle;
    this.syncRows();
  }

  setLook(kind: RendererKind): void {
    this.lookKind = kind;
    this.look.setNote(kind === "modern" ? "Modern" : "Retro");
    setAttr(this.look.root, "data-look", kind);
  }

  update({ muted, banner }: HudSnapshot): void {
    this.sound.setNote(muted ? "Off" : "On");
    this.isRunOver = banner.kind === "run_won" || banner.kind === "game_over";
    this.syncRows();
  }

  private syncRows(): void {
    for (const el of this.runOnly) {
      setHidden(el, this.isOnTitle);
    }
    // There is nothing to go back to after the end of a Run.
    setHidden(this.resume.root, this.isOnTitle || this.isRunOver);
  }

  private visibleRows(): readonly HTMLElement[] {
    return this.rows.filter((row) => !row.hidden);
  }

  private handleKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      // The host would open the menu again.
      event.stopPropagation();
      // Held since it opened the menu, it would close it at once.
      if (!event.repeat) {
        this.callbacks.onToggleMenu?.();
      }
      return;
    }
    if (event.key === "Enter" && event.repeat) {
      // Held since it opened the menu, it would click the first row.
      event.preventDefault();
      return;
    }
    const step =
      event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey)
        ? 1
        : event.key === "ArrowUp" || event.key === "Tab"
          ? -1
          : 0;
    if (step !== 0) {
      event.preventDefault();
      this.moveFocus(step);
    }
  }

  private moveFocus(step: 1 | -1): void {
    const rows = this.visibleRows();
    const { activeElement } = this.kit.doc;
    const from = rows.findIndex((row) => row === activeElement);
    const to = from < 0 ? (step > 0 ? 0 : rows.length - 1) : from + step;
    rows[(to + rows.length) % rows.length]?.focus();
  }
}
