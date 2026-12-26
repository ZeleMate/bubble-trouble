import type { RendererKind } from "../../render/index.js";
import { createEl, setRangeValue, setText } from "../dom.js";
import { createIcon, type IconName } from "./icons.js";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

/**
 * One of the few buttons that are always on screen. It is an icon, and its name and key show
 * beside it when the player points at it, tabs to it, or a Level begins.
 */
export class IconButton {
  private readonly name: HTMLElement;
  private icon: IconName | null = null;

  constructor(
    readonly root: HTMLButtonElement,
    private readonly kind: RendererKind,
    key: { readonly label: string; readonly shortcut: string },
  ) {
    this.name = createEl(root.ownerDocument, "span", "icon-button-name");
    // Drawn by the stylesheet, so that the button is not called "Pause P".
    this.name.setAttribute("data-key", key.label);
    root.setAttribute("aria-keyshortcuts", key.shortcut);
    root.append(this.name);
  }

  show(icon: IconName, name: string): void {
    setText(this.name, name);
    if (icon !== this.icon) {
      this.icon = icon;
      this.root.querySelector("svg")?.remove();
      this.root.prepend(createIcon(this.root.ownerDocument, this.kind, icon));
    }
  }
}

/** A line of the game menu: what it does, and at its end a key or the current choice. */
export class MenuRow {
  private readonly note: HTMLElement;

  constructor(
    readonly root: HTMLButtonElement,
    note: string,
  ) {
    this.note = createEl(root.ownerDocument, "span", "menu-row-note", note);
    root.append(this.note);
  }

  setNote(note: string): void {
    setText(this.note, note);
  }
}

/** Give the keyboard back to the game. */
export function blurFocusedElement(doc: Document): void {
  const active = doc.activeElement;
  if (active instanceof HTMLElement && active !== doc.body) {
    active.blur();
  }
}

/**
 * Builds the controls of one shell and keeps the keyboard with the game. A control that was
 * used with the mouse gives up its focus, so that the arrow keys and Space steer Pip again,
 * while a player who tabs through the shell keeps theirs.
 */
export class ControlKit {
  /** Ends every listener at once. */
  private readonly lifetime = new AbortController();
  /** The slider that the pointer is dragging. */
  private draggedRange: HTMLInputElement | null = null;

  constructor(
    readonly doc: Document,
    readonly kind: RendererKind,
  ) {
    const releaseRange = (): void => {
      const range = this.draggedRange;
      this.draggedRange = null;
      range?.blur();
    };
    this.listen(doc, "pointerup", releaseRange);
    this.listen(doc, "pointercancel", releaseRange);
  }

