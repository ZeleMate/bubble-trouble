import type { AgentPlan } from "../../controllers/index.js";

/** Why the proxy could not give an answer, as told to the browser and to the log. */
export interface ProxyFailure {
  readonly ok: false;
  readonly status: number;
  /** Another try could help. Such a failure upstream also counts against the breaker. */
  readonly retryable: boolean;
  readonly reason: string;
  /** For the log only. */
  readonly errorCode: string;
  /** Set if OpenRouter charged for the failed attempt. */
  readonly costUsd?: number;
}

export interface PlanSuccess {
  readonly ok: true;
  readonly plan: AgentPlan;
  readonly costUsd: number;
}

export type PlanOutcome = PlanSuccess | ProxyFailure;

export function refuse(
  status: number,
  errorCode: string,
  reason: string,
): ProxyFailure {
  return { ok: false, status, retryable: false, errorCode, reason };
}

/** The browser hung up, so there is nobody left to answer. */
export const CLIENT_ABORTED = refuse(
  499,
  "client_aborted",
  "Client closed the request.",
);

export function roundUsd(value: number): number {
  return Number(Math.max(0, value).toFixed(9));
}
