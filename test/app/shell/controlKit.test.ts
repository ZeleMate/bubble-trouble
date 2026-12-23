import { afterEach, describe, expect, it, vi } from "vitest";

import { ControlKit } from "../../../src/app/shell/controlKit.js";

function mount(...controls: readonly HTMLElement[]): void {
  document.body.replaceChildren(...controls);
}

describe("ControlKit", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("gives the focus back after a mouse click, but not after a key press", () => {
    const kit = new ControlKit(document, "mac");
    const onClick = vi.fn();
    const button = kit.button("Go", "btn-go", onClick);
    mount(button);

    button.focus();
    button.dispatchEvent(new MouseEvent("click", { detail: 0 }));
    expect(document.activeElement).toBe(button);
    button.dispatchEvent(new MouseEvent("click", { detail: 1 }));
    expect(document.activeElement).not.toBe(button);
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("gives the focus back after a choice with the mouse, but not with the keyboard", () => {
    const kit = new ControlKit(document, "modern");
    const onChange = vi.fn();
    const options = ["a", "b"].map((value) => ({ value, label: value }));
    const select = kit.select("setting-x", "x", options, onChange);
    mount(select);

    select.focus();
    select.dispatchEvent(new Event("pointerdown"));
    select.dispatchEvent(new Event("keydown"));
    select.value = "b";
    select.dispatchEvent(new Event("change"));
    expect(onChange).toHaveBeenLastCalledWith("b");
    expect(document.activeElement).toBe(select);

    select.dispatchEvent(new Event("pointerdown"));
    select.dispatchEvent(new Event("change"));
    expect(document.activeElement).not.toBe(select);
  });

  it("lets go of a slider when the drag ends anywhere on the page", () => {
    const kit = new ControlKit(document, "mac");
    const onValue = vi.fn();
    const input = kit.el("input", "x");
    input.type = "range";
    const row = kit.settingRow("Volume", input);
    kit.onRange(row, input, onValue);
    mount(row);

    input.focus();
    row.dispatchEvent(new Event("pointerdown"));
    input.value = "40";
    input.dispatchEvent(new Event("input"));
    expect(onValue).toHaveBeenLastCalledWith(40);
    expect(document.activeElement).toBe(input);
    document.dispatchEvent(new Event("pointerup"));
    expect(document.activeElement).not.toBe(input);
  });

  it("hears nothing after it was disposed", () => {
    const kit = new ControlKit(document, "mac");
    const onClick = vi.fn();
    const button = kit.button("Go", "btn-go", onClick);
    kit.dispose();
    button.click();
    expect(onClick).not.toHaveBeenCalled();
  });
});
