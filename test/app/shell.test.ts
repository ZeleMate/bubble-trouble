import { describe, expect, it } from "vitest";

import { mountBootstrapShell } from "../../src/app/shell.js";

describe("mountBootstrapShell", () => {
  it("renders title and tick-rate status in a DOM container", () => {
    const container = document.createElement("div");

    const section = mountBootstrapShell(container);

    expect(container.contains(section)).toBe(true);
    expect(section.querySelector("h1")?.textContent).toBe("Tide Poppers");
    expect(section.querySelector("p")?.textContent).toContain("60 Hz");
    expect(section.querySelector("p")?.textContent).toContain("v0.1.0-m0");
  });

  it("clears previous container children on remount without stale elements", () => {
    const container = document.createElement("div");
    const stale = document.createElement("span");
    stale.textContent = "stale";
    container.append(stale);

    mountBootstrapShell(container);

    expect(container.querySelectorAll("span")).toHaveLength(0);
    expect(container.children).toHaveLength(1);
  });
});
