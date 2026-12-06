import { z } from "zod";
import {
  MAX_SESSION_USD,
  MAX_STRATEGY_PROMPT_LENGTH,
  NEUTRAL_WAIT_PLAN,
  PinnedAgentModelSchema,
  ReasoningEffortSchema,
  parseAgentPlan,
  type AgentPlan,
  type PinnedAgentModel,
  type ReasoningEffort,
} from "./agentPlanSchema.js";
import { ArenaSnapshotSchema, type ArenaSnapshot } from "./arenaSnapshot.js";

export interface AgentPlanRequest {
  readonly model: PinnedAgentModel;
  readonly reasoningEffort: ReasoningEffort;
  readonly strategyPrompt: string;
  readonly snapshot: ArenaSnapshot;
  readonly maxRunUsd: number;
}

export const AgentPlanRequestSchema = z
  .object({
    model: PinnedAgentModelSchema,
    reasoningEffort: ReasoningEffortSchema,
    strategyPrompt: z.string().max(MAX_STRATEGY_PROMPT_LENGTH).optional(),
    snapshot: ArenaSnapshotSchema,
    maxRunUsd: z.number().positive().max(MAX_SESSION_USD).optional(),
  })
  .strict();

export interface AgentPlanSuccess {
  readonly ok: true;
  readonly plan: AgentPlan;
  readonly costUsd: number;
  readonly latencyMs: number;
}

export interface AgentPlanFailure {
  readonly ok: false;
  readonly retryable: boolean;
  readonly status?: number;
  readonly reason: string;
  readonly costUsd?: number;
}

export type AgentPlanResult = AgentPlanSuccess | AgentPlanFailure;

export interface AgentTransport {
  requestPlan(
    req: AgentPlanRequest,
    signal: AbortSignal,
  ): Promise<AgentPlanResult>;
}

export interface AgentTransportResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export interface AgentTransportRequestInit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
}

export type AgentTransportFetch = (
  input: string,
  init: AgentTransportRequestInit,
) => Promise<AgentTransportResponse>;

export interface HttpAgentTransportOptions {
  readonly endpoint?: string;
  readonly fetchImpl?: AgentTransportFetch;
  readonly now?: () => number;
}

const HttpErrorEnvelopeSchema = z.object({
  reason: z.string().optional(),
  error: z.string().optional(),
  retryable: z.boolean().optional(),
  status: z.number().int().optional(),
  costUsd: z.unknown().optional(),
});

const HttpSuccessEnvelopeSchema = z.object({
  ok: z.literal(true).optional(),
  plan: z.unknown(),
  costUsd: z.number().min(0),
  latencyMs: z.number().min(0).optional(),
});

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_REGEX = /[\u0000-\u001f\u007f]/g;
const BEARER_OR_KEY_REGEX = /(?:Bearer\s+[A-Za-z0-9._-]+|sk-[A-Za-z0-9_-]+)/gi;
const MAX_REASON_LENGTH = 240;

function sanitizeErrorReason(raw: string): string {
  const redacted = raw
    .replace(BEARER_OR_KEY_REGEX, "[REDACTED]")
    .replace(CONTROL_CHARS_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (redacted.length === 0) {
    return "Unknown agent transport error.";
  }
  return redacted.slice(0, MAX_REASON_LENGTH);
}

function isNonRetryableHttpStatus(status: number): boolean {
  return status === 400 || status === 401 || status === 402 || status === 403;
}

function defaultFetchImpl(
  input: string,
  init: AgentTransportRequestInit,
): Promise<AgentTransportResponse> {
  return globalThis.fetch(input, {
    method: init.method,
    headers: { ...init.headers },
    body: init.body,
    signal: init.signal,
  });
}

function isAbortError(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) {
    return true;
  }
  return err instanceof Error && err.name === "AbortError";
}

function isAgentPlanResultFailure(value: unknown): value is {
  readonly ok: false;
  readonly retryable?: boolean;
  readonly status?: number;
  readonly reason?: string;
  readonly costUsd?: unknown;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    value.ok === false
  );
}

function extractOptionalCostUsd(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return undefined;
}

/**
 * Browser/BFF AgentTransport calling same-origin POST /api/agent/act and validating
 * every response via AgentPlanSchema.safeParse() before returning to the simulation adapter.
 */
export class HttpAgentTransport implements AgentTransport {
  private readonly endpoint: string;
  private readonly fetchImpl: AgentTransportFetch;
  private readonly now: () => number;

  constructor(options: HttpAgentTransportOptions = {}) {
    this.endpoint = options.endpoint ?? "/api/agent/act";
    this.fetchImpl = options.fetchImpl ?? defaultFetchImpl;
    this.now = options.now ?? (() => performance.now());
  }

