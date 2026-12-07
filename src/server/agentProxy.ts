import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { z } from "zod";
import {
  AGENT_PLAN_JSON_SCHEMA,
  AgentPlanRequestSchema,
  DEFAULT_REQUEST_TIMEOUT_MS,
  MAX_CONSECUTIVE_AGENT_FAILURES,
  MAX_SESSION_USD,
  PINNED_AGENT_MODELS,
  buildAgentMessages,
  parseAgentPlan,
  type AgentPlan,
  type AgentPlanRequest,
  type PinnedAgentModel,
  resolveReasoningEffort,
  type ReasoningEffort,
} from "../controllers/index.js";

export const OPENROUTER_CHAT_COMPLETIONS_URL =
  "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_KEY_URL = "https://openrouter.ai/api/v1/key";
export const MAX_PROXY_REQUEST_BYTES = 64 * 1024;
export const DEFAULT_CIRCUIT_BREAKER_COOLDOWN_MS = 30_000;
export const DEFAULT_KEY_CACHE_TTL_MS = 30_000;
export const SESSION_CAP_ENV_VAR = "AGENT_SESSION_CAP_USD";

const ALLOWED_LOCALHOST_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
]);
const ALLOWED_REMOTE_ADDRESSES = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1",
]);
const LOCALHOST_HOST_HEADER_REGEX =
  /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$/i;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_REGEX = /[\u0000-\u001f\u007f]/g;
const BEARER_TOKEN_REGEX = /Bearer\s+[A-Za-z0-9._-]+/gi;
const API_KEY_TOKEN_REGEX = /\bsk-(?:or-v1-)?[A-Za-z0-9_-]{4,}/gi;
const MAX_ERROR_REASON_LENGTH = 240;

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

type LogAct = (
  status: number,
  ok: boolean,
  extra?: {
    readonly model?: PinnedAgentModel;
    readonly reasoningEffort?: ReasoningEffort;
    readonly costUsd?: number;
    readonly errorCode?: string;
  },
) => void;

interface ParsedLocalhostAuthority {
  readonly hostname: string;
  readonly port: number | null;
}

function defaultProxyFetch(
  url: string,
  init: ProxyFetchInit,
): Promise<ProxyFetchResponse> {
  return globalThis.fetch(url, {
    method: init.method,
    headers: { ...init.headers },
    ...(init.body !== undefined ? { body: init.body } : {}),
    ...(init.signal !== undefined ? { signal: init.signal } : {}),
  });
}

function defaultNowMs(): number {
  return Date.now();
}

function defaultLog(entry: AgentProxyLogEntry): void {
  console.info(JSON.stringify(entry));
}

