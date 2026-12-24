import { describe, expect, it } from "vitest";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  AgentPlanRequestSchema,
  AgentRunAdapter,
  DEFAULT_MAX_RUN_USD,
  createInitialRunState,
  stepSimulation,
  type AgentPlan,
  type AgentTelemetrySnapshot,
  type ClassicLevelDefinition,
  type RunState,
  type SimEvent,
} from "../../src/index.js";
import type { AgentPlanResult } from "../../src/controllers/agentTransport.js";
import { MockAgentTransport } from "../../src/controllers/agentTransport/mock.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";
import { arenaGrid } from "../support/arena.js";

function makeOpenTestLevel(overrides?: {
  readonly readyTicks?: number;
  readonly playerDyingTicks?: number;
  readonly levelClearTicks?: number;
}): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 1,
    id: "agent-test-level",
    order: 1,
    name: "Agent Test Arena",
    theme: "act1_shallows",
    musicTrack: "act1",
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    grid: arenaGrid(["", "", "", "", "", "", "......cP"]),
    enemies: [{ archetype: "urchin", x: 11, y: 6 }],
    parSeconds: 60,
    parTimeBonus: 2000,
    rulesOverrides: {
      readyTicks: overrides?.readyTicks ?? 0,
      playerDyingTicks: overrides?.playerDyingTicks ?? 2,
      levelClearTicks: overrides?.levelClearTicks ?? 2,
      respawnInvulnTicks: 0,
    },
  };
}

function advanceNonPlayingPhases(
  adapter: AgentRunAdapter,
  initial: RunState,
  maxTicks = 200,
): RunState {
  let state = initial;
  for (let i = 0; i < maxTicks && state.phase !== "playing"; i += 1) {
    const polled = adapter.pollIntent(state, state.tick);
    expect(polled.kind).toBe("intent");
    if (polled.kind === "intent") {
      const res = stepSimulation(state, polled.intent);
      state = res.state;
      adapter.recordSimEvents(res.events);
    }
  }
  return state;
}

