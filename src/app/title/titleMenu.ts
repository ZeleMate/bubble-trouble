import { canLetter, createMarkerLettering } from "../markerLettering.js";
import { createEl } from "../dom.js";

export type TitleMenuActionId =
  | "classic"
  | "showcase"
  | "daily"
  | "levels"
  | "replay"
  | "agent"
  | "settings"
  | "controls";

interface TitleMenuItem {
  readonly id: TitleMenuActionId;
  readonly label: string;
}

const ROWS_PER_COLUMN = 4;
/** Column by column, from top to bottom. */
const TITLE_MENU_ITEMS: readonly TitleMenuItem[] = [
  { id: "classic", label: "CLASSIC" },
  { id: "showcase", label: "SHOWCASE" },
  { id: "daily", label: "DAILY" },
  { id: "levels", label: "LEVELS" },
  { id: "replay", label: "REPLAY" },
  { id: "agent", label: "AGENT RUN" },
  { id: "settings", label: "SETTINGS" },
  { id: "controls", label: "CONTROLS" },
];

/** Next focused item in the menu of 2 columns × 4 rows. */
export function nextTitleFocusIndex(
  currentIndex: number,
  key: string,
): number | null {
  const count = TITLE_MENU_ITEMS.length;
  const index = currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
  const column = Math.floor(index / ROWS_PER_COLUMN);
  const row = index % ROWS_PER_COLUMN;
  switch (key) {
    case "ArrowUp":
      return (
        column * ROWS_PER_COLUMN +
        ((row + ROWS_PER_COLUMN - 1) % ROWS_PER_COLUMN)
      );
    case "ArrowDown":
      return column * ROWS_PER_COLUMN + ((row + 1) % ROWS_PER_COLUMN);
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
  private readonly notes = new Map<TitleMenuActionId, HTMLElement>();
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
      const note = createEl(doc, "span", "title-menu-note");
      button.append(note);
      this.notes.set(item.id, note);
      const mark = (): void => {
        this.mark(index);
      };
      button.addEventListener("focus", mark, { signal });
      // Not pointerenter: it also comes when the menu opens under a pointer at rest.
      button.addEventListener("pointermove", mark, { signal });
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
    for (let i = 0; i < this.buttons.length; i += ROWS_PER_COLUMN) {
      const column = createEl(doc, "div", "title-menu-col");
      column.append(...this.buttons.slice(i, i + ROWS_PER_COLUMN));
      this.root.append(column);
    }
    this.mark(0);
  }

  /** A few characters beside an item, or none. */
  setNote(id: TitleMenuActionId, text: string): void {
    const note = this.notes.get(id);
    if (note !== undefined) {
      note.textContent = text;
    }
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