function roundUsd(value: number): number {
  return Number(Math.max(0, value).toFixed(9));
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

function resolvePositiveInt(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.max(1, Math.round(value));
}

function getHeaderSingle(
  headers: IncomingMessage["headers"],
  name: string,
): string | null {
  const value = headers[name.toLowerCase()];
  if (typeof value === "string") {
    return value;
  }
  return null;
}

function sanitizeProxyText(raw: string, apiKey?: string): string {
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

function parseLocalhostHostHeader(
  rawHost: string | null,
): ParsedLocalhostAuthority | null {
  if (rawHost === null) {
    return null;
  }
  const trimmed = rawHost.trim();
  const match = LOCALHOST_HOST_HEADER_REGEX.exec(trimmed);
  if (match === null) {
    return null;
  }
  const hostname = match[1]?.toLowerCase() ?? "";
  if (!ALLOWED_LOCALHOST_HOSTNAMES.has(hostname)) {
    return null;
  }
  const portText = match[2];
  if (portText === undefined) {
    return { hostname, port: null };
  }
  const port = Number.parseInt(portText, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  return { hostname, port };
}

function parseLocalhostOrigin(rawOrigin: string | null): {
  readonly authority: ParsedLocalhostAuthority;
  readonly protocol: "http:" | "https:";
  readonly hasCreds: boolean;
} | null {
  if (rawOrigin === null) {
    return null;
  }
  const trimmed = rawOrigin.trim();
  if (trimmed.length === 0 || trimmed.toLowerCase() === "null") {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    return {
      authority: { hostname: "", port: null },
      protocol: parsed.protocol,
      hasCreds: true,
    };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOCALHOST_HOSTNAMES.has(hostname)) {
    return null;
  }
  const port = parsed.port.length > 0 ? Number.parseInt(parsed.port, 10) : null;
  if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) {
    return null;
  }
  return {
    authority: { hostname, port },
    protocol: parsed.protocol,
    hasCreds: false,
  };
}

function authoritiesMatch(
  hostAuth: ParsedLocalhostAuthority,
  originAuth: ParsedLocalhostAuthority,
  originProtocol: "http:" | "https:",
): boolean {
  const defaultPort = originProtocol === "https:" ? 443 : 80;
  return (
    hostAuth.hostname === originAuth.hostname &&
    (hostAuth.port ?? defaultPort) === (originAuth.port ?? defaultPort)
  );
}

function validateLocalhostSecurity(
  req: IncomingMessage,
  mode: "health" | "act",
):
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string; readonly code: string } {
  const socket = req.socket as { readonly remoteAddress?: unknown } | undefined;
  const remoteAddress = socket?.remoteAddress;
  if (
    typeof remoteAddress !== "string" ||
    !ALLOWED_REMOTE_ADDRESSES.has(remoteAddress.toLowerCase())
  ) {
    return {
      ok: false,
      code: "forbidden_remote_addr",
      reason: "Rejected missing or non-loopback client address.",
    };
  }

  const hostAuth = parseLocalhostHostHeader(
    getHeaderSingle(req.headers, "host"),
  );
  if (hostAuth === null) {
    return {
      ok: false,
      code: "forbidden_host",
      reason: "Rejected non-localhost Host header.",
    };
  }

  const rawOrigin = getHeaderSingle(req.headers, "origin");
  if (mode === "act") {
    const parsedOrigin = parseLocalhostOrigin(rawOrigin);
    if (
      parsedOrigin === null ||
      parsedOrigin.hasCreds ||
      !authoritiesMatch(hostAuth, parsedOrigin.authority, parsedOrigin.protocol)
    ) {
      return {
        ok: false,
        code: "forbidden_origin",
        reason: "Rejected missing or cross-origin Origin header.",
      };
    }
  } else if (rawOrigin !== null) {
    const parsedOrigin = parseLocalhostOrigin(rawOrigin);
    if (
      parsedOrigin === null ||
      parsedOrigin.hasCreds ||
      !authoritiesMatch(hostAuth, parsedOrigin.authority, parsedOrigin.protocol)
    ) {
      return {
        ok: false,
        code: "forbidden_origin",
        reason: "Rejected invalid or cross-origin Origin header.",
      };
    }
  }

  const rawSecFetchSite = getHeaderSingle(req.headers, "sec-fetch-site");
  const secFetchSite = rawSecFetchSite?.trim().toLowerCase() ?? null;
  if (mode === "act") {
    if (secFetchSite !== "same-origin") {
      return {
        ok: false,
        code: "forbidden_fetch_site",
        reason: "Rejected non-same-origin Sec-Fetch-Site header.",
      };
    }
  } else if (
    secFetchSite !== null &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "none"
  ) {
    return {
      ok: false,
      code: "forbidden_fetch_site",
      reason: "Rejected cross-site Sec-Fetch-Site header.",
    };
  }

  return { ok: true };
}

class PayloadTooLargeError extends Error {
  constructor() {
    super("Request payload exceeds maximum allowed size.");
    this.name = "PayloadTooLargeError";
  }
}

async function readRequestBodyUtf8(
  req: IncomingMessage,
  maxBytes: number,
): Promise<string> {
  const declaredLenHeader = getHeaderSingle(req.headers, "content-length");
  if (declaredLenHeader !== null) {
    const declaredLen = Number.parseInt(declaredLenHeader.trim(), 10);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      req.resume();
      throw new PayloadTooLargeError();
    }
  }

  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = (): void => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
      req.off("aborted", onAborted);
    };

    const fail = (err: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    const onData = (chunk: Buffer | string): void => {
      if (settled) {
        return;
      }
      const buf =
        typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        req.resume();
        fail(new PayloadTooLargeError());
        return;
      }
      chunks.push(buf);
    };

    const onEnd = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks).toString("utf8"));
    };

    const onError = (err: Error): void => {
      fail(err);
    };

    const onAborted = (): void => {
      const abortErr = new Error("Client request aborted.");
      abortErr.name = "AbortError";
      fail(abortErr);
    };

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("aborted", onAborted);
  });
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders?: Readonly<Record<string, string>>,
): void {
  if (res.writableEnded || res.destroyed) {
    return;
  }
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (extraHeaders !== undefined) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end(payload);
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

function extractErrorCodeNumber(
  errObj:
    | {
        readonly code?: number | string | undefined;
        readonly status?: number | undefined;
      }
    | undefined,
  fallbackStatus: number,
): number {
  if (
    typeof errObj?.status === "number" &&
    Number.isInteger(errObj.status) &&
    errObj.status >= 400 &&
    errObj.status <= 599
  ) {
    return errObj.status;
  }
  if (
    typeof errObj?.code === "number" &&
    Number.isInteger(errObj.code) &&
    errObj.code >= 400 &&
    errObj.code <= 599
  ) {
    return errObj.code;
  }
  if (typeof errObj?.code === "string") {
    const parsed = Number.parseInt(errObj.code, 10);
    if (Number.isInteger(parsed) && parsed >= 400 && parsed <= 599) {
      return parsed;
    }
  }
  return fallbackStatus;
}

/**
 * Create the localhost-only BFF proxy controller enforcing ASI03 origin checks,
 * pinned model allowlists, server-side prompts, USD caps, timeouts, and 5-strike breaker.
 */
export function createAgentProxy(
  options: AgentProxyOptions = {},
): AgentProxyController {
  const fetchImpl = options.fetchImpl ?? defaultProxyFetch;
  const nowMs = options.nowMs ?? defaultNowMs;
  const onLog = options.onLog ?? defaultLog;
  const sessionCapUsd = resolveSessionCapUsd(options.sessionCapUsd);
  const requestTimeoutMs = resolvePositiveInt(
    options.requestTimeoutMs,
    DEFAULT_REQUEST_TIMEOUT_MS,
  );
  const maxRequestBytes = resolvePositiveInt(
    options.maxRequestBytes,
    MAX_PROXY_REQUEST_BYTES,
  );
  const maxConsecutiveFailures = resolvePositiveInt(
    options.maxConsecutiveFailures,
    MAX_CONSECUTIVE_AGENT_FAILURES,
  );
  const circuitBreakerCooldownMs = resolvePositiveInt(
    options.circuitBreakerCooldownMs,
    DEFAULT_CIRCUIT_BREAKER_COOLDOWN_MS,
  );
  const keyCacheTtlMs = resolvePositiveInt(
    options.keyCacheTtlMs,
    DEFAULT_KEY_CACHE_TTL_MS,
  );

  let sessionSpendUsd = 0;
  let keyRemainingUsd: number | undefined;
  let lastKeyCheckMs: number | null = null;
  let keyCheckInFlight: Promise<number | undefined> | null = null;
  let consecutiveFailures = 0;
  let circuitOpenedAtMs: number | null = null;
  let planRequestQueue: Promise<void> = Promise.resolve();

  /**
   * Run plan requests one at a time. The session cap and the breaker are checked before the
   * upstream call but updated after it, so overlapping requests could all pass both checks.
   */
  const runExclusive = (task: () => Promise<void>): Promise<void> => {
    const run = planRequestQueue.then(task);
    planRequestQueue = run.catch(() => undefined);
    return run;
  };

  const getApiKey = (): string => {
    const raw = options.apiKey ?? process.env.OPENROUTER_API_KEY;
    return typeof raw === "string" ? raw.trim() : "";
  };

  const getHealthStatus = (): AgentHealthResponse => {
    const configured = getApiKey().length > 0;
    return {
      configured,
      allowlistedModels: [...PINNED_AGENT_MODELS],
      sessionSpendUsd: roundUsd(sessionSpendUsd),
      sessionCapUsd: roundUsd(sessionCapUsd),
      ...(keyRemainingUsd !== undefined
        ? { keyRemainingUsd: roundUsd(keyRemainingUsd) }
        : {}),
    };
  };

  const resetCircuitBreaker = (): void => {
    consecutiveFailures = 0;
    circuitOpenedAtMs = null;
  };

  const recordUpstreamFailure = (): void => {
    consecutiveFailures += 1;
    if (consecutiveFailures >= maxConsecutiveFailures) {
      circuitOpenedAtMs = nowMs();
    }
  };

  const accrueCost = (costUsd: number): void => {
    if (costUsd <= 0) {
      return;
    }
    sessionSpendUsd = roundUsd(sessionSpendUsd + costUsd);
    if (keyRemainingUsd !== undefined) {
      keyRemainingUsd = roundUsd(Math.max(0, keyRemainingUsd - costUsd));
    }
  };

  const checkKeyStatus = async (force = false): Promise<number | undefined> => {
    const apiKey = getApiKey();
    if (apiKey.length === 0) {
      keyRemainingUsd = undefined;
      return undefined;
    }

    const now = nowMs();
    if (
      !force &&
      lastKeyCheckMs !== null &&
      now - lastKeyCheckMs < keyCacheTtlMs
    ) {
      return keyRemainingUsd;
    }

    if (keyCheckInFlight !== null) {
      return keyCheckInFlight;
    }

    keyCheckInFlight = (async () => {
      const started = nowMs();
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => {
          controller.abort();
        },
        Math.min(requestTimeoutMs, 5_000),
      );
      try {
        const res = await fetchImpl(OPENROUTER_KEY_URL, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
          },
          signal: controller.signal,
        });
        lastKeyCheckMs = nowMs();
        if (!res.ok) {
          onLog({
            event: "agent_key_check",
            captureContent: "NO_CONTENT",
            status: res.status,
            ok: false,
            latencyMs: Math.max(0, Math.round(nowMs() - started)),
            sessionSpendUsd: roundUsd(sessionSpendUsd),
            errorCode: `http_${String(res.status)}`,
          });
          return keyRemainingUsd;
        }
        const json = await res.json();
        const parsed = OpenRouterKeyResponseSchema.safeParse(json);
        if (parsed.success) {
          keyRemainingUsd =
            typeof parsed.data.data.limit_remaining === "number"
              ? roundUsd(parsed.data.data.limit_remaining)
              : undefined;
        }
        onLog({
          event: "agent_key_check",
          captureContent: "NO_CONTENT",
          status: res.status,
          ok: true,
          latencyMs: Math.max(0, Math.round(nowMs() - started)),
          sessionSpendUsd: roundUsd(sessionSpendUsd),
        });
        return keyRemainingUsd;
      } catch {
        lastKeyCheckMs = nowMs();
        onLog({
          event: "agent_key_check",
          captureContent: "NO_CONTENT",
          status: 502,
          ok: false,
          latencyMs: Math.max(0, Math.round(nowMs() - started)),
          sessionSpendUsd: roundUsd(sessionSpendUsd),
          errorCode: "key_check_error",
        });
        return keyRemainingUsd;
      } finally {
        clearTimeout(timeoutId);
        keyCheckInFlight = null;
      }
    })();

    return keyCheckInFlight;
  };

  const handleHealth = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const started = nowMs();
    const sec = validateLocalhostSecurity(req, "health");
    if (!sec.ok) {
      sendJson(res, 403, {
        ok: false,
        retryable: false,
        status: 403,
        reason: sec.reason,
      });
      onLog({
        event: "agent_health",
        captureContent: "NO_CONTENT",
        status: 403,
        ok: false,
        latencyMs: Math.max(0, Math.round(nowMs() - started)),
        sessionSpendUsd: roundUsd(sessionSpendUsd),
        errorCode: sec.code,
      });
      return;
    }

    if ((req.method ?? "GET").toUpperCase() !== "GET") {
      sendJson(
        res,
        405,
        {
          ok: false,
          retryable: false,
          status: 405,
          reason: "Method not allowed.",
        },
        { Allow: "GET" },
      );
      onLog({
        event: "agent_health",
        captureContent: "NO_CONTENT",
        status: 405,
        ok: false,
        latencyMs: Math.max(0, Math.round(nowMs() - started)),
        sessionSpendUsd: roundUsd(sessionSpendUsd),
        errorCode: "method_not_allowed",
      });
      return;
    }

    if (getApiKey().length > 0) {
      await checkKeyStatus();
    }

    const payload = getHealthStatus();
    sendJson(res, 200, payload);
    onLog({
      event: "agent_health",
      captureContent: "NO_CONTENT",
      status: 200,
      ok: true,
      latencyMs: Math.max(0, Math.round(nowMs() - started)),
      sessionSpendUsd: roundUsd(sessionSpendUsd),
    });
  };

  const handleAct = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const started = nowMs();
    const logAct: LogAct = (status, ok, extra) => {
      onLog({
        event: "agent_act",
        captureContent: "NO_CONTENT",
        ...(extra?.model !== undefined ? { model: extra.model } : {}),
        ...(extra?.reasoningEffort !== undefined
          ? { reasoningEffort: extra.reasoningEffort }
          : {}),
        status,
        ok,
        latencyMs: Math.max(0, Math.round(nowMs() - started)),
        ...(extra?.costUsd !== undefined ? { costUsd: extra.costUsd } : {}),
        sessionSpendUsd: roundUsd(sessionSpendUsd),
        ...(extra?.errorCode !== undefined
          ? { errorCode: extra.errorCode }
          : {}),
      });
    };

    const sec = validateLocalhostSecurity(req, "act");
    if (!sec.ok) {
      sendJson(res, 403, {
        ok: false,
        retryable: false,
        status: 403,
        reason: sec.reason,
      });
      logAct(403, false, { errorCode: sec.code });
      return;
    }

    if ((req.method ?? "GET").toUpperCase() !== "POST") {
      sendJson(
        res,
        405,
        {
          ok: false,
          retryable: false,
          status: 405,
          reason: "Method not allowed.",
        },
        { Allow: "POST" },
      );
      logAct(405, false, { errorCode: "method_not_allowed" });
      return;
    }

    const contentType =
      getHeaderSingle(req.headers, "content-type")?.trim().toLowerCase() ?? "";
    if (!contentType.startsWith("application/json")) {
      sendJson(res, 415, {
        ok: false,
        retryable: false,
        status: 415,
        reason: "Content-Type must be application/json.",
      });
      logAct(415, false, { errorCode: "unsupported_media_type" });
      return;
    }

    let rawBody: string;
    try {
      rawBody = await readRequestBodyUtf8(req, maxRequestBytes);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        sendJson(res, 413, {
          ok: false,
          retryable: false,
          status: 413,
          reason: err.message,
        });
        logAct(413, false, { errorCode: "payload_too_large" });
        return;
      }
      sendJson(res, 400, {
        ok: false,
        retryable: true,
        status: 400,
        reason: "Failed to read request body.",
      });
      logAct(400, false, { errorCode: "body_read_error" });
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody) as unknown;
    } catch {
      sendJson(res, 400, {
        ok: false,
        retryable: false,
        status: 400,
        reason: "Invalid JSON request body.",
      });
      logAct(400, false, { errorCode: "invalid_json" });
      return;
    }

    const validatedReq = AgentPlanRequestSchema.safeParse(parsedJson);
    if (!validatedReq.success) {
      const reason = validatedReq.error.issues
        .map((issue) => {
          const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
          return `${path}: ${issue.message}`;
        })
        .join("; ");
      sendJson(res, 400, {
        ok: false,
        retryable: false,
        status: 400,
        reason: sanitizeProxyText(reason),
      });
      logAct(400, false, { errorCode: "invalid_request_schema" });
      return;
    }

    const agentReq: AgentPlanRequest = {
      model: validatedReq.data.model,
      reasoningEffort: resolveReasoningEffort(
        validatedReq.data.model,
        validatedReq.data.reasoningEffort,
      ),
      strategyPrompt: validatedReq.data.strategyPrompt ?? "",
      snapshot: validatedReq.data.snapshot,
      maxRunUsd: validatedReq.data.maxRunUsd ?? sessionCapUsd,
    };

    const apiKey = getApiKey();
    if (apiKey.length === 0) {
      sendJson(res, 503, {
        ok: false,
        retryable: false,
        status: 503,
        reason: "OPENROUTER_API_KEY is not configured on the local BFF server.",
      });
      logAct(503, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: "missing_api_key",
      });
      return;
    }

    await runExclusive(() =>
      forwardPlanRequest(req, res, agentReq, apiKey, started, logAct),
    );
  };

  const forwardPlanRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
    agentReq: AgentPlanRequest,
    apiKey: string,
    started: number,
    logAct: LogAct,
  ): Promise<void> => {
    if (res.destroyed) {
      logAct(499, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: "client_aborted",
      });
      return;
    }

    if (sessionSpendUsd >= sessionCapUsd - 1e-9) {
      sendJson(res, 402, {
        ok: false,
        retryable: false,
        status: 402,
        reason: `Local BFF session USD cap reached ($${sessionSpendUsd.toFixed(4)} / $${sessionCapUsd.toFixed(2)}).`,
      });
      logAct(402, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: "session_cap_reached",
      });
      return;
    }

    if (keyRemainingUsd !== undefined && keyRemainingUsd <= 1e-9) {
      sendJson(res, 402, {
        ok: false,
        retryable: false,
        status: 402,
        reason: "OpenRouter key daily spend limit exhausted.",
      });
      logAct(402, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: "key_limit_exhausted",
      });
      return;
    }

    if (consecutiveFailures >= maxConsecutiveFailures) {
      const elapsedSinceTrip =
        circuitOpenedAtMs !== null
          ? nowMs() - circuitOpenedAtMs
          : circuitBreakerCooldownMs;
      if (elapsedSinceTrip < circuitBreakerCooldownMs) {
        sendJson(res, 503, {
          ok: false,
          retryable: false,
          status: 503,
          reason: `Agent proxy circuit breaker open after ${String(consecutiveFailures)} consecutive failures.`,
        });
        logAct(503, false, {
          model: agentReq.model,
          reasoningEffort: agentReq.reasoningEffort,
          errorCode: "circuit_breaker_open",
        });
        return;
      }
    }

    const messages = buildAgentMessages({
      snapshot: agentReq.snapshot,
      strategyPrompt: agentReq.strategyPrompt,
    });

    const upstreamPayload = {
      model: agentReq.model,
      messages,
      stream: false as const,
      reasoning: {
        effort: agentReq.reasoningEffort,
      },
      response_format: {
        type: "json_schema" as const,
        json_schema: {
          name: "tide_poppers_agent_plan",
          strict: true,
          schema: AGENT_PLAN_JSON_SCHEMA,
        },
      },
      provider: {
        sort: "latency" as const,
        require_parameters: true,
        allow_fallbacks: true,
      },
    };

    const upstreamController = new AbortController();
    const abortState = { timedOut: false, clientClosed: false };
    const timeoutId = setTimeout(() => {
      abortState.timedOut = true;
      upstreamController.abort();
    }, requestTimeoutMs);

    const onClientAbort = (): void => {
      if (!res.writableEnded) {
        abortState.clientClosed = true;
        upstreamController.abort();
      }
    };
    req.on("aborted", onClientAbort);
    res.on("close", onClientAbort);

    let upstreamRes: ProxyFetchResponse;
    try {
      upstreamRes = await fetchImpl(OPENROUTER_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Title": "Tide Poppers",
        },
        body: JSON.stringify(upstreamPayload),
        signal: upstreamController.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      if (abortState.clientClosed) {
        logAct(499, false, {
          model: agentReq.model,
          reasoningEffort: agentReq.reasoningEffort,
          errorCode: "client_aborted",
        });
        return;
      }
      recordUpstreamFailure();
      const status = abortState.timedOut ? 504 : 502;
      const reason = abortState.timedOut
        ? `OpenRouter request timed out after ${String(requestTimeoutMs)} ms.`
        : sanitizeProxyText(
            err instanceof Error ? err.message : "OpenRouter transport error.",
            apiKey,
          );
      sendJson(res, status, {
        ok: false,
        retryable: true,
        status,
        reason,
      });
      logAct(status, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: abortState.timedOut
          ? "upstream_timeout"
          : "upstream_network_error",
      });
      return;
    } finally {
      req.off("aborted", onClientAbort);
      res.off("close", onClientAbort);
    }

    // The timeout also covers the body, or a stalled one would block every later request.
    let upstreamJson: unknown;
    try {
      upstreamJson = await upstreamRes.json();
    } catch {
      const bodyTimedOut = upstreamRes.ok && abortState.timedOut;
      const status = bodyTimedOut
        ? 504
        : upstreamRes.ok
          ? 502
          : upstreamRes.status;
      const nonRetryable =
        status === 400 || status === 401 || status === 402 || status === 403;
      if (!nonRetryable && status !== 429) {
        recordUpstreamFailure();
      }
      sendJson(res, status, {
        ok: false,
        retryable: !nonRetryable && status !== 429,
        status,
        reason: bodyTimedOut
          ? `OpenRouter request timed out after ${String(requestTimeoutMs)} ms.`
          : upstreamRes.ok
            ? "Upstream returned malformed JSON."
            : `OpenRouter returned HTTP ${String(status)}.`,
      });
      logAct(status, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: bodyTimedOut ? "upstream_timeout" : "upstream_invalid_json",
      });
      return;
    } finally {
      clearTimeout(timeoutId);
    }

    if (!upstreamRes.ok) {
      const parsedErr = OpenRouterErrorBodySchema.safeParse(upstreamJson);
      const rawMsg = parsedErr.success
        ? (parsedErr.data.error?.message ??
          parsedErr.data.reason ??
          parsedErr.data.message ??
          `OpenRouter returned HTTP ${String(upstreamRes.status)}.`)
        : `OpenRouter returned HTTP ${String(upstreamRes.status)}.`;
      const sanitizedMsg = sanitizeProxyText(rawMsg, apiKey);
      const status = upstreamRes.status;
      let retryable: boolean;
      if (
        status === 400 ||
        status === 401 ||
        status === 402 ||
        status === 403
      ) {
        retryable = false;
      } else if (status === 429) {
        retryable = !isSpendLimitReason(sanitizedMsg);
      } else {
        retryable = true;
      }
      if (retryable) {
        recordUpstreamFailure();
      }
      sendJson(res, status, {
        ok: false,
        retryable,
        status,
        reason: sanitizedMsg,
      });
      logAct(status, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: `upstream_http_${String(status)}`,
      });
      return;
    }

    const parsedBody = OpenRouterSuccessBodySchema.safeParse(upstreamJson);
    if (!parsedBody.success) {
      recordUpstreamFailure();
      sendJson(res, 502, {
        ok: false,
        retryable: true,
        status: 502,
        reason: "Upstream response failed schema validation.",
      });
      logAct(502, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: "invalid_upstream_envelope",
      });
      return;
    }

    if (parsedBody.data.error !== undefined) {
      const errStatus = extractErrorCodeNumber(parsedBody.data.error, 502);
      const sanitizedMsg = sanitizeProxyText(
        parsedBody.data.error.message ??
          `OpenRouter returned error ${String(errStatus)}.`,
        apiKey,
      );
      const nonRetryable =
        errStatus === 400 ||
        errStatus === 401 ||
        errStatus === 402 ||
        errStatus === 403 ||
        (errStatus === 429 && isSpendLimitReason(sanitizedMsg));
      if (!nonRetryable) {
        recordUpstreamFailure();
      }
      sendJson(res, errStatus, {
        ok: false,
        retryable: !nonRetryable,
        status: errStatus,
        reason: sanitizedMsg,
      });
      logAct(errStatus, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: `upstream_body_error_${String(errStatus)}`,
      });
      return;
    }

    const parsedUsage = OpenRouterStrictUsageSchema.safeParse(
      parsedBody.data.usage,
    );
    if (!parsedUsage.success) {
      sendJson(res, 502, {
        ok: false,
        retryable: false,
        status: 502,
        reason: "Missing or invalid OpenRouter cost metadata.",
      });
      logAct(502, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        errorCode: "invalid_cost_metadata",
      });
      return;
    }

    const costUsd = roundUsd(parsedUsage.data.cost);
    accrueCost(costUsd);

    const firstChoice = parsedBody.data.choices?.[0];
    const message = firstChoice?.message;
    if (
      (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) ||
      (message?.function_call !== undefined && message.function_call !== null)
    ) {
      recordUpstreamFailure();
      sendJson(res, 502, {
        ok: false,
        retryable: true,
        status: 502,
        reason: "Upstream model attempted disallowed tool call.",
        costUsd,
      });
      logAct(502, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        costUsd,
        errorCode: "disallowed_tool_call",
      });
      return;
    }

    const rawContent = extractMessageContent(message?.content);
    if (rawContent === null) {
      recordUpstreamFailure();
      sendJson(res, 502, {
        ok: false,
        retryable: true,
        status: 502,
        reason: "Upstream model returned empty completion content.",
        costUsd,
      });
      logAct(502, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        costUsd,
        errorCode: "empty_completion",
      });
      return;
    }

    const parsedPlan = parseAgentPlan(rawContent);
    if (!parsedPlan.ok) {
      recordUpstreamFailure();
      sendJson(res, 502, {
        ok: false,
        retryable: true,
        status: 502,
        reason: sanitizeProxyText(
          `Invalid agent plan: ${parsedPlan.reason}`,
          apiKey,
        ),
        costUsd,
      });
      logAct(502, false, {
        model: agentReq.model,
        reasoningEffort: agentReq.reasoningEffort,
        costUsd,
        errorCode: "invalid_agent_plan",
      });
      return;
    }

    resetCircuitBreaker();
    const latencyMs = Math.max(0, Math.round(nowMs() - started));
    const plan: AgentPlan = parsedPlan.plan;
    sendJson(res, 200, {
      ok: true,
      plan,
      costUsd,
      latencyMs,
    });
    logAct(200, true, {
      model: agentReq.model,
      reasoningEffort: agentReq.reasoningEffort,
      costUsd,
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
      const sec = validateLocalhostSecurity(req, "health");
      if (!sec.ok) {
        sendJson(res, 403, {
          ok: false,
          retryable: false,
          status: 403,
          reason: sec.reason,
        });
        return true;
      }
      sendJson(res, 404, {
        ok: false,
        retryable: false,
        status: 404,
        reason: "Unknown agent proxy route.",
      });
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
        sendJson(res, 500, {
          ok: false,
          retryable: true,
          status: 500,
          reason: "Internal local agent proxy error.",
        });
      });
  };

  return {
    middleware,
    handleRequest,
    checkKeyStatus,
    getHealthStatus,
    resetCircuitBreaker,
  };
}

/**
 * Vite plugin mounting the localhost-only OpenRouter BFF proxy into both
 * dev (`configureServer`) and preview (`configurePreviewServer`) servers.
 */
export function createAgentProxyVitePlugin(
  options: AgentProxyOptions = {},
): Plugin {
  return {
    name: "tide-poppers-agent-proxy",
    configureServer(server) {
      const proxy = createAgentProxy(options);
      server.middlewares.use(proxy.middleware);
      void proxy.checkKeyStatus();
    },
    configurePreviewServer(server) {
      const proxy = createAgentProxy(options);
      server.middlewares.use(proxy.middleware);
      void proxy.checkKeyStatus();
    },
  };
}
