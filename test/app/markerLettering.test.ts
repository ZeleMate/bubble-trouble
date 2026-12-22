import { describe, expect, it } from "vitest";
import {
  canLetter,
  createMarkerLettering,
} from "../../src/app/markerLettering.js";

describe("marker lettering", () => {
  it("knows which words it can draw", () => {
    expect(canLetter("NEW GAME")).toBe(false);
    expect(canLetter("PEARL HUNT")).toBe(true);
  });

  it("draws every letter twice, as outline and ink, hidden from assistive technology", () => {
    const svg = createMarkerLettering(document, "PIP SWIS");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    const layers = [...svg.children];
    expect(layers).toHaveLength(2);
    for (const layer of layers) {
      expect(layer.innerHTML.match(/<path/g)).toHaveLength(7);
    }
  });

  it("makes room for longer words", () => {
    const width = (text: string): number =>
      Number(
        createMarkerLettering(document, text)
          .getAttribute("viewBox")
          ?.split(" ")[2],
      );
    expect(width("PEARL")).toBeGreaterThan(width("PIP"));
    expect(width("P P")).toBeGreaterThan(width("PP"));
  });
});
