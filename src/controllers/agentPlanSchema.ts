import { z } from "zod";
import {
  DEFAULT_RULES_CONFIG,
  type Intent,
  type RulesConfig,
} from "../sim/index.js";

/** Pinned OpenRouter model roster permitted by docs/agent-policy.md. */
export const PINNED_AGENT_MODELS = [
  "deepseek/deepseek-v4.1-flash-1017",
  "z-ai/glm-5.3-flash",
  "openai/gpt-6-luna",
  "anthropic/claude-haiku-5.5",
] as const;

export const DEFAULT_AGENT_MODEL = "deepseek/deepseek-v4.1-flash-1017" as const;

/**
 * OpenRouter providers for the default model, tried in this order with no fallback. Every
 * provider accepts `response_format` json_schema strict, but some do not enforce all of it:
 * Wafer returned `"actions": []` and wait amounts above 30, which AgentPlanSchema rejects.
 * These three served 78 eval samples from 2026-12-08 to 2026-12-15 with no schema error.
 */
export const DEFAULT_MODEL_PROVIDER_ORDER = [
  "particle-ai",
  "inference-net",
  "fireworks",
] as const;

export const PinnedAgentModelSchema = z.enum(PINNED_AGENT_MODELS);
export type PinnedAgentModel = z.infer<typeof PinnedAgentModelSchema>;

/** The `provider` routing object sent to OpenRouter for this model. */
export function providerRoutingFor(model: PinnedAgentModel) {
  return model === DEFAULT_AGENT_MODEL
    ? {
        order: [...DEFAULT_MODEL_PROVIDER_ORDER],
        require_parameters: true,
        allow_fallbacks: false,
      }
    : {
        sort: "latency" as const,
        require_parameters: true,
        allow_fallbacks: true,
      };
}

export const AGENT_REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
] as const;
/**
 * Reasoning is off by default. On the default model, providers treat "low" so loosely
 * that many replies take longer than DEFAULT_REQUEST_TIMEOUT_MS.
 */
export const DEFAULT_REASONING_EFFORT = "none" as const;

/** Models that reject effort "none". They get MANDATORY_REASONING_FALLBACK instead. */
export const MANDATORY_REASONING_MODELS = ["z-ai/glm-5.3-flash"] as const;
export const MANDATORY_REASONING_FALLBACK = "low" as const;

export const ReasoningEffortSchema = z.enum(AGENT_REASONING_EFFORTS);
export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>;

/** False only for effort "none" on a model that cannot turn reasoning off. */
export function isReasoningEffortSupported(
  model: PinnedAgentModel,
  effort: ReasoningEffort,
): boolean {
  return (
    effort !== "none" ||
    !(MANDATORY_REASONING_MODELS as readonly string[]).includes(model)
  );
}

/** The effort to send upstream for this model. */
export function resolveReasoningEffort(
  model: PinnedAgentModel,
  effort: ReasoningEffort,
): ReasoningEffort {
  return isReasoningEffortSupported(model, effort)
    ? effort
    : MANDATORY_REASONING_FALLBACK;
}

export const DEFAULT_MAX_RUN_USD = 0.25;
export const MAX_SESSION_USD = 1.0;
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const MAX_CONSECUTIVE_AGENT_FAILURES = 5;
export const MAX_STRATEGY_PROMPT_LENGTH = 2_000;
export const MAX_AGENT_PLAN_JSON_BYTES = 32 * 1024;
export const MAX_AGENT_THOUGHT_LENGTH = 4_000;
/**
 * The longest answer a model may write, reasoning included. OpenRouter bills an aborted request
 * for its whole answer without reporting the cost, so this bounds what the USD caps cannot see.
 */
export const MAX_AGENT_OUTPUT_TOKENS = 8_192;

const UTF8_ENCODER = new TextEncoder();

const AgentActionKindSchema = z.enum(["move", "push", "wait"]);
const AgentActionDirSchema = z.enum(["up", "down", "left", "right", "none"]);

export const AgentPlanStepSchema = z
  .object({
    action: AgentActionKindSchema,
    dir: AgentActionDirSchema,
    amount: z.number().int().min(1).max(30),
  })
  .strict();

export const AgentPlanSchema = z
  .object({
    // A refinement, not .max(): it adds no maxLength to the JSON Schema sent
    // upstream, because strict structured outputs do not support it everywhere.
    thought: z
      .string()
      .refine((value) => value.length <= MAX_AGENT_THOUGHT_LENGTH, {
        error: `Must be at most ${String(MAX_AGENT_THOUGHT_LENGTH)} characters.`,
      }),
    actions: z.array(AgentPlanStepSchema).min(1).max(16),
  })
  .strict();

export type AgentPlanStep = z.infer<typeof AgentPlanStepSchema>;
export type AgentPlan = z.infer<typeof AgentPlanSchema>;

export const NEUTRAL_WAIT_PLAN: AgentPlan = Object.freeze({
  thought: "",
  actions: Object.freeze([
    Object.freeze({
      action: "wait",
      dir: "none",
      amount: 1,
    }),
  ]) as AgentPlanStep[],
});

