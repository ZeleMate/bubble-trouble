import { z } from "zod";
import {
  MAX_SESSION_USD,
  MAX_STRATEGY_PROMPT_LENGTH,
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

// Each field falls back on its own, so one malformed field cannot hide a billed cost.
// A non-boolean `retryable` never grants a retry.
const FailureEnvelopeSchema = z.object({
  reason: z.string().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  retryable: z.boolean().optional().catch(false),
  status: z.number().int().optional().catch(undefined),
  costUsd: z.number().min(0).optional().catch(undefined),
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

function isFailureEnvelope(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    value.ok === false
  );
}

/** Validate a failure body and apply one retry rule for HTTP errors and `ok: false` envelopes. */
function parseFailureEnvelope(
  body: unknown,
  httpStatus: number,
  fallbackReason: string,
): AgentPlanFailure {
  const parsed = FailureEnvelopeSchema.safeParse(body);
  const data = parsed.success ? parsed.data : {};
  const isHttpError = httpStatus < 200 || httpStatus > 299;
  const status = isHttpError ? httpStatus : (data.status ?? httpStatus);

  let retryable: boolean;
  if (isNonRetryableHttpStatus(status)) {
    retryable = false;
  } else if (status === 429) {
    retryable = data.retryable === true;
  } else {
    retryable = data.retryable ?? true;
  }

  return {
    ok: false,
    retryable,
    status,
    reason: sanitizeErrorReason(data.reason ?? data.error ?? fallbackReason),
    ...(data.costUsd !== undefined ? { costUsd: data.costUsd } : {}),
  };
}

function retryLater(reason: string): AgentPlanFailure {
  return { ok: false, retryable: true, reason };
}

/** Turn an answer of the agent endpoint into a checked Plan or a failure. */
async function readPlanResponse(
  response: AgentTransportResponse,
  elapsedMs: number,
): Promise<AgentPlanResult> {
  const { status } = response;
  const httpError = `Agent endpoint returned HTTP ${String(status)}.`;

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return response.ok
      ? {
          ...retryLater("Malformed JSON response from agent endpoint."),
          status,
        }
      : {
          ok: false,
          retryable: !isNonRetryableHttpStatus(status) && status !== 429,
          status,
          reason: httpError,
        };
  }
  if (!response.ok) return parseFailureEnvelope(body, status, httpError);
  if (isFailureEnvelope(body)) {
    return parseFailureEnvelope(body, status, "Agent request failed.");
  }

  const envelope = HttpSuccessEnvelopeSchema.safeParse(body);
  if (!envelope.success) {
    return {
      ok: false,
      retryable: false,
      status,
      reason: "Invalid or missing agent response cost metadata.",
    };
  }
  const { plan, costUsd, latencyMs = elapsedMs } = envelope.data;
  const parsed = parseAgentPlan(plan);
  return parsed.ok
    ? { ok: true, plan: parsed.plan, costUsd, latencyMs }
    : {
        ok: false,
        retryable: true,
        status,
        reason: sanitizeErrorReason(`Invalid agent plan: ${parsed.reason}`),
        costUsd,
      };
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
    if (signal.aborted) return retryLater("Agent request aborted.");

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
        return retryLater("Agent request timed out or aborted.");
      }
      return retryLater(
        sanitizeErrorReason(
          err instanceof Error ? err.message : "Network transport error.",
        ),
      );
    }
    const elapsedMs = Math.max(0, Math.round(this.now() - startedAt));
    return readPlanResponse(response, elapsedMs);
  }
}
