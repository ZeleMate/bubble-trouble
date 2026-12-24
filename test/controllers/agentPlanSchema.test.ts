import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  AGENT_PLAN_JSON_SCHEMA,
  AGENT_REASONING_EFFORTS,
  AgentPlanSchema,
  DEFAULT_AGENT_MODEL,
  DEFAULT_MAX_RUN_USD,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_REQUEST_TIMEOUT_MS,
  MAX_AGENT_PLAN_JSON_BYTES,
  MAX_CONSECUTIVE_AGENT_FAILURES,
  MAX_SESSION_USD,
  NEUTRAL_WAIT_PLAN,
  PINNED_AGENT_MODELS,
  PinnedAgentModelSchema,
  resolveReasoningEffort,
  compileAgentPlan,
  compileAgentPlanStep,
  createInitialRunState,
  parseAgentPlan,
  stepSimulation,
  type AgentPlan,
} from "../../src/index.js";
import {
  MAX_AGENT_THOUGHT_LENGTH,
  ReasoningEffortSchema,
  compileAgentPlanWithSteps,
  createAgentPlanJsonSchema,
} from "../../src/controllers/agentPlanSchema.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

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
    expect(AGENT_REASONING_EFFORTS).toEqual([
      "none",
      "minimal",
      "low",
      "medium",
    ]);
    expect(DEFAULT_REASONING_EFFORT).toBe("none");
    expect(
      PINNED_AGENT_MODELS.map((model) => resolveReasoningEffort(model, "none")),
    ).toEqual(["none", "low", "none", "none"]);
    expect(resolveReasoningEffort("z-ai/glm-5.3-flash", "medium")).toBe(
      "medium",
    );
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

  it("bounds thought length and raw payload bytes without adding maxLength to the upstream JSON Schema", () => {
    const actions = [{ action: "wait", dir: "none", amount: 1 }];
    const longest = { thought: "t".repeat(MAX_AGENT_THOUGHT_LENGTH), actions };
    expect(parseAgentPlan(longest).ok).toBe(true);
    expect(parseAgentPlan(JSON.stringify(longest)).ok).toBe(true);

    const tooLong = parseAgentPlan({
      ...longest,
      thought: `${longest.thought}t`,
    });
    expect(tooLong).toEqual({
      ok: false,
      plan: NEUTRAL_WAIT_PLAN,
      reason: `thought: Must be at most ${String(MAX_AGENT_THOUGHT_LENGTH)} characters.`,
    });

    // Valid Plans padded with JSON whitespace hit only the byte limit
    const padded = JSON.stringify({ thought: "é", actions });
    const paddedBytes = new TextEncoder().encode(padded).length;
    const atLimit = padded.padEnd(
      padded.length + MAX_AGENT_PLAN_JSON_BYTES - paddedBytes,
    );
    expect(parseAgentPlan(atLimit).ok).toBe(true);
    // One byte over, but still within the limit when counted in UTF-16 units
    expect(`${atLimit} `.length).toBe(MAX_AGENT_PLAN_JSON_BYTES);
    for (const oversized of [`${atLimit} `, `${atLimit}  `]) {
      const result = parseAgentPlan(oversized);
      expect(result.ok).toBe(false);
      expect(result.plan).toEqual(NEUTRAL_WAIT_PLAN);
      if (!result.ok) {
        expect(result.reason).toContain("byte limit");
      }
    }

    expect(AGENT_PLAN_JSON_SCHEMA).toMatchObject({
      properties: { thought: { type: "string" } },
    });
    expect(JSON.stringify(AGENT_PLAN_JSON_SCHEMA)).not.toContain("maxLength");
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
    // Classic-01 Pip starts at (7, 10) with a Clear Bubble at (4, 10)
    const intents = compileAgentPlan({
      thought: "Step left twice then push the clear bubble left",
      actions: [
        { action: "move", dir: "left", amount: 2 },
        { action: "push", dir: "left", amount: 1 },
      ],
    });

    const events = [];
    for (const intent of intents) {
      const step = stepSimulation(state, intent);
      state = step.state;
      events.push(...step.events);
    }

    expect(Math.round(state.arena.pip.x)).toBe(5);
    expect(events.some((e) => e.type === "bubblePushed")).toBe(true);
  });
});
