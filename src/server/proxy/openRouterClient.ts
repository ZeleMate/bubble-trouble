import { z } from "zod";
import {
  AGENT_PLAN_JSON_SCHEMA,
  MAX_AGENT_OUTPUT_TOKENS,
  buildAgentMessages,
  parseAgentPlan,
  providerRoutingFor,
  type AgentPlanRequest,
} from "../../controllers/index.js";
import { PayloadTooLargeError } from "./http.js";
import {
  CLIENT_ABORTED,
  refuse,
  roundUsd,
  type PlanOutcome,
  type ProxyFailure,
} from "./outcome.js";

export const OPENROUTER_CHAT_COMPLETIONS_URL =
  "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_KEY_URL = "https://openrouter.ai/api/v1/key";
const MAX_KEY_CHECK_TIMEOUT_MS = 5_000;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_REGEX = /[\u0000-\u001f\u007f]/g;
const BEARER_TOKEN_REGEX = /Bearer\s+[A-Za-z0-9._-]+/gi;
const API_KEY_TOKEN_REGEX = /\bsk-(?:or-v1-)?[A-Za-z0-9_-]{4,}/gi;
const MAX_ERROR_REASON_LENGTH = 240;

/** Trying again does not help: the request, the key or the money is the problem. */
const FINAL_STATUSES: ReadonlySet<number> = new Set([400, 401, 402, 403]);

const OpenRouterKeyResponseSchema = z.object({
  data: z.object({
    limit_remaining: z.number().min(0).nullable().optional(),
  }),
});

const OpenRouterErrorBodySchema = z.object({
  error: z
    .object({
      code: z.union([z.number(), z.string()]).optional(),
      status: z.number().int().optional(),
      message: z.string().optional(),
    })
    .optional(),
  message: z.string().optional(),
  reason: z.string().optional(),
});

const OpenRouterStrictUsageSchema = z
  .object({
    cost: z.number().min(0),
  })
  .loose();

const OpenRouterContentPartSchema = z.object({
  type: z.string().optional(),
  text: z.string().optional(),
});

const OpenRouterSuccessBodySchema = z
  .object({
    error: z
      .object({
        code: z.union([z.number(), z.string()]).optional(),
        status: z.number().int().optional(),
        message: z.string().optional(),
      })
      .optional(),
    choices: z
      .array(
        z
          .object({
            message: z
              .object({
                content: z
                  .union([z.string(), z.array(OpenRouterContentPartSchema)])
                  .nullable()
                  .optional(),
                tool_calls: z.array(z.unknown()).nullable().optional(),
                function_call: z.unknown().nullable().optional(),
              })
              .loose()
              .optional(),
            finish_reason: z.unknown().optional(),
          })
          .loose(),
      )
      .optional(),
    usage: z.unknown().optional(),
  })
  .loose();

export interface ProxyFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
  text?(): Promise<string>;
}

export interface ProxyFetchInit {
  readonly method: "GET" | "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: AbortSignal;
}

export type ProxyFetch = (
  url: string,
  init: ProxyFetchInit,
) => Promise<ProxyFetchResponse>;

export interface OpenRouterClientOptions {
  readonly fetchImpl: ProxyFetch;
  readonly requestTimeoutMs: number;
}

/** What OpenRouter says about the key. `remainingUsd` is missing if the key has no limit. */
export type KeyStatus =
  | {
      readonly ok: true;
      readonly status: number;
      readonly remainingUsd?: number;
    }
  | { readonly ok: true; readonly status: number; readonly unreadable: true }
  | { readonly ok: false; readonly status: number; readonly errorCode: string };