  el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    textContent?: string,
  ): HTMLElementTagNameMap[K] {
    return createEl(this.doc, tag, className, textContent);
  }

  /** An element that tests find by its ID. */
  tagged<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    testId: string,
    className: string,
    textContent?: string,
  ): HTMLElementTagNameMap[K] {
    const el = this.el(tag, className, textContent);
    el.setAttribute("data-testid", testId);
    return el;
  }

  listen(
    target: EventTarget,
    type: string,
    handler: (event: Event) => void,
  ): void {
    target.addEventListener(type, handler, { signal: this.lifetime.signal });
  }

  /** A word that can be clicked. */
  button(
    label: string,
    testId: string,
    onClick: () => void,
    extraClass = "",
  ): HTMLButtonElement {
    return this.bareButton(
      label,
      testId,
      onClick,
      extraClass === "" ? "text-button" : `text-button ${extraClass}`,
    );
  }

  iconButton(
    testId: string,
    key: { readonly label: string; readonly shortcut: string },
    onClick: () => void,
  ): IconButton {
    const root = this.bareButton("", testId, onClick, "icon-button");
    return new IconButton(root, this.kind, key);
  }

  menuRow(
    label: string,
    testId: string,
    onClick: () => void,
    note = "",
  ): MenuRow {
    // It keeps its focus after a click, because the arrow keys belong to the open menu.
    const root = this.plainButton("", testId, "menu-row");
    this.listen(root, "click", onClick);
    root.append(this.el("span", "menu-row-name", label));
    return new MenuRow(root, note);
  }

  /** A button without the look of the shell's other buttons. */
  bareButton(
    label: string,
    testId: string,
    onClick: () => void,
    className: string,
  ): HTMLButtonElement {
    const button = this.plainButton(label, testId, className);
    this.blurAfterClick(button);
    this.listen(button, "click", onClick);
    return button;
  }

  select(
    testId: string,
    options: readonly SelectOption[],
    onChange: (value: string) => void,
    { ariaLabel, className }: { ariaLabel?: string; className?: string } = {},
  ): HTMLSelectElement {
    const select = this.tagged("select", testId, "select");
    if (ariaLabel !== undefined) {
      select.setAttribute("aria-label", ariaLabel);
    }
    if (className !== undefined) {
      select.classList.add(className);
    }
    for (const { value, label } of options) {
      const option = this.el("option", "", label);
      option.value = value;
      select.append(option);
    }
    this.onCommit(select, select, () => {
      onChange(select.value);
    });
    return select;
  }

  /** A labelled row of the settings drawer. */
  settingRow(label: string, control: HTMLElement): HTMLLabelElement {
    const row = this.el("label", "setting-row");
    row.append(this.settingLabel(label), control);
    return row;
  }

  settingLabel(text: string): HTMLElement {
    return this.el("span", "setting-label", text);
  }

  checkboxRow(
    label: string,
    testId: string,
    onChange: (checked: boolean) => void,
  ): { readonly row: HTMLLabelElement; readonly input: HTMLInputElement } {
    const input = this.tagged("input", testId, "checkbox");
    input.type = "checkbox";
    const row = this.settingRow(label, input);
    this.blurAfterClick(input);
    this.onCommit(row, input, () => {
      onChange(input.checked);
    });
    return { row, input };
  }

  /** A slider. Give it its values, then wire it up with {@link onRange}. */
  range(
    testId: string,
    limits: {
      readonly min: string;
      readonly max: string;
      readonly step: string;
    },
  ): HTMLInputElement {
    const input = this.tagged("input", testId, "range");
    input.type = "range";
    input.min = limits.min;
    input.max = limits.max;
    input.step = limits.step;
    this.listen(input, "input", () => {
      setRangeValue(input, input.value);
    });
    return input;
  }

  /** Report a slider's value while it moves. A press anywhere on its row counts as a drag. */
  onRange(
    row: HTMLElement,
    input: HTMLInputElement,
    onValue: (value: number) => void,
  ): void {
    const report = (): void => {
      onValue(Number(input.value));
    };
    this.listen(row, "pointerdown", () => {
      this.draggedRange = input;
    });
    this.listen(input, "keydown", () => {
      if (this.draggedRange === input) {
        this.draggedRange = null;
      }
    });
    this.listen(input, "input", report);
    this.listen(input, "change", () => {
      report();
      if (this.draggedRange === input) {
        this.draggedRange = null;
        input.blur();
      }
    });
  }

  dispose(): void {
    this.lifetime.abort();
  }

  private plainButton(
    label: string,
    testId: string,
    className: string,
  ): HTMLButtonElement {
    const button = this.tagged("button", testId, className, label);
    button.type = "button";
    return button;
  }

  private blurAfterClick(control: HTMLElement): void {
    this.listen(control, "click", (event) => {
      // `detail` counts mouse clicks. It is 0 for Enter and Space.
      if ((event as MouseEvent).detail > 0) {
        control.blur();
      }
    });
  }

  /** Report a committed change, and give up the focus if the pointer made it. */
  private onCommit(
    pointerTarget: HTMLElement,
    control: HTMLElement,
    onChange: () => void,
  ): void {
    let byPointer = false;
    this.listen(pointerTarget, "pointerdown", () => {
      byPointer = true;
    });
    this.listen(control, "keydown", () => {
      byPointer = false;
    });
    this.listen(control, "change", () => {
      onChange();
      if (byPointer) {
        byPointer = false;
        control.blur();
      }
    });
  }
}
