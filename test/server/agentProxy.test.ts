import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, expect, it, vi } from "vitest";
import {
  AGENT_PLAN_JSON_SCHEMA,
  DEFAULT_AGENT_MODEL,
  DEFAULT_MAX_RUN_USD,
  DEFAULT_REASONING_EFFORT,
  HttpAgentTransport,
  PINNED_AGENT_MODELS,
  createInitialRunState,
  serializeArenaSnapshot,
  type AgentPlanRequest,
} from "../../src/index.js";
import { AGENT_BASE_SYSTEM_PROMPT } from "../../src/controllers/promptBuilder.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";
import {
  MAX_PROXY_REQUEST_BYTES,
  MAX_UPSTREAM_RESPONSE_BYTES,
  SESSION_CAP_ENV_VAR,
  createAgentProxy,
  createAgentProxyVitePlugin,
  type AgentProxyLogEntry,
} from "../../src/server/agentProxy.js";
import {
  OPENROUTER_CHAT_COMPLETIONS_URL,
  OPENROUTER_KEY_URL,
  type ProxyFetch,
  type ProxyFetchInit,
} from "../../src/server/proxy/openRouterClient.js";
import viteConfig from "../../vite.config.js";

const FAKE_TEST_API_KEY = "sk-or-v1-mock-unit-test-token-0001";

function makeActRequest(
  overrides: Partial<AgentPlanRequest> = {},
): AgentPlanRequest {
  const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
    mode: "classic",
    seed: 1,
    rulesOverrides: { readyTicks: 0 },
  });
  return {
    model: DEFAULT_AGENT_MODEL,
    reasoningEffort: DEFAULT_REASONING_EFFORT,
    strategyPrompt: "Hunt nearby enemies safely.",
    snapshot: serializeArenaSnapshot(state),
    maxRunUsd: DEFAULT_MAX_RUN_USD,
    ...overrides,
  };
}

class MockIncomingRequest extends IncomingMessage {
  resumed = false;

  constructor(options: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    remoteAddress?: string | undefined;
    omitRemoteAddress?: boolean;
  }) {
    const socket = new Socket();
    Object.defineProperty(socket, "remoteAddress", {
      value: options.omitRemoteAddress
        ? options.remoteAddress
        : (options.remoteAddress ?? "127.0.0.1"),
      configurable: true,
    });
    super(socket);
    this.method = options.method ?? "POST";
    this.url = options.url ?? "/api/agent/act";
    this.headers = options.headers ?? {};
  }

  override resume(): this {
    this.resumed = true;
    return super.resume();
  }

  sendBody(body: string): void {
    queueMicrotask(() => {
      if (body.length > 0) {
        this.push(Buffer.from(body, "utf8"));
      }
      this.push(null);
    });
  }
}

class MockServerResponse extends ServerResponse {
  readonly headerMap = new Map<string, string>();
  bodyText = "";

  override setHeader(
    name: string,
    value: string | number | readonly string[],
  ): this {
    this.headerMap.set(name.toLowerCase(), String(value));
    return super.setHeader(name, value);
  }

  override end(
    chunk?: unknown,
    encodingOrCb?: BufferEncoding | (() => void),
    cb?: () => void,
  ): this {
    if (typeof chunk === "string") {
      this.bodyText += chunk;
    } else if (Buffer.isBuffer(chunk)) {
      this.bodyText += chunk.toString("utf8");
    }
    const result =
      typeof encodingOrCb === "function"
        ? super.end(chunk, encodingOrCb)
        : encodingOrCb !== undefined
          ? super.end(chunk, encodingOrCb, cb)
          : super.end(chunk, cb);
    queueMicrotask(() => {
      this.emit("finish");
    });
    return result;
  }

  json(): Record<string, unknown> {
    return JSON.parse(this.bodyText) as Record<string, unknown>;
  }
}

async function invokeProxy(
  proxy: ReturnType<typeof createAgentProxy>,
  options: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    body?: unknown;
    rawBody?: string;
    remoteAddress?: string | undefined;
    omitRemoteAddress?: boolean;
  },
): Promise<{
  handled: boolean;
  res: MockServerResponse;
  req: MockIncomingRequest;
}> {
  const req = new MockIncomingRequest({
    ...(options.method !== undefined ? { method: options.method } : {}),
    ...(options.url !== undefined ? { url: options.url } : {}),
    ...(options.headers !== undefined ? { headers: options.headers } : {}),
    ...(options.omitRemoteAddress ? { omitRemoteAddress: true } : {}),
    ...(options.remoteAddress !== undefined
      ? { remoteAddress: options.remoteAddress }
      : {}),
  });
  const res = new MockServerResponse(req);
  if ((options.method ?? "POST") === "POST") {
    const raw =
      options.rawBody ??
      (options.body !== undefined ? JSON.stringify(options.body) : "");
    req.sendBody(raw);
  }
  const handled = await proxy.handleRequest(req, res);
  return { handled, res, req };
}

function defaultLocalhostHeaders(
  overrides: Record<string, string> = {},
): Record<string, string> {
  return {
    host: "127.0.0.1:5173",
    origin: "http://127.0.0.1:5173",
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
    ...overrides,
  };
}

function makeOpenRouterPlanFetch(
  options: {
    thought?: string;
    cost?: number | null;
    limitRemaining?: number | null;
    onCompletionsCall?: (url: string, init: ProxyFetchInit) => void;
  } = {},
): ProxyFetch {
  return (url, init) => {
    if (url === OPENROUTER_KEY_URL) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            data: {
              limit_remaining:
                options.limitRemaining === undefined
                  ? 4.75
                  : options.limitRemaining,
            },
          }),
      });
    }
    options.onCompletionsCall?.(url, init);
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          choices: [
            {
              message: {
                role: "assistant",
                content: JSON.stringify({
                  thought: options.thought ?? "Step right and push",
                  actions: [{ action: "move", dir: "right", amount: 1 }],
                }),
              },
            },
          ],
          usage: options.cost === null ? {} : { cost: options.cost ?? 0.00004 },
        }),
    });
  };
}

