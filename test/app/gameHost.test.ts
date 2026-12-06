import { describe, expect, it, vi } from "vitest";

import {
  FIXED_TICK_MS,
  createClassicMacGameHost,
  type HostWindowTarget,
} from "../../src/app/gameHost.js";
import type { StorageLike } from "../../src/app/hudState.js";
import { NullAudioSink } from "../../src/audio/index.js";
import {
  KeyboardController,
  MockAgentTransport,
  type KeyInputEvent,
} from "../../src/controllers/index.js";
import type { RenderFrame, Renderer } from "../../src/render/index.js";
import {
  ACT1_CLASSIC_LEVELS,
  CLASSIC_01,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type ClassicLevelDefinition,
  type PollIntentResult,
  type RunState,
} from "../../src/sim/index.js";

function mustEl(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
}

function mustSelect(root: ParentNode, selector: string): HTMLSelectElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLSelectElement)) {
    throw new Error(`Expected HTMLSelectElement matching "${selector}"`);
  }
  return el;
}

function createFakeRenderer() {
  const frames: RenderFrame[] = [];
  let mounted: HTMLElement | null = null;
  let lastOptions: unknown = null;
  let disposed = false;

  const renderer: Renderer = {
    async mount(container) {
      mounted = container;
      await Promise.resolve();
    },
    render(frame) {
      frames.push(frame);
    },
    setOptions(options) {
      lastOptions = options;
    },
    dispose() {
      disposed = true;
    },
  };

  return {
    renderer,
    frames,
    getMounted: () => mounted,
    getLastOptions: () => lastOptions,
    isDisposed: () => disposed,
  };
}

function createFakeWindowTarget() {
  const keyListeners = new Map<
    "keydown" | "keyup",
    Set<(event: KeyInputEvent) => void>
  >();
  const voidListeners = new Map<"blur" | "pointerdown", Set<() => void>>();

  const target: HostWindowTarget = {
    addEventListener(
      type: "keydown" | "keyup" | "blur" | "pointerdown",
      listener: (event: KeyInputEvent) => void,
    ) {
      if (type === "blur" || type === "pointerdown") {
        const set = voidListeners.get(type) ?? new Set();
        set.add(listener as () => void);
        voidListeners.set(type, set);
        return;
      }
      const set = keyListeners.get(type) ?? new Set();
      set.add(listener);
      keyListeners.set(type, set);
    },
    removeEventListener(
      type: "keydown" | "keyup" | "blur" | "pointerdown",
      listener: (event: KeyInputEvent) => void,
    ) {
      if (type === "blur" || type === "pointerdown") {
        voidListeners.get(type)?.delete(listener as () => void);
        return;
      }
      keyListeners.get(type)?.delete(listener);
    },
  };

  return {
    target,
    emitKey(type: "keydown" | "keyup", event: KeyInputEvent) {
      for (const fn of keyListeners.get(type) ?? []) {
        fn(event);
      }
    },
    emitVoid(type: "blur" | "pointerdown") {
      for (const fn of voidListeners.get(type) ?? []) {
        fn();
      }
    },
    listenerCount(type: "keydown" | "keyup" | "blur" | "pointerdown") {
      if (type === "blur" || type === "pointerdown") {
        return voidListeners.get(type)?.size ?? 0;
      }
      return keyListeners.get(type)?.size ?? 0;
    },
  };
}

function makeMicroCrushLevel(): ClassicLevelDefinition {
  return {
    ...CLASSIC_01,
    id: "classic-01",
    name: "Micro Hit-Stop Test",
    grid: [
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "......Pc.......",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ],
    enemies: [
      { archetype: "urchin", x: 10, y: 5 },
      { archetype: "urchin", x: 1, y: 1 },
    ],
    rulesOverrides: {
      readyTicks: 0,
      levelClearTicks: 0,
      urchinSpeed: 0.0001,
    },
  };
}

