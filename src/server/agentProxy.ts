import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import {
  AgentPlanRequestSchema,
  DEFAULT_REQUEST_TIMEOUT_MS,
  MAX_CONSECUTIVE_AGENT_FAILURES,
  MAX_SESSION_USD,
  PINNED_AGENT_MODELS,
  positiveIntOr,
  resolveReasoningEffort,
  type AgentPlanRequest,
  type PinnedAgentModel,
  type ReasoningEffort,
} from "../controllers/index.js";
import {
  PayloadTooLargeError,
  getHeader,
  readRequestBodyUtf8,
  readResponseJson,
  sendJson,
} from "./proxy/http.js";
import { CircuitBreaker, SpendLedger } from "./proxy/limits.js";
import { rejectForeignCaller } from "./proxy/localhostGuard.js";
import {
  OpenRouterClient,
  sanitizeReason,
  type ProxyFetch,
  type ProxyFetchInit,
  type ProxyFetchResponse,
} from "./proxy/openRouterClient.js";
import {
  CLIENT_ABORTED,
  refuse,
  roundUsd,
  type PlanOutcome,
  type ProxyFailure,
} from "./proxy/outcome.js";

export const MAX_PROXY_REQUEST_BYTES = 64 * 1024;
/** Far more than a Plan with its reasoning and metadata needs. */
export const MAX_UPSTREAM_RESPONSE_BYTES = 1024 * 1024;
const DEFAULT_CIRCUIT_BREAKER_COOLDOWN_MS = 30_000;
const DEFAULT_KEY_CACHE_TTL_MS = 30_000;
export const SESSION_CAP_ENV_VAR = "AGENT_SESSION_CAP_USD";

export interface AgentHealthResponse {
  readonly configured: boolean;
  readonly allowlistedModels: readonly PinnedAgentModel[];
  readonly sessionSpendUsd: number;
  readonly sessionCapUsd: number;
  readonly keyRemainingUsd?: number;
}

export interface AgentProxyLogEntry {
  readonly event: "agent_health" | "agent_act" | "agent_key_check";
  readonly captureContent: "NO_CONTENT";
  readonly model?: PinnedAgentModel;
  readonly reasoningEffort?: ReasoningEffort;
  readonly status: number;
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly costUsd?: number;
  readonly sessionSpendUsd: number;
  readonly errorCode?: string;
}

export interface AgentProxyOptions {
  readonly apiKey?: string;
  readonly sessionCapUsd?: number;
  readonly requestTimeoutMs?: number;
  readonly maxRequestBytes?: number;
  readonly maxConsecutiveFailures?: number;
  readonly circuitBreakerCooldownMs?: number;
  readonly keyCacheTtlMs?: number;
  readonly fetchImpl?: ProxyFetch;
  readonly nowMs?: () => number;
  readonly onLog?: (entry: AgentProxyLogEntry) => void;
}

export type AgentProxyMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) => void;

export interface AgentProxyController {
  readonly middleware: AgentProxyMiddleware;
  handleRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean>;
  checkKeyStatus(force?: boolean): Promise<number | undefined>;
  getHealthStatus(): AgentHealthResponse;
  resetCircuitBreaker(): void;
}

type LogDetails = Pick<
  AgentProxyLogEntry,
  "model" | "reasoningEffort" | "costUsd" | "errorCode"
>;

async function defaultProxyFetch(
  url: string,
  init: ProxyFetchInit,
): Promise<ProxyFetchResponse> {
  const response = await globalThis.fetch(url, {
    method: init.method,
    headers: { ...init.headers },
    // The upstream URLs are fixed. A redirect would send the prompt somewhere else.
    redirect: "error",
    ...(init.body !== undefined ? { body: init.body } : {}),
    ...(init.signal !== undefined ? { signal: init.signal } : {}),
  });
  return {
    ok: response.ok,
    status: response.status,
    json: () => readResponseJson(response, MAX_UPSTREAM_RESPONSE_BYTES),
  };
}

function defaultLog(entry: AgentProxyLogEntry): void {
  console.info(JSON.stringify(entry));
}

