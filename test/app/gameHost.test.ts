import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { createGameHost } from "../../src/app/gameHost.js";
import type { HostWindowTarget } from "../../src/app/host/browserEnvironment.js";
import { FIXED_TICK_MS } from "../../src/app/host/tickClock.js";
import type { StorageLike } from "../../src/app/storage.js";
import { MEDALS_STORAGE_KEY } from "../../src/app/medals.js";
import { TrickShots } from "../../src/app/trickShots.js";
import type { AudioSyncState } from "../../src/audio/audioSink.js";
import { NullAudioSink } from "../../src/audio/nullAudioSink.js";
import {
  KeyboardController,
  MAX_REPLAY_JSON_BYTES,
  deserializeReplay,
  recordReplay,
  serializeReplay,
  type AgentTransport,
  type KeyInputEvent,
  type ReplayArtifact,
} from "../../src/controllers/index.js";
import { MockAgentTransport } from "../../src/controllers/agentTransport/mock.js";
import { verifyReplay } from "../../src/controllers/replay/verify.js";
import {
  DIVE_CLOSE_SEC,
  type RenderFrame,
  type Renderer,
} from "../../src/render/index.js";
import { NO_DIVE, advanceDive } from "../../src/render/modern/divePlanner.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  stepSimulation,
  type CardinalDir,
  type ClassicLevelDefinition,
  type PollIntentResult,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS, CLASSIC_01 } from "../../src/sim/levels/act1.js";
import { arenaGrid, wallRowWithGap } from "../support/arena.js";
import { SOLUTIONS, TrickPlayer } from "../support/trickPlayer.js";
import { pathTo, type Shot } from "../support/trickSolver.js";

function mustEl(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
}

function mustButton(root: ParentNode, selector: string): HTMLButtonElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLButtonElement)) {
    throw new Error(`Expected HTMLButtonElement matching "${selector}"`);
  }
  return el;
}

