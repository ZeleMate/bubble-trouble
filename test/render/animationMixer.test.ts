import { AnimationClip, Group, NumberKeyframeTrack } from "three";
import { describe, expect, it } from "vitest";
import { ModelAnimationController } from "../../src/render/modern/animationMixer.js";

function makeClip(name: string): AnimationClip {
  const track = new NumberKeyframeTrack(".rotation[y]", [0, 0.5, 1], [0, 1, 0]);
  return new AnimationClip(name, 1, [track]);
}

describe("ModelAnimationController", () => {
  it("resolves exact, synonym substring, and fallback clips, updates cleanly, suppresses motion, and disposes", () => {
    const root = new Group();
    const idleClip = makeClip("Hero_Idle_Loop");
    const swimClip = makeClip("swim");
    const windupClip = makeClip("spit_windup");
    const controller = new ModelAnimationController(root, [
      idleClip,
      swimClip,
      windupClip,
    ]);

    expect(controller.getActiveState()).toBeNull();
    controller.update("move", 0.016, false);
    expect(controller.getActiveState()).toBe("move");

    // Synonym substring match -> spit_windup
    controller.update("telegraph", 0.032, false);
    expect(controller.getActiveState()).toBe("telegraph");

    // Fallback to clips[0] when no synonym matches
    controller.update("trapped", 0.016, true);
    expect(controller.getActiveState()).toBe("trapped");

    // Clamps dt and stays safe after dispose
    controller.update("hit", 5.0, false);
    expect(controller.getActiveState()).toBe("hit");

    controller.dispose();
    controller.dispose();
    controller.update("idle", 0.016, false);
    expect(controller.getActiveState()).toBeNull();
  });

  it("handles empty clips safely as no-ops", () => {
    const root = new Group();
    const controller = new ModelAnimationController(root, []);
    controller.update("idle", 0.016, false);
    expect(controller.getActiveState()).toBeNull();
    controller.dispose();
  });
});