function resolveSessionCapUsd(explicit?: number): number {
  if (explicit !== undefined && Number.isFinite(explicit) && explicit > 0) {
    return Math.min(MAX_SESSION_USD, explicit);
  }
  const envRaw = process.env[SESSION_CAP_ENV_VAR];
  if (envRaw !== undefined && envRaw.trim().length > 0) {
    const parsed = Number.parseFloat(envRaw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(MAX_SESSION_USD, parsed);
    }
  }
  return MAX_SESSION_USD;
}

/** Check everything about a plan request that needs no key and no money. */
async function readPlanRequest(
  req: IncomingMessage,
  maxBytes: number,
  defaultMaxRunUsd: number,
): Promise<
  { readonly ok: true; readonly request: AgentPlanRequest } | ProxyFailure
> {
  const contentType = getHeader(req, "content-type")?.trim().toLowerCase();
  if (contentType?.startsWith("application/json") !== true) {
    return refuse(
      415,
      "unsupported_media_type",
      "Content-Type must be application/json.",
    );
  }

  let rawBody: string;
  try {
    rawBody = await readRequestBodyUtf8(req, maxBytes);
  } catch (err) {
    return err instanceof PayloadTooLargeError
      ? refuse(413, "payload_too_large", err.message)
      : {
          ...refuse(400, "body_read_error", "Failed to read request body."),
          retryable: true,
        };
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return refuse(400, "invalid_json", "Invalid JSON request body.");
  }

  const parsed = AgentPlanRequestSchema.safeParse(json);
  if (!parsed.success) {
    const reason = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
      .join("; ");
    return refuse(400, "invalid_request_schema", sanitizeReason(reason));
  }
  const { model, reasoningEffort, strategyPrompt, snapshot, maxRunUsd } =
    parsed.data;
  return {
    ok: true,
    request: {
      model,
      reasoningEffort: resolveReasoningEffort(model, reasoningEffort),
      strategyPrompt: strategyPrompt ?? "",
      snapshot,
      maxRunUsd: maxRunUsd ?? defaultMaxRunUsd,
    },
  };
}

/**
 * Create the localhost-only BFF proxy controller enforcing ASI03 origin checks,
 * pinned model allowlists, server-side prompts, USD caps, timeouts, and 5-strike breaker.
 *
 * Every route works out one outcome. Answering, logging, booking the cost and counting
 * failures then happen in one place, so no path can forget one of them.
 */
