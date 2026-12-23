import { createEl } from "./dom.js";

/** Class name prefix of a shell: `mac` in Retro, `modern` in Modern. */
export type ShellPrefix = "mac" | "modern";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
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
  private readonly cleanups: (() => void)[] = [];
  /** The slider that the pointer is dragging. */
  private draggedRange: HTMLInputElement | null = null;

  constructor(
    readonly doc: Document,
    readonly prefix: ShellPrefix,
  ) {
    const releaseRange = (): void => {
      const range = this.draggedRange;
      this.draggedRange = null;
      range?.blur();
    };
    this.listen(doc, "pointerup", releaseRange);
    this.listen(doc, "pointercancel", releaseRange);
  }

  /** Pick between the two shells where they are not alike. */
  pick<T>(retro: T, modern: T): T {
    return this.prefix === "mac" ? retro : modern;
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
    target.addEventListener(type, handler);
    this.cleanups.push(() => {
      target.removeEventListener(type, handler);
    });
  }

  button(
    label: string,
    testId: string,
    onClick: () => void,
    extraClass = "",
  ): HTMLButtonElement {
    const base = `${this.prefix}-button`;
    return this.bareButton(
      label,
      testId,
      onClick,
      extraClass === "" ? base : `${base} ${extraClass}`,
    );
  }

  /** A button without the look of the shell's other buttons. */
  bareButton(
    label: string,
    testId: string,
    onClick: () => void,
    className: string,
  ): HTMLButtonElement {
    const button = this.tagged("button", testId, className, label);
    button.type = "button";
    this.blurAfterClick(button);
    this.listen(button, "click", onClick);
    return button;
  }

  select(
    testId: string,
    className: string,
    options: readonly SelectOption[],
    onChange: (value: string) => void,
    ariaLabel?: string,
  ): HTMLSelectElement {
    const select = this.tagged("select", testId, className);
    if (ariaLabel !== undefined) {
      select.setAttribute("aria-label", ariaLabel);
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
    const row = this.el("label", `${this.prefix}-setting-row`);
    row.append(this.settingLabel(label), control);
    return row;
  }

  settingLabel(text: string): HTMLElement {
    return this.el("span", `${this.prefix}-setting-label`, text);
  }

  checkboxRow(
    label: string,
    testId: string,
    onChange: (checked: boolean) => void,
  ): { readonly row: HTMLLabelElement; readonly input: HTMLInputElement } {
    const input = this.tagged("input", testId, `${this.prefix}-checkbox`);
    input.type = "checkbox";
    const row = this.settingRow(label, input);
    this.blurAfterClick(input);
    this.onCommit(row, input, () => {
      onChange(input.checked);
    });
    return { row, input };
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
    for (const cleanup of this.cleanups) {
      cleanup();
    }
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
