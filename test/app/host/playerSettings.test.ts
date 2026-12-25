import { describe, expect, it } from "vitest";

import { PlayerSettings } from "../../../src/app/host/playerSettings.js";
import type { RendererKind } from "../../../src/render/index.js";

function setup(kind: RendererKind = "modern") {
  const system = { kind, prefersReducedMotion: false };
  const settings = new PlayerSettings({
    initialRenderer: kind,
    rendererKind: () => system.kind,
    prefersReducedMotion: () => system.prefersReducedMotion,
  });
  return { settings, system };
}

describe("PlayerSettings", () => {
  it("follows the system about motion until the player decides", () => {
    const { settings, system } = setup();
    system.prefersReducedMotion = true;
    expect(settings.reducedMotion).toBe(true);
    settings.change({ reducedMotion: "off" });
    expect(settings.reducedMotion).toBe(false);
    system.prefersReducedMotion = false;
    settings.change({ reducedMotion: "on" });
    expect(settings.rendererOptions.reducedMotion).toBe(true);
  });

  it("orbits only the 3rd-person camera of Modern", () => {
    const { settings, system } = setup();
    settings.orbit(-1);
    expect(settings.yawSteps).toBe(0);
    settings.change({ cameraMode: "third_person" });
    settings.lookNorth();
    settings.orbit(-1);
    expect(settings.yawSteps).toBe(3);
    expect(settings.yawRad).toBeCloseTo(Math.PI * 1.5);
    expect(settings.rendererOptions.cameraYawSteps).toBe(3);
    system.kind = "retro";
    expect([settings.isThirdPerson, settings.yawSteps]).toEqual([false, 0]);
  });

  it("looks north again after the player leaves the 3rd-person camera", () => {
    const { settings } = setup();
    settings.change({ cameraMode: "third_person" });
    settings.orbit(1);
    settings.change({ scanlines: true });
    expect(settings.yawSteps).toBe(1);
    settings.change({ cameraMode: "overhead" });
    settings.change({ cameraMode: "third_person" });
    expect(settings.yawSteps).toBe(0);
  });

  it("passes volumes on to the sound and keeps it muted", () => {
    const { settings } = setup();
    settings.toggleMute();
    settings.change({ musicVolume: 0.25 });
    expect(settings.audio).toMatchObject({ muted: true, musicVolume: 0.25 });
    settings.toggleMute();
    expect(settings.audio.muted).toBe(false);
  });

  it("says when another Renderer brings another sound", () => {
    const { settings } = setup("retro");
    expect(settings.useRenderer("retro")).toBe(false);
    expect(settings.useRenderer("modern")).toBe(true);
    expect(settings.audio.profile).toBe("modern");
    expect(settings.ui.renderer).toBe("modern");
  });
});
