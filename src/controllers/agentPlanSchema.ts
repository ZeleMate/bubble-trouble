import { z } from "zod";

export const AgentActionKindSchema = z.enum(["move", "push", "wait"]);
export const AgentActionDirSchema = z.enum([
  "up",
  "down",
  "left",
  "right",
  "none",
]);

export const AgentPlanStepSchema = z
  .object({
    action: AgentActionKindSchema,
    dir: AgentActionDirSchema,
    amount: z.number().int().min(1).max(30),
  })
  .strict();

export const AgentPlanSchema = z
  .object({
    thought: z.string(),
    actions: z.array(AgentPlanStepSchema).min(1).max(16),
  })
  .strict();

export type AgentActionKind = z.infer<typeof AgentActionKindSchema>;
export type AgentActionDir = z.infer<typeof AgentActionDirSchema>;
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
