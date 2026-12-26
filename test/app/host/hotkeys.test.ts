import { describe, expect, it } from "vitest";

import {
  hostCommandForKey,
  type HotkeyContext,
} from "../../../src/app/host/hotkeys.js";

const PLAYING: HotkeyContext = {
  titleScreenVisible: false,
  shotSkippable: false,
  cameraOrbits: false,
  canRetry: false,
};

describe("hostCommandForKey", () => {
  it.each([
    [{ code: "KeyP", key: "p" }, "togglePause"],
    [{ code: "Escape", key: "Escape" }, "toggleMenu"],
    [{ code: "KeyM", key: "m" }, "toggleMute"],
    [{ code: "KeyV", key: "v" }, "cycleCamera"],
    // The letter counts too, wherever the keyboard layout puts it.
    [{ code: "Semicolon", key: "M" }, "toggleMute"],
    [{ code: "KeyQ", key: "q" }, null],
    [{ code: "ArrowUp", key: "ArrowUp" }, null],
  ] as const)("maps %o to %s during play", (event, command) => {
    expect(hostCommandForKey(event, PLAYING)).toBe(command);
  });

  it("orbits only with a camera that can", () => {
    const orbiting = { ...PLAYING, cameraOrbits: true };
    expect(hostCommandForKey({ code: "KeyQ", key: "q" }, orbiting)).toBe(
      "orbitLeft",
    );
    expect(hostCommandForKey({ code: "KeyE", key: "e" }, orbiting)).toBe(
      "orbitRight",
    );
  });

  it("skips a shot before it opens the menu, but leaves Space to a focused button", () => {
    const shot = { ...PLAYING, shotSkippable: true };
    const button = { tagName: "BUTTON" };
    expect(hostCommandForKey({ code: "Escape", key: "Escape" }, shot)).toBe(
      "skipShot",
    );
    expect(hostCommandForKey({ code: "Space", key: " " }, shot)).toBe(
      "skipShot",
    );
    expect(
      hostCommandForKey({ code: "Space", key: " ", target: button }, shot),
    ).toBeNull();
  });

  it("starts a Trick Shot again, but never throws a Run away", () => {
    const event = { code: "KeyR", key: "r" };
    const trick = { ...PLAYING, canRetry: true };
    expect(hostCommandForKey(event, trick)).toBe("retry");
    expect(hostCommandForKey(event, PLAYING)).toBeNull();
    expect(
      hostCommandForKey(event, { ...trick, titleScreenVisible: true }),
    ).toBeNull();
  });

  it("cannot pause behind the Title Screen", () => {
    const title = { ...PLAYING, titleScreenVisible: true, cameraOrbits: true };
    expect(hostCommandForKey({ code: "KeyP", key: "p" }, title)).toBeNull();
    expect(hostCommandForKey({ code: "KeyQ", key: "q" }, title)).toBeNull();
    expect(hostCommandForKey({ code: "KeyM", key: "m" }, title)).toBe(
      "toggleMute",
    );
    expect(hostCommandForKey({ code: "Escape", key: "Escape" }, title)).toBe(
      "toggleMenu",
    );
  });

  it("leaves shortcuts, key repeat and typing alone", () => {
    const pause = { code: "KeyP", key: "p" };
    for (const event of [
      { ...pause, ctrlKey: true },
      { ...pause, metaKey: true },
      { ...pause, altKey: true },
      { ...pause, repeat: true },
      { ...pause, target: { tagName: "TEXTAREA" } },
    ]) {
      expect(hostCommandForKey(event, PLAYING)).toBeNull();
    }
  });
});