function mustInput(root: ParentNode, selector: string): HTMLInputElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLInputElement)) {
    throw new Error(`Expected HTMLInputElement matching "${selector}"`);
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
    grid: arenaGrid(["", "", "", "", "", "......Pc"]),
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

describe("createGameHost", () => {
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

    const host = createGameHost({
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

    // Escape opens the menu over the paused Run. Closing it goes on with the Run.
    const menu = mustEl(container, '[data-testid="game-menu"]');
    fakeWin.emitKey("keydown", { code: "Escape", repeat: false });
    expect(menu.hidden).toBe(false);
    expect(host.isPaused()).toBe(true);
    fakeWin.emitKey("keydown", { code: "Escape", repeat: false });
    expect(menu.hidden).toBe(true);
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
      key: "p",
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

    const host = createGameHost({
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
    mustEl(container, '[data-testid="banner-action"]').click();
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

    const host = createGameHost({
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
      const defaultHost = createGameHost({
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

    const host = createGameHost({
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
    mustEl(container, '[data-testid="banner-action"]').click();
    expect(host.isPaused()).toBe(false);

    // Mute & New Run buttons
    mustEl(container, '[data-testid="btn-mute"]').click();
    expect(host.isMuted()).toBe(true);

    mustEl(container, '[data-testid="btn-restart"]').click();
    expect(host.getState().tick).toBe(0);

    host.dispose();
  });

  it("boots default 12-level CLASSIC_CAMPAIGN_LEVELS in ready banner, transitions to playing after 90 ticks, and moves Pip", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();

    const host = createGameHost({
      container,
      seed: 7,
      renderer: fakeRenderer.renderer,
      audioSink,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    expect(host.getState().levels).toEqual(CLASSIC_CAMPAIGN_LEVELS);
    expect(mustEl(container, '[data-testid="hud-level"]').textContent).toBe(
      "LV 1/12",
    );
    expect(host.getState().phase).toBe("ready");
    const banner = mustEl(container, '[role="status"]');
    expect(banner.getAttribute("data-banner-kind")).toBe("ready");
    expect(banner.className).toContain("banner--top_strip");

    let ts = 0;
    host.stepFrame(ts);
    for (let i = 0; i < 90; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }

    expect(host.getState().phase).toBe("playing");
    expect(banner.getAttribute("data-banner-kind")).toBe("none");
    expect(banner.className).toContain("banner--hidden");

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

  it("says so when a mode has no Levels", () => {
    const host = createGameHost({
      container: document.createElement("div"),
      showcaseLevels: [],
      renderer: createFakeRenderer().renderer,
      audioSink: new NullAudioSink(),
      storage: null,
      windowTarget: null,
    });
    expect(() => {
      host.setMode("showcase");
    }).toThrow(RangeError);
    expect(host.getMode()).toBe("classic");
    host.dispose();
  });

  it("supports opt-in Showcase mode at boot and via setMode / shell mode selector without breaking controls", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();

    const host = createGameHost({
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

    host.setMode("classic");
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

    const host = createGameHost({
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

    // Changing the mode under Agent control restarts cleanly into Classic
    host.setMode("classic");
    expect(host.getMode()).toBe("classic");
    expect(host.getState().levelId).toBe("classic-01");
    expect(bossPanel.hidden).toBe(true);
    expect(host.getControlMode()).toBe("agent");

    host.takeOverHuman();
    expect(host.getControlMode()).toBe("human");

    host.dispose();
  });

  it("exports live replays, plays back at 1x/2x/4x with 0-frame hit-stop, and verifies golden fixtures", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const syncSpy = vi.spyOn(audioSink, "sync");
    /** How fast the AudioSink was told the crush went by. */
    const speedOfCrush = (): number | undefined =>
      syncSpy.mock.calls.find(([, , events]) =>
        events.some((e) => e.type === "enemyCrushed"),
      )?.[1].simSpeedMultiplier;

    const fakeWin = createFakeWindowTarget();
    const downloads: { readonly filename: string; readonly json: string }[] =
      [];
    const store = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v);
      },
    };

    const twoLevels: ClassicLevelDefinition[] = [
      makeMicroCrushLevel(),
      {
        ...makeMicroCrushLevel(),
        id: "classic-02",
        order: 2,
        name: "Crush Two",
        enemies: [{ archetype: "urchin", x: 10, y: 5 }],
      },
    ];

    const host = createGameHost({
      container,
      levels: twoLevels,
      seed: 1,
      renderer: fakeRenderer.renderer,
      audioSink,
      storage,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      matchReducedMotion: () => false,
      windowTarget: fakeWin.target,
      downloadReplay: (filename, json) => {
        downloads.push({ filename, json });
      },
    });

    await host.start();
    expect(host.isReplayActive()).toBe(false);
    expect(host.getReplaySpeed()).toBe(1);
    expect(mustEl(container, '[data-testid="replay-status"]').textContent).toBe(
      "Live run",
    );

    // Play a live run segment that pushes clear bubble right to crush urchin at (10,5)
    let ts = 0;
    host.stepFrame(ts);
    fakeWin.emitKey("keydown", { code: "ArrowRight", repeat: false });
    fakeWin.emitKey("keydown", { code: "Space", repeat: false });
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    fakeWin.emitKey("keyup", { code: "Space" });
    fakeWin.emitKey("keyup", { code: "ArrowRight" });
    for (let i = 0; i < 16; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }
    const recordedScore = host.getState().score;
    expect(recordedScore).toBe(100);

    // Export Replay via UI button
    mustButton(container, '[data-testid="btn-export-replay"]').click();
    expect(downloads).toHaveLength(1);
    const exported = downloads[0];
    if (exported === undefined) {
      throw new Error("Expected exported replay");
    }
    expect(exported.filename).toBe("tide-poppers-classic-01-seed1.replay.json");
    expect(
      mustEl(container, '[data-testid="replay-status"]').textContent,
    ).toContain("Exported classic-01");

    const parsedExport = deserializeReplay(exported.json);
    expect(parsedExport.ok).toBe(true);
    if (parsedExport.ok) {
      expect(verifyReplay(parsedExport.replay, twoLevels).ok).toBe(true);
    }

    // Clear storage high score to prove replay playback does not overwrite highScore
    store.set("tide_poppers_high_score_v1", "0");
    host.restartRun(99);
    expect(host.getState().score).toBe(0);

    // Load exported replay at 1x speed -> triggers 2-frame hit-stop on crush
    const loadResult = host.loadReplayJson(exported.json);
    expect(loadResult.ok).toBe(true);
    expect(host.isReplayActive()).toBe(true);
    expect(
      mustButton(container, '[data-testid="btn-stop-replay"]').hidden,
    ).toBe(false);

    // Export while replay is active re-exports the loaded replay artifact
    const reExported = host.exportReplay();
    expect(reExported.replay.seed).toBe(1);

    let crushTickAt1x = -1;
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    for (let i = 0; i < 25; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
      const lastFrame = fakeRenderer.frames[fakeRenderer.frames.length - 1];
      if (lastFrame?.events.some((e) => e.type === "enemyCrushed")) {
        crushTickAt1x = host.getState().tick;
        break;
      }
    }
    expect(crushTickAt1x).toBeGreaterThan(0);

    // 1x speed applies 2-frame hit-stop (next frame holds tick, switching to 2x clears pending hit-stop)
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getState().tick).toBe(crushTickAt1x);

    mustButton(container, '[data-testid="replay-speed-2"]').click();
    expect(host.getReplaySpeed()).toBe(2);
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getState().tick).toBeGreaterThan(crushTickAt1x);

    // Play the same replay at 2x from tick 0: 0-frame hit-stop
    syncSpy.mockClear();
    host.loadReplayJson(exported.json);
    let crushTickAt2x = -1;
    for (let i = 0; i < 20; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
      const lastFrame = fakeRenderer.frames[fakeRenderer.frames.length - 1];
      if (lastFrame?.events.some((e) => e.type === "enemyCrushed")) {
        crushTickAt2x = host.getState().tick;
        break;
      }
    }
    expect(crushTickAt2x).toBe(crushTickAt1x);
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    // At 2x, 0-frame hit-stop means sim advances by 2 ticks immediately
    expect(host.getState().tick).toBe(crushTickAt2x + 2);

    expect(speedOfCrush()).toBe(2);

    // Play at 4x speed: 4 ticks/frame, 0-frame hit-stop
    mustButton(container, '[data-testid="replay-speed-4"]').click();
    expect(host.getReplaySpeed()).toBe(4);
    syncSpy.mockClear();
    host.loadReplayJson(exported.json);
    host.stepFrame(ts);
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getState().tick).toBe(4);
    for (let i = 0; i < 10; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }
    expect(
      mustEl(container, '[data-testid="replay-status"]').textContent,
    ).toContain("Replay done");

    expect(speedOfCrush()).toBe(4);

    // Stop Replay button returns to Live run
    mustButton(container, '[data-testid="btn-stop-replay"]').click();
    expect(host.isReplayActive()).toBe(false);
    expect(mustEl(container, '[data-testid="replay-status"]').textContent).toBe(
      "Live run",
    );
    // Calling stopReplay when inactive is a clean no-op
    host.stopReplay();
    expect(host.isReplayActive()).toBe(false);

    // Also verify a full Classic campaign golden fixture loads and verifies in GameHost!
    const campaignHost = createGameHost({
      container: document.createElement("div"),
      renderer: createFakeRenderer().renderer,
      audioSink: new NullAudioSink(),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: null,
    });
    await campaignHost.start();
    const fixtureJson = readFileSync(
      resolve(
        process.cwd(),
        "test/fixtures/replays/02-classic-01-blocked-push.replay.json",
      ),
      "utf8",
    );
    const fixtureLoad = campaignHost.loadReplayJson(fixtureJson);
    expect(fixtureLoad.ok).toBe(true);
    if (!fixtureLoad.ok) {
      throw new Error("Expected golden fixture to load");
    }
    campaignHost.setReplaySpeed(4);
    let campaignTs = 0;
    campaignHost.stepFrame(campaignTs);
    const maxFrames = Math.ceil(fixtureLoad.replay.totalTicks / 20) + 10;
    for (let i = 0; i < maxFrames; i += 1) {
      campaignTs += 100;
      campaignHost.stepFrame(campaignTs);
      if (campaignHost.getState().phase === "run_won") {
        break;
      }
    }
    expect(campaignHost.getState().phase).toBe("run_won");
    campaignHost.dispose();

    host.dispose();
  });

  it("validates untrusted Replay inputs, detects checkpoint/outcome drift, uses textContent safely, and coexists with Agent Run", async () => {
    const container = document.createElement("div");
    const fakeRenderer = createFakeRenderer();
    const audioSink = new NullAudioSink();
    const fakeWin = createFakeWindowTarget();

    // Stub URL.createObjectURL / URL.revokeObjectURL to exercise defaultDownloadReplay cleanly
    const origCreateDesc = Object.getOwnPropertyDescriptor(
      URL,
      "createObjectURL",
    );
    const origRevokeDesc = Object.getOwnPropertyDescriptor(
      URL,
      "revokeObjectURL",
    );
    const createUrlSpy = vi.fn(() => "blob:mock-replay");
    const revokeUrlSpy = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: createUrlSpy,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: revokeUrlSpy,
    });

    let actCount = 0;
    const transport: AgentTransport = {
      requestPlan: () => {
        actCount += 1;
        return Promise.resolve({
          ok: true,
          plan: {
            thought: `Step ${String(actCount)}`,
            actions: [{ action: "wait", dir: "none", amount: 5 }],
          },
          costUsd: 0.0001,
          latencyMs: 5,
        });
      },
    };

    try {
      const host = createGameHost({
        container,
        levels: [makeMicroCrushLevel()],
        seed: 3,
        renderer: fakeRenderer.renderer,
        audioSink,
        agentTransport: transport,
        requestFrame: () => 1,
        cancelFrame: vi.fn(),
        windowTarget: fakeWin.target,
      });
      await host.start();

      // Default downloadReplay path executes cleanly
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const defaultExported = host.exportReplay();
      expect(defaultExported.filename).toBe(
        "tide-poppers-classic-01-seed3.replay.json",
      );
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      // The URL outlives the click, so a browser that reads the blob late still can.
      expect(revokeUrlSpy).not.toHaveBeenCalled();
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
      expect(revokeUrlSpy).toHaveBeenCalledWith("blob:mock-replay");

      const statusEl = mustEl(container, '[data-testid="replay-status"]');

      // Oversized JSON strings (UTF-16 and multi-byte UTF-8) rejected
      const oversizedResult = host.loadReplayJson(
        " ".repeat(MAX_REPLAY_JSON_BYTES + 1),
      );
      expect(oversizedResult.ok).toBe(false);
      expect(statusEl.textContent).toContain("exceeds");

      const multibyteOversized = "é".repeat(MAX_REPLAY_JSON_BYTES / 2 + 1);
      expect(multibyteOversized.length).toBeLessThan(MAX_REPLAY_JSON_BYTES);
      expect(host.loadReplayJson(multibyteOversized).ok).toBe(false);
      expect(statusEl.textContent).toContain("exceeds");

      // Malformed JSON rejected
      expect(host.loadReplayJson("{bad json").ok).toBe(false);
      expect(statusEl.textContent).toContain("Invalid replay");

      // Valid JSON failing schema rejected
      expect(host.loadReplayJson('{"schemaVersion":2}').ok).toBe(false);
      expect(statusEl.textContent).toContain("Invalid replay");

      // Rules mismatch rejected
      const baseRec = recordReplay([makeMicroCrushLevel()], {
        levelId: "classic-01",
        mode: "classic",
        seed: 3,
        intents: Array.from({ length: 4 }, () => ({ move: null, push: false })),
      }).replay;

      expect(
        host.loadReplayJson(
          serializeReplay({ ...baseRec, rulesVersion: "0.0.0-bad" }),
        ).ok,
      ).toBe(false);
      expect(statusEl.textContent).toContain("Rules mismatch");

      // Replays exported before the 16 x 11 Arena (0.1.0-m0) and before each Act of mazes (0.2.x)
      for (const oldVersion of [
        "0.1.0-m0",
        "0.2.0",
        "0.2.1",
        "0.2.2",
        "0.2.3",
      ]) {
        expect(
          host.loadReplayJson(
            serializeReplay({ ...baseRec, rulesVersion: oldVersion }),
          ).ok,
        ).toBe(false);
        expect(statusEl.textContent).toContain(
          `Rules mismatch: ${oldVersion} != 0.3.0`,
        );
      }

      // Missing levelId rejected with XSS-safe textContent, and long schema error is clamped to <= 140 chars
      const missingXssLevel = '<img src=x onerror="alert(1)">missing';
      expect(
        host.loadReplayJson(
          serializeReplay({ ...baseRec, levelId: missingXssLevel }),
        ).ok,
      ).toBe(false);
      expect(statusEl.textContent).toContain("not found.");
      expect(statusEl.textContent).toContain(missingXssLevel);
      expect(container.querySelectorAll("img")).toHaveLength(0);

      expect(
        host.loadReplayJson(
          JSON.stringify({
            ...baseRec,
            [`extra_${"k".repeat(140)}`]: true,
          }),
        ).ok,
      ).toBe(false);
      expect(statusEl.textContent.length).toBeLessThanOrEqual(140);
      expect(statusEl.textContent).toContain("...");

      // Tick-0 checkpoint hash mismatch rejected immediately
      const badTick0: ReplayArtifact = {
        ...baseRec,
        checkpoints: baseRec.checkpoints.map((cp, idx) =>
          idx === 0 ? { ...cp, stateHash: "0000000000000000" } : cp,
        ),
      };
      expect(host.loadReplayJson(serializeReplay(badTick0)).ok).toBe(false);
      expect(statusEl.textContent).toBe("Checkpoint hash mismatch at tick 0.");

      // Mid-replay checkpoint hash mismatch (tick 4) surfaces during playback
      const badTick4: ReplayArtifact = {
        ...baseRec,
        checkpoints: baseRec.checkpoints.map((cp, idx) =>
          idx === 1 ? { ...cp, stateHash: "ffffffffffffffff" } : cp,
        ),
      };
      expect(host.loadReplayJson(serializeReplay(badTick4)).ok).toBe(true);
      let ts = 0;
      host.stepFrame(ts);
      ts += FIXED_TICK_MS * 4;
      host.stepFrame(ts);
      expect(statusEl.textContent).toBe("Hash mismatch at tick 4.");

      // Outcome mismatch on completion surfaces error
      const badOutcome: ReplayArtifact = {
        ...baseRec,
        expectedOutcome: { ...baseRec.expectedOutcome, score: 9999 },
      };
      expect(host.loadReplayJson(serializeReplay(badOutcome)).ok).toBe(true);
      host.stepFrame(ts);
      ts += FIXED_TICK_MS * 4;
      host.stepFrame(ts);
      expect(statusEl.textContent).toBe("Replay outcome mismatch.");

      // File upload error via shell input (oversized file) updates replay status cleanly
      const fileInput = mustInput(
        container,
        '[data-testid="replay-file-input"]',
      );
      const hugeFile = {
        size: MAX_REPLAY_JSON_BYTES + 10,
        text: () => Promise.resolve(""),
      } as unknown as File;
      Object.defineProperty(fileInput, "files", {
        configurable: true,
        value: [hugeFile],
      });
      fileInput.dispatchEvent(new Event("change"));
      await Promise.resolve();
      expect(statusEl.textContent).toContain("Replay file exceeds");

      // Valid file upload via shell input loads replay cleanly
      const validFile = new File([serializeReplay(baseRec)], "ok.replay.json", {
        type: "application/json",
      });
      Object.defineProperty(fileInput, "files", {
        configurable: true,
        value: [validFile],
      });
      fileInput.dispatchEvent(new Event("change"));
      await vi.waitFor(() => {
        expect(host.isReplayActive()).toBe(true);
      });

      // Coexistence with #29 Agent Run HUD:
      // 1) Starting Agent Run while a replay is active exits replay cleanly and starts Agent Run
      host.startAgentRun();
      expect(host.isReplayActive()).toBe(false);
      expect(host.getControlMode()).toBe("agent");
      expect(statusEl.textContent).toBe("Live run");

      host.stepFrame(ts);
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
      await vi.waitFor(() => {
        expect(host.getAgentTelemetry().status).toBe("executing");
      });
      for (let i = 0; i < 3; i += 1) {
        ts += FIXED_TICK_MS;
        host.stepFrame(ts);
      }

      // 2) Exporting replay during/after Agent Run captures the agent's deterministic intents
      const agentExport = host.exportReplay();
      expect(agentExport.replay.totalTicks).toBe(3);

      // 3) Loading a replay while Agent Run is active stops agentAdapter cleanly and switches to human control
      const countBeforeLoad = actCount;
      expect(host.loadReplayJson(serializeReplay(baseRec)).ok).toBe(true);
      expect(host.isReplayActive()).toBe(true);
      expect(host.getControlMode()).toBe("human");
      expect(host.getAgentTelemetry().status).toBe("stopped");
      ts += FIXED_TICK_MS * 4;
      host.stepFrame(ts);
      expect(actCount).toBe(countBeforeLoad);

      host.dispose();

      // Post-dispose replay methods are safe no-ops / clean errors
      expect(host.loadReplayJson(serializeReplay(baseRec))).toEqual({
        ok: false,
        error: "Game host is disposed.",
      });
      host.setReplaySpeed(4);
      host.stopReplay();
    } finally {
      if (origCreateDesc !== undefined) {
        Object.defineProperty(URL, "createObjectURL", origCreateDesc);
      } else {
        Reflect.deleteProperty(URL, "createObjectURL");
      }
      if (origRevokeDesc !== undefined) {
        Object.defineProperty(URL, "revokeObjectURL", origRevokeDesc);
      } else {
        Reflect.deleteProperty(URL, "revokeObjectURL");
      }
    }
  });

  it("hot-swaps Retro <-> Modern mid-Run with disposal-before-mount, V camera toggle, quality presets, and fallback safety", async () => {
    const container = document.createElement("div");
    const fakeWin = createFakeWindowTarget();
    const lifecycleLog: string[] = [];

    const makeTrackedRenderer = (tag: "retro" | "modern") => {
      const base = createFakeRenderer();
      const tracked: Renderer = {
        async mount(el) {
          lifecycleLog.push(`${tag}:mount`);
          await base.renderer.mount(el);
        },
        render(frame) {
          base.renderer.render(frame);
        },
        setOptions(opts) {
          base.renderer.setOptions(opts);
        },
        dispose() {
          lifecycleLog.push(`${tag}:dispose`);
          base.renderer.dispose();
        },
      };
      return { tracked, base };
    };

    const retro1 = makeTrackedRenderer("retro");
    const modern1 = makeTrackedRenderer("modern");
    const retro2 = makeTrackedRenderer("retro");
    let retroCount = 0;
    let shouldFailModern = false;

    const host = createGameHost({
      container,
      levels: [makeMicroCrushLevel()],
      seed: 9,
      audioSink: new NullAudioSink(),
      createRendererImpl: (kind) => {
        if (kind === "retro") {
          retroCount += 1;
          return Promise.resolve(
            retroCount === 1 ? retro1.tracked : retro2.tracked,
          );
        }
        if (shouldFailModern) {
          return Promise.reject(new Error("WebGPU context failed"));
        }
        return Promise.resolve(modern1.tracked);
      },
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    expect(host.getRendererKind()).toBe("retro");
    expect(lifecycleLog).toEqual(["retro:mount"]);

    // Advance Pip slightly mid-Run before hot-swapping
    let ts = 0;
    host.stepFrame(ts);
    fakeWin.emitKey("keydown", { code: "ArrowRight", repeat: false });
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    fakeWin.emitKey("keyup", { code: "ArrowRight" });
    const midRunTick = host.getState().tick;
    const midRunPipX = host.getState().arena.pip.x;

    // Hot-swap Retro -> Modern in the menu
    mustButton(container, '[data-testid="setting-renderer"]').click();

    await vi.waitFor(() => {
      expect(host.getRendererKind()).toBe("modern");
    });

    // Old Retro renderer was disposed BEFORE Modern mounted, outer shell swapped to Modern glassmorphic, and RunState stayed intact!
    expect(lifecycleLog).toEqual([
      "retro:mount",
      "retro:dispose",
      "modern:mount",
    ]);
    expect(container.querySelector('[data-shell="modern"]')).not.toBeNull();
    expect(container.querySelector(".mac-window")).toBeNull();
    expect(host.getState().tick).toBe(midRunTick);
    expect(host.getState().arena.pip.x).toBe(midRunPipX);
    expect(modern1.base.frames.length).toBeGreaterThanOrEqual(1);

    // V hotkey cycles cameraMode diorama (raised default) -> overhead -> third_person, Quality switches high <-> balanced
    expect(host.getRendererOptions().cameraMode).toBe("diorama");
    fakeWin.emitKey("keydown", { code: "KeyV", repeat: false });
    fakeWin.emitKey("keydown", { code: "KeyV", repeat: false });
    expect(host.getRendererOptions().cameraMode).toBe("third_person");
    fakeWin.emitKey("keydown", { code: "KeyQ", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(1);
    fakeWin.emitKey("keydown", { key: "e", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(0);
    // Wrapping modulo 4 both backward (0 -> 3) and forward (3 -> 0 -> 1 -> 2 -> 3 -> 0 -> 1)
    fakeWin.emitKey("keydown", { code: "KeyE", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(3);
    fakeWin.emitKey("keydown", { code: "KeyQ", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(0);
    fakeWin.emitKey("keydown", { code: "KeyQ", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(1);
    fakeWin.emitKey("keydown", { code: "KeyQ", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(2);
    fakeWin.emitKey("keydown", { code: "KeyQ", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(3);
    fakeWin.emitKey("keydown", { code: "KeyQ", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(0);
    fakeWin.emitKey("keydown", { code: "KeyQ", repeat: false });
    expect(host.getRendererOptions().cameraYawSteps).toBe(1);
    // Toggling Reef Radar hides modern-reef-radar canvas cleanly without errors
    const radarInput = mustInput(container, '[data-testid="setting-radar"]');
    const radarCanvasEl = mustEl(
      container,
      '[data-testid="modern-reef-radar"]',
    );
    expect(radarCanvasEl.hidden).toBe(false);
    radarInput.checked = false;
    radarInput.dispatchEvent(new Event("change"));
    expect(radarCanvasEl.hidden).toBe(true);
    radarInput.checked = true;
    radarInput.dispatchEvent(new Event("change"));
    expect(radarCanvasEl.hidden).toBe(false);
    // Cycling away from third_person resets yawSteps to 0
    fakeWin.emitKey("keydown", { code: "KeyV", repeat: false });
    expect(host.getRendererOptions().cameraMode).toBe("diorama");
    expect(host.getRendererOptions().cameraYawSteps).toBe(0);
    fakeWin.emitKey("keydown", { key: "v", repeat: false });
    expect(host.getRendererOptions().cameraMode).toBe("overhead");
    fakeWin.emitKey("keydown", { code: "KeyV", repeat: false });
    expect(host.getRendererOptions().cameraMode).toBe("third_person");

    const qualitySelect = mustSelect(
      container,
      '[data-testid="setting-quality"]',
    );
    qualitySelect.value = "balanced";
    qualitySelect.dispatchEvent(new Event("change"));
    expect(host.getRendererOptions().quality).toBe("balanced");

    // Hot-swap Modern -> Retro disposes Modern cleanly before mounting replacement Retro and restores Classic Mac shell
    await host.setRenderer("retro");
    expect(host.getRendererKind()).toBe("retro");
    expect(container.querySelector('[data-shell="retro"]')).not.toBeNull();
    expect(container.querySelector(".modern-shell")).toBeNull();
    expect(lifecycleLog).toEqual([
      "retro:mount",
      "retro:dispose",
      "modern:mount",
      "modern:dispose",
      "retro:mount",
    ]);

    // Failed Modern swap preserves working Retro renderer without crashing
    shouldFailModern = true;
    await host.setRenderer("modern");
    expect(host.getRendererKind()).toBe("retro");
    expect(
      mustEl(container, '[data-testid="setting-renderer"]').getAttribute(
        "data-look",
      ),
    ).toBe("retro");

    // Failed mount() after old renderer disposal falls back cleanly to Retro
    const brokenDisposeSpy = vi.fn();
    const brokenMountRenderer: Renderer = {
      mount: () => Promise.reject(new Error("WebGPU init crash")),
      render: vi.fn(),
      setOptions: vi.fn(),
      dispose: brokenDisposeSpy,
    };
    const fallbackHost = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      audioSink: new NullAudioSink(),
      createRendererImpl: (kind) =>
        Promise.resolve(
          kind === "modern"
            ? brokenMountRenderer
            : makeTrackedRenderer("retro").tracked,
        ),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    await fallbackHost.start();
    await fallbackHost.setRenderer("modern");
    expect(fallbackHost.getRendererKind()).toBe("retro");
    expect(brokenDisposeSpy).toHaveBeenCalledTimes(1);

    // Rapid swap race: pending modern load is discarded if retro is requested before it resolves
    const delayedRef: { resolve: ((r: Renderer) => void) | null } = {
      resolve: null,
    };
    const delayedModern = makeTrackedRenderer("modern").tracked;
    const raceHost = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      audioSink: new NullAudioSink(),
      createRendererImpl: (kind) => {
        if (kind === "modern") {
          return new Promise<Renderer>((resolve) => {
            delayedRef.resolve = resolve;
          });
        }
        return Promise.resolve(makeTrackedRenderer("retro").tracked);
      },
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    await raceHost.setRenderer("modern");
    expect(raceHost.getRendererKind()).toBe("modern");
    await raceHost.setRenderer("retro");
    await raceHost.start();
    const pendingSwap = raceHost.setRenderer("modern");
    await raceHost.setRenderer("retro");
    delayedRef.resolve?.(delayedModern);
    await pendingSwap;
    expect(raceHost.getRendererKind()).toBe("retro");

    fallbackHost.dispose();
    raceHost.dispose();
    host.dispose();
    await host.setRenderer("modern");
  });

  it("ignores KeyV on TEXTAREA/SELECT, falls back on start() modern failure, and cancels in-flight mounts across rapid swaps & double failures", async () => {
    // 1. KeyV ignored on TEXTAREA, SELECT, repeat, and modifier chords
    const container1 = document.createElement("div");
    const fakeWin1 = createFakeWindowTarget();
    const host1 = createGameHost({
      container: container1,
      levels: [makeMicroCrushLevel()],
      renderer: createFakeRenderer().renderer,
      audioSink: new NullAudioSink(),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin1.target,
    });
    await host1.start();
    expect(host1.getRendererOptions().cameraMode).toBe("diorama");
    fakeWin1.emitKey("keydown", {
      code: "KeyV",
      repeat: false,
      target: { tagName: "TEXTAREA" },
    });
    expect(host1.getRendererOptions().cameraMode).toBe("diorama");
    fakeWin1.emitKey("keydown", {
      code: "KeyV",
      repeat: false,
      target: { tagName: "SELECT" },
    });
    expect(host1.getRendererOptions().cameraMode).toBe("diorama");
    fakeWin1.emitKey("keydown", {
      code: "KeyV",
      ctrlKey: true,
      repeat: false,
    });
    expect(host1.getRendererOptions().cameraMode).toBe("diorama");
    fakeWin1.emitKey("keydown", {
      code: "KeyV",
      repeat: true,
    });
    expect(host1.getRendererOptions().cameraMode).toBe("diorama");

    // 2. Same-kind setRenderer() deduplication & RAF firing post-dispose & setMode post-dispose
    await host1.setRenderer("retro");
    expect(host1.getRendererKind()).toBe("retro");
    host1.dispose();
    host1.setMode("showcase");

    // 3. start() with initialRenderer: "modern" failing createRendererImpl falls back cleanly to retro
    const startFailContainer = document.createElement("div");
    const fallbackRetro1 = createFakeRenderer();
    const startCreateFailHost = createGameHost({
      container: startFailContainer,
      levels: [makeMicroCrushLevel()],
      initialRenderer: "modern",
      audioSink: new NullAudioSink(),
      createRendererImpl: (kind) =>
        kind === "modern"
          ? Promise.reject(new Error("WebGPU missing"))
          : Promise.resolve(fallbackRetro1.renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    await startCreateFailHost.start();
    expect(startCreateFailHost.getRendererKind()).toBe("retro");
    expect(
      mustEl(startFailContainer, ".arena-stage").getAttribute("data-renderer"),
    ).toBe("retro");
    expect(
      mustEl(
        startFailContainer,
        '[data-testid="setting-renderer"]',
      ).getAttribute("data-look"),
    ).toBe("retro");
    expect(fallbackRetro1.getMounted()).not.toBeNull();
    startCreateFailHost.dispose();

    // 4. start() with initialRenderer: "modern" and injected broken renderer falls back to retro and disposes broken renderer
    const injectedDispose = vi.fn();
    const injectedBroken: Renderer = {
      mount: () => Promise.reject(new Error("mount boom")),
      render: vi.fn(),
      setOptions: vi.fn(),
      dispose: injectedDispose,
    };
    const fallbackRetro2 = createFakeRenderer();
    const startMountFailHost = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      initialRenderer: "modern",
      renderer: injectedBroken,
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.resolve(fallbackRetro2.renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    await startMountFailHost.start();
    expect(injectedDispose).toHaveBeenCalledTimes(1);
    expect(startMountFailHost.getRendererKind()).toBe("retro");
    expect(fallbackRetro2.getMounted()).not.toBeNull();
    startMountFailHost.dispose();

    // 5. Rapid swap during in-flight mount(): cancelInFlightRenderer disposes modern immediately & ignores late mount resolution/rejection
    const mountGate: {
      resolve: (() => void) | null;
      reject: ((err: Error) => void) | null;
    } = { resolve: null, reject: null };
    const inFlightDispose = vi.fn();
    const inFlightModern: Renderer = {
      mount: () =>
        new Promise<void>((resolve, reject) => {
          mountGate.resolve = resolve;
          mountGate.reject = reject;
        }),
      render: vi.fn(),
      setOptions: vi.fn(),
      dispose: inFlightDispose,
    };
    let modernCreateCalls = 0;
    const retroA = createFakeRenderer();
    const retroB = createFakeRenderer();
    let retroIndex = 0;
    const swapContainer = document.createElement("div");
    const rapidMountHost = createGameHost({
      container: swapContainer,
      levels: [makeMicroCrushLevel()],
      audioSink: new NullAudioSink(),
      createRendererImpl: (kind) => {
        if (kind === "modern") {
          modernCreateCalls += 1;
          return Promise.resolve(inFlightModern);
        }
        retroIndex += 1;
        return Promise.resolve(
          retroIndex === 1 ? retroA.renderer : retroB.renderer,
        );
      },
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    await rapidMountHost.start();
    const firstSwap = rapidMountHost.setRenderer("modern");
    await vi.waitFor(() => {
      expect(mountGate.resolve).not.toBeNull();
    });
    // Duplicate swap while modern is in-flight is a no-op
    await rapidMountHost.setRenderer("modern");
    expect(modernCreateCalls).toBe(1);

    // Immediately swap back to retro while modern.mount() is pending
    const revertSwap = rapidMountHost.setRenderer("retro");
    expect(inFlightDispose).toHaveBeenCalledTimes(1);
    await revertSwap;
    expect(rapidMountHost.getRendererKind()).toBe("retro");
    expect(retroB.getMounted()).not.toBeNull();
    // Late resolution of superseded modern mount disposes & never commits
    mountGate.resolve?.();
    await firstSwap;
    expect(rapidMountHost.getRendererKind()).toBe("retro");
    expect(
      mustEl(swapContainer, ".arena-stage").getAttribute("data-renderer"),
    ).toBe("retro");
    rapidMountHost.dispose();

    // 6. Pre-start setRenderer() disposes pre-configured renderer
    const preStartDispose = vi.fn();
    const preStartHost = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      renderer: {
        ...createFakeRenderer().renderer,
        dispose: preStartDispose,
      },
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.resolve(createFakeRenderer().renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    await preStartHost.setRenderer("modern");
    expect(preStartDispose).toHaveBeenCalledTimes(1);
    expect(preStartHost.getRendererKind()).toBe("modern");
    preStartHost.dispose();

    // 7. Double failure: modern mount fails AND retro fallback creation fails / fallback mount fails
    const brokenModernDispose = vi.fn();
    const brokenModern: Renderer = {
      mount: () => Promise.reject(new Error("modern mount failed")),
      render: vi.fn(),
      setOptions: vi.fn(),
      dispose: brokenModernDispose,
    };
    const doubleCreateFailHost = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      initialRenderer: "modern",
      renderer: brokenModern,
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.reject(new Error("retro unavailable")),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    await doubleCreateFailHost.start();
    expect(brokenModernDispose).toHaveBeenCalledTimes(1);
    expect(doubleCreateFailHost.getRendererKind()).toBe("retro");
    doubleCreateFailHost.dispose();

    const brokenFallbackDispose = vi.fn();
    const brokenFallback: Renderer = {
      mount: () => Promise.reject(new Error("retro mount failed")),
      render: vi.fn(),
      setOptions: vi.fn(),
      dispose: brokenFallbackDispose,
    };
    const doubleMountFailHost = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      initialRenderer: "modern",
      renderer: {
        ...brokenModern,
        dispose: vi.fn(),
      },
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.resolve(brokenFallback),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    await doubleMountFailHost.start();
    expect(brokenFallbackDispose).toHaveBeenCalledTimes(1);
    expect(doubleMountFailHost.getRendererKind()).toBe("retro");
    doubleMountFailHost.dispose();

    // 8. Dispose while modern fails -> catch sees isDisposed(); and dispose while fallback is pending
    const rejectGate: { reject: ((e: Error) => void) | null } = {
      reject: null,
    };
    const disposeOnRejectHost = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      initialRenderer: "modern",
      renderer: {
        mount: () =>
          new Promise<void>((_res, rej) => {
            rejectGate.reject = rej;
          }),
        render: vi.fn(),
        setOptions: vi.fn(),
        dispose: vi.fn(),
      },
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.resolve(createFakeRenderer().renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    const pReject = disposeOnRejectHost.start();
    await vi.waitFor(() => {
      expect(rejectGate.reject).not.toBeNull();
    });
    disposeOnRejectHost.dispose();
    rejectGate.reject?.(new Error("late fail"));
    await pReject;

    const fbCreateGate: { resolve: ((r: Renderer) => void) | null } = {
      resolve: null,
    };
    const fbDispose = vi.fn();
    const lateFb: Renderer = {
      ...createFakeRenderer().renderer,
      dispose: fbDispose,
    };
    const disposeOnFbCreateHost = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      initialRenderer: "modern",
      renderer: {
        mount: () => Promise.reject(new Error("fail")),
        render: vi.fn(),
        setOptions: vi.fn(),
        dispose: vi.fn(),
      },
      audioSink: new NullAudioSink(),
      createRendererImpl: () =>
        new Promise<Renderer>((resolve) => {
          fbCreateGate.resolve = resolve;
        }),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
    });
    const pFbCreate = disposeOnFbCreateHost.start();
    await vi.waitFor(() => {
      expect(fbCreateGate.resolve).not.toBeNull();
    });
    disposeOnFbCreateHost.dispose();
    fbCreateGate.resolve?.(lateFb);
    await pFbCreate;
    expect(fbDispose).toHaveBeenCalledTimes(1);

    // 9. RAF firing after dispose + storage/matchMedia edge cases
    const rafCallbacks: ((ts: number) => void)[] = [];
    const cpContainer = document.createElement("div");
    const cpHost = createGameHost({
      container: cpContainer,
      levels: [makeMicroCrushLevel()],
      seed: 1,
      renderer: createFakeRenderer().renderer,
      audioSink: new NullAudioSink(),
      requestFrame: (cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      },
      cancelFrame: vi.fn(),
    });
    await cpHost.start();
    const pendingRafCb = rafCallbacks.shift();
    cpHost.dispose();
    pendingRafCb?.(1000);

    // Default storage throwing and missing matchMedia fallback
    const origMatchMedia = Object.getOwnPropertyDescriptor(
      window,
      "matchMedia",
    );
    const origLocalStorage = Object.getOwnPropertyDescriptor(
      globalThis,
      "localStorage",
    );
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("storage blocked");
      },
    });
    try {
      const defHost = createGameHost({
        container: document.createElement("div"),
        renderer: createFakeRenderer().renderer,
        audioSink: new NullAudioSink(),
        requestFrame: () => 1,
        cancelFrame: vi.fn(),
      });
      await defHost.start();
      expect(defHost.getRendererOptions().reducedMotion).toBe(false);
      defHost.dispose();
    } finally {
      if (origMatchMedia !== undefined) {
        Object.defineProperty(window, "matchMedia", origMatchMedia);
      }
      if (origLocalStorage !== undefined) {
        Object.defineProperty(globalThis, "localStorage", origLocalStorage);
      }
    }
  });

  it("swaps Retro <-> Modern shells while preserving drawers, strategy focus, audio profile, Mode x Controller state, and tiered 4-frame hit-stop", async () => {
    const container = document.createElement("div");
    const fakeWin = createFakeWindowTarget();
    const audioSink = new NullAudioSink();
    const syncSpy = vi.spyOn(audioSink, "sync");

    const transport = new MockAgentTransport({
      responses: [
        {
          thought: "Test modern shell agent",
          actions: [{ action: "wait", dir: "none", amount: 5 }],
        },
        {
          thought: "Hold",
          actions: [{ action: "wait", dir: "none", amount: 5 }],
        },
      ],
    });

    const host = createGameHost({
      container,
      levels: [makeMicroCrushLevel()],
      showcaseLevels: SHOWCASE_LEVELS,
      seed: 12,
      audioSink,
      agentTransport: transport,
      createRendererImpl: () => Promise.resolve(createFakeRenderer().renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    expect(audioSink.getSettings().profile).toBe("retro");

    // Open drawers + focus strategy prompt textarea with unsaved draft before hot-swapping
    document.body.append(container);
    try {
      mustButton(container, '[data-testid="btn-settings"]').click();
      mustButton(container, '[data-testid="btn-replay"]').click();
      mustButton(container, '[data-testid="btn-agent"]').click();

      const retroPrompt = container.querySelector(
        '[data-testid="agent-strategy-prompt"]',
      );
      if (!(retroPrompt instanceof HTMLTextAreaElement)) {
        throw new Error("Expected strategy textarea");
      }
      retroPrompt.focus();
      retroPrompt.value = "Draft mid-swap prompt";

      // Hot-swap Retro -> Modern while Agent Run starts
      host.startAgentRun();
      await host.setRenderer("modern");

      expect(container.querySelector('[data-shell="modern"]')).not.toBeNull();
      expect(audioSink.getSettings().profile).toBe("modern");
      expect(mustEl(container, '[data-testid="settings-drawer"]').hidden).toBe(
        false,
      );
      expect(mustEl(container, '[data-testid="replay-drawer"]').hidden).toBe(
        false,
      );
      expect(mustEl(container, '[data-testid="agent-drawer"]').hidden).toBe(
        false,
      );

      const modernPrompt = container.querySelector(
        '[data-testid="agent-strategy-prompt"]',
      );
      if (!(modernPrompt instanceof HTMLTextAreaElement)) {
        throw new Error("Expected modern strategy textarea");
      }
      expect(modernPrompt.value).toBe("Draft mid-swap prompt");
      expect(document.activeElement).toBe(modernPrompt);

      // Step tactical Agent Run to verify agentWaiting: true reaches audioSink during thinking
      let ts = 0;
      host.stepFrame(ts);
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
      expect(syncSpy.mock.calls.some(([, status]) => status.agentWaiting)).toBe(
        true,
      );

      await vi.waitFor(() => {
        expect(host.getAgentTelemetry().status).toBe("executing");
      });

      // Switch Mode -> Showcase while in Modern + Agent control, then Take Over Human
      host.setMode("showcase");
      expect(host.getMode()).toBe("showcase");
      expect(host.getState().levelId).toBe("showcase-01");
      expect(host.getControlMode()).toBe("agent");

      mustButton(container, '[data-testid="agent-takeover"]').click();
      expect(host.getControlMode()).toBe("human");
      expect(document.activeElement).not.toBe(modernPrompt);

      // Focus non-textarea button before Modern -> Retro swap so focus blurs cleanly for keyboard play
      const pauseBtn = mustButton(container, '[data-testid="btn-pause"]');
      pauseBtn.focus();
      await host.setRenderer("retro");
      expect(container.querySelector('[data-shell="retro"]')).not.toBeNull();
      expect(audioSink.getSettings().profile).toBe("retro");
      expect(document.activeElement).not.toBe(pauseBtn);
    } finally {
      container.remove();
    }
    host.dispose();

    // Tiered hit-stop verification inside GameHost:
    // 3+ multi-kill (1 push crushes 3 urchins) triggers 4 frozen display frames in Modern vs 2 in Retro,
    // and 0 under reducedMotion or 2x replay fast-forward!
    const multiKillLevel: ClassicLevelDefinition = {
      ...CLASSIC_01,
      id: "classic-01",
      name: "3x Multi-Kill Peak Hit-Stop",
      grid: arenaGrid(["", "", "", "", "", ".....Pc"]),
      enemies: [
        { archetype: "urchin", x: 9, y: 5 },
        { archetype: "urchin", x: 10, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
        { archetype: "urchin", x: 1, y: 1 },
      ],
      rulesOverrides: {
        readyTicks: 0,
        levelClearTicks: 0,
        urchinSpeed: 0.0001,
      },
    };

    const runPeakHitStopCheck = async (
      rendererKind: "retro" | "modern",
    ): Promise<number> => {
      const hsWin = createFakeWindowTarget();
      const hsRenderer = createFakeRenderer();
      const hsHost = createGameHost({
        container: document.createElement("div"),
        levels: [multiKillLevel],
        seed: 1,
        initialRenderer: rendererKind,
        audioSink: new NullAudioSink(),
        createRendererImpl: () => Promise.resolve(hsRenderer.renderer),
        requestFrame: () => 1,
        cancelFrame: vi.fn(),
        matchReducedMotion: () => false,
        windowTarget: hsWin.target,
      });
      await hsHost.start();

      let ts = 0;
      hsHost.stepFrame(ts);
      hsWin.emitKey("keydown", { code: "ArrowRight", repeat: false });
      hsWin.emitKey("keydown", { code: "Space", repeat: false });
      ts += FIXED_TICK_MS;
      hsHost.stepFrame(ts);
      hsWin.emitKey("keyup", { code: "Space" });
      hsWin.emitKey("keyup", { code: "ArrowRight" });

      let peakTick = -1;
      for (let i = 0; i < 40; i += 1) {
        ts += FIXED_TICK_MS;
        hsHost.stepFrame(ts);
        const lastFrame = hsRenderer.frames[hsRenderer.frames.length - 1];
        if (
          lastFrame?.events.some(
            (e) => e.type === "enemyCrushed" && e.comboCount >= 3,
          )
        ) {
          peakTick = hsHost.getState().tick;
          break;
        }
      }
      expect(peakTick).toBeGreaterThan(0);

      let frozenFrames = 0;
      for (let f = 0; f < 6; f += 1) {
        ts += FIXED_TICK_MS;
        hsHost.stepFrame(ts);
        if (hsHost.getState().tick === peakTick) {
          frozenFrames += 1;
        } else {
          break;
        }
      }
      hsHost.dispose();
      return frozenFrames;
    };

    expect(await runPeakHitStopCheck("modern")).toBe(4);
    expect(await runPeakHitStopCheck("retro")).toBe(2);
  });

  it("shows and sounds a callout in the same frame, once", async () => {
    const audioSink = new NullAudioSink();
    const syncSpy = vi.spyOn(audioSink, "sync");
    const fake = createFakeRenderer();
    const host = createGameHost({
      container: document.createElement("div"),
      renderer: fake.renderer,
      audioSink,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: null,
    });
    await host.start();
    // An Ink Squid gets caught by its own Ink Trap at Tick 459.
    const loaded = host.loadReplayJson(
      readFileSync(
        "test/fixtures/replays/06-classic-08-ink-squid-trap.replay.json",
        "utf8",
      ),
    );
    expect(loaded.ok).toBe(true);
    fake.frames.length = 0;
    syncSpy.mockClear();
    for (let i = 0; i < 560; i += 1) {
      host.stepFrame(i * FIXED_TICK_MS);
    }
    const shown = fake.frames.filter((frame) => frame.callouts?.length);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.callouts).toMatchObject([
      { kind: "friendly_fire", ownGoal: true },
    ]);
    const heard = syncSpy.mock.calls.filter(
      ([, status]) => status.callouts?.length,
    );
    expect(heard.map(([, status]) => status.callouts)).toEqual([
      shown[0]?.callouts,
    ]);
    host.dispose();
  });

  it("syncs audio once per frame even when Agent telemetry arrives between frames or mid-frame", async () => {
    const audioSink = new NullAudioSink();
    const syncSpy = vi.spyOn(audioSink, "sync");
    const container = document.createElement("div");
    const host = createGameHost({
      container,
      levels: [makeMicroCrushLevel()],
      renderer: createFakeRenderer().renderer,
      audioSink,
      agentTransport: new MockAgentTransport({
        responses: [
          {
            thought: "Hold",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
          {
            thought: "Hold",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
        ],
      }),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: null,
    });
    await host.start();
    host.startAgentRun();

    let ts = 0;
    host.stepFrame(ts);
    syncSpy.mockClear();
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);
    expect(host.getAgentTelemetry().status).toBe("thinking");
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(audioSink.getLastSync().context?.agentWaiting).toBe(true);

    await vi.waitFor(() => {
      expect(host.getAgentTelemetry().status).toBe("executing");
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Several substeps in one frame: the Plan runs out and the next request goes out mid-frame.
    ts += FIXED_TICK_MS * 3;
    host.stepFrame(ts);
    expect(host.getAgentTelemetry().status).toBe("thinking");
    expect(syncSpy).toHaveBeenCalledTimes(2);
    host.dispose();
  });

  it("switches to the freeze music for a Freeze but not for an ink-trapped Enemy", async () => {
    const startHost = async (
      overrides: Partial<Parameters<typeof createGameHost>[0]>,
    ) => {
      const audioSink = new NullAudioSink();
      const host = createGameHost({
        container: document.createElement("div"),
        renderer: createFakeRenderer().renderer,
        audioSink,
        requestFrame: () => 1,
        cancelFrame: vi.fn(),
        windowTarget: null,
        ...overrides,
      });
      await host.start();
      /** Play until the first Enemy is trapped and return what the AudioSink got in that frame. */
      const playToFirstTrap = (maxTick: number) => {
        for (let ts = 0; host.getState().tick < maxTick; ts += FIXED_TICK_MS) {
          host.stepFrame(ts);
          const { context, events } = audioSink.getLastSync();
          const trap = events.find((e) => e.type === "enemyTrapped");
          if (trap !== undefined) {
            return { source: trap.source, freezeActive: context?.freezeActive };
          }
          expect(context?.freezeActive).toBe(false);
        }
        throw new Error(`No Enemy trapped by tick ${String(maxTick)}`);
      };
      return { host, playToFirstTrap };
    };

    // Drifters spawn every Tick, only in Pip's cell; with this seed, the first one is a Freeze.
    const freeze = await startHost({
      seed: 77,
      levels: [
        {
          ...makeMicroCrushLevel(),
          grid: arenaGrid([], [wallRowWithGap(7).replace(".", "P")]),
          enemies: [{ archetype: "urchin", x: 1, y: 1 }],
          rulesOverrides: {
            readyTicks: 0,
            drifterSpawnTicks: 1,
            urchinSpeed: 0.0001,
          },
        },
      ],
    });
    expect(freeze.playToFirstTrap(30)).toEqual({
      source: "freeze",
      freezeActive: true,
    });
    freeze.host.dispose();

    const ink = await startHost({});
    const loaded = ink.host.loadReplayJson(
      readFileSync(
        resolve(
          "test/fixtures/replays/06-classic-08-ink-squid-trap.replay.json",
        ),
        "utf8",
      ),
    );
    if (!loaded.ok) {
      throw new Error(loaded.error);
    }
    ink.host.setReplaySpeed(4);
    expect(ink.playToFirstTrap(loaded.replay.totalTicks)).toEqual({
      source: "ink_trap",
      freezeActive: false,
    });
    ink.host.dispose();
  });

  it("gives the AudioSink the Run and each of its Sim Events once", async () => {
    const audioSink = new NullAudioSink();
    const syncSpy = vi.spyOn(audioSink, "sync");
    const host = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      renderer: createFakeRenderer().renderer,
      audioSink,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: null,
    });
    await host.start();
    const intents = [
      { move: "right" as const, push: true },
      ...Array.from({ length: 30 }, () => ({ move: null, push: false })),
    ];
    const { replay } = recordReplay([makeMicroCrushLevel()], {
      levelId: "classic-01",
      mode: "classic",
      seed: 1,
      intents,
    });
    const events: SimEvent[] = [];
    let state = createInitialRunState([makeMicroCrushLevel()], {
      mode: "classic",
      seed: 1,
    });
    for (const intent of intents) {
      const stepped = stepSimulation(state, intent);
      state = stepped.state;
      events.push(...stepped.events);
    }
    expect(host.loadReplayJson(serializeReplay(replay)).ok).toBe(true);
    syncSpy.mockClear();
    for (let i = 0; i < 60; i += 1) {
      host.stepFrame(i * FIXED_TICK_MS);
      expect(syncSpy.mock.lastCall?.[0]).toBe(host.getState());
    }
    expect(events.some((event) => event.type === "enemyCrushed")).toBe(true);
    expect(syncSpy.mock.calls.flatMap(([, , heard]) => heard)).toEqual(events);
    expect(syncSpy.mock.calls.some(([, { inShot }]) => inShot)).toBe(false);
    host.dispose();
  });

  it("keeps the strategy caret across a shell swap and a failed Modern mount", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const modernMount: { fail: boolean } = { fail: false };
    const host = createGameHost({
      container,
      levels: [makeMicroCrushLevel()],
      audioSink: new NullAudioSink(),
      agentTransport: new MockAgentTransport({ responses: [] }),
      createRendererImpl: (kind) => {
        const { renderer } = createFakeRenderer();
        return Promise.resolve(
          kind === "modern" && modernMount.fail
            ? { ...renderer, mount: () => Promise.reject(new Error("no GPU")) }
            : renderer,
        );
      },
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: null,
    });
    const prompt = (): HTMLTextAreaElement => {
      const el = container.querySelector(
        '[data-testid="agent-strategy-prompt"]',
      );
      if (!(el instanceof HTMLTextAreaElement)) {
        throw new Error("Expected strategy textarea");
      }
      return el;
    };
    const caret = () => {
      const el = prompt();
      return [el.selectionStart, el.selectionEnd, el.selectionDirection];
    };

    try {
      await host.start();
      mustButton(container, '[data-testid="btn-agent"]').click();
      prompt().focus();
      prompt().value = "Push the gold bubble first";
      prompt().setSelectionRange(5, 13, "backward");

      await host.setRenderer("modern");
      expect(container.querySelector('[data-shell="modern"]')).not.toBeNull();
      expect(document.activeElement).toBe(prompt());
      expect(caret()).toEqual([5, 13, "backward"]);

      await host.setRenderer("retro");
      modernMount.fail = true;
      await host.setRenderer("modern");
      expect(host.getRendererKind()).toBe("retro");
      expect(container.querySelector('[data-shell="retro"]')).not.toBeNull();
      expect(mustEl(container, '[data-testid="agent-drawer"]').hidden).toBe(
        false,
      );
      expect(prompt().value).toBe("Push the gold bubble first");
      expect(document.activeElement).toBe(prompt());
      expect(caret()).toEqual([5, 13, "backward"]);
    } finally {
      host.dispose();
      container.remove();
    }
  });

  it("keeps an active Replay running and verified across a shell swap", async () => {
    const container = document.createElement("div");
    const host = createGameHost({
      container,
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.resolve(createFakeRenderer().renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: null,
    });
    await host.start();
    const loaded = host.loadReplayJson(
      readFileSync(
        resolve(
          "test/fixtures/replays/03-classic-09-dynamite-cascade.replay.json",
        ),
        "utf8",
      ),
    );
    if (!loaded.ok) {
      throw new Error(loaded.error);
    }
    host.setReplaySpeed(4);
    const { totalTicks } = loaded.replay;
    let ts = 0;
    const playTo = (tick: number): void => {
      while (host.getState().tick < tick) {
        host.stepFrame(ts);
        ts += FIXED_TICK_MS;
      }
    };

    playTo(Math.floor(totalTicks / 2));
    const tickAtSwap = host.getState().tick;
    await host.setRenderer("modern");
    expect(container.querySelector('[data-shell="modern"]')).not.toBeNull();
    expect(host.isReplayActive()).toBe(true);
    expect(host.getReplaySpeed()).toBe(4);
    expect(host.getState().tick).toBe(tickAtSwap);
    const status = () =>
      mustEl(container, '[data-testid="replay-status"]').textContent;
    expect(status()).toBe(
      `Replay ${String(tickAtSwap)}/${String(totalTicks)} · 4×`,
    );

    playTo(totalTicks);
    expect(status()).toContain("Replay done");
    host.dispose();
  });

  it("stands still while the menu is open, and goes on when it closes", async () => {
    const container = document.createElement("div");
    const fakeWin = createFakeWindowTarget();
    const host = createGameHost({
      container,
      levels: [makeMicroCrushLevel()],
      createRendererImpl: () => Promise.resolve(createFakeRenderer().renderer),
      audioSink: new NullAudioSink(),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });
    await host.start();
    const press = (id: string): void => {
      mustButton(container, `[data-testid="${id}"]`).click();
    };
    const state = (): readonly [boolean, boolean] => [
      !mustEl(container, '[data-testid="game-menu"]').hidden,
      host.isPaused(),
    ];

    press("btn-menu");
    expect(state()).toEqual([true, true]);
    press("btn-menu");
    expect(state()).toEqual([false, false]);
    fakeWin.emitKey("keydown", { code: "Escape" });
    expect(state()).toEqual([true, true]);
    press("btn-resume");
    expect(state()).toEqual([false, false]);

    // P resumes too, and takes the menu away.
    press("btn-menu");
    fakeWin.emitKey("keydown", { code: "KeyP" });
    expect(state()).toEqual([false, false]);

    // A drawer replaces the menu, and the Run goes on waiting.
    press("btn-menu");
    press("btn-settings");
    expect(state()).toEqual([false, true]);
    press("btn-pause");
    expect(state()).toEqual([false, false]);

    // The Level Board opens over the menu. Restarting closes everything.
    press("btn-menu");
    press("btn-levels");
    expect(state()).toEqual([true, true]);
    press("btn-restart");
    expect(state()).toEqual([false, false]);
    expect(host.getState().tick).toBe(0);

    // A new look leaves the menu open, at the row that brought it.
    document.body.append(container);
    press("btn-menu");
    mustButton(container, '[data-testid="setting-renderer"]').focus();
    await host.setRenderer("modern");
    expect(container.querySelector('[data-shell="modern"]')).not.toBeNull();
    expect(state()).toEqual([true, true]);
    expect(document.activeElement).toBe(
      container.querySelector('[data-testid="setting-renderer"]'),
    );
    press("btn-resume");
    container.remove();

    // On the title screen the menu has no Run to stop.
    host.showTitleScreen();
    fakeWin.emitKey("keydown", { code: "Escape" });
    expect(state()).toEqual([true, false]);
    fakeWin.emitKey("keydown", { code: "Escape" });
    expect(state()).toEqual([false, false]);
    host.dispose();
  });

  it("keeps movement keys held across a pause, and drops a push tapped or released during it", async () => {
    const fakeWin = createFakeWindowTarget();
    const keyboard = new KeyboardController();
    const host = createGameHost({
      container: document.createElement("div"),
      levels: [makeMicroCrushLevel()],
      renderer: createFakeRenderer().renderer,
      audioSink: new NullAudioSink(),
      inputController: keyboard,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });
    await host.start();
    const poll = () => keyboard.pollIntent(host.getState(), 0);
    const tapPause = (): void => {
      fakeWin.emitKey("keydown", { code: "KeyP" });
      fakeWin.emitKey("keyup", { code: "KeyP" });
    };

    fakeWin.emitKey("keydown", { code: "ArrowLeft" });
    tapPause();
    expect(host.isPaused()).toBe(true);
    fakeWin.emitKey("keydown", { code: "Space" });
    fakeWin.emitKey("keyup", { code: "Space" });
    tapPause();
    expect(host.isPaused()).toBe(false);
    expect(poll()).toEqual({
      kind: "intent",
      intent: { move: "left", push: false },
    });

    // Releasing the key while paused must not leave it stuck.
    tapPause();
    fakeWin.emitKey("keyup", { code: "ArrowLeft" });
    tapPause();
    expect(poll()).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    host.dispose();
  });

  it("keeps the Modern reef alive behind the Title Screen, but not the Retro Arena", async () => {
    const container = document.createElement("div");
    const fake = createFakeRenderer();
    const host = createGameHost({
      container,
      initialScreen: "title",
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.resolve(fake.renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: createFakeWindowTarget().target,
    });
    await host.start();
    const openingFrames = (): number =>
      fake.frames.filter((frame) => frame.openingShot === true).length;

    host.stepFrame(0);
    host.stepFrame(20);
    expect(openingFrames()).toBe(0);

    // The very first Modern frame is already the opening shot.
    await host.setRenderer("modern");
    expect(fake.frames.at(-1)?.openingShot).toBe(true);
    host.stepFrame(40);
    host.stepFrame(60);
    expect(openingFrames()).toBe(3);
    expect(host.getState().tick).toBe(0);
    expect(
      container.querySelector('[data-testid="title-btn-classic"] svg'),
    ).not.toBeNull();

    mustButton(container, '[data-testid="title-btn-classic"]').click();
    host.stepFrame(80);
    host.stepFrame(100);
    expect(openingFrames()).toBe(3);
    host.dispose();
  });

  describe("shot of the Level", () => {
    const LEVELS: readonly ClassicLevelDefinition[] = [
      {
        ...makeMicroCrushLevel(),
        enemies: [{ archetype: "urchin", x: 10, y: 5 }],
        rulesOverrides: {
          readyTicks: 0,
          levelClearTicks: 50,
          urchinSpeed: 0.0001,
        },
      },
      { ...makeMicroCrushLevel(), id: "classic-02" },
    ];

    async function setUp(
      renderer: "retro" | "modern" = "modern",
      levels = LEVELS,
      storage: StorageLike | null = null,
      now = (): number => new Date(2026, 11, 23, 12).getTime(),
    ) {
      const container = document.createElement("div");
      const fake = createFakeRenderer();
      const fakeWin = createFakeWindowTarget();
      const audioSync = vi.spyOn(NullAudioSink.prototype, "sync");
      const host = createGameHost({
        container,
        levels,
        seed: 1,
        audioSink: new NullAudioSink(),
        storage,
        now,
        agentTransport: new MockAgentTransport({
          responses: [
            {
              thought: "Push",
              actions: [{ action: "push", dir: "right", amount: 1 }],
            },
          ],
        }),
        createRendererImpl: () => Promise.resolve(fake.renderer),
        requestFrame: () => 1,
        cancelFrame: vi.fn(),
        matchReducedMotion: () => false,
        windowTarget: fakeWin.target,
      });
      await host.start();
      await host.setRenderer(renderer);
      let ts = 1000;
      const step = (frames = 1): void => {
        for (let i = 0; i < frames; i += 1) {
          host.stepFrame(ts);
          ts += FIXED_TICK_MS;
        }
      };
      const inShot = (): boolean =>
        fake.frames.at(-1)?.actionShot !== undefined;
      const bars = (): boolean =>
        container.querySelector<HTMLElement>('[data-testid="modern-shot"]')
          ?.hidden === false;
      const push = (): void => {
        step();
        fakeWin.emitKey("keydown", { code: "ArrowRight" });
        fakeWin.emitKey("keydown", { code: "Space" });
        step();
        fakeWin.emitKey("keyup", { code: "Space" });
        fakeWin.emitKey("keyup", { code: "ArrowRight" });
      };
      /** Clear the first Level and stop at the first picture of its shot. */
      const playToShot = (): void => {
        push();
        for (let i = 0; i < 200 && !inShot(); i += 1) {
          step();
        }
        expect(inShot()).toBe(true);
      };
      return {
        host,
        container,
        fake,
        fakeWin,
        audioSync,
        step,
        inShot,
        bars,
        push,
        playToShot,
      };
    }

    it("awards Medals to the player, but none in a Replay", async () => {
      const setItem = vi.fn<StorageLike["setItem"]>();
      const awarded = (): unknown[] =>
        setItem.mock.calls
          .filter(([key]) => key === MEDALS_STORAGE_KEY)
          .map(([, value]) => JSON.parse(value) as unknown);
      const medal = (container: HTMLElement, kind: string): string =>
        mustEl(container, `[data-testid="medal-${kind}"]`).className;

      const t = await setUp("retro", LEVELS, { getItem: () => null, setItem });
      const row = mustEl(t.container, '[data-testid="banner-medals"]');
      t.host.loadReplayJson(serializeReplay(recording));
      t.step(100);
      expect(t.host.getState().levelIndex).toBe(1);
      expect(awarded()).toEqual([]);
      expect(row.hidden).toBe(true);

      t.host.restartRun(1);
      t.push();
      for (let i = 0; i < 60; i += 1) {
        t.step();
        if (t.host.getState().phase === "level_clear") {
          break;
        }
      }
      expect(awarded()).toEqual([{ "classic-01": ["swift", "safe"] }]);
      expect(row.hidden).toBe(false);
      expect(medal(t.container, "swift")).toBe("medal medal--new");
      expect(medal(t.container, "double")).toBe("medal medal--missing");
      expect(row.textContent).toContain("NO LIFE LOST (new)");
      t.host.dispose();
    });

    it("lets the best Run swim along, unless it is switched off", async () => {
      const store = new Map<string, string>();
      const t = await setUp("retro", LEVELS, {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => {
          store.set(key, value);
        },
      });
      const subtitle = (): string =>
        mustEl(t.container, ".banner-subtitle").textContent;
      const clear = (): void => {
        t.push();
        for (
          let i = 0;
          i < 100 && t.host.getState().phase !== "level_clear";
          i += 1
        ) {
          t.step();
        }
      };
      const ghosts = (): number =>
        t.fake.frames.filter((frame) => frame.ghost !== undefined).length;
      clear();
      expect(ghosts()).toBe(0);
      expect(subtitle()).toMatch(/^SCORE [\d,]+ · \d+\.\d S$/);

      // Pip swims away from the ghost this time.
      t.host.restartRun(1);
      const away = (): void => {
        t.fakeWin.emitKey("keydown", { code: "ArrowUp" });
        t.step(30);
        t.fakeWin.emitKey("keyup", { code: "ArrowUp" });
      };
      away();
      expect(ghosts()).toBeGreaterThan(5);

      const choice = mustSelect(t.container, '[data-testid="setting-ghost"]');
      const show = (shown: boolean): void => {
        choice.value = shown ? "best" : "off";
        choice.dispatchEvent(new Event("change"));
      };
      const ghostShown = (): boolean =>
        t.fake.frames.at(-1)?.ghost !== undefined;
      // The picture follows at once, also while paused.
      t.host.togglePause();
      expect(ghostShown()).toBe(true);
      show(false);
      expect(ghostShown()).toBe(false);
      show(true);
      expect(ghostShown()).toBe(true);
      t.host.togglePause();
      show(false);
      const before = ghosts();
      t.host.restartRun(1);
      away();
      expect(ghosts()).toBe(before);
      t.host.dispose();
    });

    it("starts a Run at any Level that the player has reached", async () => {
      const store = new Map<string, string>();
      const t = await setUp("retro", LEVELS, {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => {
          store.set(key, value);
        },
      });
      const board = (): HTMLElement =>
        mustEl(t.container, '[data-testid="level-board"]');
      const tile = (n: number): HTMLButtonElement =>
        mustButton(
          t.container,
          `[data-testid="level-tile-classic-${String(n)}"]`,
        );
      const openBoard = (): void => {
        t.host.togglePause();
        mustButton(t.container, '[data-testid="banner-levels"]').click();
      };

      // A Replay gets to the second Level, but the player did not.
      t.host.loadReplayJson(serializeReplay(recording));
      t.step(100);
      expect(t.host.getState().levelIndex).toBe(1);
      openBoard();
      expect(board().hidden).toBe(false);
      expect(tile(1).disabled).toBe(false);
      expect(tile(2).disabled).toBe(true);
      tile(1).click();
      expect(board().hidden).toBe(true);
      expect(t.host.getState().levelIndex).toBe(0);

      t.push();
      for (let i = 0; i < 300 && t.host.getState().levelIndex === 0; i += 1) {
        t.step();
      }
      t.step(2);
      openBoard();
      expect(tile(2).disabled).toBe(false);
      expect(tile(2).className).toContain("level-tile--current");
      expect(tile(1).textContent).toMatch(/\d+\.\d S/);
      expect(tile(1).querySelectorAll(".medal--won")).toHaveLength(2);

      // The board has the keyboard to itself: P does not resume the Run.
      const { tick } = t.host.getState();
      t.fakeWin.emitKey("keydown", { code: "KeyP" });
      t.step(3);
      expect(t.host.getState().tick).toBe(tick);
      t.fakeWin.emitKey("keydown", { code: "Escape" });
      expect(board().hidden).toBe(true);

      // Going on from the toolbar closes it, so the Run never goes on behind it.
      mustButton(t.container, '[data-testid="banner-levels"]').click();
      mustButton(t.container, '[data-testid="btn-pause"]').click();
      expect(board().hidden).toBe(true);
      t.step(3);
      expect(t.host.getState().tick).toBeGreaterThan(tick);
      t.host.togglePause();

      // An Agent does not start behind it either.
      mustButton(t.container, '[data-testid="banner-levels"]').click();
      mustButton(t.container, '[data-testid="agent-start"]').click();
      expect(board().hidden).toBe(true);
      expect(t.host.getControlMode()).toBe("agent");
      t.step(2);
      openBoard();
      // The player picks a Level to play it, so the Agent lets go.
      tile(1).click();
      expect(t.host.getControlMode()).toBe("human");
      t.host.togglePause();

      // It stays open when the renderer is switched.
      mustButton(t.container, '[data-testid="banner-levels"]').click();
      document.body.append(t.container);
      await t.host.setRenderer("modern");
      expect(board().hidden).toBe(false);
      expect(board().contains(document.activeElement)).toBe(true);
      tile(2).click();
      expect(t.host.getState()).toMatchObject({ levelIndex: 1, tick: 0 });
      t.step(5);
      const exported = t.host.exportReplay();
      expect(exported.replay.levelId).toBe(LEVELS[1]?.id);

      // A new Run starts at the same Level, also after a Replay, another mode at its first.
      t.host.loadReplayJson(serializeReplay(recording));
      t.host.stopReplay();
      expect(t.host.getState().levelIndex).toBe(1);
      t.host.restartRun(1);
      expect(t.host.getState().levelIndex).toBe(1);
      t.host.setMode("classic");
      expect(t.host.getState().levelIndex).toBe(0);
      t.container.remove();
      t.host.dispose();
    });

    it("races the Agent's best Run, and says who was faster", async () => {
      const store = new Map<string, string>();
      const t = await setUp("retro", LEVELS, {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => {
          store.set(key, value);
        },
      });
      const subtitle = (): string =>
        mustEl(t.container, ".banner-subtitle").textContent;
      const ghost = () => t.fake.frames.at(-1)?.ghost;
      const choose = (value: string): void => {
        const choice = mustSelect(t.container, '[data-testid="setting-ghost"]');
        choice.value = value;
        choice.dispatchEvent(new Event("change"));
      };
      const untilClear = async (): Promise<void> => {
        for (
          let i = 0;
          i < 200 && t.host.getState().phase !== "level_clear";
          i += 1
        ) {
          t.step();
          await Promise.resolve();
        }
        expect(t.host.getState().phase).toBe("level_clear");
      };
      const away = (): void => {
        t.fakeWin.emitKey("keydown", { code: "ArrowUp" });
        t.step(30);
        t.fakeWin.emitKey("keyup", { code: "ArrowUp" });
      };

      mustButton(t.container, '[data-testid="agent-start"]').click();
      await untilClear();
      expect(store.has("tide_poppers_agent_ghosts_v1")).toBe(true);
      expect(store.has("tide_poppers_ghosts_v1")).toBe(false);
      // The Agent races nobody, and its banner compares nothing.
      expect(t.fake.frames.some((frame) => frame.ghost !== undefined)).toBe(
        false,
      );
      expect(subtitle()).toMatch(/^SCORE [\d,]+$/);

      // Without a best Run of their own the player meets the Agent's.
      mustButton(t.container, '[data-testid="agent-takeover"]').click();
      t.host.restartRun(1);
      away();
      expect(ghost()?.byAgent).toBe(true);
      t.host.restartRun(1);
      t.step(90);
      t.push();
      await untilClear();
      t.step();
      const secondsIn = (key: string): string => {
        const { levels } = JSON.parse(store.get(key) ?? "") as {
          levels: Record<string, { ticks: number }>;
        };
        return ((Object.values(levels)[0]?.ticks ?? 0) / 60).toFixed(1);
      };
      const agentTime = secondsIn("tide_poppers_agent_ghosts_v1");
      const ownTime = secondsIn("tide_poppers_ghosts_v1");
      expect(Number(ownTime)).toBeGreaterThan(Number(agentTime) + 0.5);
      expect(subtitle()).toMatch(
        new RegExp(`· ${ownTime} S · AGENT ${agentTime} S$`),
      );

      t.host.restartRun(1);
      away();
      expect(ghost()?.byAgent).toBe(false);
      choose("agent");
      t.step();
      expect(ghost()?.byAgent).toBe(true);
      choose("off");
      t.step();
      expect(ghost()).toBeUndefined();
      t.host.dispose();
    });

    it("plays Trick Shots until they are solved", async () => {
      const store = new Map<string, string>();
      const t = await setUp("retro", LEVELS, {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => {
          store.set(key, value);
        },
      });
      const hold = (code: string, ticks: number): void => {
        t.fakeWin.emitKey("keydown", { code });
        t.step(ticks);
        t.fakeWin.emitKey("keyup", { code });
      };
      const swim = (dir: CardinalDir, ticks: number): void => {
        hold(`Arrow${dir.charAt(0).toUpperCase()}${dir.slice(1)}`, ticks);
      };
      const stepUntil = (isDone: () => boolean): void => {
        for (let i = 0; i < 200 && !isDone(); i += 1) {
          t.step();
        }
        expect(isDone()).toBe(true);
      };
      const shoot = ([x, y, dir]: Shot): void => {
        stepUntil(() => t.host.getState().phase === "playing");
        for (const move of pathTo(t.host.getState(), [x, y, dir]) ?? []) {
          swim(move, 12);
        }
        swim(dir, 2);
        hold("Space", 2);
      };
      const pushes = (): string | null =>
        mustEl(t.container, '[data-testid="hud-pushes"]').getAttribute(
          "aria-label",
        );
      const banner = (): string =>
        mustEl(t.container, ".banner-title").textContent;
      mustButton(t.container, '[data-testid="trick-tile-1"]').click();
      const first = t.host.getState();
      expect(first).toMatchObject({ levelId: "trick-01", tick: 0 });
      expect(banner()).toBe("TRICK SHOT 1 · ALL IN A ROW");
      expect(pushes()).toBe("1 of 1 pushes left");

      // A miss: it starts again by itself.
      shoot([9, 8, "right"]);
      expect(pushes()).toBe("0 of 1 pushes left");
      stepUntil(() => banner() === "OUT OF PUSHES!");
      t.step(70);
      expect(t.host.getState()).toMatchObject({
        levelId: "trick-01",
        phase: "ready",
      });

      // R and New Run start it again too.
      for (const again of [
        () => {
          t.fakeWin.emitKey("keydown", { code: "KeyR" });
        },
        () => {
          mustButton(t.container, '[data-testid="btn-restart"]').click();
        },
      ]) {
        t.step(5);
        again();
        expect(t.host.getState()).toEqual(first);
      }

      shoot([3, 4, "right"]);
      stepUntil(() => banner() === "WHAT A SHOT!");
      expect(
        JSON.parse(store.get("tide_poppers_trick_shots_v1") ?? ""),
      ).toEqual(["trick-01"]);
      const recording = t.host.exportReplay().json;
      stepUntil(() => t.host.getState().levelId === "trick-02");
      // Now this is where a new try starts.
      t.fakeWin.emitKey("keydown", { code: "KeyR" });
      expect(t.host.getState()).toMatchObject({ levelId: "trick-02", tick: 0 });
      // Trick Shots leave no other traces.
      expect([...store.keys()]).toEqual(["tide_poppers_trick_shots_v1"]);

      expect(t.host.loadReplayJson(recording).ok).toBe(true);
      expect(t.host.getState().levelId).toBe("trick-01");
      t.host.stopReplay();
      expect(t.host.getState().levelId).toBe("trick-01");

      // The Level Board opens any of them.
      mustButton(t.container, '[data-testid="trick-tile-10"]').click();
      expect(t.host.getState().levelId).toBe("trick-10");
      t.host.setMode("classic");
      expect(t.host.getState().levelId).toBe(LEVELS[0]?.id);
      expect(mustEl(t.container, '[data-testid="hud-pushes"]').hidden).toBe(
        true,
      );
      t.host.dispose();
    });

    it("gives a fresh Trick Shot to whoever takes over from the Agent", async () => {
      const t = await setUp("retro");
      mustButton(t.container, '[data-testid="trick-tile-3"]').click();
      const fresh = t.host.getState();
      const pushes = mustEl(t.container, '[data-testid="hud-pushes"]');
      mustButton(t.container, '[data-testid="agent-start"]').click();
      for (let i = 0; i < 200; i += 1) {
        t.step();
        await Promise.resolve();
      }
      expect(t.host.getState().tick).toBeGreaterThan(0);
      expect(t.host.getState().levelId).toBe("trick-03");
      expect(pushes.hidden).toBe(true);
      mustButton(t.container, '[data-testid="agent-takeover"]').click();
      expect(t.host.getControlMode()).toBe("human");
      expect(t.host.getState()).toEqual(fresh);
      expect(pushes.getAttribute("aria-label")).toBe("2 of 2 pushes left");
      t.host.dispose();
    });

    it("goes on with the first unsolved Trick Shot after the last one", async () => {
      const player = new TrickPlayer(new TrickShots(null), 9);
      for (const shot of SOLUTIONS[9] ?? []) {
        player.shoot(shot);
      }
      player.popTrapped();
      expect(player.state.phase).toBe("level_clear");

      const t = await setUp("retro", LEVELS, {
        getItem: (key) =>
          key === "tide_poppers_trick_shots_v1" ? '["trick-01"]' : null,
        setItem: () => undefined,
      });
      mustButton(t.container, '[data-testid="trick-tile-10"]').click();
      let held: string | null = null;
      for (const { move, push } of player.intents) {
        const code =
          move === null
            ? null
            : `Arrow${move.charAt(0).toUpperCase()}${move.slice(1)}`;
        if (held !== null && held !== code) {
          t.fakeWin.emitKey("keyup", { code: held });
        }
        if (code !== null && held !== code) {
          t.fakeWin.emitKey("keydown", { code });
        }
        held = code;
        t.fakeWin.emitKey(push ? "keydown" : "keyup", { code: "Space" });
        // A hit-stop holds the simulation for some Frames.
        const { tick } = t.host.getState();
        for (let i = 0; i < 30 && t.host.getState().tick === tick; i += 1) {
          t.step();
        }
      }
      expect(t.host.getState().phase).toBe("level_clear");
      t.step(130);
      expect(mustEl(t.container, ".banner-title").textContent).toBe(
        "LAST TRICK SHOT DONE!",
      );
      mustButton(t.container, '[data-testid="banner-action"]').click();
      expect(t.host.getState()).toMatchObject({ levelId: "trick-02", tick: 0 });
      t.host.dispose();
    });

    it("plays the reef of the day, the same one each time", async () => {
      const store = new Map<string, string>();
      let day = 23;
      const t = await setUp(
        "retro",
        LEVELS,
        {
          getItem: (key) => store.get(key) ?? null,
          setItem: (key, value) => {
            store.set(key, value);
          },
        },
        () => new Date(2026, 11, day, 12).getTime(),
      );
      const press = (id: string): void => {
        mustButton(t.container, `[data-testid="${id}"]`).click();
      };
      const banner = (): string =>
        mustEl(t.container, ".banner-subtitle").textContent;
      /** Nobody moves Pip, until the last life is lost. */
      const lose = (): void => {
        for (
          let i = 0;
          i < 40_000 && t.host.getState().phase !== "game_over";
          i += 1
        ) {
          t.step();
        }
        t.step();
        expect(t.host.getState().phase).toBe("game_over");
      };
      const note = (): string =>
        mustEl(t.container, '[data-testid="title-btn-daily"] .title-menu-note')
          .textContent;

      t.host.showTitleScreen();
      expect(note()).toBe("NEW!");
      press("title-btn-daily");
      const first = t.host.getState();
      expect(first).toMatchObject({
        levelId: "daily-2026-12-23-1",
        mode: "classic",
        tick: 0,
      });
      expect(first.levels).toHaveLength(3);
      expect(mustEl(t.container, '[data-testid="hud-act"]').textContent).toBe(
        "DAILY REEF",
      );
      t.host.restartRun();
      expect(t.host.getState()).toEqual(first);

      lose();
      const exported = t.host.exportReplay();
      expect(
        JSON.parse(store.get("tide_poppers_daily_v1") ?? ""),
      ).toMatchObject({ date: "2026-12-23", clearedOn: null, streak: 0 });
      expect(store.has("tide_poppers_levels_v1")).toBe(false);
      expect(banner()).toMatch(/^SCORE [\d,]+$/);
      press("banner-action");
      lose();
      expect(banner()).toContain("TODAY'S BEST");

      // The board leads there too, and a new day brings a new reef.
      t.host.showTitleScreen();
      expect(note()).toMatch(/^★ [\d,]+$/);
      day = 24;
      t.step();
      expect(note()).toBe("NEW!");
      press("title-btn-daily");
      lose();
      press("banner-levels");
      press("level-board-daily");
      expect(t.host.getState().levelId).toBe("daily-2026-12-24-1");

      // A Replay of an older reef still plays, but does not count.
      const saved = store.get("tide_poppers_daily_v1");
      t.host.setMode("classic");
      expect(t.host.getState().levelId).toBe("classic-01");
      expect(t.host.loadReplayJson(exported.json).ok).toBe(true);
      expect(t.host.getState().levelId).toBe("daily-2026-12-23-1");
      day = 23;
      store.delete("tide_poppers_daily_v1");
      lose();
      expect(store.has("tide_poppers_daily_v1")).toBe(false);
      expect(saved).toContain("2026-12-24");
      t.host.dispose();
    });

    it("opens no Level that an Agent had a hand in reaching", async () => {
      const setItem = vi.fn<StorageLike["setItem"]>();
      const t = await setUp("retro", LEVELS, { getItem: () => null, setItem });
      const written = (): string[] =>
        setItem.mock.calls
          .filter(([key]) => key === "tide_poppers_levels_v1")
          .map(([, value]) => value);
      mustButton(t.container, '[data-testid="agent-start"]').click();
      t.step(2);
      await vi.waitFor(() => {
        expect(t.host.getAgentTelemetry().status).toBe("executing");
      });
      t.step(3);
      expect(t.host.getState().tick).toBeGreaterThan(0);
      mustButton(t.container, '[data-testid="agent-takeover"]').click();
      expect(t.host.getControlMode()).toBe("human");
      t.step(5);
      expect(written()).toEqual([]);
      t.host.restartRun(1);
      t.step(2);
      expect(written()).toEqual(['["classic-01"]']);
      t.host.dispose();
    });

    /** The same Run as `push`, long enough to reach the second Level. */
    const recording = recordReplay(LEVELS, {
      levelId: "classic-01",
      mode: "classic",
      seed: 1,
      intents: [
        { move: "right" as const, push: true },
        ...Array.from({ length: 150 }, () => ({ move: null, push: false })),
      ],
    }).replay;

    it("shows the best hit again while the Run waits, then goes on to the next Level", async () => {
      const t = await setUp();
      t.playToShot();
      expect(t.bars()).toBe(true);
      const waiting = t.host.getState();
      expect(waiting.phase).toBe("level_clear");

      t.audioSync.mockClear();
      const first = t.fake.frames.length;
      let frames = 0;
      while (t.inShot() && frames < 400) {
        t.step();
        frames += 1;
      }
      expect(frames / 60).toBeGreaterThan(2);
      expect(frames / 60).toBeLessThan(4);
      const shown = t.fake.frames
        .slice(first)
        .filter((frame) => frame.actionShot !== undefined)
        .flatMap((frame) => frame.events);
      expect(shown.some((event) => event.type === "enemyCrushed")).toBe(true);
      // The hit sounds again, the jingle does not.
      const heard = t.audioSync.mock.calls.flatMap(([, , events]) => events);
      expect(heard.some((event) => event.type === "enemyCrushed")).toBe(true);
      expect(heard.some((event) => event.type === "levelCleared")).toBe(false);
      // The AudioSink can tell them from new ones. The Run waits, and only the ear moves.
      const pictures = t.fake.frames
        .slice(first)
        .filter((frame) => frame.actionShot !== undefined);
      const syncs = t.audioSync.mock.calls.filter(([, { inShot }]) => inShot);
      expect(syncs).toHaveLength(pictures.length);
      expect(syncs.every(([state]) => state === waiting)).toBe(true);
      expect(syncs.map(([, { listener }]) => listener)).toMatchObject(
        pictures.map(({ currState: { arena } }) => ({
          x: arena.pip.x,
          y: arena.pip.y,
          cameraYawRad: 0,
        })),
      );

      expect(t.bars()).toBe(false);
      expect(t.host.getState().score).toBeGreaterThanOrEqual(waiting.score);
      t.step(3);
      expect(t.host.getState().levelId).toBe("classic-02");
      t.host.dispose();
    });

    it("stops at once on a key or the button, and holds while paused", async () => {
      for (const skip of ["Space", "Enter", "Escape", "button"]) {
        const t = await setUp();
        t.playToShot();
        const { tick } = t.host.getState();

        t.fakeWin.emitKey("keydown", { code: "KeyP" });
        expect(t.host.isPaused()).toBe(true);
        // The HUD is back, so there is a Resume button to be seen.
        const shell = mustEl(t.container, '[data-shell="modern"]');
        expect(shell.className).not.toContain("modern-shell--shot");
        const progress = t.fake.frames.at(-1)?.actionShot?.progress;
        t.step(30);
        t.fakeWin.emitKey("keydown", { code: "KeyP" });
        t.step();
        expect(shell.className).toContain("modern-shell--shot");
        // Space belongs to a focused button.
        t.fakeWin.emitKey("keydown", {
          code: "Space",
          target: { tagName: "BUTTON" },
        });
        expect(t.bars()).toBe(true);
        const later = t.fake.frames.at(-1)?.actionShot?.progress ?? 1;
        expect(later - (progress ?? 0)).toBeLessThan(0.03);

        if (skip === "button") {
          mustButton(t.container, '[data-testid="btn-skip-shot"]').click();
        } else {
          t.fakeWin.emitKey("keydown", { code: skip });
        }
        expect(t.bars()).toBe(false);
        expect(t.host.isPaused()).toBe(false);
        expect(t.host.getState().tick).toBe(tick);
        t.step(4);
        expect(t.inShot()).toBe(false);
        expect(t.host.getState().levelId).toBe("classic-02");
        t.host.dispose();
      }
    });

    it("tells the renderer when the next Level comes, but never before a shot", async () => {
      const t = await setUp();
      const cue = (): number | undefined =>
        t.fake.frames.at(-1)?.nextLevelInSec;
      t.push();
      for (let i = 0; i < 200 && !t.inShot(); i += 1) {
        // The picture before the shot may already count the shot's own time.
        expect(cue() ?? Infinity).toBeGreaterThan(1);
        t.step();
      }
      // The shot counts down to its own end.
      let last = Infinity;
      while (t.inShot()) {
        expect(cue()).toBeLessThanOrEqual(last);
        last = cue() ?? NaN;
        t.step();
      }
      expect(last).toBeLessThan(0.1);
      // Then only the last Tick of the Level is left.
      while (t.host.getState().levelId === "classic-01") {
        expect(cue()).toBeLessThan(0.05);
        t.step();
      }
      expect(cue()).toBeUndefined();
      t.host.dispose();
    });

    it("keeps the dive in a paused picture when it is drawn anew", async () => {
      // Nothing was hit, so no shot comes before the dive.
      const [first, second] = LEVELS;
      if (first === undefined || second === undefined) {
        throw new Error("Expected two Levels");
      }
      const t = await setUp("modern", [{ ...first, enemies: [] }, second]);
      const cue = (): number =>
        t.fake.frames.at(-1)?.nextLevelInSec ?? Infinity;
      /** How far up the wall of bubbles is in the last picture. */
      const wallTop = (): number | undefined => {
        const frame = t.fake.frames.at(-1);
        return frame && advanceDive(NO_DIVE, frame, 0, false).curtain?.top;
      };
      for (let i = 0; i < 100 && cue() > DIVE_CLOSE_SEC / 2; i += 1) {
        t.step();
      }
      const top = wallTop();
      expect(top).toBeGreaterThan(0.2);
      t.host.togglePause();

      const choice = mustSelect(t.container, '[data-testid="setting-ghost"]');
      const pictures = t.fake.frames.length;
      choice.value = "off";
      choice.dispatchEvent(new Event("change"));
      expect(t.fake.frames.length).toBe(pictures + 1);
      expect(wallTop()).toBeCloseTo(top ?? NaN);

      await t.host.setRenderer("retro");
      await t.host.setRenderer("modern");
      expect(t.fake.frames.length).toBe(pictures + 3);
      expect(wallTop()).toBeCloseTo(top ?? NaN);

      // It goes on from there.
      t.host.togglePause();
      t.step();
      expect(wallTop()).toBeCloseTo(top ?? NaN);
      t.step();
      expect(wallTop()).toBeGreaterThan(top ?? NaN);
      t.host.dispose();
    });

    it("tells the sound about the dive, also when the shot is skipped", async () => {
      for (const skip of ["never", "early", "during the dive"] as const) {
        const t = await setUp();
        const dives = (): number[] =>
          t.audioSync.mock.calls.flatMap(([, { diveInSec }]) =>
            diveInSec === undefined ? [] : [diveInSec],
          );
        t.audioSync.mockClear();
        t.playToShot();
        t.step(5);
        expect(dives()).toEqual([]);
        while (skip === "during the dive" && dives().length < 2) {
          t.step();
        }
        if (skip !== "never") {
          t.fakeWin.emitKey("keydown", { code: "Space" });
        }
        while (t.host.getState().levelId === "classic-01") {
          t.step();
        }
        t.step(5);
        const [first = NaN] = dives();
        if (skip === "early") {
          expect(first).toBeLessThan(0.05);
        } else {
          expect(first).toBeGreaterThan(0.4);
          expect(first).toBeLessThan(DIVE_CLOSE_SEC);
        }
        expect(dives().at(-1)).toBe(0);
        // It is over once the next Level is there.
        expect(t.audioSync.mock.lastCall?.[1].diveInSec).toBeUndefined();
        t.host.dispose();
      }
    });

    it("announces nothing after the last Level", async () => {
      const t = await setUp("modern", LEVELS.slice(0, 1));
      t.push();
      t.step(400);
      const cleared = t.fake.frames.filter(
        (f) => f.currState.phase === "level_clear",
      );
      expect(cleared.length).toBeGreaterThan(40);
      expect(cleared.every((f) => f.nextLevelInSec === undefined)).toBe(true);
      t.host.dispose();
    });

    it("announces nothing when a Replay ends before the next Level", async () => {
      // Without the last Ticks the Replay stops in the cleared Level.
      const short = recordReplay(LEVELS, {
        levelId: "classic-01",
        mode: "classic",
        seed: 1,
        intents: [
          { move: "right" as const, push: true },
          ...Array.from({ length: 45 }, () => ({ move: null, push: false })),
        ],
      }).replay;
      const t = await setUp("retro");
      expect(t.host.loadReplayJson(serializeReplay(short)).ok).toBe(true);
      t.step(200);
      expect(t.host.getState().phase).toBe("level_clear");
      expect(t.fake.frames.every((f) => f.nextLevelInSec === undefined)).toBe(
        true,
      );
      t.host.dispose();
    });

    it("counts the Ticks of a cleared Level when no shot comes", async () => {
      const t = await setUp("retro");
      t.push();
      t.step(200);
      const cues = t.fake.frames.flatMap((f) =>
        f.nextLevelInSec === undefined ? [] : [f.nextLevelInSec],
      );
      expect(cues.length).toBeGreaterThan(40);
      expect(cues[0]).toBeCloseTo(50 / 60, 1);
      expect(cues.at(-1)).toBeLessThan(0.05);
      expect([...cues].sort((a, b) => b - a)).toEqual(cues);
      t.host.dispose();
    });

    it("never plays in Retro, under reduced motion or in a fast Replay", async () => {
      for (const variant of ["retro", "reduced", "fast"] as const) {
        const t = await setUp(variant === "retro" ? "retro" : "modern");
        t.audioSync.mockClear();
        if (variant === "reduced") {
          const motion = mustSelect(
            t.container,
            '[data-testid="setting-motion"]',
          );
          motion.value = "on";
          motion.dispatchEvent(new Event("change"));
        }
        if (variant === "fast") {
          const loaded = t.host.loadReplayJson(serializeReplay(recording));
          expect(loaded.ok).toBe(true);
          t.host.setReplaySpeed(2);
        } else {
          t.push();
        }
        t.step(200);
        expect(t.host.getState().levelId).toBe("classic-02");
        expect(t.fake.frames.some((f) => f.actionShot !== undefined)).toBe(
          false,
        );
        // Nor is there a dive to hear.
        expect(
          t.audioSync.mock.calls.every(
            ([, { diveInSec }]) => diveInSec === undefined,
          ),
        ).toBe(true);
        t.host.dispose();
      }
    });

    it("ends when the picture may not move any more or another Run starts", async () => {
      const t = await setUp();
      t.playToShot();
      const motion = mustSelect(t.container, '[data-testid="setting-motion"]');
      motion.value = "on";
      motion.dispatchEvent(new Event("change"));
      t.step();
      expect(t.inShot()).toBe(false);
      expect(t.bars()).toBe(false);
      t.host.dispose();

      const again = await setUp();
      again.playToShot();
      again.host.restartRun();
      expect(again.bars()).toBe(false);
      again.step(5);
      expect(again.inShot()).toBe(false);
      expect(again.host.getState().levelId).toBe("classic-01");
      again.host.dispose();
    });

    it("leaves a Replay that it interrupts verified to its end", async () => {
      const t = await setUp();
      expect(t.host.loadReplayJson(serializeReplay(recording)).ok).toBe(true);
      let shotFrames = 0;
      for (let i = 0; i < 600; i += 1) {
        t.step();
        shotFrames += t.inShot() ? 1 : 0;
      }
      expect(shotFrames).toBeGreaterThan(120);
      expect(t.host.getState().tick).toBe(recording.totalTicks);
      expect(
        mustEl(t.container, '[data-testid="replay-status"]').textContent,
      ).toContain("Replay done");
      t.host.dispose();
    });
  });

  it("supports initialScreen='title', pauses sim ticks behind the Title Screen, preserves state across Retro/Modern swaps, and never re-opens mid-Run", async () => {
    const container = document.createElement("div");
    const fakeWin = createFakeWindowTarget();
    const host = createGameHost({
      container,
      initialScreen: "title",
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.resolve(createFakeRenderer().renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });
    await host.start();

    expect(host.isTitleScreenVisible()).toBe(true);
    expect(mustEl(container, '[data-testid="title-screen"]').hidden).toBe(
      false,
    );

    // Simulation ticks stay frozen at 0 while Title Screen is open
    host.stepFrame(0);
    host.stepFrame(100);
    expect(host.getState().tick).toBe(0);

    // P shortcut does not trigger gameplay pause while on Title Screen
    fakeWin.emitKey("keydown", { code: "KeyP" });
    expect(host.isPaused()).toBe(false);

    // Settings toggles cleanly while staying on Title Screen
    mustButton(container, '[data-testid="title-btn-settings"]').click();
    expect(host.isTitleScreenVisible()).toBe(true);
    expect(mustEl(container, '[data-testid="settings-drawer"]').hidden).toBe(
      false,
    );

    // Swapping Retro <-> Modern on Title Screen preserves Title Screen visibility
    await host.setRenderer("modern");
    expect(host.isTitleScreenVisible()).toBe(true);
    expect(
      mustEl(container, '[data-testid="title-screen"]').getAttribute(
        "data-title-variant",
      ),
    ).toBe("modern");

    // Activating SHOWCASE starts a Showcase Run immediately
    mustButton(container, '[data-testid="title-btn-showcase"]').click();
    expect(host.isTitleScreenVisible()).toBe(false);
    expect(host.getMode()).toBe("showcase");
    host.stepFrame(200);
    host.stepFrame(250);
    expect(host.getState().tick).toBeGreaterThan(0);

    // Mid-Run renderer swap never re-opens Title Screen
    await host.setRenderer("retro");
    expect(host.isTitleScreenVisible()).toBe(false);

    // Returning to Title Screen and launching Replay / Agent Run / Classic works cleanly
    host.showTitleScreen();
    expect(host.isTitleScreenVisible()).toBe(true);
    mustButton(container, '[data-testid="title-btn-replay"]').click();
    expect(host.isTitleScreenVisible()).toBe(false);
    expect(mustEl(container, '[data-testid="replay-drawer"]').hidden).toBe(
      false,
    );

    host.showTitleScreen();
    mustButton(container, '[data-testid="title-btn-agent"]').click();
    expect(host.isTitleScreenVisible()).toBe(false);
    expect(mustEl(container, '[data-testid="agent-drawer"]').hidden).toBe(
      false,
    );

    host.showTitleScreen();
    mustButton(container, '[data-testid="title-btn-classic"]').click();
    expect(host.isTitleScreenVisible()).toBe(false);
    expect(host.getMode()).toBe("classic");

    host.dispose();
  });

  it.each(["retro", "modern"] as const)(
    "leaves a Run for the title screen from the %s banner",
    async (kind) => {
      const container = document.createElement("div");
      document.body.append(container);
      const audioSink = new NullAudioSink();
      const requests: (AbortSignal | undefined)[] = [];
      const host = createGameHost({
        container,
        initialRenderer: kind,
        audioSink,
        agentTransport: {
          requestPlan: (_request, signal) => {
            requests.push(signal);
            return new Promise(() => undefined);
          },
        },
        createRendererImpl: () =>
          Promise.resolve(createFakeRenderer().renderer),
        requestFrame: () => 1,
        cancelFrame: vi.fn(),
        windowTarget: createFakeWindowTarget().target,
      });
      const press = (id: string): void => {
        mustButton(container, `[data-testid="${id}"]`).click();
      };
      const menuButton = mustButton.bind(
        null,
        container,
        '[data-testid="banner-menu"]',
      );
      let ts = 0;
      const step = (count: number): void => {
        for (let i = 0; i < count; i += 1) {
          host.stepFrame(ts);
          ts += FIXED_TICK_MS;
        }
      };
      const heard = (): AudioSyncState | null =>
        audioSink.getLastSync().context;
      /** A new Run waits, unheard, and the keyboard is on the menu. */
      const expectMenu = (): void => {
        expect(host.isTitleScreenVisible()).toBe(true);
        expect(host.isPaused()).toBe(false);
        expect(host.getControlMode()).toBe("human");
        step(5);
        expect(host.getState()).toMatchObject({ tick: 0, levelIndex: 0 });
        expect(heard()?.paused).toBe(true);
        expect(document.activeElement).toBe(
          mustButton(container, '[data-testid="title-btn-classic"]'),
        );
      };

      try {
        await host.start();
        step(5);
        expect(menuButton().hidden).toBe(true);
        host.togglePause();
        expect(menuButton().hidden).toBe(false);
        press("banner-menu");
        expectMenu();

        // The Enter that opened the menu may still be held. It chooses nothing there.
        const enter = (repeat: boolean): boolean =>
          mustButton(
            container,
            '[data-testid="title-btn-classic"]',
          ).dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Enter",
              repeat,
              bubbles: true,
              cancelable: true,
            }),
          );
        expect(enter(true)).toBe(false);
        expect(enter(false)).toBe(true);

        // Its button is hidden there, because there is no Run to pause.
        press("btn-pause");
        expect(host.isPaused()).toBe(false);

        // What the menu opens does not bring the old Run back.
        press("title-btn-classic");
        expect(host.isTitleScreenVisible()).toBe(false);
        expect(heard()?.paused).toBe(false);
        step(5);
        expect(host.getState().tick).toBeGreaterThan(0);

        // A thinking Agent is cut off, and its drawer closes.
        press("btn-agent");
        press("agent-start");
        step(200);
        expect(requests).toHaveLength(1);
        host.togglePause();
        press("banner-menu");
        expectMenu();
        expect(requests[0]?.aborted).toBe(true);
        expect(mustEl(container, '[data-testid="agent-drawer"]').hidden).toBe(
          true,
        );

        // From a course it goes back to the Levels of the mode, as after a reload.
        host.setMode("showcase");
        host.togglePause();
        press("banner-menu");
        expectMenu();
        expect(host.getState().mode).toBe("showcase");
        press("title-btn-daily");
        host.togglePause();
        press("banner-menu");
        expectMenu();
        expect(host.getState().levelId).toBe("classic-01");
      } finally {
        host.dispose();
        container.remove();
      }
      host.showTitleScreen();
      expect(host.isTitleScreenVisible()).toBe(true);
    },
  );

  it("leaves a Replay and a lost Run for the title screen", async () => {
    const container = document.createElement("div");
    const host = createGameHost({
      container,
      audioSink: new NullAudioSink(),
      createRendererImpl: () => Promise.resolve(createFakeRenderer().renderer),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: null,
    });
    await host.start();
    let ts = 0;
    const step = (): void => {
      host.stepFrame(ts);
      ts += FIXED_TICK_MS;
    };
    const leave = (): void => {
      mustButton(container, '[data-testid="banner-menu"]').click();
      expect(host.isTitleScreenVisible()).toBe(true);
      expect(host.isReplayActive()).toBe(false);
      expect(host.getState()).toMatchObject({ phase: "ready", tick: 0 });
    };

    const json = readFileSync(
      resolve(
        "test/fixtures/replays/03-classic-09-dynamite-cascade.replay.json",
      ),
      "utf8",
    );
    expect(host.loadReplayJson(json).ok).toBe(true);
    step();
    step();
    host.togglePause();
    leave();
    expect(host.getState().levelId).toBe("classic-01");

    mustButton(container, '[data-testid="title-btn-classic"]').click();
    for (
      let i = 0;
      i < 40_000 && host.getState().phase !== "game_over";
      i += 1
    ) {
      step();
    }
    step();
    expect(host.getState().phase).toBe("game_over");
    leave();
    host.dispose();
  });
});
