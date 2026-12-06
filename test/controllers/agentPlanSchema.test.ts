import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  ACT1_CLASSIC_LEVELS,
  AGENT_PLAN_JSON_SCHEMA,
  AGENT_REASONING_EFFORTS,
  AgentPlanSchema,
  DEFAULT_AGENT_MODEL,
  DEFAULT_MAX_RUN_USD,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_REQUEST_TIMEOUT_MS,
  MAX_CONSECUTIVE_AGENT_FAILURES,
  MAX_SESSION_USD,
  NEUTRAL_WAIT_PLAN,
  PINNED_AGENT_MODELS,
  PinnedAgentModelSchema,
  ReasoningEffortSchema,
  compileAgentPlan,
  compileAgentPlanStep,
  compileAgentPlanWithSteps,
  createAgentPlanJsonSchema,
  createInitialRunState,
  parseAgentPlan,
  stepSimulation,
  type AgentPlan,
} from "../../src/index.js";

describe("AgentPlanSchema, policy constants, and plan compilation", () => {
  it("exports a flat strict JSON Schema compatible with OpenRouter structured outputs", () => {
    const jsonSchema = z.toJSONSchema(AgentPlanSchema);
    expect(jsonSchema).toEqual(AGENT_PLAN_JSON_SCHEMA);
    expect(createAgentPlanJsonSchema()).toEqual(AGENT_PLAN_JSON_SCHEMA);
    expect(jsonSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["thought", "actions"],
    });
    const serialized = JSON.stringify(jsonSchema);
    expect(serialized).not.toContain("oneOf");
    expect(serialized).not.toContain("anyOf");
  });

  it("defines pinned OpenRouter model allowlist, reasoning efforts, and USD/timeout policy caps", () => {
    expect(PINNED_AGENT_MODELS).toEqual([
      "deepseek/deepseek-v4.1-flash-1017",
      "z-ai/glm-5.3-flash",
      "openai/gpt-6-luna",
      "anthropic/claude-haiku-5.5",
    ]);
    expect(DEFAULT_AGENT_MODEL).toBe("deepseek/deepseek-v4.1-flash-1017");
    expect(PinnedAgentModelSchema.safeParse("openai/gpt-4o").success).toBe(
      false,
    );
    expect(AGENT_REASONING_EFFORTS).toEqual(["minimal", "low", "medium"]);
    expect(DEFAULT_REASONING_EFFORT).toBe("low");
    expect(ReasoningEffortSchema.safeParse("high").success).toBe(false);
    expect(DEFAULT_MAX_RUN_USD).toBe(0.25);
    expect(MAX_SESSION_USD).toBe(1.0);
    expect(DEFAULT_REQUEST_TIMEOUT_MS).toBe(15_000);
    expect(MAX_CONSECUTIVE_AGENT_FAILURES).toBe(5);
  });

  it("parses valid object and JSON string payloads", () => {
    const payload: AgentPlan = {
      thought: "Slide clear bubble up to trap urchin.",
      actions: [
        { action: "move", dir: "left", amount: 2 },
        { action: "push", dir: "up", amount: 1 },
        { action: "wait", dir: "none", amount: 10 },
      ],
    };

    expect(parseAgentPlan(payload)).toEqual({ ok: true, plan: payload });
    expect(parseAgentPlan(JSON.stringify(payload))).toEqual({
      ok: true,
      plan: payload,
    });
  });

  it("degrades invalid JSON, out-of-range amounts, extra keys, and empty actions cleanly to neutral wait", () => {
    const malformed = parseAgentPlan("{not valid json");
    expect(malformed.ok).toBe(false);
    expect(malformed.plan).toEqual(NEUTRAL_WAIT_PLAN);

    const emptyActions = parseAgentPlan({ thought: "oops", actions: [] });
    expect(emptyActions.ok).toBe(false);
    expect(emptyActions.plan).toEqual(NEUTRAL_WAIT_PLAN);

    const outOfRange = parseAgentPlan({
      thought: "too big",
      actions: [{ action: "move", dir: "right", amount: 31 }],
    });
    expect(outOfRange.ok).toBe(false);
    expect(outOfRange.plan).toEqual(NEUTRAL_WAIT_PLAN);

    const extraKey = parseAgentPlan({
      thought: "extra",
      actions: [{ action: "wait", dir: "none", amount: 1 }],
      tool_call: "shell",
    });
    expect(extraKey.ok).toBe(false);
    expect(extraKey.plan).toEqual(NEUTRAL_WAIT_PLAN);

    const nonObjectRoot = parseAgentPlan(null);
    expect(nonObjectRoot.ok).toBe(false);
    expect(nonObjectRoot.plan).toEqual(NEUTRAL_WAIT_PLAN);
  });

  it("compiles move, push, wait, and edge-case steps faithfully into 60 Hz Intents", () => {
    expect(
      compileAgentPlanStep({ action: "move", dir: "left", amount: 2 }),
    ).toEqual(
      Array.from({ length: 24 }, () => ({ move: "left", push: false })),
    );

    expect(
      compileAgentPlanStep({ action: "push", dir: "up", amount: 1 }),
    ).toEqual([{ move: "up", push: true }]);

    expect(
      compileAgentPlanStep({ action: "push", dir: "right", amount: 3 }),
    ).toEqual([
      { move: "right", push: true },
      { move: null, push: false },
      { move: null, push: false },
    ]);

    expect(
      compileAgentPlanStep({ action: "wait", dir: "none", amount: 4 }),
    ).toEqual(Array.from({ length: 4 }, () => ({ move: null, push: false })));

    expect(
      compileAgentPlanStep({ action: "move", dir: "none", amount: 2 }),
    ).toEqual([
      { move: null, push: false },
      { move: null, push: false },
    ]);

    // Custom rule timing and invalid-rule fallback safety
    expect(
      compileAgentPlanStep(
        { action: "move", dir: "down", amount: 1 },
        { tickRateHz: 60, pipSpeed: 10 },
      ),
    ).toHaveLength(6);
    expect(
      compileAgentPlanStep(
        { action: "move", dir: "down", amount: Number.NaN },
        { tickRateHz: 0, pipSpeed: 0 },
      ),
    ).toHaveLength(12);

    const plan: AgentPlan = {
      thought: "Move and push",
      actions: [
        { action: "move", dir: "left", amount: 1 },
        { action: "push", dir: "up", amount: 1 },
        { action: "wait", dir: "none", amount: 2 },
      ],
    };
    const withSteps = compileAgentPlanWithSteps(plan);
    expect(withSteps).toHaveLength(15);
    expect(withSteps[0]?.stepIndex).toBe(0);
    expect(withSteps[12]?.stepIndex).toBe(1);
    expect(withSteps[13]?.stepIndex).toBe(2);
    expect(compileAgentPlan(plan)).toHaveLength(15);

    // Sparse/undefined step safeguard
    const sparseActions = [
      undefined as unknown as AgentPlan["actions"][number],
    ] as AgentPlan["actions"];
    expect(compileAgentPlan({ thought: "", actions: sparseActions })).toEqual(
      [],
    );
  });

  it("moves Pip 1 tile and launches an adjacent bubble when compiled plan executes in simulation", () => {
    let state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    // Classic-01 Pip starts at (7, 10) with clear bubble at (6, 11)
    const intents = compileAgentPlan({
      thought: "Step left then push clear bubble down",
      actions: [
        { action: "move", dir: "left", amount: 1 },
        { action: "push", dir: "down", amount: 1 },
      ],
    });

    const events = [];
    for (const intent of intents) {
      const step = stepSimulation(state, intent);
      state = step.state;
      events.push(...step.events);
    }

    expect(Math.round(state.arena.pip.x)).toBe(6);
    expect(events.some((e) => e.type === "bubblePushed")).toBe(true);
  });
});