describe("AgentRunAdapter", () => {
  it("handles ready/non-playing phases cleanly and drives Tactical pause-on-think + Single Decision Step", async () => {
    const level = makeOpenTestLevel({ readyTicks: 3 });
    let state = createInitialRunState([level], { mode: "classic", seed: 1 });

    const plans: AgentPlan[] = [
      {
        thought: "Move left 1 tile and push clear bubble",
        actions: [
          { action: "move", dir: "left", amount: 1 },
          { action: "push", dir: "left", amount: 1 },
        ],
      },
      {
        thought: "Wait 2 ticks",
        actions: [{ action: "wait", dir: "none", amount: 2 }],
      },
    ];

    const transport = new MockAgentTransport({ responses: plans });
    const snapshots: AgentTelemetrySnapshot[] = [];
    const adapter = new AgentRunAdapter({
      transport,
      pacing: "tactical",
      onTelemetry: (t) => snapshots.push(t),
    });

    adapter.start(state);
    expect(adapter.getTelemetry().status).toBe("idle");

    // Ready phase emits neutral intents without calling LLM
    state = advanceNonPlayingPhases(adapter, state, 10);
    expect(state.phase).toBe("playing");
    expect(transport.requests).toHaveLength(0);

    // First poll in playing dispatches LLM request and returns waiting
    expect(adapter.pollIntent(state, state.tick)).toEqual({ kind: "waiting" });
    expect(adapter.getTelemetry().status).toBe("thinking");
    // Repeated poll while thinking still waits without duplicate request
    expect(adapter.pollIntent(state, state.tick)).toEqual({ kind: "waiting" });
    expect(transport.requests).toHaveLength(1);

    await adapter.waitForPendingDecision();
    expect(adapter.getTelemetry().status).toBe("executing");
    expect(adapter.getTelemetry().thought).toBe(
      "Move left 1 tile and push clear bubble",
    );

    // Execute all 12 move ticks + 1 push tick
    for (let i = 0; i < 13; i += 1) {
      const polled = adapter.pollIntent(state, state.tick);
      expect(polled.kind).toBe("intent");
      if (polled.kind === "intent") {
        const res = stepSimulation(state, polled.intent);
        state = res.state;
        adapter.recordSimEvents(res.events);
      }
    }

    // Queue exhausted -> pause-on-think returns waiting and dispatches 2nd plan
    expect(adapter.pollIntent(state, state.tick)).toEqual({ kind: "waiting" });
    expect(transport.requests).toHaveLength(2);
    // Recorded SimEvents (including bubblePushed) were sent in 2nd snapshot
    const secondSnapshot = transport.requests[1]?.snapshot;
    expect(
      secondSnapshot?.recentEvents.some((e) => e.type === "bubblePushed"),
    ).toBe(true);

    await adapter.waitForPendingDecision();
    // Request Single Decision Step: finishes current 2-tick plan then pauses
    adapter.stepDecision();
    for (let i = 0; i < 2; i += 1) {
      const polled = adapter.pollIntent(state, state.tick);
      expect(polled.kind).toBe("intent");
      if (polled.kind === "intent") {
        state = stepSimulation(state, polled.intent).state;
      }
    }
    expect(adapter.pollIntent(state, state.tick)).toEqual({ kind: "waiting" });
    expect(adapter.getTelemetry().status).toBe("paused");
    // No 3rd request dispatched while paused after Single Decision Step
    expect(transport.requests).toHaveLength(2);
    expect(snapshots.some((s) => s.status === "thinking")).toBe(true);

    // Step 1 more decision while paused: executes 1 decision and pauses again
    adapter.stepDecision();
    expect(adapter.pollIntent(state, state.tick)).toEqual({ kind: "waiting" });
    await adapter.waitForPendingDecision();
    expect(transport.requests).toHaveLength(3);
    for (let i = 0; i < 2; i += 1) {
      const polled = adapter.pollIntent(state, state.tick);
      expect(polled.kind).toBe("intent");
      if (polled.kind === "intent") {
        state = stepSimulation(state, polled.intent).state;
      }
    }
    expect(adapter.pollIntent(state, state.tick)).toEqual({ kind: "waiting" });
    expect(adapter.getTelemetry().status).toBe("paused");
    expect(transport.requests).toHaveLength(3);

    adapter.dispose();
    expect(adapter.getTelemetry().status).toBe("stopped");
  });

  it("executes Plans faithfully with zero hardcoded danger interrupts or pathfinding overrides", async () => {
    // Corralled urchin along row y=6 (# at y=5 and y=7, # at x=12) so walking right collides
    const level: ClassicLevelDefinition = {
      ...makeOpenTestLevel(),
      grid: arenaGrid([
        "",
        "",
        "",
        "",
        "",
        ".........###",
        "......cP....#",
        ".........###",
      ]),
      enemies: [{ archetype: "urchin", x: 11, y: 6 }],
    };

    let state = createInitialRunState([level], { mode: "classic", seed: 2 });
    const transport = new MockAgentTransport({
      responses: [
        {
          thought: "Walk straight right toward the enemy without dodging",
          actions: [{ action: "move", dir: "right", amount: 5 }],
        },
      ],
    });
    const adapter = new AgentRunAdapter({ transport });
    adapter.start(state);

    expect(adapter.pollIntent(state, state.tick)).toEqual({ kind: "waiting" });
    await adapter.waitForPendingDecision();

    // Adapter keeps returning { move: "right", push: false } until Pip dies (phase !== "playing")
    let died = false;
    for (let i = 0; i < 60; i += 1) {
      const polled = adapter.pollIntent(state, state.tick);
      if (state.phase === "playing") {
        expect(polled).toEqual({
          kind: "intent",
          intent: { move: "right", push: false },
        });
      }
      if (polled.kind === "intent") {
        const res = stepSimulation(state, polled.intent);
        state = res.state;
        adapter.recordSimEvents(res.events);
        if (res.events.some((e) => e.type === "pipDied")) {
          died = true;
          break;
        }
      }
    }

    expect(died).toBe(true);
    expect(state.phase).toBe("player_dying");
    // Prior plan was invalidated on death / non-playing phase
    expect(adapter.getTelemetry().queuedIntentsRemaining).toBe(0);
  });

  it("supports Arcade Live non-blocking prefetch and discards stale responses on phase or level changes", async () => {
    const level1 = makeOpenTestLevel({ levelClearTicks: 0 });
    const level2: ClassicLevelDefinition = {
      ...makeOpenTestLevel({ levelClearTicks: 0 }),
      id: "agent-test-level-2",
      order: 2,
    };

    let state = createInitialRunState([level1, level2], {
      mode: "classic",
      seed: 3,
    });

    let resolveDeferred!: (plan: AgentPlan) => void;
    let callCount = 0;
    const transport = new MockAgentTransport({
      handler: (_req, idx) => {
        callCount = idx + 1;
        if (idx === 0) {
          return {
            thought: "Move right 2 tiles",
            actions: [{ action: "move", dir: "right", amount: 2 }],
          };
        }
        return new Promise((resolve) => {
          resolveDeferred = resolve;
        });
      },
    });

    const adapter = new AgentRunAdapter({
      transport,
      pacing: "arcade_live",
      prefetchThresholdTicks: 6,
    });
    adapter.start(state);

    // Tick 0 in Arcade Live dispatches request and immediately emits neutral wait (never blocks ticks!)
    const firstPoll = adapter.pollIntent(state, state.tick);
    expect(firstPoll).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    expect(adapter.getTelemetry().status).toBe("thinking");
    await adapter.waitForPendingDecision();

    // Run until prefetch triggers (at <= 6 ticks remaining)
    for (let i = 0; i < 20; i += 1) {
      const polled = adapter.pollIntent(state, state.tick);
      expect(polled.kind).toBe("intent");
      if (polled.kind === "intent") {
        state = stepSimulation(state, polled.intent).state;
      }
    }
    await Promise.resolve();
    expect(callCount).toBe(2);

    // Simulate phase changing away from playing (Pip died) before slow response #2 resolves!
    const dyingState: RunState = {
      ...state,
      phase: "player_dying",
    };
    const duringDying = adapter.pollIntent(dyingState, dyingState.tick);
    expect(duringDying).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });

    // Resolve the stale in-flight plan #2 AFTER phase changed
    resolveDeferred({
      thought: "Stale plan from prior life",
      actions: [{ action: "push", dir: "up", amount: 1 }],
    });
    await adapter.waitForPendingDecision();
    expect(adapter.getTelemetry().thought).not.toBe(
      "Stale plan from prior life",
    );
    expect(adapter.getTelemetry().queuedIntentsRemaining).toBe(0);

    // Also test levelIndex change mid-flight in Arcade Live
    let resolveLevel1Stale!: (plan: AgentPlan) => void;
    const staleLevelTransport = new MockAgentTransport({
      handler: (_req, idx) => {
        if (idx === 0) {
          return new Promise((resolve) => {
            resolveLevel1Stale = resolve;
          });
        }
        return {
          thought: "Level 2 fresh plan",
          actions: [{ action: "wait", dir: "none", amount: 2 }],
        };
      },
    });
    const adapter2 = new AgentRunAdapter({
      transport: staleLevelTransport,
      pacing: "arcade_live",
    });
    adapter2.start(state);
    expect(adapter2.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });

    const level2State: RunState = {
      ...state,
      levelIndex: 1,
      phase: "playing",
    };
    expect(adapter2.pollIntent(level2State, level2State.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });

    resolveLevel1Stale({
      thought: "Stale level 1 plan",
      actions: [{ action: "move", dir: "left", amount: 3 }],
    });
    await adapter2.waitForPendingDecision();
    expect(adapter2.getTelemetry().thought).toBe("Level 2 fresh plan");
  });

  it("enforces USD budget caps, non-retryable auth halts, 5-strike circuit breaker, and timeouts", async () => {
    const level = makeOpenTestLevel();
    let state = createInitialRunState([level], { mode: "classic", seed: 1 });

    // 1) Non-retryable 401 halts immediately and refuses resume()
    const authFailTransport = new MockAgentTransport({
      responses: [
        {
          ok: false,
          retryable: false,
          status: 401,
          reason: "Invalid OpenRouter API key",
        },
      ],
    });
    const authAdapter = new AgentRunAdapter({ transport: authFailTransport });
    authAdapter.start(state);
    expect(authAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    await authAdapter.waitForPendingDecision();
    expect(authAdapter.getTelemetry().status).toBe("halted");
    expect(authAdapter.getTelemetry().requiresHumanTakeover).toBe(true);
    expect(authAdapter.getTelemetry().haltReason).toContain(
      "Invalid OpenRouter",
    );
    authAdapter.resume();
    authAdapter.stepDecision();
    expect(authAdapter.getTelemetry().status).toBe("halted");

    // 2) USD budget cap halts and supports raising maxRunUsd + resume()
    const costTransport = new MockAgentTransport({
      responses: [
        {
          ok: true,
          plan: {
            thought: "First action",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
          costUsd: 0.05,
          latencyMs: 10,
        },
      ],
    });
    const budgetAdapter = new AgentRunAdapter({
      transport: costTransport,
      maxRunUsd: 0.05,
    });
    budgetAdapter.start(state);
    expect(budgetAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    await budgetAdapter.waitForPendingDecision();
    // Execute the 1 wait tick we paid $0.05 for
    expect(budgetAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    // Next poll sees spentUsd (0.05) >= maxRunUsd (0.05) -> halts without calling transport
    expect(budgetAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    expect(costTransport.requests).toHaveLength(1);
    expect(budgetAdapter.getTelemetry().status).toBe("halted");
    expect(budgetAdapter.getTelemetry().requiresHumanTakeover).toBe(true);

    // Raise cap and resume
    budgetAdapter.setMaxRunUsd(0.15);
    budgetAdapter.resume();
    expect(budgetAdapter.getTelemetry().status).toBe("idle");
    expect(budgetAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    await budgetAdapter.waitForPendingDecision();
    expect(costTransport.requests).toHaveLength(2);

    // 3) 5-strike consecutive failure circuit breaker degrades strikes 1..4 to neutral wait and pauses on strike 5
    const flakyTransport = new MockAgentTransport({
      responses: [
        { ok: false, retryable: true, reason: "Malformed JSON 1" },
        { ok: false, retryable: true, reason: "Malformed JSON 2" },
        { ok: false, retryable: true, reason: "Malformed JSON 3" },
        { ok: false, retryable: true, reason: "Malformed JSON 4" },
        { ok: false, retryable: true, reason: "Malformed JSON 5" },
      ],
    });
    const flakyAdapter = new AgentRunAdapter({ transport: flakyTransport });
    flakyAdapter.start(state);

    for (let strike = 1; strike <= 4; strike += 1) {
      expect(flakyAdapter.pollIntent(state, state.tick)).toEqual({
        kind: "waiting",
      });
      await flakyAdapter.waitForPendingDecision();
      expect(flakyAdapter.getTelemetry().consecutiveFailures).toBe(strike);
      // 1-tick neutral wait fallback
      const fallback = flakyAdapter.pollIntent(state, state.tick);
      expect(fallback).toEqual({
        kind: "intent",
        intent: { move: null, push: false },
      });
      state = stepSimulation(state, { move: null, push: false }).state;
    }

    // Strike 5 triggers automatic pause & human takeover prompt
    expect(flakyAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    await flakyAdapter.waitForPendingDecision();
    expect(flakyAdapter.getTelemetry().consecutiveFailures).toBe(5);
    expect(flakyAdapter.getTelemetry().status).toBe("halted");
    expect(flakyAdapter.getTelemetry().requiresHumanTakeover).toBe(true);
    expect(flakyAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    expect(flakyTransport.requests).toHaveLength(5);

    // Calling pause() after 5-strike circuit breaker preserves "halted" status
    flakyAdapter.pause();
    expect(flakyAdapter.getTelemetry().status).toBe("halted");

    // Resume resets strike counter
    flakyAdapter.resume();
    expect(flakyAdapter.getTelemetry().consecutiveFailures).toBe(0);
    expect(flakyAdapter.getTelemetry().status).toBe("idle");

    // 4) Per-request AbortController timeout triggers retryable failure strike
    const slowTransport = new MockAgentTransport({
      delayMs: 80,
      responses: [
        {
          thought: "Too slow",
          actions: [{ action: "wait", dir: "none", amount: 1 }],
        },
      ],
    });
    const timeoutAdapter = new AgentRunAdapter({
      transport: slowTransport,
      requestTimeoutMs: 10,
    });
    timeoutAdapter.start(state);
    expect(timeoutAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    await timeoutAdapter.waitForPendingDecision();
    expect(timeoutAdapter.getTelemetry().consecutiveFailures).toBe(1);
    expect(timeoutAdapter.getTelemetry().haltReason).toContain("aborted");
  });

  it("supports pause/resume/stop, config setters, terminal run phases, and Arcade Live plan promotion", async () => {
    const level = makeOpenTestLevel();
    const state = createInitialRunState([level], { mode: "classic", seed: 5 });

    const transport = new MockAgentTransport({
      responses: [
        {
          thought: "Plan 1",
          actions: [{ action: "wait", dir: "none", amount: 2 }],
        },
        {
          thought: "Plan 2",
          actions: [{ action: "move", dir: "left", amount: 1 }],
        },
      ],
    });

    const adapter = new AgentRunAdapter({
      transport,
      pacing: "arcade_live",
      prefetchThresholdTicks: 1,
    });
    adapter.start(state);

    // GLM cannot turn reasoning off; the choice comes back with another model.
    expect(adapter.getTelemetry().reasoningEffort).toBe("none");
    adapter.setModel("z-ai/glm-5.3-flash");
    expect(adapter.getTelemetry().reasoningEffort).toBe("low");
    adapter.setModel("openai/gpt-6-luna");
    expect(adapter.getTelemetry().reasoningEffort).toBe("none");

    adapter.setModel("z-ai/glm-5.3-flash");
    adapter.setReasoningEffort("medium");
    adapter.setStrategyPrompt("Stay near center");
    adapter.setPacing("arcade_live");
    expect(adapter.getTelemetry().model).toBe("z-ai/glm-5.3-flash");
    expect(adapter.getTelemetry().reasoningEffort).toBe("medium");

    // Initial Arcade Live poll + response 1
    adapter.pollIntent(state, state.tick);
    await adapter.waitForPendingDecision();
    // Tick 1 of Plan 1
    expect(adapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    // Tick 2 of Plan 1 (<= 1 remaining -> prefetches Plan 2!)
    expect(adapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    await adapter.waitForPendingDecision();
    // Plan 2 seamlessly promotes!
    expect(adapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: "left", push: false },
    });
    expect(adapter.getTelemetry().thought).toBe("Plan 2");

    // Pause & resume preserves remaining activePlan
    adapter.pause();
    expect(adapter.getTelemetry().status).toBe("paused");
    expect(adapter.pollIntent(state, state.tick)).toEqual({ kind: "waiting" });
    adapter.resume();
    expect(adapter.getTelemetry().status).toBe("executing");

    // Event buffer caps at latest 24 events and invalidates cleanly on runWon
    const capTransport = new MockAgentTransport({
      responses: [
        {
          thought: "Inspect capped events",
          actions: [{ action: "wait", dir: "none", amount: 1 }],
        },
      ],
    });
    const capAdapter = new AgentRunAdapter({ transport: capTransport });
    capAdapter.start(state);
    const manyEvents: SimEvent[] = Array.from({ length: 30 }, (_, idx) => ({
      type: "bubblePushBlocked",
      tick: idx,
      entityId: 1,
      kind: "bounce1",
      x: 1,
      y: 1,
      dir: "up",
    }));
    capAdapter.recordSimEvents(manyEvents);
    expect(capAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    const sentEvents = capTransport.requests[0]?.snapshot.recentEvents ?? [];
    expect(sentEvents).toHaveLength(24);
    expect(sentEvents[0]?.tick).toBe(6);
    expect(sentEvents[23]?.tick).toBe(29);
    await capAdapter.waitForPendingDecision();

    const wonState: RunState = { ...state, phase: "run_won" };
    expect(capAdapter.pollIntent(wonState, wonState.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    expect(capAdapter.getTelemetry().status).toBe("idle");

    adapter.stop();
    adapter.stop(); // idempotent stop
    expect(adapter.getTelemetry().status).toBe("stopped");
    adapter.pause();
    adapter.resume();
    adapter.stepDecision();
    expect(adapter.getTelemetry().status).toBe("stopped");

    // Also verify ACT1_CLASSIC_LEVELS boot compatibility
    const classicRun = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    adapter.start(classicRun);
    expect(adapter.pollIntent(classicRun, -1)).toEqual({ kind: "waiting" });
    expect(adapter.pollIntent(classicRun, 0)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
  });

  it("handles Arcade Live queuedNextPlan promotion, stepDecision, budget overrun, and throwing/invalid transport", async () => {
    const level = makeOpenTestLevel();
    const state = createInitialRunState([level], { mode: "classic", seed: 9 });

    // 1) queuedNextPlan promotion while activePlan still has remaining ticks + stepDecision in Arcade Live
    const promoTransport = new MockAgentTransport({
      responses: [
        {
          thought: "Plan A",
          actions: [{ action: "wait", dir: "none", amount: 3 }],
        },
        {
          thought: "Plan B",
          actions: [{ action: "move", dir: "right", amount: 1 }],
        },
      ],
    });
    const promoTelemetry: AgentTelemetrySnapshot[] = [];
    const promoAdapter = new AgentRunAdapter({
      transport: promoTransport,
      pacing: "arcade_live",
      prefetchThresholdTicks: 2,
      onTelemetry: (t) => promoTelemetry.push(t),
    });
    promoAdapter.start(state);

    promoAdapter.pollIntent(state, state.tick);
    await promoAdapter.waitForPendingDecision();
    // Consume tick 1 (3 -> 2 remaining)
    expect(promoAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    // Consume tick 2 (totalRemaining 2 <= 2 -> prefetches Plan B while tick 3 stays queued!)
    expect(promoAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    await promoAdapter.waitForPendingDecision();
    // Consume tick 3 of Plan A while Plan B sits in queuedNextPlan
    expect(promoAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    const telemetryCountBeforePromotion = promoTelemetry.length;
    // Next tick promotes queuedNextPlan (Plan B) and emits telemetry immediately!
    expect(promoAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: "right", push: false },
    });
    expect(promoAdapter.getTelemetry().thought).toBe("Plan B");
    expect(promoTelemetry.length).toBeGreaterThan(
      telemetryCountBeforePromotion,
    );
    expect(promoTelemetry[promoTelemetry.length - 1]).toMatchObject({
      status: "executing",
      thought: "Plan B",
      activeActionIndex: 0,
    });

    // stepDecision in Arcade Live completes Plan B and pauses cleanly
    promoAdapter.stepDecision();
    for (let i = 0; i < 11; i += 1) {
      expect(promoAdapter.pollIntent(state, state.tick).kind).toBe("intent");
    }
    expect(promoAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    expect(promoAdapter.getTelemetry().status).toBe("paused");

    // 2) Budget overrun (response cost > maxRunUsd) + stepDecision recovery after raising cap
    const overrunTransport = new MockAgentTransport({
      responses: [
        {
          ok: true,
          plan: {
            thought: "Too expensive",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
          costUsd: 0.05,
          latencyMs: 5,
        },
      ],
    });
    const overrunAdapter = new AgentRunAdapter({
      transport: overrunTransport,
      maxRunUsd: 0.01,
    });
    overrunAdapter.start(state);
    overrunAdapter.pollIntent(state, state.tick);
    await overrunAdapter.waitForPendingDecision();
    expect(overrunAdapter.getTelemetry().status).toBe("halted");
    // Cannot stepDecision while budget still exceeded
    overrunAdapter.stepDecision();
    expect(overrunAdapter.getTelemetry().status).toBe("halted");
    // Raise cap and recover via stepDecision
    overrunAdapter.setMaxRunUsd(0.2);
    overrunAdapter.stepDecision();
    expect(overrunAdapter.getTelemetry().status).toBe("idle");

    // 3) Non-positive maxRunUsd falls back to DEFAULT_MAX_RUN_USD, while Arcade Live halts once small positive budget is reached
    const nonPositiveAdapter = new AgentRunAdapter({
      transport: promoTransport,
      maxRunUsd: 0,
    });
    expect(nonPositiveAdapter.getTelemetry().maxRunUsd).toBe(
      DEFAULT_MAX_RUN_USD,
    );
    nonPositiveAdapter.setMaxRunUsd(-0.5);
    expect(nonPositiveAdapter.getTelemetry().maxRunUsd).toBe(
      DEFAULT_MAX_RUN_USD,
    );
    nonPositiveAdapter.setMaxRunUsd(Number.NaN);
    expect(nonPositiveAdapter.getTelemetry().maxRunUsd).toBe(
      DEFAULT_MAX_RUN_USD,
    );

    const exactCapTransport = new MockAgentTransport({
      responses: [
        {
          ok: true,
          plan: {
            thought: "Uses entire $0.01 cap",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
          costUsd: 0.01,
          latencyMs: 5,
        },
      ],
    });
    const smallCapAdapter = new AgentRunAdapter({
      transport: exactCapTransport,
      pacing: "arcade_live",
      maxRunUsd: 0.01,
    });
    smallCapAdapter.start(state);
    expect(smallCapAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    await smallCapAdapter.waitForPendingDecision();
    // Execute the 1 tick paid for by $0.01
    expect(smallCapAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    // Next poll sees spentUsd === maxRunUsd and halts without a 2nd transport call
    expect(smallCapAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    expect(smallCapAdapter.getTelemetry().status).toBe("halted");
    expect(smallCapAdapter.getTelemetry().requiresHumanTakeover).toBe(true);
    expect(exactCapTransport.requests).toHaveLength(1);

    // 4) Custom transport throwing synchronously & returning unvalidated plan object
    const throwingAdapter = new AgentRunAdapter({
      transport: {
        requestPlan: () => Promise.reject(new Error("Unexpected crash")),
      },
    });
    throwingAdapter.start(state);
    throwingAdapter.pollIntent(state, state.tick);
    await throwingAdapter.waitForPendingDecision();
    expect(throwingAdapter.getTelemetry().consecutiveFailures).toBe(1);

    const badPlanAdapter = new AgentRunAdapter({
      transport: {
        requestPlan: () =>
          Promise.resolve({
            ok: true,
            plan: { thought: "bad", actions: [] },
            costUsd: 0,
            latencyMs: 1,
          }),
      },
    });
    badPlanAdapter.start(state);
    badPlanAdapter.pollIntent(state, state.tick);
    await badPlanAdapter.waitForPendingDecision();
    expect(badPlanAdapter.getTelemetry().consecutiveFailures).toBe(1);

    // 5) Retryable prefetch failure in Arcade Live queues neutral fallback into queuedNextPlan
    const arcadeFlakyTransport = new MockAgentTransport({
      responses: [
        {
          thought: "Initial 3-tick wait",
          actions: [{ action: "wait", dir: "none", amount: 3 }],
        },
        { ok: false, retryable: true, reason: "Prefetch glitch" },
      ],
    });
    const arcadeFlaky = new AgentRunAdapter({
      transport: arcadeFlakyTransport,
      pacing: "arcade_live",
      prefetchThresholdTicks: 2,
    });
    arcadeFlaky.start(state);
    arcadeFlaky.pollIntent(state, state.tick);
    await arcadeFlaky.waitForPendingDecision();
    expect(arcadeFlaky.pollIntent(state, state.tick).kind).toBe("intent");
    expect(arcadeFlaky.pollIntent(state, state.tick).kind).toBe("intent");
    await arcadeFlaky.waitForPendingDecision();
    expect(arcadeFlaky.getTelemetry().consecutiveFailures).toBe(1);
    expect(arcadeFlaky.getTelemetry().queuedIntentsRemaining).toBe(2);

    // Direct levelIndex change while playing clears active plans and buffered events
    arcadeFlaky.recordSimEvents([
      {
        type: "bubblePushBlocked",
        tick: 1,
        entityId: 1,
        kind: "bounce1",
        x: 1,
        y: 1,
        dir: "up",
      },
    ]);
    const nextLevelPlaying: RunState = {
      ...state,
      levelIndex: 1,
      phase: "playing",
    };
    arcadeFlaky.pollIntent(nextLevelPlaying, nextLevelPlaying.tick);
    expect(arcadeFlaky.getTelemetry().queuedIntentsRemaining).toBe(0);
  });

  it("handles levelCleared->ready->playing buffer reset, budget precision/overrun, stale cost accrual, maxSession clamping, and status transitions", async () => {
    const level1 = makeOpenTestLevel({ readyTicks: 2 });
    const level2: ClassicLevelDefinition = {
      ...makeOpenTestLevel({ readyTicks: 2 }),
      id: "agent-test-level-2",
      order: 2,
    };
    const state = createInitialRunState([level1, level2], {
      mode: "classic",
      seed: 11,
      rulesOverrides: { readyTicks: 2 },
    });

    // 1) maxRunUsd is clamped to MAX_SESSION_USD (1.0)
    const clampedAdapter = new AgentRunAdapter({
      transport: new MockAgentTransport(),
      maxRunUsd: 5.0,
    });
    expect(clampedAdapter.getTelemetry().maxRunUsd).toBe(1.0);
    clampedAdapter.setMaxRunUsd(3.5);
    expect(clampedAdapter.getTelemetry().maxRunUsd).toBe(1.0);

    // 2) levelCleared -> ready (readyTicks > 0) -> playing clears prior level events and resets status to idle
    const levelClearTransport = new MockAgentTransport({
      responses: [
        {
          thought: "Level 1 plan",
          actions: [{ action: "wait", dir: "none", amount: 5 }],
        },
        {
          thought: "Level 2 plan",
          actions: [{ action: "wait", dir: "none", amount: 1 }],
        },
      ],
    });
    const telemetryLog: AgentTelemetrySnapshot[] = [];
    const levelAdapter = new AgentRunAdapter({
      transport: levelClearTransport,
      onTelemetry: (t) => telemetryLog.push(t),
    });
    levelAdapter.start(state);

    const playingL1: RunState = { ...state, phase: "playing" };
    levelAdapter.pollIntent(playingL1, playingL1.tick);
    await levelAdapter.waitForPendingDecision();
    expect(levelAdapter.getTelemetry().status).toBe("executing");

    // Transition to level_clear resets status to "idle" and clears active execution
    const beforeInvalidateCount = telemetryLog.length;
    levelAdapter.recordSimEvents([
      {
        type: "levelCleared",
        tick: 10,
        levelId: "agent-test-level",
        timeBonus: 500,
        score: 500,
      },
    ]);
    expect(levelAdapter.getTelemetry().status).toBe("idle");
    expect(telemetryLog.length).toBeGreaterThan(beforeInvalidateCount);
    expect(telemetryLog[telemetryLog.length - 1]?.status).toBe("idle");

    // Advance to levelIndex 1 in "ready" phase (readyTicks > 0), then transition to "playing"
    const readyL2: RunState = {
      ...state,
      levelIndex: 1,
      levelId: "agent-test-level-2",
      phase: "ready",
    };
    expect(levelAdapter.pollIntent(readyL2, readyL2.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });

    const playingL2: RunState = { ...readyL2, phase: "playing" };
    expect(levelAdapter.pollIntent(playingL2, playingL2.tick)).toEqual({
      kind: "waiting",
    });
    await levelAdapter.waitForPendingDecision();
    // Stale levelCleared event from level 1 did NOT leak into level 2's first snapshot!
    expect(levelClearTransport.requests[1]?.snapshot.recentEvents).toEqual([]);

    // 3) Arcade Live with spentUsd >= maxRunUsd preserves activePlan until exhausted, and IEEE-754 0.05*3 does not false-trigger overrun
    const ieeeTransport = new MockAgentTransport({
      responses: [
        {
          ok: true,
          plan: {
            thought: "Step 1",
            actions: [{ action: "wait", dir: "none", amount: 2 }],
          },
          costUsd: 0.05,
          latencyMs: 5,
        },
        {
          ok: true,
          plan: {
            thought: "Step 2",
            actions: [{ action: "wait", dir: "none", amount: 2 }],
          },
          costUsd: 0.05,
          latencyMs: 5,
        },
        {
          ok: true,
          plan: {
            thought: "Step 3 (hits 0.15 exactly)",
            actions: [{ action: "wait", dir: "none", amount: 4 }],
          },
          costUsd: 0.05,
          latencyMs: 5,
        },
      ],
    });
    const ieeeAdapter = new AgentRunAdapter({
      transport: ieeeTransport,
      pacing: "arcade_live",
      prefetchThresholdTicks: 2,
      maxRunUsd: 0.15,
    });
    ieeeAdapter.start(playingL1);
    // Call 1 ($0.05)
    ieeeAdapter.pollIntent(playingL1, 0);
    await ieeeAdapter.waitForPendingDecision();
    expect(ieeeAdapter.pollIntent(playingL1, 1).kind).toBe("intent");
    await ieeeAdapter.waitForPendingDecision(); // Call 2 prefetched ($0.10)
    expect(ieeeAdapter.pollIntent(playingL1, 2).kind).toBe("intent");
    expect(ieeeAdapter.pollIntent(playingL1, 3).kind).toBe("intent"); // Promotes Step 2 (tick 1 of 2)
    expect(ieeeAdapter.pollIntent(playingL1, 4).kind).toBe("intent"); // Dispatches Call 3 prefetch + consumes tick 2 of Step 2
    await ieeeAdapter.waitForPendingDecision(); // Call 3 settled ($0.15000000000000002)
    // IEEE-754 sum 0.05+0.05+0.05 did NOT trigger overrun; Step 3 promotes & runs all 4 ticks!
    expect(ieeeAdapter.getTelemetry().status).toBe("executing");
    expect(ieeeAdapter.pollIntent(playingL1, 5).kind).toBe("intent");
    expect(ieeeAdapter.getTelemetry().thought).toBe(
      "Step 3 (hits 0.15 exactly)",
    );
    // Remaining 3 ticks of Step 3 run cleanly without halting or dispatching a 4th call!
    expect(ieeeAdapter.pollIntent(playingL1, 6).kind).toBe("intent");
    expect(ieeeAdapter.pollIntent(playingL1, 7).kind).toBe("intent");
    expect(ieeeAdapter.pollIntent(playingL1, 8).kind).toBe("intent");
    // Now Step 3 is exhausted -> halts cleanly without calling transport a 4th time
    expect(ieeeAdapter.pollIntent(playingL1, 9)).toEqual({ kind: "waiting" });
    expect(ieeeAdapter.getTelemetry().status).toBe("halted");
    expect(ieeeTransport.requests).toHaveLength(3);
    // Outbound request.maxRunUsd shrinks with remaining budget on every call
    expect(ieeeTransport.requests.map((r) => r.maxRunUsd)).toEqual([
      0.15, 0.1, 0.05,
    ]);
    for (const req of ieeeTransport.requests) {
      expect(AgentPlanRequestSchema.safeParse(req).success).toBe(true);
    }

    // 4) Stale ok: true response within active Run still accrues costUsd; invalid costUsd fails closed; overrun preserves eventBuffer
    let resolveStalePaid!: (res: {
      ok: true;
      plan: AgentPlan;
      costUsd: number;
      latencyMs: number;
    }) => void;
    const staleCostAdapter = new AgentRunAdapter({
      transport: {
        requestPlan: () =>
          new Promise((resolve) => {
            resolveStalePaid = resolve;
          }),
      },
      pacing: "arcade_live",
      maxRunUsd: 0.2,
    });
    staleCostAdapter.start(playingL1);
    staleCostAdapter.pollIntent(playingL1, 0);
    // Pause while request is in flight -> makes response stale (same Run)
    staleCostAdapter.pause();
    resolveStalePaid({
      ok: true,
      plan: {
        thought: "Stale paid plan",
        actions: [{ action: "wait", dir: "none", amount: 1 }],
      },
      costUsd: 0.04,
      latencyMs: 10,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(staleCostAdapter.getTelemetry().spentUsd).toBeCloseTo(0.04, 6);
    expect(staleCostAdapter.getTelemetry().thought).toBe("");

    // Invalid negative costUsd fails closed (non-retryable)
    const negativeCostAdapter = new AgentRunAdapter({
      transport: {
        requestPlan: () =>
          Promise.resolve({
            ok: true,
            plan: {
              thought: "Free?",
              actions: [{ action: "wait", dir: "none", amount: 1 }],
            },
            costUsd: -0.01,
            latencyMs: 5,
          }),
      },
    });
    negativeCostAdapter.start(playingL1);
    negativeCostAdapter.pollIntent(playingL1, 0);
    await negativeCostAdapter.waitForPendingDecision();
    expect(negativeCostAdapter.getTelemetry().status).toBe("halted");
    expect(negativeCostAdapter.getTelemetry().haltReason).toContain("cost");

    // Budget overrun preserves recentEvents instead of discarding them
    const overrunPreserveTransport = new MockAgentTransport({
      responses: [
        {
          ok: true,
          plan: {
            thought: "Over budget",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
          costUsd: 0.05,
          latencyMs: 5,
        },
        {
          ok: true,
          plan: {
            thought: "After budget raise",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
          costUsd: 0.01,
          latencyMs: 5,
        },
      ],
    });
    const overrunPreserveAdapter = new AgentRunAdapter({
      transport: overrunPreserveTransport,
      maxRunUsd: 0.01,
    });
    overrunPreserveAdapter.start(playingL1);
    overrunPreserveAdapter.recordSimEvents([
      {
        type: "bubblePushBlocked",
        tick: 1,
        entityId: 1,
        kind: "bounce1",
        x: 1,
        y: 1,
        dir: "up",
      },
    ]);
    overrunPreserveAdapter.pollIntent(playingL1, 0);
    await overrunPreserveAdapter.waitForPendingDecision();
    expect(overrunPreserveAdapter.getTelemetry().status).toBe("halted");
    overrunPreserveAdapter.setMaxRunUsd(0.2);
    overrunPreserveAdapter.resume();
    overrunPreserveAdapter.pollIntent(playingL1, 1);
    await overrunPreserveAdapter.waitForPendingDecision();
    expect(
      overrunPreserveTransport.requests[1]?.snapshot.recentEvents,
    ).toHaveLength(1);

    // 5) stepDecision cancels Arcade Live prefetch when activePlan has remaining intents and preserves "thinking" when already in-flight
    let resolveInFlight!: (res: AgentPlan) => void;
    const stepThinkingTransport = new MockAgentTransport({
      handler: (_req, idx) => {
        if (idx === 0) {
          return {
            thought: "First",
            actions: [{ action: "wait", dir: "none", amount: 3 }],
          };
        }
        return new Promise((resolve) => {
          resolveInFlight = resolve;
        });
      },
    });
    const stepThinkingAdapter = new AgentRunAdapter({
      transport: stepThinkingTransport,
      pacing: "arcade_live",
      prefetchThresholdTicks: 2,
    });
    stepThinkingAdapter.start(playingL1);
    stepThinkingAdapter.pollIntent(playingL1, 0);
    await stepThinkingAdapter.waitForPendingDecision();
    stepThinkingAdapter.pollIntent(playingL1, 1); // 3 -> 2
    stepThinkingAdapter.pollIntent(playingL1, 2); // triggers prefetch while 1 tick left
    // Calling stepDecision() while 1 tick left cancels the unneeded prefetch cleanly
    stepThinkingAdapter.stepDecision();
    expect(stepThinkingAdapter.getTelemetry().status).toBe("executing");
    // Finish last tick -> pauses cleanly without executing discarded prefetch
    expect(stepThinkingAdapter.pollIntent(playingL1, 3).kind).toBe("intent");
    expect(stepThinkingAdapter.pollIntent(playingL1, 4)).toEqual({
      kind: "waiting",
    });
    expect(stepThinkingAdapter.getTelemetry().status).toBe("paused");

    // Now test stepDecision() when activePlan is empty and inFlight is already running
    stepThinkingAdapter.resume();
    stepThinkingAdapter.pollIntent(playingL1, 4); // dispatches idx=2, status="thinking"
    expect(stepThinkingAdapter.getTelemetry().status).toBe("thinking");
    stepThinkingAdapter.stepDecision();
    expect(stepThinkingAdapter.getTelemetry().status).toBe("thinking");
    resolveInFlight({
      thought: "Completed single step",
      actions: [{ action: "wait", dir: "none", amount: 1 }],
    });
    await stepThinkingAdapter.waitForPendingDecision();
    expect(stepThinkingAdapter.pollIntent(playingL1, 4).kind).toBe("intent");
    expect(stepThinkingAdapter.pollIntent(playingL1, 5)).toEqual({
      kind: "waiting",
    });
    expect(stepThinkingAdapter.getTelemetry().status).toBe("paused");

    // 6) Failed requests with costUsd accrue spentUsd, shrink remaining maxRunUsd, fail closed on invalid costUsd, and halt on overrun
    const failedCostTransport = new MockAgentTransport({
      responses: [
        {
          ok: false,
          retryable: true,
          status: 500,
          reason: "Upstream error with cost",
          costUsd: 0.005,
        },
        {
          ok: true,
          plan: {
            thought: "After billed failure",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
          costUsd: 0.005,
          latencyMs: 5,
        },
        {
          ok: false,
          retryable: true,
          status: 502,
          reason: "Expensive failure overrun",
          costUsd: 0.05,
        },
      ],
    });
    const failedCostAdapter = new AgentRunAdapter({
      transport: failedCostTransport,
      maxRunUsd: 0.05,
    });
    failedCostAdapter.start(playingL1);
    failedCostAdapter.pollIntent(playingL1, 0);
    await failedCostAdapter.waitForPendingDecision();
    expect(failedCostAdapter.getTelemetry().consecutiveFailures).toBe(1);
    expect(failedCostAdapter.getTelemetry().spentUsd).toBeCloseTo(0.005, 9);
    // Execute 1 fallback neutral tick, then next request carries remaining budget 0.045
    expect(failedCostAdapter.pollIntent(playingL1, 1).kind).toBe("intent");
    failedCostAdapter.pollIntent(playingL1, 2);
    expect(failedCostTransport.requests[1]?.maxRunUsd).toBe(0.045);
    await failedCostAdapter.waitForPendingDecision();
    expect(failedCostAdapter.pollIntent(playingL1, 3).kind).toBe("intent");
    // Dispatch 3rd call (remaining budget 0.04) -> failure reports $0.05 cost -> budget overrun halts immediately
    failedCostAdapter.pollIntent(playingL1, 4);
    expect(failedCostTransport.requests[2]?.maxRunUsd).toBe(0.04);
    await failedCostAdapter.waitForPendingDecision();
    expect(failedCostAdapter.getTelemetry().status).toBe("halted");
    expect(failedCostAdapter.getTelemetry().requiresHumanTakeover).toBe(true);
    expect(failedCostAdapter.getTelemetry().spentUsd).toBeCloseTo(0.06, 9);
    expect(failedCostAdapter.getTelemetry().haltReason).toContain("budget cap");

    // Failed result with invalid negative costUsd fails closed
    const badFailureCostAdapter = new AgentRunAdapter({
      transport: {
        requestPlan: (): Promise<AgentPlanResult> =>
          Promise.resolve({
            ok: false,
            retryable: true,
            reason: "Bogus negative failure cost",
            costUsd: -0.01,
          }),
      },
    });
    badFailureCostAdapter.start(playingL1);
    badFailureCostAdapter.pollIntent(playingL1, 0);
    await badFailureCostAdapter.waitForPendingDecision();
    expect(badFailureCostAdapter.getTelemetry().status).toBe("halted");
    expect(badFailureCostAdapter.getTelemetry().haltReason).toContain("cost");

    // Stale failure with costUsd after pause still accrues spentUsd
    let resolveStaleFail!: (res: AgentPlanResult) => void;
    const staleFailAdapter = new AgentRunAdapter({
      transport: {
        requestPlan: () =>
          new Promise((resolve) => {
            resolveStaleFail = resolve;
          }),
      },
      pacing: "arcade_live",
      maxRunUsd: 0.1,
    });
    staleFailAdapter.start(playingL1);
    staleFailAdapter.pollIntent(playingL1, 0);
    staleFailAdapter.pause();
    resolveStaleFail({
      ok: false,
      retryable: true,
      status: 500,
      reason: "Slow billed failure",
      costUsd: 0.02,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(staleFailAdapter.getTelemetry().spentUsd).toBeCloseTo(0.02, 9);
  });

  it("halts on invalid cost metadata even when the response is stale", async () => {
    const level = ACT1_CLASSIC_LEVELS;
    const playing = createInitialRunState(level, {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    let resolvePlan!: (res: AgentPlanResult) => void;
    const adapter = new AgentRunAdapter({
      transport: {
        requestPlan: () =>
          new Promise((resolve) => {
            resolvePlan = resolve;
          }),
      },
    });
    adapter.start(playing);
    adapter.pollIntent(playing, 0);
    const pending = adapter.waitForPendingDecision();
    adapter.pause();
    resolvePlan({
      ok: true,
      plan: {
        thought: "Cost unknown",
        actions: [{ action: "wait", dir: "none", amount: 1 }],
      },
      costUsd: Number.NaN,
      latencyMs: 5,
    });
    await pending;

    expect(adapter.getTelemetry()).toMatchObject({
      status: "halted",
      haltReason: "Invalid agent cost metadata.",
      requiresHumanTakeover: true,
      spentUsd: 0,
    });
    adapter.resume();
    expect(adapter.getTelemetry().status).toBe("halted");
  });

  describe("Step in Arcade Live", () => {
    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    const waitPlan = (thought: string): AgentPlan => ({
      thought,
      actions: [{ action: "wait", dir: "none", amount: 3 }],
    });

    /** Play the first Plan up to this Tick, with the second answer already in, and pause. */
    async function pauseInFirstPlan(
      second: AgentPlan | AgentPlanResult,
      ticksPlayed: number,
    ) {
      const transport = new MockAgentTransport({
        responses: [waitPlan("first"), second, waitPlan("third")],
      });
      const adapter = new AgentRunAdapter({ transport, pacing: "arcade_live" });
      let tick = 0;
      const poll = async (): Promise<string> => {
        const { kind } = adapter.pollIntent(state, tick);
        tick += 1;
        await adapter.waitForPendingDecision();
        return kind;
      };
      adapter.start(state);
      await poll();
      for (let i = 0; i < ticksPlayed; i += 1) await poll();
      expect(adapter.getTelemetry().thought).toBe("first");
      expect(transport.requests).toHaveLength(2);
      adapter.pause();
      return { adapter, transport, poll };
    }

    it("plays only the waiting Plan when the first one is over", async () => {
      const { adapter, transport, poll } = await pauseInFirstPlan(
        waitPlan("second"),
        3,
      );
      adapter.stepDecision();
      for (let i = 0; i < 3; i += 1) expect(await poll()).toBe("intent");
      expect(adapter.getTelemetry().thought).toBe("second");
      expect(await poll()).toBe("waiting");
      expect(adapter.getTelemetry().status).toBe("paused");
      expect(transport.requests).toHaveLength(2);
    });

    it("keeps the waiting Plan while it finishes the first one", async () => {
      const { adapter, transport, poll } = await pauseInFirstPlan(
        waitPlan("second"),
        2,
      );
      adapter.stepDecision();
      expect(await poll()).toBe("intent");
      expect(await poll()).toBe("waiting");
      expect(adapter.getTelemetry()).toMatchObject({
        status: "paused",
        thought: "first",
        queuedIntentsRemaining: 3,
      });

      adapter.stepDecision();
      expect(await poll()).toBe("intent");
      expect(adapter.getTelemetry().thought).toBe("second");
      expect(transport.requests).toHaveLength(2);
    });

    it("asks for a Decision instead of playing the wait after a failed request", async () => {
      const { adapter, transport, poll } = await pauseInFirstPlan(
        { ok: false, retryable: true, reason: "Busy." },
        3,
      );
      adapter.stepDecision();
      await poll();
      expect(transport.requests).toHaveLength(3);
      for (let i = 0; i < 3; i += 1) expect(await poll()).toBe("intent");
      expect(adapter.getTelemetry().thought).toBe("third");
      expect(await poll()).toBe("waiting");
      expect(transport.requests).toHaveLength(3);
    });
  });

  it("keeps a fatal halt when a cancelled request later goes over the budget", async () => {
    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    const telemetry: AgentTelemetrySnapshot[] = [];
    const answers: ((result: AgentPlanResult) => void)[] = [];
    const adapter = new AgentRunAdapter({
      transport: {
        requestPlan: () =>
          new Promise((resolve) => {
            answers.push(resolve);
          }),
      },
      maxRunUsd: 0.1,
      onTelemetry: (snapshot) => telemetry.push(snapshot),
    });
    adapter.start(state);
    adapter.pollIntent(state, 0);
    const cancelled = adapter.waitForPendingDecision();
    adapter.pause();
    adapter.resume();
    adapter.pollIntent(state, 1);
    const refused = adapter.waitForPendingDecision();
    answers[1]?.({ ok: false, retryable: false, reason: "Key rejected." });
    await refused;
    answers[0]?.({
      ok: false,
      retryable: true,
      reason: "aborted",
      costUsd: 0.2,
    });
    await cancelled;
    expect(telemetry.at(-1)).toMatchObject({
      haltReason: "Key rejected.",
      spentUsd: 0.2,
    });

    adapter.setMaxRunUsd(0.5);
    adapter.resume();
    expect(adapter.getTelemetry()).toMatchObject({
      status: "halted",
      haltReason: "Key rejected.",
      spentUsd: 0.2,
    });
  });
});