export type ParseAgentPlanResult =
  | { readonly ok: true; readonly plan: AgentPlan }
  | { readonly ok: false; readonly plan: AgentPlan; readonly reason: string };

/**
 * Safely parse and validate an untrusted agent plan payload (JSON string or object).
 * Never throws and degrades cleanly to NEUTRAL_WAIT_PLAN on invalid inputs.
 */
export function parseAgentPlan(input: unknown): ParseAgentPlanResult {
  let candidate: unknown = input;
  if (typeof input === "string") {
    if (
      input.length > MAX_AGENT_PLAN_JSON_BYTES ||
      UTF8_ENCODER.encode(input).length > MAX_AGENT_PLAN_JSON_BYTES
    ) {
      return {
        ok: false,
        plan: NEUTRAL_WAIT_PLAN,
        reason: `Payload exceeds ${String(MAX_AGENT_PLAN_JSON_BYTES)} byte limit.`,
      };
    }
    try {
      candidate = JSON.parse(input) as unknown;
    } catch {
      return {
        ok: false,
        plan: NEUTRAL_WAIT_PLAN,
        reason: "Invalid JSON payload.",
      };
    }
  }

  const parsed = AgentPlanSchema.safeParse(candidate);
  if (!parsed.success) {
    const reason = parsed.error.issues
      .map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
        return `${path}: ${issue.message}`;
      })
      .join("; ");
    return {
      ok: false,
      plan: NEUTRAL_WAIT_PLAN,
      reason,
    };
  }

  return {
    ok: true,
    plan: parsed.data,
  };
}

/** Generate the flat strict JSON Schema object for OpenRouter structured outputs. */
export function createAgentPlanJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(AgentPlanSchema);
}

/** Pre-generated flat strict JSON Schema for AgentPlanSchema. */
export const AGENT_PLAN_JSON_SCHEMA: Readonly<Record<string, unknown>> =
  Object.freeze(createAgentPlanJsonSchema());

export interface CompiledAgentIntent {
  readonly intent: Intent;
  readonly stepIndex: number;
}

const NEUTRAL_INTENT: Intent = Object.freeze({ move: null, push: false });

function sanitizeStepAmount(amount: number): number {
  if (!Number.isFinite(amount)) {
    return 1;
  }
  return Math.max(1, Math.min(30, Math.round(amount)));
}

function resolveMoveTicks(
  amount: number,
  rules: Pick<RulesConfig, "tickRateHz" | "pipSpeed">,
): number {
  const tickRateHz =
    Number.isFinite(rules.tickRateHz) && rules.tickRateHz > 0
      ? rules.tickRateHz
      : DEFAULT_RULES_CONFIG.tickRateHz;
  const pipSpeed =
    Number.isFinite(rules.pipSpeed) && rules.pipSpeed > 0
      ? rules.pipSpeed
      : DEFAULT_RULES_CONFIG.pipSpeed;
  return Math.max(1, Math.round((amount * tickRateHz) / pipSpeed));
}

/**
 * Compile a single validated AgentPlanStep into 60 Hz simulation Intents
 * with zero hardcoded tactical overrides.
 */
export function compileAgentPlanStep(
  step: AgentPlanStep,
  rules: Pick<RulesConfig, "tickRateHz" | "pipSpeed"> = DEFAULT_RULES_CONFIG,
): Intent[] {
  const amount = sanitizeStepAmount(step.amount);

  if (step.action === "wait" || step.dir === "none") {
    return Array.from({ length: amount }, () => NEUTRAL_INTENT);
  }

  if (step.action === "move") {
    const ticks = resolveMoveTicks(amount, rules);
    const moveIntent: Intent = { move: step.dir, push: false };
    return Array.from({ length: ticks }, () => moveIntent);
  }

  const intents: Intent[] = [{ move: step.dir, push: true }];
  for (let i = 1; i < amount; i += 1) {
    intents.push(NEUTRAL_INTENT);
  }
  return intents;
}

/**
 * Compile a validated AgentPlan sequentially into tick-aligned Intents paired with
 * their originating step index for HUD progress tracking.
 */
export function compileAgentPlanWithSteps(
  plan: AgentPlan,
  rules: Pick<RulesConfig, "tickRateHz" | "pipSpeed"> = DEFAULT_RULES_CONFIG,
): CompiledAgentIntent[] {
  const compiled: CompiledAgentIntent[] = [];
  for (let stepIndex = 0; stepIndex < plan.actions.length; stepIndex += 1) {
    const step = plan.actions[stepIndex];
    if (step === undefined) {
      continue;
    }
    for (const intent of compileAgentPlanStep(step, rules)) {
      compiled.push({ intent, stepIndex });
    }
  }
  return compiled;
}

/** Compile a validated AgentPlan sequentially into a flat 60 Hz Intent stream. */
export function compileAgentPlan(
  plan: AgentPlan,
  rules: Pick<RulesConfig, "tickRateHz" | "pipSpeed"> = DEFAULT_RULES_CONFIG,
): Intent[] {
  return compileAgentPlanWithSteps(plan, rules).map((entry) => entry.intent);
}
