import { canLetter, createMarkerLettering } from "../markerLettering.js";
import { createEl } from "../dom.js";

export type TitleMenuActionId =
  | "classic"
  | "showcase"
  | "replay"
  | "agent"
  | "settings"
  | "controls"
  | "levels";

interface TitleMenuItem {
  readonly id: TitleMenuActionId;
  readonly label: string;
}

const ROWS_PER_COLUMN = 3;
/** Two columns from top to bottom, then one item below both. */
const TITLE_MENU_ITEMS: readonly TitleMenuItem[] = [
  { id: "classic", label: "CLASSIC" },
  { id: "showcase", label: "SHOWCASE" },
  { id: "replay", label: "REPLAY" },
  { id: "agent", label: "AGENT RUN" },
  { id: "settings", label: "SETTINGS" },
  { id: "controls", label: "CONTROLS" },
  { id: "levels", label: "LEVELS" },
];
const LAST_INDEX = TITLE_MENU_ITEMS.length - 1;

/** Next focused item in the menu of 2 columns × 3 rows with one item below. */
export function nextTitleFocusIndex(
  currentIndex: number,
  key: string,
): number | null {
  const count = TITLE_MENU_ITEMS.length;
  const index = currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
  const column = Math.floor(index / ROWS_PER_COLUMN);
  const row = index % ROWS_PER_COLUMN;
  if (index === LAST_INDEX && key.startsWith("Arrow")) {
    switch (key) {
      case "ArrowDown":
        return 0;
      case "ArrowRight":
        return LAST_INDEX - 1;
      default:
        return ROWS_PER_COLUMN - 1;
    }
  }
  switch (key) {
    case "ArrowUp":
      return row === 0 ? LAST_INDEX : index - 1;
    case "ArrowDown":
      return row === ROWS_PER_COLUMN - 1 ? LAST_INDEX : index + 1;
    case "ArrowLeft":
    case "ArrowRight":
      return ((column + 1) % 2) * ROWS_PER_COLUMN + row;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

function createMenuButton(
  doc: Document,
  { id, label }: TitleMenuItem,
): HTMLButtonElement {
  const button = createEl(doc, "button", "title-menu-btn");
  button.type = "button";
  button.setAttribute("data-testid", `title-btn-${id}`);
  const star = createEl(doc, "span", "title-menu-star", "★");
  star.setAttribute("aria-hidden", "true");
  const text = createEl(doc, "span", "title-menu-label", label);
  button.append(star, text);
  if (canLetter(label)) {
    // The drawing replaces the text on screen; the text stays for screen readers.
    text.classList.add("title-menu-label--read-only");
    button.append(createMarkerLettering(doc, label));
  }
  return button;
}

/** The two-column menu. One item is marked: the last one focused, pointed at or reached by key. */
export class TitleMenu {
  readonly root: HTMLElement;
  private readonly buttons: readonly HTMLButtonElement[];
  private readonly medalCount: HTMLElement;
  private activeIndex = 0;

  constructor(
    doc: Document,
    onActivate: (id: TitleMenuActionId) => void,
    signal: AbortSignal,
  ) {
    this.root = createEl(doc, "nav", "title-menu-grid");
    this.root.setAttribute("aria-label", "Main Menu");
    this.buttons = TITLE_MENU_ITEMS.map((item, index) => {
      const button = createMenuButton(doc, item);
      const mark = (): void => {
        this.mark(index);
      };
      button.addEventListener("focus", mark, { signal });
      button.addEventListener("pointerenter", mark, { signal });
      button.addEventListener(
        "click",
        () => {
          this.mark(index);
          onActivate(item.id);
        },
        { signal },
      );
      return button;
    });
    for (let i = 0; i < LAST_INDEX; i += ROWS_PER_COLUMN) {
      const column = createEl(doc, "div", "title-menu-col");
      column.append(...this.buttons.slice(i, i + ROWS_PER_COLUMN));
      this.root.append(column);
    }
    this.medalCount = createEl(doc, "span", "title-menu-count");
    const levels = this.buttons[LAST_INDEX];
    if (levels !== undefined) {
      levels.classList.add("title-menu-levels");
      levels.append(this.medalCount);
      this.root.append(levels);
    }
    this.mark(0);
  }

  /** Shown next to LEVELS, once there is one. */
  setMedalCount(won: number, total: number): void {
    this.medalCount.textContent =
      won > 0 ? `★ ${String(won)}/${String(total)}` : "";
  }

  focus(id: TitleMenuActionId): void {
    this.focusIndex(TITLE_MENU_ITEMS.findIndex((item) => item.id === id));
  }

  /** Move with the arrow keys, Home and End. False for any other key. */
  handleKey(key: string): boolean {
    const next = nextTitleFocusIndex(this.activeIndex, key);
    if (next === null) {
      return false;
    }
    this.focusIndex(next);
    return true;
  }

  private focusIndex(index: number): void {
    this.mark(index);
    this.buttons[index]?.focus();
  }

  private mark(index: number): void {
    this.activeIndex = index;
    for (const [i, button] of this.buttons.entries()) {
      button.classList.toggle("title-menu-btn--active", i === index);
    }
  }
}