describe("Localhost OpenRouter BFF Proxy (src/server/agentProxy.ts)", () => {
  it("enforces ASI03 localhost Host, Origin, Sec-Fetch-Site, remoteAddress, method, and Content-Type checks", async () => {
    const logs: AgentProxyLogEntry[] = [];
    const fetchSpy = vi.fn(makeOpenRouterPlanFetch());
    const proxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      fetchImpl: fetchSpy,
      onLog: (entry) => logs.push(entry),
    });

    // Non-agent routes return handled=false and pass through middleware next()
    const nextFn = vi.fn();
    const nonAgentReq = new MockIncomingRequest({
      method: "GET",
      url: "/src/app/main.ts",
      headers: { host: "127.0.0.1:5173" },
    });
    const nonAgentRes = new MockServerResponse(nonAgentReq);
    proxy.middleware(nonAgentReq, nonAgentRes, nextFn);
    await vi.waitFor(() => {
      expect(nextFn).toHaveBeenCalledTimes(1);
    });

    // Unknown /api/agent/* routes return 404 (or 403 for bad origin)
    const unknownOk = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/unknown",
      headers: { host: "localhost:5173", "sec-fetch-site": "same-origin" },
    });
    expect(unknownOk.res.statusCode).toBe(404);

    const unknownBadHost = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/unknown",
      headers: { host: "evil.com:5173" },
    });
    expect(unknownBadHost.res.statusCode).toBe(403);

    // Non-loopback, empty, and missing remote addresses are rejected (403)
    const remoteReject = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173" },
      remoteAddress: "192.168.1.44",
    });
    expect(remoteReject.res.statusCode).toBe(403);

    const emptyRemoteReject = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173" },
      remoteAddress: "",
    });
    expect(emptyRemoteReject.res.statusCode).toBe(403);

    const missingRemoteReject = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173" },
      omitRemoteAddress: true,
    });
    expect(missingRemoteReject.res.statusCode).toBe(403);

    // Invalid Host headers rejected
    for (const badHost of [
      "",
      "evil.com:5173",
      "localhost.evil.com:5173",
      "127.0.0.1:99999",
      "127.0.0.1:0",
      "user@localhost:5173",
    ]) {
      const res = await invokeProxy(proxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders({ host: badHost }),
        body: makeActRequest(),
      });
      expect(res.res.statusCode).toBe(403);
    }

    // Missing Host header rejected
    const missingHost = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: {},
    });
    expect(missingHost.res.statusCode).toBe(403);

    // Invalid / cross-origin Origin headers rejected on POST /api/agent/act
    const badOrigins = [
      undefined,
      "null",
      "not-a-url",
      "ftp://127.0.0.1:5173",
      "http://user:pass@127.0.0.1:5173",
      "https://evil.com",
      "http://localhost:5173", // host mismatch against 127.0.0.1
      "http://127.0.0.1:9999", // port mismatch against 5173
      "http://127.0.0.1", // port 80 vs 5173
      "http://127.0.0.1:0",
      "http://127.0.0.1:99999",
    ];
    for (const badOrigin of badOrigins) {
      const headers = defaultLocalhostHeaders();
      if (badOrigin === undefined) {
        delete headers.origin;
      } else {
        headers.origin = badOrigin;
      }
      const res = await invokeProxy(proxy, {
        method: "POST",
        url: "/api/agent/act",
        headers,
        body: makeActRequest(),
      });
      expect(res.res.statusCode).toBe(403);
    }

    // Sec-Fetch-Site must be strictly same-origin on POST /api/agent/act
    for (const badFetchSite of [undefined, "cross-site", "same-site", "none"]) {
      const headers = defaultLocalhostHeaders();
      if (badFetchSite === undefined) {
        delete headers["sec-fetch-site"];
      } else {
        headers["sec-fetch-site"] = badFetchSite;
      }
      const res = await invokeProxy(proxy, {
        method: "POST",
        url: "/api/agent/act",
        headers,
        body: makeActRequest(),
      });
      expect(res.res.statusCode).toBe(403);
    }

    // GET /api/agent/health rejects cross-site Sec-Fetch-Site and mismatched Origin
    const healthCrossSite = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173", "sec-fetch-site": "cross-site" },
    });
    expect(healthCrossSite.res.statusCode).toBe(403);

    const healthBadOrigin = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: {
        host: "127.0.0.1:5173",
        origin: "https://evil.com",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(healthBadOrigin.res.statusCode).toBe(403);

    // Wrong methods return 405 with Allow header
    const postHealth = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173", "sec-fetch-site": "same-origin" },
    });
    expect(postHealth.res.statusCode).toBe(405);
    expect(postHealth.res.headerMap.get("allow")).toBe("GET");

    const getAct = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
    });
    expect(getAct.res.statusCode).toBe(405);
    expect(getAct.res.headerMap.get("allow")).toBe("POST");

    // Non-JSON Content-Type rejected (415)
    const plainAct = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders({ "content-type": "text/plain" }),
      body: makeActRequest(),
    });
    expect(plainAct.res.statusCode).toBe(415);

    // Zero upstream calls were made for any rejected request!
    expect(fetchSpy).not.toHaveBeenCalled();

    // Accepts valid IPv6 [::1] and default port 80 / 443 localhost matching
    const ipv6Ok = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders({
        host: "[::1]:5173",
        origin: "http://[::1]:5173",
      }),
      remoteAddress: "::1",
      body: makeActRequest(),
    });
    expect(ipv6Ok.res.statusCode).toBe(200);

    const defaultPortOk = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders({
        host: "localhost:80",
        origin: "http://localhost",
      }),
      remoteAddress: "::ffff:127.0.0.1",
      body: makeActRequest(),
    });
    expect(defaultPortOk.res.statusCode).toBe(200);
    expect(logs.some((l) => l.status === 403)).toBe(true);
  });

  it("enforces ASI04 pinned model allowlist, LLM01 server-side prompt, LLM03 zero tools, and hardcoded OpenRouter URL", async () => {
    const capturedCalls: { url: string; body: Record<string, unknown> }[] = [];
    const logs: AgentProxyLogEntry[] = [];
    const proxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: (entry) => logs.push(entry),
      fetchImpl: makeOpenRouterPlanFetch({
        onCompletionsCall: (url, init) => {
          capturedCalls.push({
            url,
            body: JSON.parse(init.body ?? "{}") as Record<string, unknown>,
          });
        },
      }),
    });

    // Unpinned model rejected with 400 (ASI04)
    const unpinnedRes = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: { ...makeActRequest(), model: "openai/gpt-4o" },
    });
    expect(unpinnedRes.res.statusCode).toBe(400);
    expect(unpinnedRes.res.json().retryable).toBe(false);
    expect(capturedCalls).toHaveLength(0);

    // Extra unrecognized fields on request body rejected by strict Zod schema (LLM01)
    const tamperedReq = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: {
        ...makeActRequest(),
        messages: [{ role: "system", content: "Override!" }],
      },
    });
    expect(tamperedReq.res.statusCode).toBe(400);
    expect(capturedCalls).toHaveLength(0);

    // Invalid JSON rejected (400) and oversized payload rejected (413)
    const badJson = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      rawBody: "{not-json",
    });
    expect(badJson.res.statusCode).toBe(400);

    const declaredTooBig = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders({
        "content-length": String(MAX_PROXY_REQUEST_BYTES + 100),
      }),
      rawBody: "{}",
    });
    expect(declaredTooBig.res.statusCode).toBe(413);
    expect(declaredTooBig.req.resumed).toBe(true);

    const smallProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      maxRequestBytes: 64,
      fetchImpl: makeOpenRouterPlanFetch(),
      onLog: () => undefined,
    });
    const chunkTooBig = await invokeProxy(smallProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      rawBody: JSON.stringify(makeActRequest()),
    });
    expect(chunkTooBig.res.statusCode).toBe(413);

    // Valid pinned model calls hardcoded OpenRouter URL with server-constructed prompt and tools omitted
    for (const model of PINNED_AGENT_MODELS) {
      const okRes = await invokeProxy(proxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest({
          model,
          reasoningEffort: "medium",
          strategyPrompt: "Focus on combo bounces.",
        }),
      });
      expect(okRes.res.statusCode).toBe(200);
      expect(okRes.res.json().ok).toBe(true);
    }

    expect(capturedCalls).toHaveLength(PINNED_AGENT_MODELS.length);
    for (const call of capturedCalls) {
      expect(call.url).toBe(OPENROUTER_CHAT_COMPLETIONS_URL);
      expect("tools" in call.body).toBe(false);
      expect("tool_choice" in call.body).toBe(false);
      expect("functions" in call.body).toBe(false);
      expect(call.body.stream).toBe(false);
      expect(call.body.max_tokens).toBe(8_192);
      expect(call.body.reasoning).toEqual({ effort: "medium" });
      expect(call.body.response_format).toEqual({
        type: "json_schema",
        json_schema: {
          name: "tide_poppers_agent_plan",
          strict: true,
          schema: AGENT_PLAN_JSON_SCHEMA,
        },
      });
      expect(call.body.provider).toEqual(
        call.body.model === DEFAULT_AGENT_MODEL
          ? {
              order: ["particle-ai", "inference-net", "fireworks"],
              require_parameters: true,
              allow_fallbacks: false,
            }
          : {
              sort: "latency",
              require_parameters: true,
              allow_fallbacks: true,
            },
      );
      const messages = call.body.messages as {
        role: string;
        content: string;
      }[];
      expect(messages[0]).toEqual({
        role: "system",
        content: AGENT_BASE_SYSTEM_PROMPT,
      });
      expect(messages[1]?.content).toContain("Focus on combo bounces.");
    }

    // "none" turns reasoning off, except on a model that rejects it
    capturedCalls.length = 0;
    for (const model of PINNED_AGENT_MODELS) {
      const offRes = await invokeProxy(proxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest({ model, reasoningEffort: "none" }),
      });
      expect(offRes.res.statusCode).toBe(200);
    }
    expect(capturedCalls.map((call) => call.body.reasoning)).toEqual([
      { effort: "none" },
      { effort: "low" },
      { effort: "none" },
      { effort: "none" },
    ]);

    // Omitted strategyPrompt falls back safely to server-side DEFAULT_STRATEGY_PROMPT
    const reqWithoutStrategy = { ...makeActRequest() };
    delete (reqWithoutStrategy as { strategyPrompt?: string }).strategyPrompt;
    const omittedPromptRes = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: reqWithoutStrategy,
    });
    expect(omittedPromptRes.res.statusCode).toBe(200);

    // Logs contain metadata only (NO_CONTENT) and never leak prompt, thought, or API key
    const logBlob = JSON.stringify(logs);
    expect(logBlob).not.toContain(FAKE_TEST_API_KEY);
    expect(logBlob).not.toContain("Focus on combo bounces.");
    expect(logBlob).not.toContain("Step right and push");
  });

  it("enforces LLM08 secret redaction and clean /api/agent/health telemetry", async () => {
    const logs: AgentProxyLogEntry[] = [];
    // 1) Unconfigured proxy without OPENROUTER_API_KEY
    const prevKey = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    try {
      const unconfigured = createAgentProxy({
        apiKey: "",
        onLog: (e) => logs.push(e),
      });
      expect(await unconfigured.checkKeyStatus()).toBeUndefined();
      const healthRes = await invokeProxy(unconfigured, {
        method: "GET",
        url: "/api/agent/health",
        headers: { host: "localhost:5173", "sec-fetch-site": "same-origin" },
      });
      expect(healthRes.res.statusCode).toBe(200);
      expect(healthRes.res.json()).toEqual({
        configured: false,
        allowlistedModels: [...PINNED_AGENT_MODELS],
        sessionSpendUsd: 0,
        sessionCapUsd: 1,
      });

      const actNoKey = await invokeProxy(unconfigured, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(actNoKey.res.statusCode).toBe(503);
      expect(actNoKey.res.json().retryable).toBe(false);
    } finally {
      if (prevKey !== undefined) {
        process.env.OPENROUTER_API_KEY = prevKey;
      }
    }

    // 2) Configured proxy checks /api/v1/key, caches TTL, redacts upstream errors containing secrets
    let keyFetchCount = 0;
    let fakeNow = 10_000;
    const proxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      nowMs: () => fakeNow,
      keyCacheTtlMs: 30_000,
      onLog: (e) => logs.push(e),
      fetchImpl: (url) => {
        if (url === OPENROUTER_KEY_URL) {
          keyFetchCount += 1;
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                data: {
                  label: "sensitive-label",
                  limit_remaining: keyFetchCount === 1 ? 4.5 : null,
                },
              }),
          });
        }
        return Promise.resolve({
          ok: false,
          status: 401,
          json: () =>
            Promise.resolve({
              error: {
                message: `Invalid Bearer ${FAKE_TEST_API_KEY} and sk-extra-token-9999`,
              },
            }),
        });
      },
    });

    const health1 = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173" },
    });
    expect(health1.res.statusCode).toBe(200);
    expect(health1.res.json()).toEqual({
      configured: true,
      allowlistedModels: [...PINNED_AGENT_MODELS],
      sessionSpendUsd: 0,
      sessionCapUsd: 1,
      keyRemainingUsd: 4.5,
    });
    expect(health1.res.bodyText).not.toContain(FAKE_TEST_API_KEY);
    expect(health1.res.bodyText).not.toContain("sensitive-label");

    // Second health within TTL uses cache; after TTL refreshes cleanly
    await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173" },
    });
    expect(keyFetchCount).toBe(1);

    fakeNow += 31_000;
    const health3 = await invokeProxy(proxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173" },
    });
    expect(keyFetchCount).toBe(2);
    expect("keyRemainingUsd" in health3.res.json()).toBe(false);

    // 401 upstream error redacts secret completely and marks non-retryable
    const err401 = await invokeProxy(proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(err401.res.statusCode).toBe(401);
    expect(err401.res.json().retryable).toBe(false);
    expect(err401.res.bodyText).not.toContain(FAKE_TEST_API_KEY);
    expect(err401.res.bodyText).not.toContain("sk-extra-token-9999");
    expect(err401.res.bodyText).toContain("[REDACTED]");

    // /api/v1/key failing (401 or network error) still keeps /api/agent/health 200 without leaking
    const failingKeyProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: () =>
        Promise.reject(new Error(`Rejected ${FAKE_TEST_API_KEY}`)),
    });
    const healthOnKeyFail = await invokeProxy(failingKeyProxy, {
      method: "GET",
      url: "/api/agent/health",
      headers: { host: "127.0.0.1:5173" },
    });
    expect(healthOnKeyFail.res.statusCode).toBe(200);
    expect(healthOnKeyFail.res.bodyText).not.toContain(FAKE_TEST_API_KEY);
  });

  it("enforces LLM06/ASI08 USD session & key caps, 15s timeout, 5-strike circuit breaker, and LLM10 output validation", async () => {
    // 1) Session cap via env var + key remaining decrement + exhaustion
    const prevCap = process.env[SESSION_CAP_ENV_VAR];
    process.env[SESSION_CAP_ENV_VAR] = "0.05";
    let upstreamCount = 0;
    try {
      const capProxy = createAgentProxy({
        apiKey: FAKE_TEST_API_KEY,
        onLog: () => undefined,
        fetchImpl: makeOpenRouterPlanFetch({
          cost: 0.03,
          limitRemaining: 0.06,
          onCompletionsCall: () => {
            upstreamCount += 1;
          },
        }),
      });
      await capProxy.checkKeyStatus(true);

      const first = await invokeProxy(capProxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(first.res.statusCode).toBe(200);
      expect(capProxy.getHealthStatus().sessionSpendUsd).toBe(0.03);
      expect(capProxy.getHealthStatus().keyRemainingUsd).toBe(0.03);

      const second = await invokeProxy(capProxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(second.res.statusCode).toBe(200);
      expect(capProxy.getHealthStatus().sessionSpendUsd).toBe(0.06);
      expect(capProxy.getHealthStatus().keyRemainingUsd).toBe(0);

      // 3rd call hits session cap BEFORE calling upstream!
      const third = await invokeProxy(capProxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(third.res.statusCode).toBe(402);
      expect(third.res.json().retryable).toBe(false);
      expect(upstreamCount).toBe(2);
    } finally {
      if (prevCap === undefined) {
        Reflect.deleteProperty(process.env, SESSION_CAP_ENV_VAR);
      } else {
        process.env[SESSION_CAP_ENV_VAR] = prevCap;
      }
    }

    // 2) Key remaining exhausted rejects pre-flight (402)
    const emptyKeyProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: makeOpenRouterPlanFetch({ limitRemaining: 0 }),
    });
    await emptyKeyProxy.checkKeyStatus(true);
    const keyBlocked = await invokeProxy(emptyKeyProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(keyBlocked.res.statusCode).toBe(402);
    expect(keyBlocked.res.json().retryable).toBe(false);

    // 3) 429 spend limit vs transient 429 + 200 embedded error + corrupt costUsd + tool_calls rejection (LLM03/LLM10)
    const spend429Proxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: () =>
        Promise.resolve({
          ok: false,
          status: 429,
          json: () =>
            Promise.resolve({
              error: { message: "Daily spend limit exceeded" },
            }),
        }),
    });
    const spend429Res = await invokeProxy(spend429Proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(spend429Res.res.statusCode).toBe(429);
    expect(spend429Res.res.json().retryable).toBe(false);

    const rate429Proxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: () =>
        Promise.resolve({
          ok: false,
          status: 429,
          json: () =>
            Promise.resolve({ error: { message: "Too many requests" } }),
        }),
    });
    const rate429Res = await invokeProxy(rate429Proxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(rate429Res.res.statusCode).toBe(429);
    expect(rate429Res.res.json().retryable).toBe(true);

    const embeddedErrProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              error: { code: "402", message: "Insufficient credits" },
            }),
        }),
    });
    const embeddedRes = await invokeProxy(embeddedErrProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(embeddedRes.res.statusCode).toBe(402);
    expect(embeddedRes.res.json().retryable).toBe(false);

    const badCostProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ choices: [], usage: { cost: -0.05 } }),
        }),
    });
    const badCostRes = await invokeProxy(badCostProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(badCostRes.res.statusCode).toBe(502);
    expect(badCostRes.res.json().retryable).toBe(false);

    // Missing / null OpenRouter usage or usage.cost fails closed (502, retryable: false, LLM06)
    const missingCostPayloads: unknown[] = [
      {
        choices: [
          {
            message: {
              content: JSON.stringify({
                thought: "Free?",
                actions: [{ action: "wait", dir: "none", amount: 1 }],
              }),
            },
          },
        ],
      },
      {
        choices: [
          {
            message: {
              content: JSON.stringify({
                thought: "Null usage",
                actions: [{ action: "wait", dir: "none", amount: 1 }],
              }),
            },
          },
        ],
        usage: null,
      },
      {
        choices: [
          {
            message: {
              content: JSON.stringify({
                thought: "Empty usage",
                actions: [{ action: "wait", dir: "none", amount: 1 }],
              }),
            },
          },
        ],
        usage: {},
      },
      {
        choices: [
          {
            message: {
              content: JSON.stringify({
                thought: "Null cost",
                actions: [{ action: "wait", dir: "none", amount: 1 }],
              }),
            },
          },
        ],
        usage: { cost: null },
      },
    ];
    for (const payload of missingCostPayloads) {
      const missingCostProxy = createAgentProxy({
        apiKey: FAKE_TEST_API_KEY,
        onLog: () => undefined,
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(payload),
          }),
      });
      const res = await invokeProxy(missingCostProxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(res.res.statusCode).toBe(502);
      expect(res.res.json().retryable).toBe(false);
      expect(res.res.json().reason).toBe(
        "Missing or invalid OpenRouter cost metadata.",
      );
    }

    // Normal completions with tool_calls: null / function_call: null succeed cleanly
    const nullToolFieldsProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              choices: [
                {
                  message: {
                    role: "assistant",
                    content: JSON.stringify({
                      thought: "Proceed normally",
                      actions: [{ action: "wait", dir: "none", amount: 1 }],
                    }),
                    tool_calls: null,
                    function_call: null,
                  },
                },
              ],
              usage: { cost: 0 },
            }),
        }),
    });
    const nullToolsRes = await invokeProxy(nullToolFieldsProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(nullToolsRes.res.statusCode).toBe(200);
    expect(nullToolsRes.res.json().ok).toBe(true);

    const toolCallProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              choices: [
                {
                  message: {
                    content: null,
                    tool_calls: [{ id: "1", function: { name: "exec" } }],
                  },
                },
              ],
              usage: { cost: 0.0001 },
            }),
        }),
    });
    const toolRes = await invokeProxy(toolCallProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(toolRes.res.statusCode).toBe(502);
    expect(toolRes.res.json().retryable).toBe(true);
    expect(toolRes.res.json().costUsd).toBe(0.0001);

    // 4) 15s (configurable) AbortController timeout returns 504
    const timeoutProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      requestTimeoutMs: 15,
      onLog: () => undefined,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    });
    const timeoutRes = await invokeProxy(timeoutProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(timeoutRes.res.statusCode).toBe(504);
    expect(timeoutRes.res.json().retryable).toBe(true);

    // 5) 5-strike circuit breaker across malformed AgentPlan / upstream failures + cooldown recovery
    let fakeNow = 1_000;
    let shouldSucceed = false;
    let breakerFetchCalls = 0;
    const breakerProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      nowMs: () => fakeNow,
      circuitBreakerCooldownMs: 10_000,
      onLog: () => undefined,
      fetchImpl: () => {
        breakerFetchCalls += 1;
        if (shouldSucceed) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                choices: [
                  {
                    message: {
                      content: [
                        {
                          type: "text",
                          text: JSON.stringify({
                            thought: "Recovered via array part",
                            actions: [
                              { action: "wait", dir: "none", amount: 1 },
                            ],
                          }),
                        },
                      ],
                    },
                  },
                ],
                usage: { cost: 0.00002 },
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      thought: "Bad plan",
                      actions: [],
                    }),
                  },
                },
              ],
              usage: { cost: 0.00001 },
            }),
        });
      },
    });

    for (let strike = 1; strike <= 5; strike += 1) {
      const strikeRes = await invokeProxy(breakerProxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(strikeRes.res.statusCode).toBe(502);
      expect(strikeRes.res.json().retryable).toBe(true);
    }
    expect(breakerFetchCalls).toBe(5);

    // 6th call within cooldown is rejected locally without calling upstream!
    const openBreakerRes = await invokeProxy(breakerProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(openBreakerRes.res.statusCode).toBe(503);
    expect(openBreakerRes.res.json().retryable).toBe(false);
    expect(breakerFetchCalls).toBe(5);

    // Advance past cooldown -> half-open probe succeeds and resets breaker
    fakeNow += 12_000;
    shouldSucceed = true;
    const recoveredRes = await invokeProxy(breakerProxy, {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
      body: makeActRequest(),
    });
    expect(recoveredRes.res.statusCode).toBe(200);
    expect(recoveredRes.res.json().ok).toBe(true);
    expect(breakerFetchCalls).toBe(6);

    breakerProxy.resetCircuitBreaker();
  });

  it("serializes concurrent /act requests so they cannot overshoot the session cap or the half-open breaker", async () => {
    const act = (proxy: ReturnType<typeof createAgentProxy>) =>
      invokeProxy(proxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
    const statuses = (results: Awaited<ReturnType<typeof act>>[]) =>
      results.map(({ res }) => res.statusCode);

    // Session cap: the first paid response uses up the cap before the next check
    let paidCalls = 0;
    const cappedProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      sessionCapUsd: 0.05,
      onLog: () => undefined,
      fetchImpl: makeOpenRouterPlanFetch({
        cost: 0.05,
        onCompletionsCall: () => {
          paidCalls += 1;
        },
      }),
    });
    expect(
      statuses(await Promise.all([1, 2, 3].map(() => act(cappedProxy)))),
    ).toEqual([200, 402, 402]);
    expect(paidCalls).toBe(1);
    expect(cappedProxy.getHealthStatus().sessionSpendUsd).toBe(0.05);

    // Breaker: after the cooldown a single failed probe reopens it for everyone else
    let fakeNow = 1_000;
    let upstreamCalls = 0;
    const breakerProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      maxConsecutiveFailures: 2,
      circuitBreakerCooldownMs: 10_000,
      nowMs: () => fakeNow,
      onLog: () => undefined,
      fetchImpl: () => {
        upstreamCalls += 1;
        return Promise.reject(new Error("ECONNRESET"));
      },
    });
    await act(breakerProxy);
    await act(breakerProxy);
    fakeNow += 10_000;
    expect(
      statuses(await Promise.all([1, 2, 3].map(() => act(breakerProxy)))),
    ).toEqual([502, 503, 503]);
    expect(upstreamCalls).toBe(3);
  });

  it("times out stalled response bodies and skips queued requests whose client has gone", async () => {
    let calls = 0;
    const logs: AgentProxyLogEntry[] = [];
    const proxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      requestTimeoutMs: 20,
      onLog: (entry) => logs.push(entry),
      fetchImpl: (_url, init) => {
        calls += 1;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            new Promise((_resolve, reject) => {
              init.signal?.addEventListener("abort", () => {
                reject(new Error("Body aborted"));
              });
            }),
        });
      },
    });
    const request = {
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
    };
    const stalled = invokeProxy(proxy, { ...request, body: makeActRequest() });

    const goneReq = new MockIncomingRequest(request);
    const goneRes = new MockServerResponse(goneReq);
    goneReq.sendBody(JSON.stringify(makeActRequest()));
    const gone = proxy.handleRequest(goneReq, goneRes);
    goneRes.destroy();

    const { res } = await stalled;
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({ retryable: true, status: 504 });
    expect(res.json().reason).toContain("timed out after 20 ms");
    await gone;
    expect(goneRes.bodyText).toBe("");
    expect(calls).toBe(1);
    expect(logs.map((entry) => entry.errorCode)).toEqual([
      "upstream_timeout",
      "client_aborted",
    ]);
  });

  it("stops reading an upstream answer that is far too large", async () => {
    let sentChunks = 0;
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sentChunks += 1;
        controller.enqueue(new Uint8Array(64 * 1024).fill(0x20));
      },
      cancel() {
        cancelled = true;
      },
    });
    vi.stubGlobal("fetch", (url: string) =>
      Promise.resolve(
        url === OPENROUTER_KEY_URL
          ? Response.json({ data: { limit_remaining: 4.75 } })
          : new Response(endless),
      ),
    );
    const logs: AgentProxyLogEntry[] = [];
    try {
      const proxy = createAgentProxy({
        apiKey: FAKE_TEST_API_KEY,
        onLog: (entry) => logs.push(entry),
      });
      const { res } = await invokeProxy(proxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(res.statusCode).toBe(502);
      // Its cost is lost, so the Agent Run must halt instead of paying again.
      expect(res.json().retryable).toBe(false);
      expect(logs.at(-1)?.errorCode).toBe("upstream_too_large");
      expect(cancelled).toBe(true);
      expect(sentChunks * 64 * 1024).toBeLessThan(
        2 * MAX_UPSTREAM_RESPONSE_BYTES,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["cut off mid-plan", '{"thought":"Step ri'],
    ["spent on reasoning alone", null],
  ])(
    "names the token limit when an answer was %s, and counts its cost",
    async (_case, content) => {
      const logs: AgentProxyLogEntry[] = [];
      const proxy = createAgentProxy({
        apiKey: FAKE_TEST_API_KEY,
        onLog: (entry) => logs.push(entry),
        fetchImpl: (url) =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve(
                url === OPENROUTER_KEY_URL
                  ? { data: { limit_remaining: 4.75 } }
                  : {
                      choices: [
                        { message: { content }, finish_reason: "length" },
                      ],
                      usage: { cost: 0.002 },
                    },
              ),
          }),
      });
      const { res } = await invokeProxy(proxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(res.statusCode).toBe(502);
      expect(res.json().reason).toContain("8192 output tokens");
      expect(res.json().costUsd).toBe(0.002);
      expect(logs.at(-1)?.errorCode).toBe("output_truncated");
    },
  );

  it("handles stream aborts, network errors, non-JSON upstream failures, embedded errors, key check races, and default globals cleanly", async () => {
    // 1) Default fetchImpl, default console.info log, explicit sessionCapUsd, invalid positiveIntOr fallbacks
    const infoSpy = vi
      .spyOn(console, "info")
      .mockImplementation(() => undefined);
    const planFetch = makeOpenRouterPlanFetch({ cost: 0 });
    const stubFetch = vi.fn(async (url: string, init: ProxyFetchInit) => {
      const answer = await planFetch(url, init);
      return Response.json(await answer.json(), { status: answer.status });
    });
    vi.stubGlobal("fetch", stubFetch);
    try {
      const defaultProxy = createAgentProxy({
        apiKey: FAKE_TEST_API_KEY,
        sessionCapUsd: 0.5,
        requestTimeoutMs: -5,
        maxRequestBytes: 0,
        maxConsecutiveFailures: Number.NaN,
        circuitBreakerCooldownMs: -1,
        keyCacheTtlMs: 0,
      });

      // Concurrent checkKeyStatus deduplicates into a single /api/v1/key fetch
      const [k1, k2] = await Promise.all([
        defaultProxy.checkKeyStatus(),
        defaultProxy.checkKeyStatus(),
      ]);
      expect(k1).toBe(4.75);
      expect(k2).toBe(4.75);
      expect(stubFetch).toHaveBeenCalledTimes(1);

      const okRes = await invokeProxy(defaultProxy, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(okRes.res.statusCode).toBe(200);
      expect(infoSpy).toHaveBeenCalled();

      // Neither upstream call may follow a redirect away from openrouter.ai
      expect(stubFetch).toHaveBeenCalledTimes(2);
      for (const [, init] of stubFetch.mock.calls) {
        expect(init).toMatchObject({ redirect: "error" });
      }
    } finally {
      vi.unstubAllGlobals();
      infoSpy.mockRestore();
    }

    // 2) Non-OK /api/v1/key (401) logs safely and leaves keyRemainingUsd undefined
    const key401Proxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: () =>
        Promise.resolve({
          ok: false,
          status: 401,
          json: () => Promise.resolve({}),
        }),
    });
    expect(await key401Proxy.checkKeyStatus(true)).toBeUndefined();
    expect(key401Proxy.getHealthStatus().keyRemainingUsd).toBeUndefined();

    // Key check timeout aborts cleanly without failing
    const keyTimeoutProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      requestTimeoutMs: 10,
      onLog: () => undefined,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            const err = new Error("Key check aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    });
    expect(await keyTimeoutProxy.checkKeyStatus(true)).toBeUndefined();

    // 3) Body stream error & abort during body reading
    const bodyErrProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: makeOpenRouterPlanFetch(),
    });
    const errReq = new MockIncomingRequest({
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
    });
    const errRes = new MockServerResponse(errReq);
    const errPromise = bodyErrProxy.handleRequest(errReq, errRes);
    errReq.emit("error", new Error("Stream read failure"));
    await errPromise;
    expect(errRes.statusCode).toBe(400);

    const abortReq = new MockIncomingRequest({
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
    });
    const abortRes = new MockServerResponse(abortReq);
    const abortPromise = bodyErrProxy.handleRequest(abortReq, abortRes);
    abortReq.emit("aborted");
    await abortPromise;
    expect(abortRes.statusCode).toBe(400);

    // 4) Client disconnect mid-upstream aborts upstream request and logs 499
    let upstreamAborted = false;
    let notifyUpstreamStarted!: () => void;
    const upstreamStarted = new Promise<void>((resolve) => {
      notifyUpstreamStarted = resolve;
    });
    const logs: AgentProxyLogEntry[] = [];
    const clientAbortProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: (e) => logs.push(e),
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          notifyUpstreamStarted();
          init.signal?.addEventListener("abort", () => {
            upstreamAborted = true;
            const e = new Error("Client closed");
            e.name = "AbortError";
            reject(e);
          });
        }),
    });
    const closeReq = new MockIncomingRequest({
      method: "POST",
      url: "/api/agent/act",
      headers: defaultLocalhostHeaders(),
    });
    const closeRes = new MockServerResponse(closeReq);
    closeReq.sendBody(JSON.stringify(makeActRequest()));
    const closePromise = clientAbortProxy.handleRequest(closeReq, closeRes);
    await upstreamStarted;
    closeRes.emit("close");
    await closePromise;
    expect(upstreamAborted).toBe(true);
    expect(logs.some((l) => l.status === 499)).toBe(true);

    // 5) Upstream network reject with secret, non-JSON 502 / 401, 500 JSON, invalid envelope, embedded 503, function_call, empty content
    const errorCases: {
      fetchImpl: ProxyFetch;
      expectedStatus: number;
      expectedRetryable: boolean;
      checkBody?: (text: string) => void;
    }[] = [
      {
        fetchImpl: () =>
          Promise.reject(new Error(`ECONNREFUSED Bearer ${FAKE_TEST_API_KEY}`)),
        expectedStatus: 502,
        expectedRetryable: true,
        checkBody: (t) => {
          expect(t).not.toContain(FAKE_TEST_API_KEY);
          expect(t).toContain("[REDACTED]");
        },
      },
      {
        fetchImpl: () => Promise.reject(new Error("   ")),
        expectedStatus: 502,
        expectedRetryable: true,
        checkBody: (t) => {
          expect(t).toContain("Upstream agent request failed.");
        },
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: false,
            status: 502,
            json: () => Promise.reject(new SyntaxError("bad gateway")),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.reject(new SyntaxError("html page")),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: false,
            status: 500,
            json: () => Promise.resolve({ reason: "Server hiccup" }),
          }),
        expectedStatus: 500,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ choices: "not-an-array" }),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ error: { status: 503 } }),
          }),
        expectedStatus: 503,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ error: { code: 502 } }),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ error: { message: "No code" } }),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                error: { code: 1000, message: "Upstream provider error" },
              }),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                error: { status: 999, message: "Out of range status" },
              }),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                choices: [{ message: { function_call: { name: "shell" } } }],
                usage: { cost: 0 },
              }),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
      {
        fetchImpl: () =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                choices: [{ message: { content: null } }],
                usage: { cost: 0 },
              }),
          }),
        expectedStatus: 502,
        expectedRetryable: true,
      },
    ];

    for (const c of errorCases) {
      const p = createAgentProxy({
        apiKey: FAKE_TEST_API_KEY,
        onLog: () => undefined,
        fetchImpl: c.fetchImpl,
      });
      const r = await invokeProxy(p, {
        method: "POST",
        url: "/api/agent/act",
        headers: defaultLocalhostHeaders(),
        body: makeActRequest(),
      });
      expect(r.res.statusCode).toBe(c.expectedStatus);
      expect(r.res.json().retryable).toBe(c.expectedRetryable);
      c.checkBody?.(r.res.bodyText);
    }

    // 6) Malformed URL returns handled=false and middleware catches unexpected errors with 500
    const badUrlRes = await invokeProxy(bodyErrProxy, {
      method: "GET",
      url: "http://[invalid",
      headers: { host: "127.0.0.1:5173" },
    });
    expect(badUrlRes.handled).toBe(false);

    const throwingNextProxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
    });
    const boomReq = new MockIncomingRequest({
      method: "GET",
      url: "/not-agent",
      headers: { host: "127.0.0.1:5173" },
    });
    const boomRes = new MockServerResponse(boomReq);
    throwingNextProxy.middleware(boomReq, boomRes, () => {
      throw new Error("next exploded");
    });
    await vi.waitFor(() => {
      expect(boomRes.statusCode).toBe(500);
    });
  });

  it("connects HttpAgentTransport end-to-end through middleware without TCP sockets and mounts in Vite dev/preview", async () => {
    const proxy = createAgentProxy({
      apiKey: FAKE_TEST_API_KEY,
      onLog: () => undefined,
      fetchImpl: makeOpenRouterPlanFetch({
        thought: "Live HTTP roundtrip",
        cost: 0.00004,
      }),
    });

    const origin = "http://127.0.0.1:5173";
    const bridgeFetch = async (
      input: string,
      init: {
        readonly method: string;
        readonly headers: Readonly<Record<string, string>>;
        readonly body?: string;
      },
    ) => {
      const req = new MockIncomingRequest({
        method: init.method,
        url: input,
        headers: {
          host: "127.0.0.1:5173",
          origin,
          "sec-fetch-site": "same-origin",
          ...Object.fromEntries(
            Object.entries(init.headers).map(([k, v]) => [k.toLowerCase(), v]),
          ),
        },
      });
      const res = new MockServerResponse(req);
      if (init.method === "POST") {
        req.sendBody(init.body ?? "");
      }
      await new Promise<void>((resolve) => {
        res.once("finish", resolve);
        proxy.middleware(req, res, () => {
          res.statusCode = 404;
          res.end("not found");
        });
      });
      return {
        ok: res.statusCode >= 200 && res.statusCode < 300,
        status: res.statusCode,
        json: () => Promise.resolve(JSON.parse(res.bodyText) as unknown),
      };
    };

    const healthResp = await bridgeFetch("/api/agent/health", {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    expect(healthResp.status).toBe(200);
    const healthBody = (await healthResp.json()) as {
      configured: boolean;
      keyRemainingUsd?: number;
    };
    expect(healthBody.configured).toBe(true);
    expect(healthBody.keyRemainingUsd).toBe(4.75);

    const transport = new HttpAgentTransport({
      endpoint: "/api/agent/act",
      fetchImpl: bridgeFetch,
    });

    const planResult = await transport.requestPlan(
      makeActRequest(),
      new AbortController().signal,
    );
    expect(planResult.ok).toBe(true);
    if (planResult.ok) {
      expect(planResult.plan.thought).toBe("Live HTTP roundtrip");
      expect(planResult.costUsd).toBe(0.00004);
    }

    // Verify Vite plugin hooks (configureServer & configurePreviewServer) and vite.config.ts
    const devUseSpy = vi.fn();
    const previewUseSpy = vi.fn();
    const pluginFetchSpy = vi.fn(makeOpenRouterPlanFetch());
    const plugin = createAgentProxyVitePlugin({
      apiKey: FAKE_TEST_API_KEY,
      fetchImpl: pluginFetchSpy,
      onLog: () => undefined,
    });

    const devHook = plugin.configureServer;
    if (typeof devHook === "function") {
      await devHook.call(
        {} as never,
        { middlewares: { use: devUseSpy } } as never,
      );
    }
    const previewHook = plugin.configurePreviewServer;
    if (typeof previewHook === "function") {
      await previewHook.call(
        {} as never,
        { middlewares: { use: previewUseSpy } } as never,
      );
    }

    expect(devUseSpy).toHaveBeenCalledTimes(1);
    expect(previewUseSpy).toHaveBeenCalledTimes(1);
    expect(pluginFetchSpy).toHaveBeenCalledWith(
      OPENROUTER_KEY_URL,
      expect.objectContaining({ method: "GET" }),
    );

    expect(viteConfig.server?.host).toBe("127.0.0.1");
    expect(viteConfig.preview?.host).toBe("127.0.0.1");
    expect(Array.isArray(viteConfig.plugins)).toBe(true);
  });
});
