import {
  formatDailyNote,
  formatMedalCount,
  type LevelBoardEntry,
  type LevelBoardSnapshot,
  type TrickBoardEntry,
} from "../levelBoard.js";
import type { GameShellCallbacks } from "./contract.js";
import { setText } from "../dom.js";
import type { ControlKit } from "./controlKit.js";
import { drawLevelMap, planLevelMap } from "./levelMap.js";

const MEDAL_GOALS = "★ HALF THE TIME LEFT   ★ NO LIFE LOST   ★ TWO AT ONCE";

function describe(entry: LevelBoardEntry, number: string): string {
  if (!entry.open) {
    return `Level ${number}, not reached yet`;
  }
  const won = entry.medals.filter((medal) => medal.won).length;
  return [
    `Level ${number}, ${entry.name}`,
    `${String(won)} of ${String(entry.medals.length)} medals`,
    ...(entry.bestText === null ? [] : [`best ${entry.bestText}`]),
  ].join(", ");
}

/**
 * The board of all Levels, over the title screen or a paused Run. Each Level shows its map,
 * Medals and best time, and starts a Run on a click.
 */
export class LevelBoardView {
  readonly root: HTMLElement;
  private readonly count: HTMLElement;
  private readonly daily: HTMLButtonElement;
  private readonly groups: HTMLElement;
  private readonly tricks: HTMLElement;
  private trickTiles: readonly HTMLButtonElement[] = [];
  /** Column by column, as they are on screen. */
  private columns: readonly (readonly HTMLButtonElement[])[] = [];
  private currentTile: HTMLButtonElement | null = null;
  private opener: HTMLElement | null = null;

