import { describe, expect, it } from "vitest";

import {
  ACT1_CLASSIC_LEVELS,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  AgentRunAdapter,
  MockAgentTransport,
  createInitialRunState,
  stepSimulation,
  type AgentPlan,
  type AgentTelemetrySnapshot,
  type ClassicLevelDefinition,
  type RunState,
  type SimEvent,
} from "../../src/index.js";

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
    grid: [
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "......cP.......",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ],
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
      grid: [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".........###...",
        "......cP....#..",
        ".........###...",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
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

    // Event buffer caps cleanly and invalidates on runWon / gameOver
    const manyEvents: SimEvent[] = Array.from({ length: 30 }, (_, idx) => ({
      type: "bubblePushBlocked",
      tick: idx,
      entityId: 1,
      kind: "bounce1",
      x: 1,
      y: 1,
      dir: "up",
    }));
    adapter.recordSimEvents(manyEvents);

    const wonState: RunState = { ...state, phase: "run_won" };
    expect(adapter.pollIntent(wonState, wonState.tick)).toEqual({
      kind: "intent",
      intent: { move: null, push: false },
    });
    expect(adapter.getTelemetry().status).toBe("idle");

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
    const promoAdapter = new AgentRunAdapter({
      transport: promoTransport,
      pacing: "arcade_live",
      prefetchThresholdTicks: 2,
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
    // Next tick promotes queuedNextPlan (Plan B)!
    expect(promoAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "intent",
      intent: { move: "right", push: false },
    });
    expect(promoAdapter.getTelemetry().thought).toBe("Plan B");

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

    // 3) Zero budget in Arcade Live halts immediately on initial dispatch
    const zeroBudgetAdapter = new AgentRunAdapter({
      transport: promoTransport,
      pacing: "arcade_live",
      maxRunUsd: 0,
    });
    zeroBudgetAdapter.start(state);
    expect(zeroBudgetAdapter.pollIntent(state, state.tick)).toEqual({
      kind: "waiting",
    });
    expect(zeroBudgetAdapter.getTelemetry().status).toBe("halted");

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
});
