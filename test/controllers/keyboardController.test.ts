import { describe, expect, it, vi } from "vitest";

import {
  KeyboardController,
  remapCardinalDirByYawSteps,
  type KeyInputEvent,
  type KeyboardListenerHost,
} from "../../src/controllers/keyboardController.js";
import { createInitialRunState, type RunState } from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

function makeState(phase: RunState["phase"] = "playing"): RunState {
  const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
    mode: "classic",
    seed: 1,
  });
  return { ...base, phase };
}

class FakeKeyboardHost implements KeyboardListenerHost {
  readonly keyListeners = new Map<
    "keydown" | "keyup",
    Set<(event: KeyInputEvent) => void>
  >();
  readonly blurListeners = new Set<() => void>();

  addEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyInputEvent) => void,
  ): void;
  addEventListener(type: "blur", listener: () => void): void;
  addEventListener(
    type: "keydown" | "keyup" | "blur",
    listener: (event: KeyInputEvent) => void,
  ): void {
    if (type === "blur") {
      this.blurListeners.add(listener as () => void);
      return;
    }
    const set = this.keyListeners.get(type) ?? new Set();
    set.add(listener);
    this.keyListeners.set(type, set);
  }

  removeEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyInputEvent) => void,
  ): void;
  removeEventListener(type: "blur", listener: () => void): void;
  removeEventListener(
    type: "keydown" | "keyup" | "blur",
    listener: (event: KeyInputEvent) => void,
  ): void {
    if (type === "blur") {
      this.blurListeners.delete(listener as () => void);
      return;
    }
    this.keyListeners.get(type)?.delete(listener);
  }

  emitKeyDown(event: KeyInputEvent): void {
    for (const fn of this.keyListeners.get("keydown") ?? []) {
      fn(event);
    }
  }

  emitKeyUp(event: KeyInputEvent): void {
    for (const fn of this.keyListeners.get("keyup") ?? []) {
      fn(event);
    }
  }

  emitBlur(): void {
    for (const fn of this.blurListeners) {
      fn();
    }
  }
}