  constructor(
    private readonly kit: ControlKit,
    private readonly callbacks: GameShellCallbacks,
    private readonly onClosed: () => void,
  ) {
    this.root = kit.tagged("section", "level-board", "level-board");
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Levels");
    // A click beside the tiles leaves the focus on the board, so its keys go on working.
    this.root.tabIndex = -1;
    this.root.hidden = true;
    this.count = kit.tagged("span", "level-board-count", "level-board-count");
    this.groups = kit.el("div", "level-board-groups");
    this.tricks = kit.tagged("section", "trick-board", "trick-board");
    this.tricks.setAttribute("aria-label", "Trick Shots");
    this.daily = kit.button(
      "",
      "level-board-daily",
      () => {
        callbacks.onStartDaily?.();
      },
      "level-board-daily",
    );
    const head = kit.el("header", "level-board-head");
    head.append(
      kit.el("h2", "level-board-title", "LEVELS"),
      this.count,
      this.daily,
      kit.button(
        "Close",
        "level-board-close",
        () => {
          this.setOpen(false);
        },
        "level-board-close",
      ),
    );
    const panel = kit.el("div", "level-board-panel");
    panel.append(
      head,
      this.groups,
      kit.el("p", "level-board-goals", MEDAL_GOALS),
      this.tricks,
    );
    this.root.append(panel);
    kit.listen(this.root, "keydown", (event) => {
      if (event instanceof KeyboardEvent && event.key === "Escape") {
        // The host listens for keys only once the renderer is loaded, and would take
        // this one for a pause after the board is closed.
        event.preventDefault();
        event.stopPropagation();
        this.setOpen(false);
        return;
      }
      if (
        event instanceof KeyboardEvent &&
        (event.key === "Tab"
          ? this.wrapFocus(event.shiftKey)
          : this.moveFocus(event.key))
      ) {
        event.preventDefault();
      }
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  setOpen(open: boolean): void {
    if (open === this.open) {
      return;
    }
    this.root.hidden = !open;
    if (open) {
      const { activeElement } = this.kit.doc;
      this.opener =
        activeElement instanceof HTMLElement &&
        activeElement !== this.kit.doc.body
          ? activeElement
          : null;
      (this.currentTile ?? this.columns[0]?.[0])?.focus();
    } else {
      // Only a player who came with the keyboard had a focus to go back to.
      this.opener?.focus();
      this.opener = null;
      this.onClosed();
    }
  }

  update(board: LevelBoardSnapshot): void {
    const { entries, daily } = board;
    setText(this.count, formatMedalCount(board));
    this.daily.textContent = [
      `DAILY REEF ${formatDailyNote(daily)}`,
      ...(daily.streak > 1 ? [`${String(daily.streak)} DAYS IN A ROW`] : []),
    ].join(" · ");
    this.currentTile = null;
    const byGroup = new Map<string, LevelBoardEntry[]>();
    for (const entry of entries) {
      byGroup.set(entry.group, [...(byGroup.get(entry.group) ?? []), entry]);
    }
    const columns: HTMLButtonElement[][] = [];
    this.groups.replaceChildren(
      ...[...byGroup].map(([name, members]) => {
        const tiles = members.map((entry) => this.buildTile(entry));
        columns.push(tiles.filter((tile) => !tile.disabled));
        const group = this.kit.el("section", "level-board-group");
        group.append(
          this.kit.el("h3", "level-board-group-name", name),
          ...tiles,
        );
        return group;
      }),
    );
    this.columns = columns.filter((column) => column.length > 0);
    this.updateTricks(board.tricks);
  }

  private updateTricks(tricks: readonly TrickBoardEntry[]): void {
    const { kit } = this;
    const solved = tricks.filter((trick) => trick.solved).length;
    this.trickTiles = tricks.map((trick, index) => {
      const number = String(index + 1);
      const tile = kit.bareButton(
        trick.solved ? `★ ${number}` : number,
        `trick-tile-${number}`,
        () => {
          this.callbacks.onStartTrickShots?.(index);
        },
        trick.solved ? "trick-tile trick-tile--solved" : "trick-tile",
      );
      tile.title = trick.name;
      tile.setAttribute(
        "aria-label",
        `Trick Shot ${number}, ${trick.name}, ${trick.solved ? "solved" : "not solved yet"}`,
      );
      if (trick.current) {
        tile.classList.add("trick-tile--current");
        this.currentTile = tile;
      }
      return tile;
    });
    this.tricks.replaceChildren(
      kit.el(
        "h3",
        "trick-board-name",
        `TRICK SHOTS ★ ${String(solved)}/${String(tricks.length)}`,
      ),
      ...this.trickTiles,
    );
  }

  private buildTile(entry: LevelBoardEntry): HTMLButtonElement {
    const { kit } = this;
    const { mode, levelIndex, open } = entry;
    const number = String(levelIndex + 1);
    const tile = kit.bareButton(
      "",
      `level-tile-${mode}-${number}`,
      () => {
        this.callbacks.onStartLevel?.(mode, levelIndex);
      },
      `level-tile level-tile--${entry.theme}`,
    );
    tile.disabled = !open;
    tile.setAttribute("aria-label", describe(entry, number));
    if (entry.current && open) {
      tile.classList.add("level-tile--current");
      this.currentTile = tile;
    }

    const map = kit.el("span", "level-tile-map");
    if (open) {
      const canvas = kit.el("canvas", "level-tile-canvas");
      drawLevelMap(canvas, planLevelMap(entry.level));
      map.append(canvas);
    } else {
      map.append(kit.el("span", "level-tile-locked", "?"));
    }
    const medals = kit.el("span", "level-tile-medals");
    for (const { won } of entry.medals) {
      medals.append(
        kit.el("span", won ? "medal medal--won" : "medal medal--missing"),
      );
    }
    for (const medal of medals.children) {
      medal.append(kit.el("span", "medal-star", "★"));
    }
    const facts = kit.el("span", "level-tile-facts");
    facts.append(
      medals,
      kit.el("span", "level-tile-best", entry.bestText ?? ""),
    );
    tile.append(
      map,
      kit.el(
        "span",
        "level-tile-name",
        open ? `${number} · ${entry.name}` : number,
      ),
      facts,
    );
    return tile;
  }

  /** Tab stays on the board. False while the browser can move on by itself. */
  private wrapFocus(backwards: boolean): boolean {
    const stops = [
      ...this.root.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
    ];
    const from = backwards ? stops[0] : stops.at(-1);
    const { activeElement } = this.kit.doc;
    if (activeElement !== from && !(backwards && activeElement === this.root)) {
      return false;
    }
    (backwards ? stops.at(-1) : stops[0])?.focus();
    return true;
  }

  /** Move between the open Levels with the arrow keys. False for any other key. */
  private moveFocus(key: string): boolean {
    const { activeElement } = this.kit.doc;
    const column = this.columns.findIndex((tiles) =>
      tiles.some((tile) => tile === activeElement),
    );
    const row =
      this.columns[column]?.findIndex((tile) => tile === activeElement) ?? 0;
    const step = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    }[key];
    if (step === undefined) {
      return false;
    }
    const [dx = 0, dy = 0] = step;
    const trick = this.trickTiles.findIndex((tile) => tile === activeElement);
    if (trick >= 0) {
      if (dy < 0) {
        // Up to the Level above it.
        const share = (trick + 0.5) / this.trickTiles.length;
        this.columns[Math.floor(share * this.columns.length)]?.at(-1)?.focus();
      } else {
        this.trickTiles[trick + dx]?.focus();
      }
      return true;
    }
    const isLastRow = row === (this.columns[column]?.length ?? 0) - 1;
    if (dy > 0 && column >= 0 && isLastRow) {
      const share = (column + 0.5) / this.columns.length;
      this.trickTiles[Math.floor(share * this.trickTiles.length)]?.focus();
      return true;
    }
    const next =
      this.columns[Math.max(0, Math.min(this.columns.length - 1, column + dx))];
    next?.[Math.max(0, Math.min(next.length - 1, row + dy))]?.focus();
    return true;
  }
}