/** Make text from OpenRouter or from an error safe to show: no secrets, one short line. */
export function sanitizeReason(raw: string, apiKey?: string): string {
  let out = raw;
  if (apiKey !== undefined && apiKey.length >= 4) {
    out = out.split(apiKey).join("[REDACTED]");
  }
  out = out
    .replace(BEARER_TOKEN_REGEX, "Bearer [REDACTED]")
    .replace(API_KEY_TOKEN_REGEX, "[REDACTED]")
    .replace(CONTROL_CHARS_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (out.length === 0) {
    return "Upstream agent request failed.";
  }
  return out.slice(0, MAX_ERROR_REASON_LENGTH);
}

function isSpendLimitReason(message: string): boolean {
  return /(?:spend|limit|quota|credit|insufficient|budget|exhausted)/i.test(
    message,
  );
}

function extractMessageContent(
  rawContent:
    | string
    | readonly {
        readonly type?: string | undefined;
        readonly text?: string | undefined;
      }[]
    | null
    | undefined,
): string | null {
  if (typeof rawContent === "string") {
    return rawContent;
  }
  if (rawContent !== null && rawContent !== undefined) {
    const parts: string[] = [];
    for (const part of rawContent) {
      if (
        (part.type === undefined || part.type === "text") &&
        typeof part.text === "string"
      ) {
        parts.push(part.text);
      }
    }
    return parts.length > 0 ? parts.join("") : null;
  }
  return null;
}

/** The HTTP status inside an error that OpenRouter wrapped in a 200. */
function embeddedErrorStatus(error: {
  readonly code?: number | string | undefined;
  readonly status?: number | undefined;
}): number {
  for (const candidate of [error.status, error.code]) {
    const status =
      typeof candidate === "string"
        ? Number.parseInt(candidate, 10)
        : candidate;
    if (
      status !== undefined &&
      Number.isInteger(status) &&
      status >= 400 &&
      status <= 599
    ) {
      return status;
    }
  }
  return 502;
}

function upstreamFailure(
  status: number,
  errorCode: string,
  reason: string,
): ProxyFailure {
  const retryable =
    !FINAL_STATUSES.has(status) &&
    !(status === 429 && isSpendLimitReason(reason));
  return { ok: false, status, retryable, errorCode, reason };
}

/** Speaks OpenRouter's protocol. Every answer, error and timeout becomes a PlanOutcome. */
export class OpenRouterClient {
  constructor(private readonly options: OpenRouterClientOptions) {}

  async fetchKeyStatus(apiKey: string): Promise<KeyStatus> {
    const timeoutMs = Math.min(
      this.options.requestTimeoutMs,
      MAX_KEY_CHECK_TIMEOUT_MS,
    );
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, timeoutMs);
    try {
      const res = await this.options.fetchImpl(OPENROUTER_KEY_URL, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      const { status } = res;
      if (!res.ok) {
        return { ok: false, status, errorCode: `http_${String(status)}` };
      }
      const parsed = OpenRouterKeyResponseSchema.safeParse(await res.json());
      if (!parsed.success) {
        return { ok: true, status, unreadable: true };
      }
      const remaining = parsed.data.data.limit_remaining;
      return typeof remaining === "number"
        ? { ok: true, status, remainingUsd: roundUsd(remaining) }
        : { ok: true, status };
    } catch {
      return { ok: false, status: 502, errorCode: "key_check_error" };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** Ask the model for its next Plan. `clientGone` stops a request nobody waits for. */
  async requestPlan(
    request: AgentPlanRequest,
    apiKey: string,
    clientGone: AbortSignal,
  ): Promise<PlanOutcome> {
    const { requestTimeoutMs } = this.options;
    const upstream = new AbortController();
    const deadline = new AbortController();
    // The timeout also covers the body, or a stalled one would block every later request.
    const timeoutId = setTimeout(() => {
      deadline.abort();
      upstream.abort();
    }, requestTimeoutMs);
    const timeout = (): ProxyFailure =>
      upstreamFailure(
        504,
        "upstream_timeout",
        `OpenRouter request timed out after ${String(requestTimeoutMs)} ms.`,
      );

    try {
      let response: ProxyFetchResponse;
      const stop = (): void => {
        upstream.abort();
      };
      clientGone.addEventListener("abort", stop);
      try {
        response = await this.postPlanRequest(request, apiKey, upstream.signal);
      } catch (err) {
        if (clientGone.aborted) {
          return CLIENT_ABORTED;
        }
        return deadline.signal.aborted
          ? timeout()
          : upstreamFailure(
              502,
              "upstream_network_error",
              sanitizeReason(
                err instanceof Error
                  ? err.message
                  : "OpenRouter transport error.",
                apiKey,
              ),
            );
      } finally {
        // An answer that has begun is paid for, so its cost is read even if the client left.
        clientGone.removeEventListener("abort", stop);
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch (err) {
        if (response.ok) {
          if (err instanceof PayloadTooLargeError) {
            // Paid for, but its cost was in the part not read. Another try could cost the same.
            return refuse(502, "upstream_too_large", err.message);
          }
          return deadline.signal.aborted
            ? timeout()
            : upstreamFailure(
                502,
                "upstream_invalid_json",
                "Upstream returned malformed JSON.",
              );
        }
        const { status } = response;
        const failure = upstreamFailure(
          status,
          "upstream_invalid_json",
          `OpenRouter returned HTTP ${String(status)}.`,
        );
        // Without its text, a 429 could be a spend limit. Do not run into it again.
        return status === 429 ? { ...failure, retryable: false } : failure;
      }
      return response.ok
        ? readCompletion(body, apiKey)
        : readErrorBody(response.status, body, apiKey);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private postPlanRequest(
    request: AgentPlanRequest,
    apiKey: string,
    signal: AbortSignal,
  ): Promise<ProxyFetchResponse> {
    return this.options.fetchImpl(OPENROUTER_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Title": "Tide Poppers",
      },
      body: JSON.stringify({
        model: request.model,
        messages: buildAgentMessages({
          snapshot: request.snapshot,
          strategyPrompt: request.strategyPrompt,
        }),
        stream: false,
        max_tokens: MAX_AGENT_OUTPUT_TOKENS,
        reasoning: { effort: request.reasoningEffort },
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "tide_poppers_agent_plan",
            strict: true,
            schema: AGENT_PLAN_JSON_SCHEMA,
          },
        },
        provider: providerRoutingFor(request.model),
      }),
      signal,
    });
  }
}

function readErrorBody(
  status: number,
  body: unknown,
  apiKey: string,
): ProxyFailure {
  const parsed = OpenRouterErrorBodySchema.safeParse(body);
  const message = parsed.success
    ? (parsed.data.error?.message ?? parsed.data.reason ?? parsed.data.message)
    : undefined;
  return upstreamFailure(
    status,
    `upstream_http_${String(status)}`,
    sanitizeReason(
      message ?? `OpenRouter returned HTTP ${String(status)}.`,
      apiKey,
    ),
  );
}

/** Find the Plan in a 200 answer. Its cost counts even if the Plan is unusable. */
function readCompletion(body: unknown, apiKey: string): PlanOutcome {
  const parsed = OpenRouterSuccessBodySchema.safeParse(body);
  if (!parsed.success) {
    return upstreamFailure(
      502,
      "invalid_upstream_envelope",
      "Upstream response failed schema validation.",
    );
  }
  const { error, usage, choices } = parsed.data;
  if (error !== undefined) {
    const status = embeddedErrorStatus(error);
    return upstreamFailure(
      status,
      `upstream_body_error_${String(status)}`,
      sanitizeReason(
        error.message ?? `OpenRouter returned error ${String(status)}.`,
        apiKey,
      ),
    );
  }

  const parsedUsage = OpenRouterStrictUsageSchema.safeParse(usage);
  if (!parsedUsage.success) {
    // The caps cannot work without costs, so do not try again.
    return refuse(
      502,
      "invalid_cost_metadata",
      "Missing or invalid OpenRouter cost metadata.",
    );
  }
  const costUsd = roundUsd(parsedUsage.data.cost);
  const unusable = (errorCode: string, reason: string): ProxyFailure => ({
    ...upstreamFailure(502, errorCode, reason),
    costUsd,
  });

  const choice = choices?.[0];
  const message = choice?.message;
  if (
    (message?.tool_calls ?? []).length > 0 ||
    (message?.function_call ?? null) !== null
  ) {
    return unusable(
      "disallowed_tool_call",
      "Upstream model attempted disallowed tool call.",
    );
  }
  const content = extractMessageContent(message?.content);
  const plan = content === null ? null : parseAgentPlan(content);
  if (plan?.ok !== true && choice?.finish_reason === "length") {
    return unusable(
      "output_truncated",
      `The model hit the limit of ${String(MAX_AGENT_OUTPUT_TOKENS)} output tokens before its plan was complete.`,
    );
  }
  if (plan === null) {
    return unusable(
      "empty_completion",
      "Upstream model returned empty completion content.",
    );
  }
  if (!plan.ok) {
    return unusable(
      "invalid_agent_plan",
      sanitizeReason(`Invalid agent plan: ${plan.reason}`, apiKey),
    );
  }
  return { ok: true, plan: plan.plan, costUsd };
}