export function createAgentProxy(
  options: AgentProxyOptions = {},
): AgentProxyController {
  const nowMs = options.nowMs ?? Date.now;
  const onLog = options.onLog ?? defaultLog;
  const maxRequestBytes = positiveIntOr(
    options.maxRequestBytes,
    MAX_PROXY_REQUEST_BYTES,
  );
  const keyCacheTtlMs = positiveIntOr(
    options.keyCacheTtlMs,
    DEFAULT_KEY_CACHE_TTL_MS,
  );
  const openRouter = new OpenRouterClient({
    fetchImpl: options.fetchImpl ?? defaultProxyFetch,
    requestTimeoutMs: positiveIntOr(
      options.requestTimeoutMs,
      DEFAULT_REQUEST_TIMEOUT_MS,
    ),
  });
  const ledger = new SpendLedger(resolveSessionCapUsd(options.sessionCapUsd));
  const breaker = new CircuitBreaker({
    maxFailures: positiveIntOr(
      options.maxConsecutiveFailures,
      MAX_CONSECUTIVE_AGENT_FAILURES,
    ),
    cooldownMs: positiveIntOr(
      options.circuitBreakerCooldownMs,
      DEFAULT_CIRCUIT_BREAKER_COOLDOWN_MS,
    ),
    nowMs,
  });

  let lastKeyCheckMs: number | null = null;
  let keyCheckInFlight: Promise<number | undefined> | null = null;
  let planRequestQueue: Promise<unknown> = Promise.resolve();

  /**
   * Run plan requests one at a time. The session cap and the breaker are checked before the
   * upstream call but updated after it, so overlapping requests could all pass both checks.
   */
  const runExclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const run = planRequestQueue.then(task);
    planRequestQueue = run.catch(() => undefined);
    return run;
  };

  const getApiKey = (): string =>
    (options.apiKey ?? process.env.OPENROUTER_API_KEY ?? "").trim();

  /** Start the clock for one log entry. It never contains prompts, Plans or secrets. */
  const startLog = (event: AgentProxyLogEntry["event"]) => {
    const startedMs = nowMs();
    const latencyMs = (): number =>
      Math.max(0, Math.round(nowMs() - startedMs));
    const write = (
      status: number,
      ok: boolean,
      details: LogDetails = {},
    ): void => {
      onLog({
        event,
        captureContent: "NO_CONTENT",
        ...details,
        status,
        ok,
        latencyMs: latencyMs(),
        sessionSpendUsd: roundUsd(ledger.sessionSpendUsd),
      });
    };
    return { latencyMs, write };
  };

  const sendFailure = (
    res: ServerResponse,
    failure: ProxyFailure,
    headers?: Readonly<Record<string, string>>,
  ): void => {
    const { ok, status, retryable, reason, costUsd } = failure;
    sendJson(
      res,
      status,
      {
        ok,
        retryable,
        status,
        reason,
        ...(costUsd !== undefined ? { costUsd } : {}),
      },
      headers,
    );
  };

  const getHealthStatus = (): AgentHealthResponse => ({
    configured: getApiKey().length > 0,
    allowlistedModels: [...PINNED_AGENT_MODELS],
    sessionSpendUsd: roundUsd(ledger.sessionSpendUsd),
    sessionCapUsd: roundUsd(ledger.capUsd),
    ...(ledger.keyRemainingUsd !== undefined
      ? { keyRemainingUsd: roundUsd(ledger.keyRemainingUsd) }
      : {}),
  });

  const refreshKeyStatus = async (
    apiKey: string,
  ): Promise<number | undefined> => {
    const log = startLog("agent_key_check");
    const key = await openRouter.fetchKeyStatus(apiKey);
    lastKeyCheckMs = nowMs();
    // Without a readable answer, the last known limit still holds.
    if (key.ok && !("unreadable" in key)) {
      ledger.setKeyRemaining(key.remainingUsd);
    }
    log.write(key.status, key.ok, key.ok ? {} : { errorCode: key.errorCode });
    return ledger.keyRemainingUsd;
  };

  const checkKeyStatus = async (force = false): Promise<number | undefined> => {
    const apiKey = getApiKey();
    if (apiKey.length === 0) {
      ledger.setKeyRemaining(undefined);
      return undefined;
    }
    const isFresh =
      lastKeyCheckMs !== null && nowMs() - lastKeyCheckMs < keyCacheTtlMs;
    if (isFresh && !force) {
      return ledger.keyRemainingUsd;
    }
    keyCheckInFlight ??= refreshKeyStatus(apiKey).finally(() => {
      keyCheckInFlight = null;
    });
    return keyCheckInFlight;
  };

  const handleHealth = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const log = startLog("agent_health");
    const failure =
      rejectForeignCaller(req, "health") ?? rejectMethod(req, "GET");
    if (failure !== null) {
      sendFailure(res, failure, allowHeader(failure, "GET"));
      log.write(failure.status, false, { errorCode: failure.errorCode });
      return;
    }
    await checkKeyStatus();
    sendJson(res, 200, getHealthStatus());
    log.write(200, true);
  };

  /** Forward one plan request, unless a limit or a client that hung up speaks against it. */
  const forwardPlanRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
    request: AgentPlanRequest,
    apiKey: string,
  ): Promise<PlanOutcome> => {
    // It may have waited in the queue for a while.
    const refusal = res.destroyed
      ? CLIENT_ABORTED
      : (ledger.refusal() ?? breaker.refusal());
    if (refusal !== null) {
      return refusal;
    }

    const client = new AbortController();
    const onClientGone = (): void => {
      if (!res.writableEnded) {
        client.abort();
      }
    };
    req.on("aborted", onClientGone);
    res.on("close", onClientGone);
    const outcome = await openRouter
      .requestPlan(request, apiKey, client.signal)
      .finally(() => {
        req.off("aborted", onClientGone);
        res.off("close", onClientGone);
      });

    ledger.record(outcome.costUsd ?? 0);
    if (outcome.ok) {
      breaker.reset();
    } else if (outcome.retryable) {
      breaker.recordFailure();
    }
    return outcome;
  };

  const handleAct = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const log = startLog("agent_act");
    let details: LogDetails = {};
    const planOutcome = async (): Promise<PlanOutcome> => {
      const rejected =
        rejectForeignCaller(req, "act") ?? rejectMethod(req, "POST");
      if (rejected !== null) {
        return rejected;
      }
      const read = await readPlanRequest(req, maxRequestBytes, ledger.capUsd);
      if (!read.ok) {
        return read;
      }
      const { request } = read;
      details = {
        model: request.model,
        reasoningEffort: request.reasoningEffort,
      };
      const apiKey = getApiKey();
      return apiKey.length === 0
        ? refuse(
            503,
            "missing_api_key",
            "OPENROUTER_API_KEY is not configured on the local BFF server.",
          )
        : runExclusive(() => forwardPlanRequest(req, res, request, apiKey));
    };

    const outcome = await planOutcome();
    if (outcome.costUsd !== undefined) {
      details = { ...details, costUsd: outcome.costUsd };
    }
    if (outcome.ok) {
      const { ok, plan, costUsd } = outcome;
      sendJson(res, 200, { ok, plan, costUsd, latencyMs: log.latencyMs() });
      log.write(200, true, details);
      return;
    }
    if (outcome !== CLIENT_ABORTED) {
      sendFailure(res, outcome, allowHeader(outcome, "POST"));
    }
    log.write(outcome.status, false, {
      ...details,
      errorCode: outcome.errorCode,
    });
  };

  const handleRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> => {
    let pathname: string;
    try {
      pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    } catch {
      return false;
    }
    if (pathname === "/api/agent/health") {
      await handleHealth(req, res);
      return true;
    }
    if (pathname === "/api/agent/act") {
      await handleAct(req, res);
      return true;
    }
    if (pathname === "/api/agent" || pathname.startsWith("/api/agent/")) {
      sendFailure(
        res,
        rejectForeignCaller(req, "health") ??
          refuse(404, "unknown_route", "Unknown agent proxy route."),
      );
      return true;
    }
    return false;
  };

  const middleware: AgentProxyMiddleware = (req, res, next) => {
    void handleRequest(req, res)
      .then((handled) => {
        if (!handled) {
          next();
        }
      })
      .catch(() => {
        sendFailure(res, {
          ...refuse(500, "internal", "Internal local agent proxy error."),
          retryable: true,
        });
      });
  };

  return {
    middleware,
    handleRequest,
    checkKeyStatus,
    getHealthStatus,
    resetCircuitBreaker: () => {
      breaker.reset();
    },
  };
}

function rejectMethod(
  req: IncomingMessage,
  allowed: "GET" | "POST",
): ProxyFailure | null {
  return (req.method ?? "GET").toUpperCase() === allowed
    ? null
    : refuse(405, "method_not_allowed", "Method not allowed.");
}

/** HTTP wants a 405 to say what would have worked. */
function allowHeader(
  failure: ProxyFailure,
  allowed: "GET" | "POST",
): Readonly<Record<string, string>> | undefined {
  return failure.status === 405 ? { Allow: allowed } : undefined;
}

/**
 * Vite plugin mounting the localhost-only OpenRouter BFF proxy into both
 * dev (`configureServer`) and preview (`configurePreviewServer`) servers.
 */
export function createAgentProxyVitePlugin(
  options: AgentProxyOptions = {},
): Plugin {
  const mount = (server: {
    readonly middlewares: { use(middleware: AgentProxyMiddleware): unknown };
  }): void => {
    const proxy = createAgentProxy(options);
    server.middlewares.use(proxy.middleware);
    void proxy.checkKeyStatus();
  };
  return {
    name: "tide-poppers-agent-proxy",
    configureServer: mount,
    configurePreviewServer: mount,
  };
}
