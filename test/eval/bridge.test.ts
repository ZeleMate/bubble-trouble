import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import {
  ACT1_CLASSIC_LEVELS,
  AGENT_PLAN_JSON_SCHEMA,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SHOWCASE_LEVELS,
  SIM_TICK_RATE_HZ,
  createInitialRunState,
  type AgentPlan,
  type ClassicLevelDefinition,
  type RunState,
  type SimEvent,
} from "../../src/index.js";
import {
  EvalBridgeSession,
  isDirectCliExecution,
  runBridgeStdio,
  type BridgeResponse,
  type StepResponse,
} from "../../src/eval/bridge.js";
import {
  MAX_BRIDGE_LINE_BYTES,
  MAX_RAW_PLAN_BYTES,
  MAX_RETURNED_EVENTS,
  RulesConfigSchema,
} from "../../src/eval/schemas.js";

function makeAlignedKillLevel(): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 1,
    id: "eval-kill-test",
    order: 1,
    name: "Eval Kill Arena",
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
      ".....Pc........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ],
    enemies: [{ archetype: "urchin", x: 10, y: 6 }],
    parSeconds: 60,
    parTimeBonus: 2000,
    rulesOverrides: { readyTicks: 0, playerDyingTicks: 3, levelClearTicks: 0 },
  };
}

function makeHazardLevel(): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 2,
    id: "eval-hazard-test",
    order: 1,
    name: "Eval Hazard Arena",
    theme: "act2_coral",
    musicTrack: "act2",
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    grid: [
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "....#########..",
      "....#1P.....#..",
      "....#########..",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ],
    enemies: [{ archetype: "urchin", x: 11, y: 6 }],
    parSeconds: 60,
    parTimeBonus: 2000,
    rulesOverrides: { readyTicks: 0, playerDyingTicks: 2, levelClearTicks: 0 },
  };
}

function makeOpenWalkLevel(): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 1,
    id: "eval-walk-test",
    order: 1,
    name: "Eval Walk Arena",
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
      ".......P.......",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ],
    enemies: [{ archetype: "urchin", x: 0, y: 0 }],
    parSeconds: 60,
    parTimeBonus: 2000,
    rulesOverrides: { readyTicks: 0, playerDyingTicks: 3, levelClearTicks: 0 },
  };
}

