import { AgentPlanSchema, type AgentPlan } from "../../controllers/index.js";
import { MAX_RAW_PLAN_BYTES } from "./protocol.js";

export interface PlanTextResult {
  readonly jsonValid: boolean;
  readonly schemaValid: boolean;
  readonly validationErrors: readonly string[];
  readonly plan: AgentPlan | null;
}

export function formatZodIssues(
  issues: readonly {
    readonly path: readonly PropertyKey[];
    readonly message: string;
  }[],
): string[] {
  return issues.map(
    ({ path, message }) =>
      `${path.map(String).join(".") || "<root>"}: ${message}`,
  );
}

function invalid(
  jsonValid: boolean,
  validationErrors: readonly string[],
): PlanTextResult {
  return { jsonValid, schemaValid: false, validationErrors, plan: null };
}

/** Parse what an LLM wrote as its Plan, and say what is wrong with it. */
export function parsePlanText(text: string): PlanTextResult {
  if (Buffer.byteLength(text, "utf8") > MAX_RAW_PLAN_BYTES) {
    return invalid(false, [
      `rawPlanText exceeds ${String(MAX_RAW_PLAN_BYTES)} byte limit.`,
    ]);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return invalid(false, ["Invalid JSON payload."]);
  }
  const parsed = AgentPlanSchema.safeParse(json);
  return parsed.success
    ? {
        jsonValid: true,
        schemaValid: true,
        validationErrors: [],
        plan: parsed.data,
      }
    : invalid(true, formatZodIssues(parsed.error.issues));
}