describe("createClassicMacGameHost", () => {
  it("runs fixed-timestep loop across Act 1, triggers 2-frame hit-stop on crush, and skips hit-stop under reducedMotion", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();
    const store = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v);
      },
    };

    let nextRafId = 1;
    const cancelFrame = vi.fn();

    const [, lvl2, lvl3] = ACT1_CLASSIC_LEVELS;
    if (lvl2 === undefined || lvl3 === undefined) {
      throw new Error("Expected Act 1 levels");
    }

    const host = createClassicMacGameHost({
      container,
      levels: [makeMicroCrushLevel(), lvl2, lvl3],
      seed: 1,
      renderer: fakeRenderer.renderer,
      audioSink,
      storage,
      requestFrame: () => {
        const id = nextRafId;
        nextRafId += 1;
        return id;
      },
      cancelFrame,
      matchReducedMotion: () => false,
      windowTarget: fakeWin.target,
    });

    await host.start();
    expect(fakeRenderer.getMounted()).not.toBeNull();
    expect(host.getState().levelId).toBe("classic-01");
    expect(host.getState().phase).toBe("playing");

    // Step frame 0 initializes clock cleanly, then push the clear bubble right toward enemy at (10, 5).
    let ts = 1000;
    host.stepFrame(ts);
    fakeWin.emitKey("keydown", { code: "ArrowRight", repeat: false });
    fakeWin.emitKey("keydown", { code: "Space", repeat: false });
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    fakeWin.emitKey("keyup", { code: "Space" });
    fakeWin.emitKey("keyup", { code: "ArrowRight" });

    // Advance until enemyCrushed triggers hit-stop.
    let crushFrameTick = -1;
    for (let i = 0; i < 40; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
      const latestFrame = fakeRenderer.frames[fakeRenderer.frames.length - 1];
      if (latestFrame?.events.some((e) => e.type === "enemyCrushed")) {
        crushFrameTick = host.getState().tick;
        break;
      }
    }

    expect(crushFrameTick).toBeGreaterThan(0);
    expect(host.getState().score).toBe(100);
    expect(store.get("tide_poppers_high_score_v1")).toBe("100");

    // Next 2 display frames are frozen by 2-frame hit-stop; frame 3 advances sim again!
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getState().tick).toBe(crushFrameTick);

    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getState().tick).toBe(crushFrameTick);

    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getState().tick).toBe(crushFrameTick + 1);

    // Pause / Mute hotkeys + HUD controls
    fakeWin.emitKey("keydown", { code: "KeyP", repeat: false });
    expect(host.isPaused()).toBe(true);
    const pausedTick = host.getState().tick;
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getState().tick).toBe(pausedTick);

    fakeWin.emitKey("keydown", { code: "Escape", repeat: false });
    expect(host.isPaused()).toBe(false);

    fakeWin.emitKey("keydown", { code: "KeyM", repeat: false });
    expect(host.isMuted()).toBe(true);

    // Reduced motion disables hit-stop immediately (0 frozen frames) and supports "off"/"auto"
    const motionSelect = mustSelect(
      container,
      '[data-testid="setting-motion"]',
    );
    motionSelect.value = "on";
    motionSelect.dispatchEvent(new Event("change"));
    expect(
      (fakeRenderer.getLastOptions() as { reducedMotion: boolean })
        .reducedMotion,
    ).toBe(true);
    motionSelect.value = "off";
    motionSelect.dispatchEvent(new Event("change"));
    expect(
      (fakeRenderer.getLastOptions() as { reducedMotion: boolean })
        .reducedMotion,
    ).toBe(false);

    // Editable target, modifier chords, and repeated keys are ignored by host shortcuts; key fallback works
    fakeWin.emitKey("keydown", {
      code: "KeyP",
      repeat: false,
      target: { tagName: "INPUT" },
    });
    expect(host.isPaused()).toBe(false);
    fakeWin.emitKey("keydown", {
      code: "KeyP",
      metaKey: true,
      repeat: false,
    });
    expect(host.isPaused()).toBe(false);
    fakeWin.emitKey("keydown", {
      code: "KeyM",
      repeat: true,
    });
    expect(host.isMuted()).toBe(true);
    fakeWin.emitKey("keydown", {
      key: "m",
      repeat: false,
    });
    expect(host.isMuted()).toBe(false);
    fakeWin.emitKey("keydown", {
      key: "p",
      repeat: false,
    });
    expect(host.isPaused()).toBe(true);
    fakeWin.emitKey("keydown", {
      key: "Escape",
      repeat: false,
    });
    expect(host.isPaused()).toBe(false);
    fakeWin.emitKey("keydown", {
      code: "KeyP",
      repeat: false,
      target: { isContentEditable: true },
    });
    expect(host.isPaused()).toBe(false);

    // Restart run resets cleanly back to tick 0.
    host.restartRun();
    expect(host.getState().tick).toBe(0);
    expect(host.getState().score).toBe(0);

    // Spiral-of-death delta clamp (> 100ms delta executes at most 5 substeps).
    host.stepFrame(5000);
    host.stepFrame(6000);
    expect(host.getState().tick).toBe(5);

    host.dispose();
    // Second dispose is idempotent and post-dispose calls are no-ops
    host.dispose();
    host.stepFrame(7000);
    host.togglePause();
    host.toggleMute();
    host.restartRun();
    expect(cancelFrame).toHaveBeenCalled();
    expect(fakeRenderer.isDisposed()).toBe(true);
    expect(audioSink.isDisposed()).toBe(true);
    expect(fakeWin.listenerCount("keydown")).toBe(0);
  });

  it("plays through Act 1 to run_won, ignores pause in terminal phase, and handles waiting controller", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();
    const rafQueue: ((ts: number) => void)[] = [];

    let waitNextPoll = true;
    class WaitingOnceKeyboardController extends KeyboardController {
      override pollIntent(
        state: Readonly<RunState>,
        tick: number,
      ): PollIntentResult {
        if (waitNextPoll) {
          waitNextPoll = false;
          return { kind: "waiting" };
        }
        return super.pollIntent(state, tick);
      }
    }

    const twoUrchinClear: ClassicLevelDefinition = {
      ...makeMicroCrushLevel(),
      enemies: [{ archetype: "urchin", x: 10, y: 5 }],
    };

    const host = createClassicMacGameHost({
      container,
      levels: [
        twoUrchinClear,
        { ...twoUrchinClear, id: "classic-02", order: 2, name: "Level 2" },
        { ...twoUrchinClear, id: "classic-03", order: 3, name: "Level 3" },
      ],
      seed: 1,
      renderer: fakeRenderer.renderer,
      audioSink,
      inputController: new WaitingOnceKeyboardController(),
      requestFrame: (cb) => {
        rafQueue.push(cb);
        return rafQueue.length;
      },
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    // Second start() is a no-op
    await host.start();
    await host.start();
    expect(rafQueue).toHaveLength(1);

    let ts = 0;
    const stepNextRaf = (delta = FIXED_TICK_MS): void => {
      ts += delta;
      const cb = rafQueue.shift();
      cb?.(ts);
    };

    stepNextRaf(0);
    // First tick returns "waiting", keeping tick at 0 without advancing sim.
    stepNextRaf(FIXED_TICK_MS);
    expect(host.getState().tick).toBe(0);

    // Clear all 3 Act 1 levels by pushing the clear bubble right on each level.
    for (let lvl = 0; lvl < 3; lvl += 1) {
      expect(host.getState().levelIndex).toBe(lvl);
      fakeWin.emitKey("keydown", { code: "ArrowRight", repeat: false });
      fakeWin.emitKey("keydown", { code: "Space", repeat: false });
      for (let f = 0; f < 4; f += 1) {
        stepNextRaf();
        if (host.getState().arena.bubbles.sliding.length > 0) {
          break;
        }
      }
      fakeWin.emitKey("keyup", { code: "Space" });
      fakeWin.emitKey("keyup", { code: "ArrowRight" });
      for (let i = 0; i < 30; i += 1) {
        if (
          host.getState().levelIndex !== lvl ||
          host.getState().phase === "run_won"
        ) {
          break;
        }
        stepNextRaf();
      }
    }

    expect(host.getState().phase).toBe("run_won");

    // Pause is ignored once run_won; banner Play Again button restarts the Run!
    host.togglePause();
    expect(host.isPaused()).toBe(false);
    mustEl(container, ".mac-banner-action").click();
    expect(host.getState().levelIndex).toBe(0);
    expect(host.getState().phase).toBe("playing");

    host.dispose();
    const leftover = rafQueue.shift();
    leftover?.(ts + FIXED_TICK_MS);
  });

  it("handles dispose during async mount and falls back safely with default browser globals", async () => {
    const container = document.createElement("div");
    const mountRef: { resolve: (() => void) | null } = { resolve: null };
    const renderSpy = vi.fn();
    const setOptionsSpy = vi.fn();
    const disposeSpy = vi.fn();
    const slowRenderer: Renderer = {
      mount: () =>
        new Promise<void>((resolve) => {
          mountRef.resolve = resolve;
        }),
      render: renderSpy,
      setOptions: setOptionsSpy,
      dispose: disposeSpy,
    };

    const host = createClassicMacGameHost({
      container,
      renderer: slowRenderer,
      audioSink: new NullAudioSink(),
    });
    const startPromise = host.start();
    host.dispose();
    mountRef.resolve?.();
    await startPromise;
    expect(renderSpy).not.toHaveBeenCalled();

    // Default matchMedia & default localStorage & default RAF path
    const matchSpy = vi
      .spyOn(window, "matchMedia")
      .mockReturnValue({ matches: true } as MediaQueryList);
    try {
      const defaultHost = createClassicMacGameHost({
        container,
        renderer: createFakeRenderer().renderer,
        audioSink: new NullAudioSink(),
      });
      await defaultHost.start();
      defaultHost.stepFrame(100);
      defaultHost.dispose();
    } finally {
      matchSpy.mockRestore();
    }
  });

  it("applies 0-frame hit-stop when prefers-reduced-motion is active and supports banner/UI button actions", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();

    const host = createClassicMacGameHost({
      container,
      levels: [makeMicroCrushLevel()],
      seed: 1,
      renderer: fakeRenderer.renderer,
      audioSink,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      matchReducedMotion: () => true,
      windowTarget: fakeWin.target,
    });

    await host.start();
    let ts = 0;
    host.stepFrame(ts);
    fakeWin.emitVoid("pointerdown");
    fakeWin.emitKey("keydown", { code: "ArrowRight", repeat: false });
    fakeWin.emitKey("keydown", { code: "Space", repeat: false });
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    fakeWin.emitKey("keyup", { code: "Space" });
    fakeWin.emitKey("keyup", { code: "ArrowRight" });

    let crushTick = -1;
    for (let i = 0; i < 40; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
      const latest = fakeRenderer.frames[fakeRenderer.frames.length - 1];
      if (latest?.events.some((e) => e.type === "enemyCrushed")) {
        crushTick = host.getState().tick;
        break;
      }
    }
    expect(crushTick).toBeGreaterThan(0);

    // Under reduced motion, next display frame advances immediately without hit-stop pause.
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getState().tick).toBe(crushTick + 1);

    // Pause button + Banner Resume action
    mustEl(container, '[data-testid="btn-pause"]').click();
    expect(host.isPaused()).toBe(true);
    mustEl(container, ".mac-banner-action").click();
    expect(host.isPaused()).toBe(false);

    // Mute & New Run buttons
    mustEl(container, '[data-testid="btn-mute"]').click();
    expect(host.isMuted()).toBe(true);

    mustEl(container, '[data-testid="btn-restart"]').click();
    expect(host.getState().tick).toBe(0);

    host.dispose();
  });

  it("boots default ACT1_CLASSIC_LEVELS in ready banner, transitions to playing after 90 ticks, and moves Pip", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();

    const host = createClassicMacGameHost({
      container,
      seed: 7,
      renderer: fakeRenderer.renderer,
      audioSink,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    expect(host.getState().phase).toBe("ready");
    const banner = mustEl(container, '[role="status"]');
    expect(banner.getAttribute("data-banner-kind")).toBe("ready");
    expect(banner.className).toContain("mac-banner--top_strip");

    let ts = 0;
    host.stepFrame(ts);
    for (let i = 0; i < 90; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }

    expect(host.getState().phase).toBe("playing");
    expect(banner.getAttribute("data-banner-kind")).toBe("none");
    expect(banner.className).toContain("mac-banner--hidden");

    const startX = host.getState().arena.pip.x;
    fakeWin.emitKey("keydown", { code: "ArrowRight", repeat: false });
    for (let i = 0; i < 6; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }
    fakeWin.emitKey("keyup", { code: "ArrowRight" });
    expect(host.getState().arena.pip.x).toBeGreaterThan(startX);

    host.dispose();
  });

  it("supports opt-in Showcase mode at boot and via setMode / shell mode selector without breaking controls", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();

    const host = createClassicMacGameHost({
      container,
      seed: 11,
      initialMode: "showcase",
      showcaseLevels: SHOWCASE_LEVELS,
      renderer: fakeRenderer.renderer,
      audioSink,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    expect(host.getMode()).toBe("showcase");
    expect(host.getState().mode).toBe("showcase");
    expect(host.getState().levelId).toBe("showcase-01");

    const modeSelect = mustSelect(container, '[data-testid="setting-mode"]');
    expect(modeSelect.value).toBe("showcase");

    // Toggle back to classic via selector and then back to showcase via host.setMode
    modeSelect.value = "classic";
    modeSelect.dispatchEvent(new Event("change"));
    expect(host.getMode()).toBe("classic");
    expect(host.getState().mode).toBe("classic");
    expect(host.getState().levelId).toBe("classic-01");

    host.setMode("showcase", 77);
    expect(host.getMode()).toBe("showcase");
    expect(host.getState().mode).toBe("showcase");
    expect(host.getState().rngState).toBe(
      createInitialRunState(SHOWCASE_LEVELS, { mode: "showcase", seed: 77 })
        .rngState,
    );
    expect(modeSelect.value).toBe("showcase");

    host.dispose();
  });

  it("supports running Agent Run in Showcase mode including Boss HUD panel and Human Takeover", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();
    const krakenLevel = SHOWCASE_LEVELS[2];
    if (krakenLevel === undefined) {
      throw new Error("Expected showcase-03 level");
    }

    const transport = new MockAgentTransport({
      responses: [
        {
          thought: "Sidestep Kraken slam lane",
          actions: [{ action: "move", dir: "right", amount: 2 }],
        },
        {
          thought: "Hold and assess boss phase",
          actions: [{ action: "wait", dir: "none", amount: 1 }],
        },
      ],
    });

    const host = createClassicMacGameHost({
      container,
      seed: 31,
      initialMode: "showcase",
      showcaseLevels: [
        {
          ...krakenLevel,
          rulesOverrides: {
            ...krakenLevel.rulesOverrides,
            readyTicks: 0,
          },
        },
      ],
      renderer: fakeRenderer.renderer,
      audioSink,
      agentTransport: transport,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    expect(host.getMode()).toBe("showcase");
    expect(host.getState().levelId).toBe("showcase-03");
    const bossPanel = mustEl(container, '[data-testid="hud-boss-panel"]');
    expect(bossPanel.hidden).toBe(false);
    expect(mustEl(container, '[data-testid="hud-boss-hp"]').textContent).toBe(
      "3/3",
    );

    const startX = host.getState().arena.pip.x;
    host.startAgentRun();
    expect(host.getControlMode()).toBe("agent");

    let ts = 0;
    host.stepFrame(ts);
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    await vi.waitFor(() => {
      expect(host.getAgentTelemetry().status).toBe("executing");
    });

    for (let i = 0; i < 16; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }
    expect(host.getState().arena.pip.x).toBeGreaterThan(startX);

    // Toggling Mode selector while in Agent mode restarts cleanly into Classic under Agent control
    const modeSelect = mustSelect(container, '[data-testid="setting-mode"]');
    modeSelect.value = "classic";
    modeSelect.dispatchEvent(new Event("change"));
    expect(host.getMode()).toBe("classic");
    expect(host.getState().levelId).toBe("classic-01");
    expect(bossPanel.hidden).toBe(true);
    expect(host.getControlMode()).toBe("agent");

    host.takeOverHuman();
    expect(host.getControlMode()).toBe("human");

    host.dispose();
  });
});