describe("KeyboardController", () => {
  it("maps Arrow keys and WASD with latest-pressed priority and fallback on release", () => {
    const controller = new KeyboardController();
    const playing = makeState("playing");
    const preventDefault = vi.fn();

    expect(
      controller.handleKeyDown({ code: "ArrowRight", preventDefault }),
    ).toBe(true);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(controller.pollIntent(playing, 1)).toEqual({
      kind: "intent",
      intent: { move: "right", push: false },
    });

    // Pressing W overrides right while held; releasing W returns smoothly to right.
    controller.handleKeyDown({ code: "KeyW" });
    expect(controller.pollIntent(playing, 2)).toEqual({
      kind: "intent",
      intent: { move: "up", push: false },
    });

    // Holding both ArrowRight and KeyD keeps moving right if KeyD releases first.
    controller.handleKeyDown({ code: "KeyD" });
    controller.handleKeyUp({ code: "KeyW" });
    expect(controller.pollIntent(playing, 3)).toEqual({
      kind: "intent",
      intent: { move: "right", push: false },
    });

    controller.handleKeyUp({ code: "KeyD" });
    expect(controller.pollIntent(playing, 4)).toEqual({
      kind: "intent",
      intent: { move: "right", push: false },
    });

    controller.handleKeyUp({ code: "ArrowRight" });
    expect(controller.pollIntent(playing, 5)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
  });

  it("latches sub-tick push taps, avoids phantom repeat latches, and clears on blur", () => {
    const host = new FakeKeyboardHost();
    const controller = new KeyboardController();
    const playing = makeState("playing");
    const detach = controller.attach(host);

    // Rapid tap (keydown + keyup before pollIntent) still registers once.
    host.emitKeyDown({ code: "Space", repeat: false });
    host.emitKeyUp({ code: "Space" });
    expect(controller.pollIntent(playing, 1)).toEqual({
      kind: "intent",
      intent: { move: null, push: true },
    });
    expect(controller.pollIntent(playing, 2)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });

    // Repeat event does not set queuedPush if released immediately, while holding keeps push true.
    host.emitKeyDown({ code: "KeyZ", repeat: true });
    expect(controller.pollIntent(playing, 3)).toEqual({
      kind: "intent",
      intent: { move: null, push: true },
    });
    host.emitKeyUp({ code: "KeyZ" });
    expect(controller.pollIntent(playing, 4)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });

    // Blur clears held movement and push keys cleanly.
    host.emitKeyDown({ code: "KeyA" });
    host.emitKeyDown({ code: "KeyJ" });
    host.emitBlur();
    expect(controller.pollIntent(playing, 5)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });

    detach();
    host.emitKeyDown({ code: "ArrowDown" });
    expect(controller.pollIntent(playing, 6)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
  });

  it("suppresses intents outside playing phase and consumes stale push taps", () => {
    const controller = new KeyboardController();
    const ready = makeState("ready");
    const playing = makeState("playing");

    controller.handleKeyDown({ code: "ArrowLeft" });
    controller.handleKeyDown({ code: "Space" });
    controller.handleKeyUp({ code: "Space" });

    expect(controller.pollIntent(ready, 0)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });

    // Movement resumes immediately upon playing, while stale tap was consumed.
    expect(controller.pollIntent(playing, 1)).toEqual({
      kind: "intent",
      intent: { move: "left", push: false },
    });

    controller.start(playing);
    controller.dispose();
    expect(controller.pollIntent(playing, 2)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    expect(controller.getDiagnostics()).toEqual({
      lastStartTick: 0,
      lastPolledTick: 2,
    });
  });

  it("ignores editable inputs and focused UI buttons while supporting key fallback", () => {
    const controller = new KeyboardController();
    const playing = makeState("playing");

    expect(
      controller.handleKeyDown({
        code: "Space",
        target: { tagName: "input" },
      }),
    ).toBe(false);
    expect(
      controller.handleKeyDown({
        code: "KeyW",
        target: { isContentEditable: true },
      }),
    ).toBe(false);
    expect(
      controller.handleKeyDown({
        code: "Enter",
        target: { tagName: "BUTTON" },
      }),
    ).toBe(false);
    expect(controller.handleKeyDown({ code: "KeyQ" })).toBe(false);
    expect(controller.handleKeyUp({ code: "KeyQ" })).toBe(false);

    // Fallback via event.key when code is omitted
    expect(controller.handleKeyDown({ key: "ArrowDown" })).toBe(true);
    expect(controller.handleKeyDown({ key: " " })).toBe(true);
    expect(controller.pollIntent(playing, 1)).toEqual({
      kind: "intent",
      intent: { move: "down", push: true },
    });
    expect(controller.handleKeyUp({ key: "ArrowDown" })).toBe(true);
    expect(controller.handleKeyUp({ key: " " })).toBe(true);
    // Modifier chords (Cmd/Ctrl/Alt) are never hijacked from the browser
    const modPrevent = vi.fn();
    expect(
      controller.handleKeyDown({
        code: "KeyW",
        metaKey: true,
        preventDefault: modPrevent,
      }),
    ).toBe(false);
    expect(
      controller.handleKeyDown({
        code: "KeyS",
        ctrlKey: true,
        preventDefault: modPrevent,
      }),
    ).toBe(false);
    expect(
      controller.handleKeyDown({
        code: "ArrowLeft",
        altKey: true,
        preventDefault: modPrevent,
      }),
    ).toBe(false);
    expect(modPrevent).not.toHaveBeenCalled();

    // Re-attaching detaches the previous host cleanly
    const hostA = new FakeKeyboardHost();
    const hostB = new FakeKeyboardHost();
    controller.attach(hostA);
    controller.attach(hostB);
    hostA.emitKeyDown({ code: "KeyD" });
    expect(controller.pollIntent(playing, 3)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    hostB.emitKeyDown({ code: "KeyD" });
    expect(controller.pollIntent(playing, 4)).toEqual({
      kind: "intent",
      intent: { move: "right", push: false },
    });
    controller.dispose();
  });

  it("remaps cardinal movement intents cleanly across Q/E camera yaw orbit steps", () => {
    // Pure remapping table across all 4 quarter-turns (CCW on +1, CW on -1)
    expect(remapCardinalDirByYawSteps("up", 0)).toBe("up");
    expect(remapCardinalDirByYawSteps("up", 1)).toBe("left");
    expect(remapCardinalDirByYawSteps("right", 1)).toBe("up");
    expect(remapCardinalDirByYawSteps("down", 2)).toBe("up");
    expect(remapCardinalDirByYawSteps("up", -1)).toBe("right");
    expect(remapCardinalDirByYawSteps("left", -1)).toBe("up");
    expect(remapCardinalDirByYawSteps("up", 4)).toBe("up");
    expect(remapCardinalDirByYawSteps("down", Number.NaN)).toBe("down");

    const controller = new KeyboardController();
    const playing = makeState("playing");
    controller.setCameraYawSteps(1);
    expect(controller.getCameraYawSteps()).toBe(1);

    // Pressing W (camera-forward "up") with +90° CCW yaw emits world "left"
    controller.handleKeyDown({ code: "KeyW" });
    expect(controller.pollIntent(playing, 1)).toEqual({
      kind: "intent",
      intent: { move: "left", push: false },
    });
    controller.setCameraYawSteps(-1);
    expect(controller.getCameraYawSteps()).toBe(-1);
    expect(controller.pollIntent(playing, 2)).toEqual({
      kind: "intent",
      intent: { move: "right", push: false },
    });
    controller.setCameraYawSteps(Number.NaN);
    expect(controller.getCameraYawSteps()).toBe(0);
    controller.dispose();
  });
});
