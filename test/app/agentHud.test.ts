import { describe, expect, it, vi } from "vitest";

import {
  FIXED_TICK_MS,
  createClassicMacGameHost,
  type HostFetch,
  type HostWindowTarget,
} from "../../src/app/gameHost.js";
import {
  AGENT_STRATEGY_PRESETS,
  createDefaultAgentHudSnapshot,
  deriveAgentHudSnapshot,
  deriveHudSnapshot,
} from "../../src/app/hudState.js";
import { mountClassicMacShell } from "../../src/app/shell.js";
import { NullAudioSink } from "../../src/audio/index.js";
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_STRATEGY_PROMPT,
  MockAgentTransport,
  PINNED_AGENT_MODELS,
  type AgentPlan,
  type AgentTelemetrySnapshot,
  type KeyInputEvent,
} from "../../src/controllers/index.js";
import type { Renderer } from "../../src/render/index.js";
import {
  ACT1_CLASSIC_LEVELS,
  CLASSIC_01,
  createInitialRunState,
  type ClassicLevelDefinition,
} from "../../src/sim/index.js";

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

function mustSelect(root: ParentNode, selector: string): HTMLSelectElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLSelectElement)) {
    throw new Error(`Expected HTMLSelectElement matching "${selector}"`);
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

function mustTextarea(root: ParentNode, selector: string): HTMLTextAreaElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLTextAreaElement)) {
    throw new Error(`Expected HTMLTextAreaElement matching "${selector}"`);
  }
  return el;
}

function createFakeRenderer(): Renderer {
  return {
    mount: async () => {
      await Promise.resolve();
    },
    render: () => undefined,
    setOptions: () => undefined,
    dispose: () => undefined,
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
  };
}

