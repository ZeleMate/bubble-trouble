export function createEl<K extends keyof HTMLElementTagNameMap>(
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

// The HUD is updated on every Frame, so each setter below leaves the DOM alone when
// nothing changed. Text only ever goes in as `textContent`, which keeps agent output and
// loaded files from becoming markup (LLM10).

export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) {
    el.textContent = text;
  }
}

export function setAttr(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

/** Set a true/false attribute such as `aria-pressed`. */
export function setFlag(el: Element, name: string, on: boolean): void {
  setAttr(el, name, on ? "true" : "false");
}

/** Fill a bar, 0 to 100. */
export function setBarPercent(el: HTMLElement, percent: number): void {
  const width = `${String(percent)}%`;
  if (el.style.width !== width) {
    el.style.width = width;
  }
}

export function setClassName(el: HTMLElement, className: string): void {
  if (el.className !== className) {
    el.className = className;
  }
}

export function setValue(
  el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string,
): void {
  if (el.value !== value) {
    el.value = value;
  }
}

/** Move a slider. The stylesheet fills its line up to `--fill`. */
export function setRangeValue(input: HTMLInputElement, value: string): void {
  setValue(input, value);
  const [min, max] = [Number(input.min), Number(input.max)];
  const percent = ((Number(input.value) - min) / (max - min)) * 100;
  input.style.setProperty("--fill", `${String(Math.round(percent))}%`);
}

export function setHidden(el: HTMLElement, hidden: boolean): void {
  if (el.hidden !== hidden) {
    el.hidden = hidden;
  }
}

export function setDisabled(
  el: HTMLButtonElement | HTMLOptionElement,
  disabled: boolean,
): void {
  if (el.disabled !== disabled) {
    el.disabled = disabled;
  }
}
