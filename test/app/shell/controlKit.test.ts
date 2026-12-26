import { afterEach, describe, expect, it, vi } from "vitest";

import { setRangeValue } from "../../../src/app/dom.js";
import { ControlKit } from "../../../src/app/shell/controlKit.js";

function mount(...controls: readonly HTMLElement[]): void {
  document.body.replaceChildren(...controls);
}

describe("ControlKit", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("gives the focus back after a mouse click, but not after a key press", () => {
    const kit = new ControlKit(document, "retro");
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
    const select = kit.select("setting-x", options, onChange);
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
    const kit = new ControlKit(document, "retro");
    const onValue = vi.fn();
    const input = kit.range("setting-x", { min: "0", max: "100", step: "5" });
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

  it("draws an icon button whose name can change with its icon", () => {
    const kit = new ControlKit(document, "retro");
    const button = kit.iconButton(
      "btn-pause",
      { label: "P", shortcut: "P" },
      vi.fn(),
    );
    const { root } = button;
    expect(root.getAttribute("aria-keyshortcuts")).toBe("P");
    button.show("pause", "Pause");
    const pause = root.querySelector("svg");
    button.show("pause", "Pause");
    expect(root.querySelector("svg")).toBe(pause);
    button.show("play", "Resume");
    expect(root.querySelectorAll("svg")).toHaveLength(1);
    expect(root.querySelector(".icon--play")).not.toBeNull();
    // The key is drawn beside the name. It is not a part of it.
    expect(root.textContent).toBe("Resume");
    expect(root.querySelector("[data-key]")?.getAttribute("data-key")).toBe(
      "P",
    );
  });

  it("draws icons in pixels in Retro and in lines in Modern", () => {
    const icons = (["retro", "modern"] as const).map((kind) => {
      const button = new ControlKit(document, kind).iconButton(
        "btn-menu",
        { label: "Esc", shortcut: "Escape" },
        vi.fn(),
      );
      button.show("menu", "Menu");
      return button.root.querySelector("svg");
    });
    const [retro, modern] = icons;
    expect(retro?.getAttribute("shape-rendering")).toBe("crispEdges");
    expect(retro?.querySelector(".icon-line")).toBeNull();
    expect(modern?.getAttribute("shape-rendering")).toBeNull();
    expect(modern?.querySelector(".icon-line")).not.toBeNull();
  });

  it("fills the line of a slider up to its value", () => {
    const kit = new ControlKit(document, "modern");
    const input = kit.range("setting-x", { min: "0", max: "2", step: "0.5" });
    setRangeValue(input, "0.5");
    expect(input.value).toBe("0.5");
    expect(input.style.getPropertyValue("--fill")).toBe("25%");
    input.value = "2";
    input.dispatchEvent(new Event("input"));
    expect(input.style.getPropertyValue("--fill")).toBe("100%");
  });

  it("hears nothing after it was disposed", () => {
    const kit = new ControlKit(document, "retro");
    const onClick = vi.fn();
    const button = kit.button("Go", "btn-go", onClick);
    kit.dispose();
    button.click();
    expect(onClick).not.toHaveBeenCalled();
  });
});