function makeMicroCrushLevel(): ClassicLevelDefinition {
  return {
    ...CLASSIC_01,
    id: "classic-01",
    name: "Agent HUD Arena",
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

function makeBaseTelemetry(
  overrides: Partial<AgentTelemetrySnapshot> = {},
): AgentTelemetrySnapshot {
  return {
    status: "idle",
    pacing: "tactical",
    model: DEFAULT_AGENT_MODEL,
    reasoningEffort: "low",
    thought: "",
    plannedActions: [],
    activeActionIndex: 0,
    queuedIntentsRemaining: 0,
    spentUsd: 0,
    maxRunUsd: 0.25,
    lastLatencyMs: null,
    consecutiveFailures: 0,
    decisionCount: 0,
    haltReason: null,
    requiresHumanTakeover: false,
    ...overrides,
  };
}

describe("Agent Run HUD state, Classic Mac drawer, and live Human Takeover", () => {
  it("derives AgentHudSnapshot and top-strip thinking banners across all statuses and health states", () => {
    const baseState = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const playingState = { ...baseState, phase: "playing" as const };

    const thinkingBannerHud = deriveHudSnapshot(playingState, 0, {
      paused: false,
      muted: false,
      agentThinking: true,
      agentModel: DEFAULT_AGENT_MODEL,
    });
    expect(thinkingBannerHud.banner).toEqual({
      kind: "agent_thinking",
      position: "top_strip",
      title: "AGENT THINKING…",
      subtitle: DEFAULT_AGENT_MODEL,
      showAction: false,
      actionLabel: "",
    });

    expect(createDefaultAgentHudSnapshot().statusLabel).toBe("Human Control");

    const checking = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({ status: "thinking" }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: null,
      healthState: "checking",
      runPhase: "playing",
    });
    expect(checking.statusLabel).toBe("Thinking…");
    expect(checking.thoughtText).toBe("Waiting for model decision…");
    expect(checking.healthText).toBe("BFF: Checking…");

    const executing = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({
        status: "executing",
        thought: "Push clear bubble right",
        plannedActions: [
          { action: "push", dir: "right", amount: 1 },
          { action: "wait", dir: "none", amount: 2 },
        ],
        activeActionIndex: 1,
        spentUsd: 0.0012,
        lastLatencyMs: 44,
        decisionCount: 2,
      }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: {
        configured: true,
        allowlistedModels: [...PINNED_AGENT_MODELS],
        sessionSpendUsd: 0.05,
        sessionCapUsd: 1,
        keyRemainingUsd: 4.95,
      },
      healthState: "ready",
      runPhase: "playing",
    });
    expect(executing.statusLabel).toBe("Executing");
    expect(executing.spendText).toBe("$0.0012 / $0.25");
    expect(executing.latencyText).toBe("44 ms");
    expect(executing.planSteps).toEqual([
      { label: "1. PUSH right ×1", active: false },
      { label: "2. WAIT none ×2", active: true },
    ]);
    expect(executing.healthText).toContain("Key $4.95 left");

    const unconfigured = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({ status: "paused" }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: {
        configured: false,
        allowlistedModels: [...PINNED_AGENT_MODELS],
        sessionSpendUsd: 0,
        sessionCapUsd: 1,
      },
      healthState: "ready",
      runPhase: "playing",
    });
    expect(unconfigured.statusLabel).toBe("Paused");
    expect(unconfigured.pauseResumeLabel).toBe("Resume");
    expect(unconfigured.healthText).toContain("Key: Missing");

    const fatalAuthHalt = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({
        status: "halted",
        haltReason: "Invalid OpenRouter API key",
        requiresHumanTakeover: true,
        consecutiveFailures: 0,
      }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: null,
      healthState: "error",
      runPhase: "playing",
    });
    expect(fatalAuthHalt.statusLabel).toBe("Halted — Take Over");
    expect(fatalAuthHalt.canPauseResume).toBe(false);
    expect(fatalAuthHalt.canStep).toBe(false);
    expect(fatalAuthHalt.canTakeOver).toBe(true);
    expect(fatalAuthHalt.healthText).toBe("BFF: Offline");

    const fatalAfterRetries = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({
        status: "halted",
        consecutiveFailures: 2,
        haltReason: "Invalid OpenRouter API key",
        requiresHumanTakeover: true,
      }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: null,
      healthState: "unknown",
      runPhase: "playing",
    });
    expect(fatalAfterRetries.canPauseResume).toBe(false);
    expect(fatalAfterRetries.canStep).toBe(false);

    const recoverableBreaker = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({
        status: "halted",
        consecutiveFailures: 5,
        haltReason: "Paused after 5 consecutive agent failures: timeout",
        requiresHumanTakeover: true,
      }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: null,
      healthState: "unknown",
      runPhase: "playing",
    });
    expect(recoverableBreaker.canPauseResume).toBe(true);
    expect(recoverableBreaker.canStep).toBe(true);

    const terminalAgentWon = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({ status: "idle" }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: null,
      healthState: "unknown",
      runPhase: "run_won",
    });
    expect(terminalAgentWon.canStart).toBe(true);
    expect(terminalAgentWon.canPauseResume).toBe(false);
    expect(terminalAgentWon.canStep).toBe(false);

    const terminalAgentLost = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({ status: "idle" }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: null,
      healthState: "unknown",
      runPhase: "game_over",
    });
    expect(terminalAgentLost.canStart).toBe(true);

    const stopped = deriveAgentHudSnapshot({
      controlMode: "agent",
      telemetry: makeBaseTelemetry({ status: "stopped" }),
      strategyPrompt: DEFAULT_STRATEGY_PROMPT,
      health: null,
      healthState: "unknown",
      runPhase: "playing",
    });
    expect(stopped.statusLabel).toBe("Stopped");
    expect(stopped.canStart).toBe(true);
    expect(stopped.canStop).toBe(false);
  });

  it("renders Agent Run controls, rejects XSS via textContent-only telemetry (LLM10), and dispatches all callbacks", () => {
    const container = document.createElement("div");
    const callbacks = {
      onToggleAgentDrawer: vi.fn(),
      onAgentStart: vi.fn(),
      onAgentPauseToggle: vi.fn(),
      onAgentStep: vi.fn(),
      onAgentStop: vi.fn(),
      onAgentTakeOver: vi.fn(),
      onAgentChangeModel: vi.fn(),
      onAgentChangeReasoning: vi.fn(),
      onAgentChangePacing: vi.fn(),
      onAgentChangeStrategyPrompt: vi.fn(),
      onAgentChangeMaxRunUsd: vi.fn(),
    };

    const shell = mountClassicMacShell(container, callbacks);
    const agentDrawer = mustEl(container, '[data-testid="agent-drawer"]');
    const agentBtn = mustButton(container, '[data-testid="btn-agent"]');

    expect(shell.isAgentDrawerOpen()).toBe(false);
    expect(agentDrawer.className).toContain("mac-agent-drawer--hidden");

    agentBtn.click();
    expect(shell.isAgentDrawerOpen()).toBe(true);
    expect(agentDrawer.className).not.toContain("mac-agent-drawer--hidden");
    expect(callbacks.onToggleAgentDrawer).toHaveBeenCalledWith(true);

    // Pinned model picker, reasoning, pacing, USD cap, presets, and strategy textarea
    const modelSelect = mustSelect(container, '[data-testid="agent-model"]');
    expect(Array.from(modelSelect.options).map((o) => o.value)).toEqual([
      ...PINNED_AGENT_MODELS,
    ]);
    modelSelect.dispatchEvent(new Event("pointerdown"));
    modelSelect.value = "z-ai/glm-5.3-flash";
    modelSelect.dispatchEvent(new Event("change"));
    expect(callbacks.onAgentChangeModel).toHaveBeenCalledWith(
      "z-ai/glm-5.3-flash",
    );

    const reasoningSelect = mustSelect(
      container,
      '[data-testid="agent-reasoning"]',
    );
    reasoningSelect.value = "medium";
    reasoningSelect.dispatchEvent(new Event("change"));
    expect(callbacks.onAgentChangeReasoning).toHaveBeenCalledWith("medium");

    mustButton(container, '[data-testid="agent-pacing-arcade"]').click();
    mustButton(container, '[data-testid="agent-pacing-tactical"]').click();
    expect(callbacks.onAgentChangePacing).toHaveBeenCalledWith("arcade_live");
    expect(callbacks.onAgentChangePacing).toHaveBeenCalledWith("tactical");

    const capInput = mustInput(container, '[data-testid="agent-max-usd"]');
    capInput.value = "0.50";
    capInput.dispatchEvent(new Event("input"));
    capInput.dispatchEvent(new Event("change"));
    expect(callbacks.onAgentChangeMaxRunUsd).toHaveBeenCalledWith(0.5);

    const presetSelect = mustSelect(container, '[data-testid="agent-preset"]');
    const secondPreset = AGENT_STRATEGY_PRESETS[1];
    if (secondPreset === undefined) {
      throw new Error("Expected second preset");
    }
    presetSelect.value = secondPreset.id;
    presetSelect.dispatchEvent(new Event("change"));
    expect(callbacks.onAgentChangeStrategyPrompt).toHaveBeenCalledWith(
      secondPreset.prompt,
    );

    const promptArea = mustTextarea(
      container,
      '[data-testid="agent-strategy-prompt"]',
    );
    promptArea.value = "Custom strategy";
    promptArea.dispatchEvent(new Event("input"));
    expect(presetSelect.value).toBe("custom");
    expect(callbacks.onAgentChangeStrategyPrompt).toHaveBeenCalledWith(
      "Custom strategy",
    );

    // Clicking Start Agent while in Human mode dispatches onAgentStart
    mustButton(container, '[data-testid="agent-start"]').click();
    expect(callbacks.onAgentStart).toHaveBeenCalledTimes(1);

    // XSS payload in thought and haltReason renders safely via textContent only
    const xssThought =
      '<img src=x onerror="alert(1)"><script>window.__xss=true</script>';
    shell.updateAgentHud(
      deriveAgentHudSnapshot({
        controlMode: "agent",
        telemetry: makeBaseTelemetry({
          status: "executing",
          thought: xssThought,
          plannedActions: [{ action: "move", dir: "left", amount: 2 }],
          haltReason: "<b>Injected halt</b>",
          requiresHumanTakeover: true,
        }),
        strategyPrompt: "Custom strategy",
        health: null,
        healthState: "unknown",
        runPhase: "playing",
      }),
    );

    expect(mustEl(container, '[data-testid="agent-thought"]').textContent).toBe(
      xssThought,
    );
    expect(
      mustEl(container, '[data-testid="agent-halt-reason"]').textContent,
    ).toBe("<b>Injected halt</b>");
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.querySelectorAll("script")).toHaveLength(0);
    expect(container.querySelectorAll("b")).toHaveLength(0);

    // Clicking active-agent execution buttons dispatches callbacks
    mustButton(container, '[data-testid="agent-pause"]').click();
    mustButton(container, '[data-testid="agent-step"]').click();
    mustButton(container, '[data-testid="agent-stop"]').click();
    mustButton(container, '[data-testid="agent-takeover"]').click();

    expect(callbacks.onAgentPauseToggle).toHaveBeenCalledTimes(1);
    expect(callbacks.onAgentStep).toHaveBeenCalledTimes(1);
    expect(callbacks.onAgentStop).toHaveBeenCalledTimes(1);
    expect(callbacks.onAgentTakeOver).toHaveBeenCalledTimes(1);

    // Selecting "custom" preset, active plan steps, arcade_live, and paused state update DOM accurately
    presetSelect.value = "custom";
    presetSelect.dispatchEvent(new Event("change"));
    capInput.value = "not-a-number";
    capInput.dispatchEvent(new Event("input"));
    capInput.dispatchEvent(new Event("change"));

    shell.updateAgentHud(
      deriveAgentHudSnapshot({
        controlMode: "agent",
        telemetry: makeBaseTelemetry({
          status: "paused",
          pacing: "arcade_live",
          thought: "Step active",
          plannedActions: [
            { action: "move", dir: "right", amount: 1 },
            { action: "push", dir: "up", amount: 1 },
          ],
          activeActionIndex: 0,
        }),
        strategyPrompt: "Updated external prompt",
        health: null,
        healthState: "unknown",
        runPhase: "playing",
      }),
    );
    expect(
      mustButton(container, '[data-testid="agent-pacing-arcade"]').getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
    expect(
      mustButton(container, '[data-testid="agent-pause"]').getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
    expect(promptArea.value).toBe("Updated external prompt");

    shell.dispose();
  });

  it("drives GameHost via HttpAgentTransport + fake fetch, ignores keys typed in Strategy Prompt, and preserves RunState on live Take Over (Human)", async () => {
    const container = document.createElement("div");
    const fakeWin = createFakeWindowTarget();
    let actCalls = 0;
    let abortedInFlight = false;

    const fakeFetch: HostFetch = (input, init) => {
      if (input === "/api/agent/health") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              configured: true,
              allowlistedModels: [...PINNED_AGENT_MODELS],
              sessionSpendUsd: 0.01,
              sessionCapUsd: 1.0,
              keyRemainingUsd: 4.9,
            }),
        });
      }

      actCalls += 1;
      if (actCalls === 1) {
        const plan: AgentPlan = {
          thought: "Push clear bubble right to crush urchin",
          actions: [
            { action: "push", dir: "right", amount: 1 },
            { action: "wait", dir: "none", amount: 25 },
          ],
        };
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              ok: true,
              plan,
              costUsd: 0.0002,
              latencyMs: 25,
            }),
        });
      }

      // 2nd decision stays pending so Take Over (Human) cancels it mid-flight!
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          abortedInFlight = true;
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    };

    const [, lvl2, lvl3] = ACT1_CLASSIC_LEVELS;
    if (lvl2 === undefined || lvl3 === undefined) {
      throw new Error("Expected Act 1 levels");
    }

    const host = createClassicMacGameHost({
      container,
      levels: [makeMicroCrushLevel(), lvl2, lvl3],
      seed: 1,
      renderer: createFakeRenderer(),
      audioSink: new NullAudioSink(),
      fetchImpl: fakeFetch,
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    expect(host.getControlMode()).toBe("human");

    // Open Agent Run drawer -> triggers /api/agent/health probe
    mustButton(container, '[data-testid="btn-agent"]').click();
    await vi.waitFor(() => {
      expect(
        mustEl(container, '[data-testid="agent-health-status"]').textContent,
      ).toContain("Key $4.90 left");
    });

    // Typing inside Strategy Prompt textarea must NOT pause or mute the game
    const promptTextarea = mustTextarea(
      container,
      '[data-testid="agent-strategy-prompt"]',
    );
    fakeWin.emitKey("keydown", {
      code: "KeyP",
      repeat: false,
      target: promptTextarea,
    });
    expect(host.isPaused()).toBe(false);

    // Start Agent Run
    // Clicking Step / Stop / Pause when controlMode is human (force-enabled button) is a clean no-op
    for (const id of ["agent-pause", "agent-step", "agent-stop"]) {
      const btn = mustButton(container, `[data-testid="${id}"]`);
      btn.disabled = false;
      btn.click();
    }
    expect(host.getControlMode()).toBe("human");

    // Host pause while human playing, then starting Agent unpauses cleanly
    host.togglePause();
    expect(host.isPaused()).toBe(true);
    mustButton(container, '[data-testid="agent-start"]').click();
    expect(host.isPaused()).toBe(false);
    expect(host.getControlMode()).toBe("agent");

    let ts = 1000;
    host.stepFrame(ts);
    ts += FIXED_TICK_MS;
    host.stepFrame(ts); // Dispatches 1st /api/agent/act request and pauses in Tactical thinking

    await vi.waitFor(() => {
      expect(host.getAgentTelemetry().status).toBe("executing");
    });
    expect(mustEl(container, '[data-testid="agent-thought"]').textContent).toBe(
      "Push clear bubble right to crush urchin",
    );
    expect(mustEl(container, '[data-testid="agent-spend"]').textContent).toBe(
      "$0.0002 / $0.25",
    );

    // Execute the push + wait ticks until urchin at (10,5) is crushed (score=100)
    // (26 plan ticks + 2 hit-stop frames = 28 frames) and 2nd decision enters "thinking"
    for (let i = 0; i < 32; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }
    expect(host.getState().score).toBe(100);
    expect(actCalls).toBe(2);
    expect(host.getAgentTelemetry().status).toBe("thinking");
    expect(
      mustEl(container, '[role="status"]').getAttribute("data-banner-kind"),
    ).toBe("agent_thinking");

    const preTakeoverTick = host.getState().tick;
    const preTakeoverLives = host.getState().lives;
    const preTakeoverPearl = [...host.getState().pearlProgress];
    const preTakeoverMultiplier = host.getState().bonusMultiplier;

    // Focus inside strategyTextarea is cleared immediately on Take Over (Human)
    document.body.append(container);
    try {
      promptTextarea.focus();
      expect(document.activeElement).toBe(promptTextarea);

      // Live Take Over (Human) swaps immediately back to KeyboardController without resetting Arena!
      mustButton(container, '[data-testid="agent-takeover"]').click();
      expect(document.activeElement).not.toBe(promptTextarea);
    } finally {
      container.remove();
    }
    expect(abortedInFlight).toBe(true);
    expect(host.getControlMode()).toBe("human");
    expect(host.getState().score).toBe(100);
    expect(host.getState().tick).toBe(preTakeoverTick);
    expect(host.getState().lives).toBe(preTakeoverLives);
    expect(host.getState().pearlProgress).toEqual(preTakeoverPearl);
    expect(host.getState().bonusMultiplier).toBe(preTakeoverMultiplier);
    expect(mustEl(container, '[data-testid="agent-status"]').textContent).toBe(
      "Human Control",
    );

    // Human keyboard movement immediately controls Pip on the very next frame!
    const pipStartX = host.getState().arena.pip.x;
    fakeWin.emitKey("keydown", { code: "ArrowLeft", repeat: false });
    for (let i = 0; i < 6; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }
    fakeWin.emitKey("keyup", { code: "ArrowLeft" });
    expect(host.getState().arena.pip.x).toBeLessThan(pipStartX);

    host.dispose();
  });

  it("supports Agent Pause/Resume, Single Decision Step, Stop, and health failure resilience in GameHost", async () => {
    const container = document.createElement("div");
    const fakeWin = createFakeWindowTarget();
    const transport = new MockAgentTransport({
      responses: [
        {
          thought: "Wait 2 ticks",
          actions: [{ action: "wait", dir: "none", amount: 2 }],
        },
        {
          thought: "Step 2 wait",
          actions: [{ action: "wait", dir: "none", amount: 1 }],
        },
      ],
    });

    const host = createClassicMacGameHost({
      container,
      levels: [makeMicroCrushLevel()],
      seed: 2,
      renderer: createFakeRenderer(),
      audioSink: new NullAudioSink(),
      agentTransport: transport,
      fetchImpl: () =>
        Promise.resolve({
          ok: false,
          status: 500,
          json: () => Promise.resolve({}),
        }),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    mustButton(container, '[data-testid="btn-agent"]').click();
    await vi.waitFor(() => {
      expect(
        mustEl(container, '[data-testid="agent-health-status"]').textContent,
      ).toBe("BFF: Offline");
    });

    mustButton(container, '[data-testid="agent-start"]').click();
    let ts = 0;
    host.stepFrame(ts);
    ts += FIXED_TICK_MS;
    host.stepFrame(ts);

    await vi.waitFor(() => {
      expect(host.getAgentTelemetry().status).toBe("executing");
    });

    // Pause then Resume via Agent HUD button
    const pauseBtn = mustButton(container, '[data-testid="agent-pause"]');
    pauseBtn.click();
    expect(host.getAgentTelemetry().status).toBe("paused");
    pauseBtn.click();
    expect(host.getAgentTelemetry().status).toBe("executing");

    // Step finishes current plan and pauses cleanly
    mustButton(container, '[data-testid="agent-step"]').click();
    for (let i = 0; i < 4; i += 1) {
      ts += FIXED_TICK_MS;
      host.stepFrame(ts);
    }
    expect(host.getAgentTelemetry().status).toBe("paused");

    // Host pause (via P / Pause button) also keeps agent halted cleanly until resumed
    host.togglePause();
    expect(host.isPaused()).toBe(true);
    mustButton(container, '[data-testid="agent-pause"]').click();
    expect(host.isPaused()).toBe(false);

    // Stop sets agent status to stopped; Restart resets cleanly
    mustButton(container, '[data-testid="agent-stop"]').click();
    expect(host.getAgentTelemetry().status).toBe("stopped");
    host.restartRun();
    expect(host.getAgentTelemetry().status).toBe("idle");

    // HUD settings controls propagate straight to AgentRunAdapter telemetry
    const modelSel = mustSelect(container, '[data-testid="agent-model"]');
    modelSel.value = "openai/gpt-6-luna";
    modelSel.dispatchEvent(new Event("change"));
    const reasonSel = mustSelect(container, '[data-testid="agent-reasoning"]');
    const offOption = reasonSel.options[0];
    expect(offOption?.textContent).toBe("off");
    expect(reasonSel.value).toBe("none");
    expect(offOption?.disabled).toBe(false);
    // GLM cannot turn reasoning off, so the menu shows what is really sent.
    modelSel.value = "z-ai/glm-5.3-flash";
    modelSel.dispatchEvent(new Event("change"));
    expect(reasonSel.value).toBe("low");
    expect(offOption?.disabled).toBe(true);
    modelSel.value = "openai/gpt-6-luna";
    modelSel.dispatchEvent(new Event("change"));
    expect(reasonSel.value).toBe("none");
    expect(offOption?.disabled).toBe(false);
    reasonSel.value = "minimal";
    reasonSel.dispatchEvent(new Event("change"));
    mustButton(container, '[data-testid="agent-pacing-arcade"]').click();
    const capSlider = mustInput(container, '[data-testid="agent-max-usd"]');
    capSlider.value = "0.75";
    capSlider.dispatchEvent(new Event("input"));
    const stratArea = mustTextarea(
      container,
      '[data-testid="agent-strategy-prompt"]',
    );
    stratArea.value = "Stay safe on edges";
    stratArea.dispatchEvent(new Event("input"));

    expect(host.getAgentTelemetry().model).toBe("openai/gpt-6-luna");
    expect(host.getAgentTelemetry().reasoningEffort).toBe("minimal");
    expect(host.getAgentTelemetry().pacing).toBe("arcade_live");
    expect(host.getAgentTelemetry().maxRunUsd).toBe(0.75);

    host.dispose();
    // Post-dispose agent actions are safe no-ops
    host.startAgentRun();
    host.takeOverHuman();
    await host.refreshAgentHealth();
  });

  it("handles GameHost health check schema/network failures, concurrent abort, run_won Agent restart, and default global fetch", async () => {
    const container = document.createElement("div");
    const fakeWin = createFakeWindowTarget();
    let healthPhase: "bad_schema" | "reject" | "slow_abort" = "bad_schema";

    const host = createClassicMacGameHost({
      container,
      levels: [makeMicroCrushLevel()],
      seed: 3,
      renderer: createFakeRenderer(),
      audioSink: new NullAudioSink(),
      fetchImpl: (_input, init) => {
        if (healthPhase === "bad_schema") {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ configured: "not-a-boolean" }),
          });
        }
        if (healthPhase === "reject") {
          return Promise.reject(new Error("Network offline"));
        }
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      },
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      windowTarget: fakeWin.target,
    });

    await host.start();
    // Invalid health JSON schema -> BFF: Offline
    await host.refreshAgentHealth();
    expect(
      mustEl(container, '[data-testid="agent-health-status"]').textContent,
    ).toBe("BFF: Offline");

    // Network rejection -> BFF: Offline
    healthPhase = "reject";
    await host.refreshAgentHealth();
    expect(
      mustEl(container, '[data-testid="agent-health-status"]').textContent,
    ).toBe("BFF: Offline");

    // In-flight health check aborted cleanly by dispose()
    healthPhase = "slow_abort";
    const pendingHealth = host.refreshAgentHealth();
    host.dispose();
    await pendingHealth;

    // Starting Agent Run when run is already in terminal phase restarts run cleanly
    const oneEnemyLevel: ClassicLevelDefinition = {
      ...makeMicroCrushLevel(),
      enemies: [{ archetype: "urchin", x: 10, y: 5 }],
    };
    const stubFetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            configured: true,
            allowlistedModels: [...PINNED_AGENT_MODELS],
            sessionSpendUsd: 0,
            sessionCapUsd: 1,
          }),
      }),
    );
    vi.stubGlobal("fetch", stubFetch);
    try {
      const termContainer = document.createElement("div");
      const termWin = createFakeWindowTarget();
      const termHost = createClassicMacGameHost({
        container: termContainer,
        levels: [oneEnemyLevel],
        seed: 1,
        renderer: createFakeRenderer(),
        audioSink: new NullAudioSink(),
        requestFrame: () => 1,
        cancelFrame: vi.fn(),
        windowTarget: termWin.target,
      });
      await termHost.start();
      let ts = 0;
      termHost.stepFrame(ts);
      termWin.emitKey("keydown", { code: "ArrowRight", repeat: false });
      termWin.emitKey("keydown", { code: "Space", repeat: false });
      ts += FIXED_TICK_MS;
      termHost.stepFrame(ts);
      termWin.emitKey("keyup", { code: "Space" });
      termWin.emitKey("keyup", { code: "ArrowRight" });
      for (let i = 0; i < 30; i += 1) {
        ts += FIXED_TICK_MS;
        termHost.stepFrame(ts);
      }
      expect(termHost.getState().phase).toBe("run_won");

      termHost.startAgentRun();
      expect(termHost.getControlMode()).toBe("agent");
      expect(termHost.getState().phase).toBe("playing");
      expect(termHost.getState().tick).toBe(0);
      termHost.dispose();

      // Active Agent Run reaching run_won keeps [data-testid="agent-start"] enabled and restarts via click!
      const agentWinContainer = document.createElement("div");
      const agentWinHost = createClassicMacGameHost({
        container: agentWinContainer,
        levels: [oneEnemyLevel],
        seed: 1,
        renderer: createFakeRenderer(),
        audioSink: new NullAudioSink(),
        agentTransport: new MockAgentTransport({
          responses: [
            {
              thought: "Push right and wait for level clear",
              actions: [
                { action: "push", dir: "right", amount: 1 },
                { action: "wait", dir: "none", amount: 25 },
              ],
            },
          ],
        }),
        requestFrame: () => 1,
        cancelFrame: vi.fn(),
        windowTarget: createFakeWindowTarget().target,
      });
      await agentWinHost.start();
      mustButton(agentWinContainer, '[data-testid="agent-start"]').click();
      let agentTs = 0;
      agentWinHost.stepFrame(agentTs);
      agentTs += FIXED_TICK_MS;
      agentWinHost.stepFrame(agentTs);
      await vi.waitFor(() => {
        expect(agentWinHost.getAgentTelemetry().status).toBe("executing");
      });
      for (let i = 0; i < 30; i += 1) {
        agentTs += FIXED_TICK_MS;
        agentWinHost.stepFrame(agentTs);
      }
      expect(agentWinHost.getState().phase).toBe("run_won");
      expect(agentWinHost.getControlMode()).toBe("agent");

      const agentStartBtn = mustButton(
        agentWinContainer,
        '[data-testid="agent-start"]',
      );
      expect(agentStartBtn.disabled).toBe(false);
      agentStartBtn.click();
      expect(agentWinHost.getControlMode()).toBe("agent");
      expect(agentWinHost.getState().phase).toBe("playing");
      expect(agentWinHost.getState().tick).toBe(0);
      agentWinHost.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