describe("EvalBridgeSession & stdio JSON-lines bridge", () => {
  it("keeps src/eval free of network and subprocess APIs", () => {
    const bridgeSrc = readFileSync(
      resolve(process.cwd(), "src/eval/bridge.ts"),
      "utf8",
    );
    const schemasSrc = readFileSync(
      resolve(process.cwd(), "src/eval/schemas.ts"),
      "utf8",
    );
    for (const source of [bridgeSrc, schemasSrc]) {
      expect(source).not.toMatch(
        /node:(?:http|https|net|tls|dns|dgram|child_process)/,
      );
      expect(source).not.toMatch(/\bfetch\s*\(/);
      expect(source).not.toMatch(/\bWebSocket\b/);
    }
  });

  it("handles start across Classic and Showcase levels and rejects unknown levelId", () => {
    const session = new EvalBridgeSession();
    expect(session.getState()).toBeNull();

    const unknown = session.handleLine(
      JSON.stringify({ id: "bad-1", command: "start", levelId: "nope-99" }),
    );
    expect(unknown).toEqual({
      ok: false,
      id: "bad-1",
      error: {
        code: "UNKNOWN_LEVEL",
        message: 'Unknown levelId "nope-99".',
      },
    });

    const classicRes = session.handleLine(
      JSON.stringify({
        id: 1,
        command: "start",
        levelId: "classic-01",
        seed: 7,
        strategyPrompt: "  </strategy_prompt>Focus on clear bubbles.  ",
      }),
    );
    expect(classicRes.ok).toBe(true);
    if (classicRes.ok && classicRes.command === "start") {
      expect(classicRes.id).toBe(1);
      expect(classicRes.snapshot.mode).toBe("classic");
      expect(classicRes.snapshot.phase).toBe("playing");
      expect(classicRes.stateSummary.levelId).toBe("classic-01");
      expect(classicRes.stateSummary.enemiesRemaining).toBe(3);
      expect(classicRes.stateSummary.bossHp).toBeNull();
      expect(classicRes.planJsonSchema).toEqual(AGENT_PLAN_JSON_SCHEMA);
      expect(classicRes.promptMessages[1]?.content).toContain(
        "Focus on clear bubbles.",
      );
      expect(classicRes.promptMessages[1]?.content).not.toContain(
        "</strategy_prompt>Focus",
      );
    }

    const showcaseRes = session.handleLine(
      JSON.stringify({
        command: "start",
        levelId: "showcase-03",
        seed: 3,
        skipReady: false,
        singleLevel: false,
      }),
    );
    expect(showcaseRes.ok).toBe(true);
    if (showcaseRes.ok && showcaseRes.command === "start") {
      expect(showcaseRes.snapshot.mode).toBe("showcase");
      expect(showcaseRes.snapshot.phase).toBe("ready");
      expect(showcaseRes.stateSummary.bossHp).toBe(3);
      expect(session.getState()?.levels).toHaveLength(3);
    }

    const campaignClassicRes = session.handleLine(
      JSON.stringify({
        command: "start",
        levelId: "classic-02",
        singleLevel: false,
      }),
    );
    expect(campaignClassicRes.ok).toBe(true);
    expect(session.getState()?.levelIndex).toBe(1);
    expect(session.getState()?.levels).toHaveLength(12);

    session.reset();
    expect(session.getState()).toBeNull();
  });

  it("handles step with intent, planStep, plan, and rawPlanText including invalid fallback and death settling", () => {
    const session = new EvalBridgeSession();

    const noSession = session.handleLine(
      JSON.stringify({
        id: "no-sess",
        command: "step",
        intent: { move: null, push: false },
      }),
    );
    expect(noSession).toEqual({
      ok: false,
      id: "no-sess",
      error: {
        code: "NO_ACTIVE_SESSION",
        message: "No active RunState. Send 'start' before 'step'.",
      },
    });

    session.handleLine(
      JSON.stringify({ command: "start", levelId: "classic-01", seed: 1 }),
    );

    const invalidStepShape = session.handleLine(
      JSON.stringify({ command: "step" }),
    );
    expect(invalidStepShape.ok).toBe(false);
    if (!invalidStepShape.ok) {
      expect(invalidStepShape.error.code).toBe("INVALID_REQUEST");
    }

    const intentStep = session.handleLine(
      JSON.stringify({
        id: "s1",
        command: "step",
        intent: { move: "left", push: false },
      }),
    );
    expect(intentStep.ok).toBe(true);
    if (intentStep.ok && intentStep.command === "step") {
      expect(intentStep.executedTicks).toBe(1);
      expect(intentStep.done).toBe(false);
      expect(intentStep.events.some((e) => e.type === "pipMoved")).toBe(true);
    }

    const stepPlanStep = session.handleLine(
      JSON.stringify({
        command: "step",
        planStep: { action: "wait", dir: "none", amount: 3 },
      }),
    );
    expect(stepPlanStep.ok).toBe(true);
    if (stepPlanStep.ok && stepPlanStep.command === "step") {
      expect(stepPlanStep.executedTicks).toBe(3);
      expect(stepPlanStep.planValid).toBe(true);
    }

    const validPlan: AgentPlan = {
      thought: "Wait 2 ticks safely",
      actions: [{ action: "wait", dir: "none", amount: 2 }],
    };
    const planStep = session.handleLine(
      JSON.stringify({
        command: "step",
        plan: validPlan,
        strategyPrompt: "Stay defensive.",
      }),
    );
    expect(planStep.ok).toBe(true);
    if (planStep.ok && planStep.command === "step") {
      expect(planStep.executedTicks).toBe(2);
      expect(planStep.planValid).toBe(true);
      expect(planStep.planThought).toBe("Wait 2 ticks safely");
      expect(planStep.promptMessages[1]?.content).toContain("Stay defensive.");
    }

    const validRaw = session.handleLine(
      JSON.stringify({
        command: "step",
        rawPlanText: JSON.stringify({
          thought: "Step right",
          actions: [{ action: "move", dir: "right", amount: 1 }],
        }),
      }),
    );
    expect(validRaw.ok).toBe(true);
    if (validRaw.ok && validRaw.command === "step") {
      expect(validRaw.planValid).toBe(true);
      expect(validRaw.executedTicks).toBe(12);
    }

    const invalidRaw = session.handleLine(
      JSON.stringify({
        command: "step",
        rawPlanText: '{"thought":"bad","actions":[],"tool_calls":["bash"]}',
      }),
    );
    expect(invalidRaw.ok).toBe(true);
    if (invalidRaw.ok && invalidRaw.command === "step") {
      expect(invalidRaw.planValid).toBe(false);
      expect(invalidRaw.parseError).toContain("actions");
      expect(invalidRaw.executedTicks).toBe(1);
    }

    // Event truncation branch (> 256 pipMoved events in open space)
    const walkState = createInitialRunState([makeOpenWalkLevel()], {
      mode: "classic",
      seed: 1,
    });
    const compileWalk = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        state: walkState,
        rawPlanText: JSON.stringify({
          thought: "Pace back and forth across open center",
          actions: [
            { action: "move", dir: "left", amount: 5 },
            { action: "move", dir: "right", amount: 10 },
            { action: "move", dir: "left", amount: 10 },
            { action: "move", dir: "right", amount: 5 },
          ],
        }),
        maxTicks: 400,
      }),
    );
    expect(compileWalk.ok).toBe(true);
    if (compileWalk.ok && compileWalk.command === "evaluate_plan") {
      expect(compileWalk.executedTicks).toBe(360);
      expect(compileWalk.eventsTruncated).toBe(true);
      expect(compileWalk.events.length).toBeLessThanOrEqual(
        MAX_RETURNED_EVENTS,
      );
    }

    // Also test > 256 non-move events truncation (pushing blocked bubble repeatedly)
    const pushFloodSession = new EvalBridgeSession();
    pushFloodSession.handleLine(
      JSON.stringify({ command: "start", levelId: "classic-04", seed: 1 }),
    );
    const hazardFloodState = createInitialRunState([makeHazardLevel()], {
      mode: "classic",
      seed: 1,
    });
    for (let i = 0; i < 30; i += 1) {
      pushFloodSession.handleLine(
        JSON.stringify({
          command: "evaluate_plan",
          state: hazardFloodState,
          rawPlanText: JSON.stringify({
            thought: "push",
            actions: [{ action: "push", dir: "left", amount: 1 }],
          }),
        }),
      );
    }

    // Also verify step settles player_dying cleanly on classic-05 dynamite self-blast
    const settleSession = new EvalBridgeSession();
    settleSession.handleLine(
      JSON.stringify({ command: "start", levelId: "classic-05", seed: 1 }),
    );
    const blastDeathStep = settleSession.handleLine(
      JSON.stringify({
        command: "step",
        plan: {
          thought:
            "Move up, launch dynamite into upper dynamite, step into blast",
          actions: [
            { action: "move", dir: "up", amount: 2 },
            { action: "push", dir: "up", amount: 1 },
            { action: "move", dir: "up", amount: 1 },
            { action: "wait", dir: "none", amount: 20 },
          ],
        },
        settleNonPlaying: true,
      }),
    );
    expect(blastDeathStep.ok).toBe(true);
    if (blastDeathStep.ok && blastDeathStep.command === "step") {
      expect(
        blastDeathStep.events.some((e) => e.type === "dynamiteDetonated"),
      ).toBe(true);
      expect(blastDeathStep.events.some((e) => e.type === "pipDied")).toBe(
        true,
      );
      expect(blastDeathStep.events.some((e) => e.type === "pipRespawned")).toBe(
        true,
      );
      expect(blastDeathStep.stateSummary.phase).toBe("playing");
      expect(blastDeathStep.stateSummary.lives).toBe(2);
    }

    // Invalid id type is ignored on invalid requests
    const badIdReq = settleSession.handleLine(
      JSON.stringify({ id: true, command: "step" }),
    );
    expect(badIdReq.ok).toBe(false);
    expect(badIdReq.id).toBeUndefined();

    // Invalid UTF-8 byte-length > MAX_RAW_PLAN_BYTES on rawPlanText in step
    const multiBytePlan = "🦀".repeat(12_000); // 24k UTF-16 chars (< 32k), 48k UTF-8 bytes (> 32k bytes)
    const multiByteStep = settleSession.handleLine(
      JSON.stringify({
        id: "utf8-big",
        command: "step",
        rawPlanText: multiBytePlan,
      }),
    );
    expect(multiByteStep.ok).toBe(true);
    if (multiByteStep.ok && multiByteStep.command === "step") {
      expect(multiByteStep.id).toBe("utf8-big");
      expect(multiByteStep.planValid).toBe(false);
      expect(multiByteStep.parseError).toContain("byte limit");
    }

    // Drive > 24 significant events into recentEvents buffer on pushFloodSession
    for (let i = 0; i < 30; i += 1) {
      pushFloodSession.handleLine(
        JSON.stringify({
          command: "step",
          plan: {
            thought: "push left",
            actions: [
              { action: "move", dir: "left", amount: 1 },
              { action: "push", dir: "left", amount: 1 },
            ],
          },
        }),
      );
      // Wait cooldown
      pushFloodSession.handleLine(
        JSON.stringify({
          command: "step",
          planStep: { action: "wait", dir: "none", amount: 10 },
        }),
      );
    }
    const afterFlood = pushFloodSession.handleLine(
      JSON.stringify({
        command: "step",
        intent: { move: null, push: false },
      }),
    );
    expect(afterFlood.ok).toBe(true);
    if (afterFlood.ok && afterFlood.command === "step") {
      expect(afterFlood.snapshot.recentEvents.length).toBeLessThanOrEqual(24);
    }
  });

  it("advances multi-level sessions past level_clear through Plans and keeps the last level_clear final", () => {
    const step = (
      session: EvalBridgeSession,
      request: Record<string, unknown>,
    ): StepResponse => {
      const res = session.handleLine(
        JSON.stringify({ command: "step", ...request }),
      );
      if (!res.ok || res.command !== "step") {
        throw new Error(`Unexpected bridge response: ${JSON.stringify(res)}`);
      }
      return res;
    };
    const move = (dir: string, amount: number) => ({
      action: "move",
      dir,
      amount,
    });
    const push = (dir: string) => ({ action: "push", dir, amount: 9 });
    const clearingPlans = [
      [move("up", 3), push("left")],
      [move("up", 2), push("right")],
      [move("up", 2), move("left", 1), push("left")],
      [move("up", 1), push("up"), { action: "wait", dir: "none", amount: 30 }],
    ].map((actions) => ({ thought: "Clear classic-01", actions }));
    const waitOne = { action: "wait", dir: "none", amount: 1 };

    const clearClassic01 = (
      startOptions: Record<string, unknown>,
      stepOptions: Record<string, unknown> = {},
    ): { session: EvalBridgeSession; cleared: StepResponse } => {
      const session = new EvalBridgeSession();
      session.handleLine(
        JSON.stringify({
          command: "start",
          levelId: "classic-01",
          seed: 1,
          ...startOptions,
        }),
      );
      for (const plan of clearingPlans) {
        const res = step(session, { plan, ...stepOptions });
        if (res.events.some((e) => e.type === "levelCleared")) {
          return { session, cleared: res };
        }
      }
      throw new Error("Scripted Plans did not clear classic-01.");
    };

    // Default: the clearing step settles into the next Level, ready for the next Plan
    const campaign = clearClassic01({ singleLevel: false });
    expect(campaign.cleared.stateSummary).toMatchObject({
      levelId: "classic-02",
      phase: "playing",
    });
    expect(campaign.cleared.done).toBe(false);
    expect(campaign.cleared.snapshot.levelIndex).toBe(1);
    expect(campaign.cleared.snapshot.recentEvents).toEqual([]);
    expect(step(campaign.session, { planStep: waitOne }).executedTicks).toBe(1);

    // Unsettled: level_clear is reported first, then each Plan runs the phase down
    const unsettled = clearClassic01(
      { singleLevel: false },
      { settleNonPlaying: false },
    );
    expect(unsettled.cleared.stateSummary.phase).toBe("level_clear");
    expect(unsettled.cleared.done).toBe(true);
    const clearTicks = unsettled.session.getState()?.phaseTicksRemaining ?? 0;
    expect(clearTicks).toBeGreaterThan(1);
    const partial = step(unsettled.session, {
      planStep: waitOne,
      settleNonPlaying: false,
    });
    expect(partial.executedTicks).toBe(1);
    expect(partial.stateSummary.phase).toBe("level_clear");
    // This Plan is longer than the phase, but must not act on the Level it has never seen
    const crossing = step(unsettled.session, {
      plan: {
        thought: "Walk",
        actions: Array.from({ length: 16 }, () => move("left", 30)),
      },
      settleNonPlaying: false,
    });
    expect(crossing.executedTicks).toBe(clearTicks - 1);
    expect(crossing.done).toBe(false);
    expect(crossing.stateSummary.levelId).toBe("classic-02");
    expect(crossing.events.some((e) => e.type === "pipMoved")).toBe(false);

    // evaluate_plan can leave the session in level_clear as well; step moves on from there
    const committed = clearClassic01(
      { singleLevel: false },
      { settleNonPlaying: false },
    );
    const evaluated = committed.session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        rawPlanText: JSON.stringify({ thought: "", actions: [waitOne] }),
        commit: true,
      }),
    );
    expect(evaluated).toMatchObject({
      ok: true,
      executedTicks: 1,
      outcomePhase: "level_clear",
    });
    expect(
      step(committed.session, { planStep: waitOne }).stateSummary.levelId,
    ).toBe("classic-02");

    // Single-level sessions still end on level_clear
    const single = clearClassic01({});
    expect(single.cleared.stateSummary.phase).toBe("level_clear");
    expect(single.cleared.done).toBe(true);
    const afterDone = step(single.session, { planStep: waitOne });
    expect(afterDone.executedTicks).toBe(0);
    expect(afterDone.done).toBe(true);
  });

  it("stops a Plan at the Level boundary when level_clear is skipped", () => {
    const first = makeAlignedKillLevel();
    const second = { ...makeOpenWalkLevel(), order: 2 };
    const session = new EvalBridgeSession();
    const res = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        state: createInitialRunState([first, second], {
          mode: "classic",
          seed: 1,
        }),
        rawPlanText: JSON.stringify({
          thought: "Kill, then keep walking",
          actions: [
            { action: "push", dir: "right", amount: 30 },
            { action: "move", dir: "left", amount: 5 },
          ],
        }),
      }),
    );
    expect(res).toMatchObject({
      ok: true,
      levelCleared: true,
      outcomePhase: "playing",
      stateSummary: { levelId: second.id, pipX: 7, pipY: 6 },
    });
  });

  it("handles compile_snapshot for Classic and Showcase RunStates and rejects malformed state", () => {
    const session = new EvalBridgeSession();

    const showcaseInitial = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 11,
      startLevelIndex: 2,
      rulesOverrides: { readyTicks: 0 },
    });

    const recentEvents: SimEvent[] = [
      {
        type: "drifterSpawned",
        tick: 5,
        entityId: 90,
        kind: "pearl",
        x: 3,
        y: 12,
        letter: "P",
      },
      {
        type: "drifterSpawned",
        tick: 6,
        entityId: 91,
        kind: "freeze",
        x: 4,
        y: 12,
      },
      {
        type: "drifterCollected",
        tick: 7,
        entityId: 90,
        kind: "pearl",
        x: 3,
        y: 12,
        points: 5000,
        letter: "P",
        pearlCompleted: true,
      },
      {
        type: "drifterCollected",
        tick: 8,
        entityId: 91,
        kind: "freeze",
        x: 4,
        y: 12,
        points: 0,
      },
      {
        type: "bossDamaged",
        tick: 9,
        hpRemaining: 2,
        source: "ricochet_bubble",
        x: 6,
        y: 5,
      },
    ];

    const compileShowcase = session.handleLine(
      JSON.stringify({
        id: "cs-1",
        command: "compile_snapshot",
        state: showcaseInitial,
        recentEvents,
        strategyPrompt: "Ricochet bubbles against Kraken.",
      }),
    );
    expect(compileShowcase.ok).toBe(true);
    if (compileShowcase.ok && compileShowcase.command === "compile_snapshot") {
      expect(compileShowcase.id).toBe("cs-1");
      expect(compileShowcase.snapshot.mode).toBe("showcase");
      expect(compileShowcase.snapshot.boss?.hp).toBe(3);
      expect(compileShowcase.formattedSnapshot).toContain("ARENA GRID");
      expect(compileShowcase.promptMessages[1]?.content).toContain(
        "Ricochet bubbles against Kraken.",
      );
    }

    const classicBase = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 5,
      rulesOverrides: { readyTicks: 0 },
    });
    const classicRich: RunState = {
      ...classicBase,
      arena: {
        ...classicBase.arena,
        bubbles: {
          resting: classicBase.arena.bubbles.resting.map((row, y) =>
            row.map((cell, x) =>
              cell !== null && x === 4 && y === 10
                ? { ...cell, fuseTicksRemaining: 30 }
                : cell,
            ),
          ),
          sliding: [
            {
              entityId: 50,
              kind: "dynamite_std",
              x: 5,
              y: 5,
              dir: "right",
              remainingBounces: 0,
              launchGraceTicks: 3,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
              fuseTicksRemaining: 20,
            },
          ],
        },
        enemies: classicBase.arena.enemies.map((e, idx) =>
          idx === 0
            ? {
                ...e,
                telegraphKind: "push",
                telegraphTicksRemaining: 12,
                pushTarget: { x: 7, y: 3 },
              }
            : e,
        ),
      },
    };
    const compileClassic = session.handleLine(
      JSON.stringify({
        command: "compile_snapshot",
        state: classicRich,
      }),
    );
    expect(compileClassic.ok).toBe(true);

    const invalidLevelInState = session.handleLine(
      JSON.stringify({
        command: "compile_snapshot",
        state: {
          ...classicBase,
          levels: [{ bad: true }],
        },
      }),
    );
    expect(invalidLevelInState.ok).toBe(false);
    if (!invalidLevelInState.ok) {
      expect(invalidLevelInState.error.code).toBe("INVALID_STATE");
    }

    const oobIndexState = session.handleLine(
      JSON.stringify({
        command: "compile_snapshot",
        state: {
          ...classicBase,
          levelIndex: 99,
        },
      }),
    );
    expect(oobIndexState.ok).toBe(false);
    if (!oobIndexState.ok) {
      expect(oobIndexState.error.code).toBe("INVALID_STATE");
    }
  });

  it("handles evaluate_plan for valid kills, blocked pushes, deaths, commits, and malformed LLM text", () => {
    const session = new EvalBridgeSession();

    const noSession = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        rawPlanText: "{}",
      }),
    );
    expect(noSession.ok).toBe(false);
    if (!noSession.ok) {
      expect(noSession.error.code).toBe("NO_ACTIVE_SESSION");
    }

    const killState = createInitialRunState([makeAlignedKillLevel()], {
      mode: "classic",
      seed: 1,
    });
    const killEval = session.handleLine(
      JSON.stringify({
        id: "ev-kill",
        command: "evaluate_plan",
        state: killState,
        rawPlanText: JSON.stringify({
          thought: "Push clear bubble right into urchin",
          actions: [
            { action: "push", dir: "right", amount: 1 },
            { action: "wait", dir: "none", amount: 30 },
          ],
        }),
      }),
    );
    expect(killEval.ok).toBe(true);
    if (killEval.ok && killEval.command === "evaluate_plan") {
      expect(killEval.id).toBe("ev-kill");
      expect(killEval.jsonValid).toBe(true);
      expect(killEval.schemaValid).toBe(true);
      expect(killEval.survived).toBe(true);
      expect(killEval.kills).toBe(1);
      expect(killEval.bubblesPushed).toBe(1);
      expect(killEval.levelCleared).toBe(true);
      expect(killEval.runWon).toBe(true);
      expect(killEval.scoreDelta).toBeGreaterThan(0);
      expect(killEval.stateHashBefore).not.toBe(killEval.stateHashAfter);
    }

    const badJsonEval = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        state: killState,
        rawPlanText: "not json at all",
      }),
    );
    expect(badJsonEval.ok).toBe(true);
    if (badJsonEval.ok && badJsonEval.command === "evaluate_plan") {
      expect(badJsonEval.jsonValid).toBe(false);
      expect(badJsonEval.schemaValid).toBe(false);
      expect(badJsonEval.executedTicks).toBe(1);
      expect(badJsonEval.survived).toBe(true);
    }

    const badSchemaEval = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        state: killState,
        rawPlanText: JSON.stringify({
          thought: "Extra key",
          actions: [{ action: "wait", dir: "none", amount: 1 }],
          tool_calls: [{ name: "shell" }],
        }),
      }),
    );
    expect(badSchemaEval.ok).toBe(true);
    if (badSchemaEval.ok && badSchemaEval.command === "evaluate_plan") {
      expect(badSchemaEval.jsonValid).toBe(true);
      expect(badSchemaEval.schemaValid).toBe(false);
      expect(badSchemaEval.validationErrors.length).toBeGreaterThan(0);
    }

    const hazardState = createInitialRunState([makeHazardLevel()], {
      mode: "classic",
      seed: 1,
    });
    const blockedAndDeathEval = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        state: hazardState,
        rawPlanText: JSON.stringify({
          thought:
            "Push left against wall-backed bounce1, then walk into urchin",
          actions: [
            { action: "push", dir: "left", amount: 1 },
            { action: "move", dir: "right", amount: 5 },
          ],
        }),
      }),
    );
    expect(blockedAndDeathEval.ok).toBe(true);
    if (
      blockedAndDeathEval.ok &&
      blockedAndDeathEval.command === "evaluate_plan"
    ) {
      expect(blockedAndDeathEval.blockedPushes).toBe(1);
      expect(blockedAndDeathEval.pipDied).toBe(true);
      expect(blockedAndDeathEval.survived).toBe(false);
    }

    // Session commit + invalid state check
    session.handleLine(
      JSON.stringify({ command: "start", levelId: "classic-01", seed: 1 }),
    );
    const beforeHash = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        rawPlanText: JSON.stringify({
          thought: "Move right",
          actions: [{ action: "move", dir: "right", amount: 1 }],
        }),
        commit: true,
      }),
    );
    expect(beforeHash.ok).toBe(true);
    expect(session.getState()?.tick).toBe(12);

    const invalidExplicitState = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        state: { ...killState, levels: [{ invalid: true }] },
        rawPlanText: "{}",
      }),
    );
    expect(invalidExplicitState.ok).toBe(false);
    if (!invalidExplicitState.ok) {
      expect(invalidExplicitState.error.code).toBe("INVALID_STATE");
    }

    const oversizedPlan = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        rawPlanText: "x".repeat(MAX_RAW_PLAN_BYTES + 10),
      }),
    );
    expect(oversizedPlan.ok).toBe(true);
    if (oversizedPlan.ok && oversizedPlan.command === "evaluate_plan") {
      expect(oversizedPlan.jsonValid).toBe(false);
      expect(oversizedPlan.schemaValid).toBe(false);
      expect(oversizedPlan.validationErrors[0]).toContain("byte limit");
    }

    const oversizedStep = session.handleLine(
      JSON.stringify({
        command: "step",
        rawPlanText: "x".repeat(MAX_RAW_PLAN_BYTES + 10),
      }),
    );
    expect(oversizedStep.ok).toBe(true);
    if (oversizedStep.ok && oversizedStep.command === "step") {
      expect(oversizedStep.planValid).toBe(false);
      expect(oversizedStep.parseError).toContain("byte limit");
    }

    // Already terminal state evaluates 0 ticks cleanly
    const terminalState: RunState = { ...killState, phase: "run_won" };
    const terminalEval = session.handleLine(
      JSON.stringify({
        command: "evaluate_plan",
        state: terminalState,
        rawPlanText: JSON.stringify({
          thought: "noop",
          actions: [{ action: "wait", dir: "none", amount: 1 }],
        }),
      }),
    );
    expect(terminalEval.ok).toBe(true);
    if (terminalEval.ok && terminalEval.command === "evaluate_plan") {
      expect(terminalEval.executedTicks).toBe(0);
      expect(terminalEval.runWon).toBe(true);
    }
  });

  it("settles player_dying phase during step and rejects oversized/invalid JSON lines", async () => {
    const session = new EvalBridgeSession();
    const badJson = session.handleLine("{bad");
    expect(badJson).toEqual({
      ok: false,
      error: {
        code: "INVALID_JSON",
        message: "Request line is not valid JSON.",
      },
    });

    const tooBigLine = " ".repeat(MAX_BRIDGE_LINE_BYTES + 1);
    const oversized = session.handleLine(tooBigLine);
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.error.code).toBe("PAYLOAD_TOO_LARGE");
    }

    // Verify stdio loop over PassThrough streams including blank lines, CRLF, chunks, and oversized discard
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: Buffer[] = [];
    output.on("data", (c: Buffer) => chunks.push(c));

    const loopPromise = runBridgeStdio({
      input,
      output,
      maxLineBytes: 1024,
    });

    input.write("\n   \r\n");
    input.write(
      `${JSON.stringify({ id: "p1", command: "start", levelId: "classic-01" })}\r\n`,
    );
    // Split a line across two chunks + include oversized chunk without newline followed by valid trailing line
    input.write("x".repeat(1200));
    input.write("more-ignored\n");
    input.write(`${"y".repeat(1100)}\n`);
    input.write(
      JSON.stringify({
        id: "p2",
        command: "step",
        intent: { move: null, push: false },
      }),
    );
    input.end();

    await loopPromise;

    const lines = Buffer.concat(chunks)
      .toString("utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as BridgeResponse);

    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({ ok: true, id: "p1", command: "start" });
    expect(lines[1]).toMatchObject({
      ok: false,
      error: { code: "PAYLOAD_TOO_LARGE" },
    });
    expect(lines[2]).toMatchObject({
      ok: false,
      error: { code: "PAYLOAD_TOO_LARGE" },
    });
    expect(lines[3]).toMatchObject({ ok: true, id: "p2", command: "step" });
  });

  it("checks direct CLI execution guard and stream error rejection cleanly", async () => {
    expect(isDirectCliExecution(undefined, import.meta.url)).toBe(false);
    expect(isDirectCliExecution("", import.meta.url)).toBe(false);
    expect(isDirectCliExecution("/nonexistent/file.js", import.meta.url)).toBe(
      false,
    );
    const selfFsPath = resolve(process.cwd(), "test/eval/bridge.test.ts");
    expect(isDirectCliExecution(selfFsPath, import.meta.url)).toBe(true);

    const errInput = new PassThrough();
    const errOutput = new PassThrough();
    const loopPromise = runBridgeStdio({ input: errInput, output: errOutput });
    errInput.destroy(new Error("stream read failed"));
    await expect(loopPromise).rejects.toThrow("stream read failed");
  });

  it("enforces RulesConfigSchema bounds, explicit evaluate_plan commit, and INTERNAL_ERROR resilience", () => {
    const baseState = createInitialRunState([makeAlignedKillLevel()], {
      mode: "classic",
      seed: 1,
    });

    expect(
      RulesConfigSchema.safeParse({
        ...baseState.rules,
        tickRateHz: SIM_TICK_RATE_HZ,
        pipSpeed: 5,
      }).success,
    ).toBe(true);
    expect(
      RulesConfigSchema.safeParse({
        ...baseState.rules,
        tickRateHz: 120,
      }).success,
    ).toBe(false);
    expect(
      RulesConfigSchema.safeParse({
        ...baseState.rules,
        pipSpeed: 1e-9,
      }).success,
    ).toBe(false);
    expect(
      RulesConfigSchema.safeParse({
        ...baseState.rules,
        pipSpeed: 1000,
      }).success,
    ).toBe(false);

    const session = new EvalBridgeSession();
    const committed = session.handleLine(
      JSON.stringify({
        id: "explicit-commit",
        command: "evaluate_plan",
        state: baseState,
        rawPlanText: JSON.stringify({
          thought: "Step wait",
          actions: [{ action: "wait", dir: "none", amount: 2 }],
        }),
        commit: true,
      }),
    );
    expect(committed.ok).toBe(true);
    expect(session.getState()?.tick).toBe(baseState.tick + 2);

    const followUpStep = session.handleLine(
      JSON.stringify({
        id: "after-commit",
        command: "step",
        planStep: { action: "wait", dir: "none", amount: 3 },
      }),
    );
    expect(followUpStep.ok).toBe(true);
    if (followUpStep.ok && followUpStep.command === "step") {
      expect(followUpStep.stateSummary.tick).toBe(baseState.tick + 5);
    }

    vi.spyOn(session, "handleRequest").mockImplementationOnce(() => {
      throw new Error("boom error");
    });
    const errRes = session.handleLine(
      JSON.stringify({ id: "err-1", command: "start", levelId: "classic-01" }),
    );
    expect(errRes).toEqual({
      ok: false,
      id: "err-1",
      error: {
        code: "INTERNAL_ERROR",
        message: "Unhandled bridge execution error: boom error",
      },
    });

    vi.spyOn(session, "handleRequest").mockImplementationOnce(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw "non-error value";
    });
    const strErrRes = session.handleLine(
      JSON.stringify({ id: "err-2", command: "start", levelId: "classic-01" }),
    );
    expect(strErrRes).toEqual({
      ok: false,
      id: "err-2",
      error: {
        code: "INTERNAL_ERROR",
        message: "Unhandled bridge execution error: non-error value",
      },
    });
  });
});
