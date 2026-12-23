import {
  NEUTRAL_WAIT_PLAN,
  parseAgentPlan,
  type AgentPlan,
} from "../agentPlanSchema.js";
import type {
  AgentPlanRequest,
  AgentPlanResult,
  AgentTransport,
} from "../agentTransport.js";

export type MockAgentTransportStep = AgentPlan | AgentPlanResult;

export type MockAgentTransportHandler = (
  req: AgentPlanRequest,
  callIndex: number,
  signal: AbortSignal,
) => MockAgentTransportStep | Promise<MockAgentTransportStep>;

export interface MockAgentTransportOptions {
  readonly responses?: readonly MockAgentTransportStep[];
  readonly handler?: MockAgentTransportHandler;
  readonly delayMs?: number;
  readonly defaultCostUsd?: number;
  readonly defaultLatencyMs?: number;
  readonly repeatLast?: boolean;
}

function isAgentPlanResult(value: unknown): value is AgentPlanResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    typeof value.ok === "boolean"
  );
}

function isSignalAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

function waitWithAbort(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(!isSignalAborted(signal));
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function aborted(reason: string): AgentPlanResult {
  return { ok: false, retryable: true, reason };
}

/**
 * Deterministic AgentTransport stub for Vitest, Playwright smoke tests, and headless evaluation.
 */
export class MockAgentTransport implements AgentTransport {
  private readonly responses: readonly MockAgentTransportStep[];
  private readonly handler: MockAgentTransportHandler | undefined;
  private readonly delayMs: number;
  private readonly defaultCostUsd: number;
  private readonly defaultLatencyMs: number;
  private readonly repeatLast: boolean;
  private readonly recordedRequests: AgentPlanRequest[] = [];

  constructor(options: MockAgentTransportOptions = {}) {
    this.responses = options.responses ?? [NEUTRAL_WAIT_PLAN];
    this.handler = options.handler;
    this.delayMs = Math.max(0, options.delayMs ?? 0);
    this.defaultCostUsd = Math.max(0, options.defaultCostUsd ?? 0.00003);
    this.defaultLatencyMs = Math.max(0, options.defaultLatencyMs ?? 12);
    this.repeatLast = options.repeatLast ?? true;
  }

  get requests(): readonly AgentPlanRequest[] {
    return this.recordedRequests;
  }

  async requestPlan(
    req: AgentPlanRequest,
    signal: AbortSignal,
  ): Promise<AgentPlanResult> {
    if (isSignalAborted(signal)) return aborted("Mock request aborted.");

    const callIndex = this.recordedRequests.length;
    this.recordedRequests.push(req);
    if (this.delayMs > 0 && !(await waitWithAbort(this.delayMs, signal))) {
      return aborted("Mock request aborted during delay.");
    }

    const step =
      this.handler !== undefined
        ? await this.handler(req, callIndex, signal)
        : this.scriptedStep(callIndex);
    if (isSignalAborted(signal)) return aborted("Mock request aborted.");
    if (isAgentPlanResult(step) && !step.ok) return step;

    const answer = isAgentPlanResult(step)
      ? step
      : {
          plan: step,
          costUsd: this.defaultCostUsd,
          latencyMs: this.defaultLatencyMs,
        };
    const parsed = parseAgentPlan(answer.plan);
    return parsed.ok
      ? {
          ok: true,
          plan: parsed.plan,
          costUsd: answer.costUsd,
          latencyMs: answer.latencyMs,
        }
      : {
          ok: false,
          retryable: true,
          reason: `Invalid mock plan: ${parsed.reason}`,
        };
  }

  private scriptedStep(callIndex: number): MockAgentTransportStep {
    return (
      this.responses[callIndex] ??
      (this.repeatLast ? this.responses.at(-1) : undefined) ??
      NEUTRAL_WAIT_PLAN
    );
  }
}
