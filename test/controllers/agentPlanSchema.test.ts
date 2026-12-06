import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  AgentPlanSchema,
  NEUTRAL_WAIT_PLAN,
  parseAgentPlan,
} from "../../src/index.js";

describe("AgentPlanSchema and parseAgentPlan", () => {
  it("exports a flat strict JSON Schema compatible with OpenRouter structured outputs", () => {
    const jsonSchema = z.toJSONSchema(AgentPlanSchema);
    expect(jsonSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["thought", "actions"],
    });
    const serialized = JSON.stringify(jsonSchema);
    expect(serialized).not.toContain("oneOf");
    expect(serialized).not.toContain("anyOf");
  });

  it("parses valid object and JSON string payloads", () => {
    const payload = {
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
});