  async requestPlan(
    req: AgentPlanRequest,
    signal: AbortSignal,
  ): Promise<AgentPlanResult> {
    if (signal.aborted) {
      return {
        ok: false,
        retryable: true,
        reason: "Agent request aborted.",
      };
    }

    const startedAt = this.now();
    let response: AgentTransportResponse;
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(req),
        signal,
      });
    } catch (err) {
      if (isAbortError(err, signal)) {
        return {
          ok: false,
          retryable: true,
          reason: "Agent request timed out or aborted.",
        };
      }
      const message =
        err instanceof Error ? err.message : "Network transport error.";
      return {
        ok: false,
        retryable: true,
        reason: sanitizeErrorReason(message),
      };
    }

    const elapsedMs = Math.max(0, Math.round(this.now() - startedAt));

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      if (!response.ok) {
        const retryable =
          isNonRetryableHttpStatus(response.status) || response.status === 429
            ? false
            : true;
        return {
          ok: false,
          retryable,
          status: response.status,
          reason: `Agent endpoint returned HTTP ${String(response.status)}.`,
        };
      }
      return {
        ok: false,
        retryable: true,
        status: response.status,
        reason: "Malformed JSON response from agent endpoint.",
      };
    }

    if (!response.ok) {
      const parsedErr = HttpErrorEnvelopeSchema.safeParse(body);
      const errData = parsedErr.success ? parsedErr.data : {};
      const rawReason =
        errData.reason ??
        errData.error ??
        `Agent endpoint returned HTTP ${String(response.status)}.`;
      const costUsd = extractOptionalCostUsd(errData.costUsd);

      let retryable: boolean;
      if (isNonRetryableHttpStatus(response.status)) {
        retryable = false;
      } else if (response.status === 429) {
        retryable = errData.retryable === true;
      } else {
        retryable = errData.retryable ?? true;
      }

      return {
        ok: false,
        retryable,
        status: response.status,
        reason: sanitizeErrorReason(rawReason),
        ...(costUsd !== undefined ? { costUsd } : {}),
      };
    }

    if (isAgentPlanResultFailure(body)) {
      const status =
        typeof body.status === "number" ? body.status : response.status;
      const retryable = isNonRetryableHttpStatus(status)
        ? false
        : (body.retryable ?? true);
      const reason =
        typeof body.reason === "string" ? body.reason : "Agent request failed.";
      const costUsd = extractOptionalCostUsd(body.costUsd);
      return {
        ok: false,
        retryable,
        status,
        reason: sanitizeErrorReason(reason),
        ...(costUsd !== undefined ? { costUsd } : {}),
      };
    }

    const parsedEnvelope = HttpSuccessEnvelopeSchema.safeParse(body);
    if (!parsedEnvelope.success) {
      return {
        ok: false,
        retryable: false,
        status: response.status,
        reason: "Invalid or missing agent response cost metadata.",
      };
    }

    const parsedPlan = parseAgentPlan(parsedEnvelope.data.plan);
    if (!parsedPlan.ok) {
      return {
        ok: false,
        retryable: true,
        status: response.status,
        reason: sanitizeErrorReason(`Invalid agent plan: ${parsedPlan.reason}`),
        costUsd: parsedEnvelope.data.costUsd,
      };
    }

    return {
      ok: true,
      plan: parsedPlan.plan,
      costUsd: parsedEnvelope.data.costUsd,
      latencyMs: parsedEnvelope.data.latencyMs ?? elapsedMs,
    };
  }
}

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
    if (isSignalAborted(signal)) {
      return {
        ok: false,
        retryable: true,
        reason: "Mock request aborted.",
      };
    }

    const callIndex = this.recordedRequests.length;
    this.recordedRequests.push(req);

    if (this.delayMs > 0) {
      const completedDelay = await waitWithAbort(this.delayMs, signal);
      if (!completedDelay || isSignalAborted(signal)) {
        return {
          ok: false,
          retryable: true,
          reason: "Mock request aborted during delay.",
        };
      }
    }

    let step: MockAgentTransportStep;
    if (this.handler !== undefined) {
      step = await this.handler(req, callIndex, signal);
    } else if (callIndex < this.responses.length) {
      step = this.responses[callIndex] ?? NEUTRAL_WAIT_PLAN;
    } else if (this.repeatLast && this.responses.length > 0) {
      step = this.responses[this.responses.length - 1] ?? NEUTRAL_WAIT_PLAN;
    } else {
      step = NEUTRAL_WAIT_PLAN;
    }

    if (isSignalAborted(signal)) {
      return {
        ok: false,
        retryable: true,
        reason: "Mock request aborted.",
      };
    }

    if (isAgentPlanResult(step)) {
      if (!step.ok) {
        return step;
      }
      const parsed = parseAgentPlan(step.plan);
      if (!parsed.ok) {
        return {
          ok: false,
          retryable: true,
          reason: `Invalid mock plan: ${parsed.reason}`,
        };
      }
      return {
        ok: true,
        plan: parsed.plan,
        costUsd: step.costUsd,
        latencyMs: step.latencyMs,
      };
    }

    const parsed = parseAgentPlan(step);
    if (!parsed.ok) {
      return {
        ok: false,
        retryable: true,
        reason: `Invalid mock plan: ${parsed.reason}`,
      };
    }

    return {
      ok: true,
      plan: parsed.plan,
      costUsd: this.defaultCostUsd,
      latencyMs: this.defaultLatencyMs,
    };
  }
}
