import { describe, expect, it, vi } from "vitest";

import {
  AgentPlanRequestSchema,
  DEFAULT_AGENT_MODEL,
  DEFAULT_MAX_RUN_USD,
  DEFAULT_REASONING_EFFORT,
  HttpAgentTransport,
  NEUTRAL_WAIT_PLAN,
  createInitialRunState,
  serializeArenaSnapshot,
  type AgentPlan,
  type AgentPlanRequest,
} from "../../src/index.js";
import type { AgentTransportFetch } from "../../src/controllers/agentTransport.js";
import { MockAgentTransport } from "../../src/controllers/agentTransport/mock.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

function makeRequest(): AgentPlanRequest {
  const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
    mode: "classic",
    seed: 1,
    rulesOverrides: { readyTicks: 0 },
  });
  return {
    model: DEFAULT_AGENT_MODEL,
    reasoningEffort: DEFAULT_REASONING_EFFORT,
    strategyPrompt: "Play cautiously.",
    snapshot: serializeArenaSnapshot(state),
    maxRunUsd: DEFAULT_MAX_RUN_USD,
  };
}

function makeJsonFetch(
  status: number,
  body: unknown,
  ok = status >= 200 && status < 300,
): AgentTransportFetch {
  return () =>
    Promise.resolve({
      ok,
      status,
      json: () => Promise.resolve(body),
    });
}

function makeInvalidJsonFetch(status: number, ok = false): AgentTransportFetch {
  return () =>
    Promise.resolve({
      ok,
      status,
      json: () => Promise.reject(new SyntaxError("Unexpected <")),
    });
}

describe("HttpAgentTransport, MockAgentTransport, and AgentPlanRequestSchema", () => {
  it("validates AgentPlanRequestSchema and rejects unpinned models or excessive budgets (ASI04/LLM06)", () => {
    const req = makeRequest();
    expect(AgentPlanRequestSchema.safeParse(req).success).toBe(true);
    expect(
      AgentPlanRequestSchema.safeParse({
        ...req,
        model: "openai/gpt-4o",
      }).success,
    ).toBe(false);
    expect(
      AgentPlanRequestSchema.safeParse({
        ...req,
        maxRunUsd: 2.5,
      }).success,
    ).toBe(false);
  });

  it("posts JSON to /api/agent/act and parses valid wrapped and unwrapped plans", async () => {
    const req = makeRequest();
    const validPlan: AgentPlan = {
      thought: "Move right to align",
      actions: [{ action: "move", dir: "right", amount: 1 }],
    };

    let tickNow = 100;
    const fetchSpy = vi.fn<AgentTransportFetch>(
      makeJsonFetch(200, {
        ok: true,
        plan: validPlan,
        costUsd: 0.00004,
        latencyMs: 42,
      }),
    );

    const transport = new HttpAgentTransport({
      endpoint: "/api/agent/act",
      fetchImpl: fetchSpy,
      now: () => {
        tickNow += 15;
        return tickNow;
      },
    });

    const controller = new AbortController();
    const res = await transport.requestPlan(req, controller.signal);
    expect(res).toEqual({
      ok: true,
      plan: validPlan,
      costUsd: 0.00004,
      latencyMs: 42,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const call = fetchSpy.mock.calls[0];
    expect(call?.[0]).toBe("/api/agent/act");
    expect(call?.[1].method).toBe("POST");

    // Unwrapped envelope with explicit costUsd=0 and omitted latencyMs falls back to measured latency
    const noLatencyTransport = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(200, { plan: validPlan, costUsd: 0 }),
      now: () => {
        tickNow += 20;
        return tickNow;
      },
    });
    const noLatencyRes = await noLatencyTransport.requestPlan(
      req,
      controller.signal,
    );
    expect(noLatencyRes).toEqual({
      ok: true,
      plan: validPlan,
      costUsd: 0,
      latencyMs: 20,
    });
  });

  it("fails closed (non-retryable) when 200 response omits or corrupts costUsd / metadata (LLM06)", async () => {
    const req = makeRequest();
    const signal = new AbortController().signal;
    const validPlan: AgentPlan = {
      thought: "Wait safely",
      actions: [{ action: "wait", dir: "none", amount: 1 }],
    };

    const invalidBodies: unknown[] = [
      validPlan,
      null,
      "bare string",
      { ok: true, plan: validPlan },
      { ok: "true", plan: validPlan, costUsd: 0.01 },
      { plan: validPlan, costUsd: -0.01 },
      { plan: validPlan, costUsd: "0.01" },
      { plan: validPlan, costUsd: null },
      { plan: validPlan, costUsd: 0.01, latencyMs: -5 },
      { plan: validPlan, costUsd: 0.01, latencyMs: "fast" },
    ];

    for (const body of invalidBodies) {
      const t = new HttpAgentTransport({
        fetchImpl: makeJsonFetch(200, body),
      });
      const res = await t.requestPlan(req, signal);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.retryable).toBe(false);
        expect(res.status).toBe(200);
      }
    }
  });

  it("validates ok:false envelopes in 200 responses and applies the HTTP 429 retry rule to them", async () => {
    const signal = new AbortController().signal;
    const request = (httpStatus: number, body: unknown) =>
      new HttpAgentTransport({
        fetchImpl: makeJsonFetch(httpStatus, body),
      }).requestPlan(makeRequest(), signal);

    // A 429 is retryable only when the body says so, whichever way it arrives
    for (const { retryable, expected } of [
      { retryable: undefined, expected: false },
      { retryable: false, expected: false },
      { retryable: "true", expected: false },
      { retryable: true, expected: true },
    ]) {
      const body = { ok: false, status: 429, reason: "Limited", retryable };
      const failure = {
        ok: false,
        retryable: expected,
        status: 429,
        reason: "Limited",
      };
      expect(await request(200, body)).toEqual(failure);
      expect(await request(429, body)).toEqual(failure);
    }

    // Malformed fields never grant a retry and never hide a valid billed cost
    for (const httpStatus of [200, 500]) {
      expect(
        await request(httpStatus, {
          ok: false,
          retryable: "false",
          status: "boom",
          reason: 42,
          error: "Fallback reason",
          costUsd: 0.01,
        }),
      ).toEqual({
        ok: false,
        retryable: false,
        status: httpStatus,
        reason: "Fallback reason",
        costUsd: 0.01,
      });
    }

    // The real HTTP error status wins over the one claimed in the body
    expect(await request(401, { status: 500, retryable: true })).toMatchObject({
      retryable: false,
      status: 401,
    });
    expect(await request(500, null)).toEqual({
      ok: false,
      retryable: true,
      status: 500,
      reason: "Agent endpoint returned HTTP 500.",
    });
  });

  it("enforces LLM10 schema validation and non-retryable auth/billing/spend status codes", async () => {
    const req = makeRequest();
    const signal = new AbortController().signal;

    // 400/401/402/403 are always non-retryable even if body claims retryable: true
    for (const status of [400, 401, 402, 403]) {
      const t = new HttpAgentTransport({
        fetchImpl: makeJsonFetch(status, {
          reason: "Auth failure with Bearer sk-or-v1-secret123",
          retryable: true,
        }),
      });
      const res = await t.requestPlan(req, signal);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.retryable).toBe(false);
        expect(res.status).toBe(status);
        expect(res.reason).not.toContain("sk-or-v1-secret123");
        expect(res.reason).toContain("[REDACTED]");
      }
    }

    // 429 defaults to non-retryable (spend limit), honors explicit retryable: true
    const spend429 = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(429, { error: "Key spend limit exceeded" }),
    });
    const spendRes = await spend429.requestPlan(req, signal);
    expect(spendRes).toEqual({
      ok: false,
      retryable: false,
      status: 429,
      reason: "Key spend limit exceeded",
    });

    const rate429 = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(429, {
        reason: "Rate limited",
        retryable: true,
      }),
    });
    expect(await rate429.requestPlan(req, signal)).toEqual({
      ok: false,
      retryable: true,
      status: 429,
      reason: "Rate limited",
    });

    // 503 and 401 with non-JSON error bodies
    const err503 = new HttpAgentTransport({
      fetchImpl: makeInvalidJsonFetch(503),
    });
    expect(await err503.requestPlan(req, signal)).toEqual({
      ok: false,
      retryable: true,
      status: 503,
      reason: "Agent endpoint returned HTTP 503.",
    });

    const err401Html = new HttpAgentTransport({
      fetchImpl: makeInvalidJsonFetch(401),
    });
    expect(await err401Html.requestPlan(req, signal)).toEqual({
      ok: false,
      retryable: false,
      status: 401,
      reason: "Agent endpoint returned HTTP 401.",
    });

    // 200 with invalid plan payload (LLM10) still preserves billed costUsd
    const invalid200 = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(200, {
        plan: { thought: "bad", actions: [], extra: true },
        costUsd: 0.00001,
      }),
    });
    const invalidRes = await invalid200.requestPlan(req, signal);
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.retryable).toBe(true);
      expect(invalidRes.reason).toContain("Invalid agent plan");
      expect(invalidRes.costUsd).toBe(0.00001);
    }

    // 5xx and ok:false error envelopes preserve finite non-negative costUsd and ignore invalid costUsd
    const err500WithCost = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(500, {
        error: "Upstream provider error",
        retryable: true,
        costUsd: 0.015,
      }),
    });
    expect(await err500WithCost.requestPlan(req, signal)).toEqual({
      ok: false,
      retryable: true,
      status: 500,
      reason: "Upstream provider error",
      costUsd: 0.015,
    });

    const err200WithCost = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(200, {
        ok: false,
        retryable: true,
        reason: "Model refused",
        costUsd: 0.004,
      }),
    });
    expect(await err200WithCost.requestPlan(req, signal)).toEqual({
      ok: false,
      retryable: true,
      status: 200,
      reason: "Model refused",
      costUsd: 0.004,
    });

    for (const badErrCost of [-0.02, "0.02"]) {
      const errBadCost = new HttpAgentTransport({
        fetchImpl: makeJsonFetch(500, {
          error: "Malformed error cost",
          costUsd: badErrCost,
        }),
      });
      expect(await errBadCost.requestPlan(req, signal)).toEqual({
        ok: false,
        retryable: true,
        status: 500,
        reason: "Malformed error cost",
      });
    }

    // 200 with malformed JSON
    const malformed200 = new HttpAgentTransport({
      fetchImpl: makeInvalidJsonFetch(200, true),
    });
    const malformedRes = await malformed200.requestPlan(req, signal);
    expect(malformedRes.ok).toBe(false);

    // 200 with explicit ok: false envelope and omitted fields
    const envelopeErr = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(200, {
        ok: false,
        retryable: false,
        status: 402,
        reason: "Insufficient credits",
      }),
    });
    expect(await envelopeErr.requestPlan(req, signal)).toEqual({
      ok: false,
      retryable: false,
      status: 402,
      reason: "Insufficient credits",
    });

    const envelopeDefaults = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(200, { ok: false }),
    });
    expect(await envelopeDefaults.requestPlan(req, signal)).toEqual({
      ok: false,
      retryable: true,
      status: 200,
      reason: "Agent request failed.",
    });

    // 500 with empty reason and explicit retryable: false + default global fetch path
    const err500Blank = new HttpAgentTransport({
      fetchImpl: makeJsonFetch(500, { reason: "   ", retryable: false }),
    });
    expect(await err500Blank.requestPlan(req, signal)).toEqual({
      ok: false,
      retryable: false,
      status: 500,
      reason: "Unknown agent transport error.",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(
        makeJsonFetch(200, {
          plan: {
            thought: "Global fetch",
            actions: [{ action: "wait", dir: "none", amount: 1 }],
          },
          costUsd: 0.00001,
          latencyMs: 5,
        }),
      ),
    );
    try {
      const globalTransport = new HttpAgentTransport();
      const globalRes = await globalTransport.requestPlan(req, signal);
      expect(globalRes.ok).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("handles pre-aborted signals, mid-flight aborts, and network errors cleanly", async () => {
    const req = makeRequest();
    const fetchSpy = vi.fn<AgentTransportFetch>(() =>
      Promise.reject(new Error("ECONNREFUSED sk-test-999")),
    );
    const transport = new HttpAgentTransport({ fetchImpl: fetchSpy });

    const preAborted = new AbortController();
    preAborted.abort();
    const preRes = await transport.requestPlan(req, preAborted.signal);
    expect(preRes.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    const active = new AbortController();
    const netRes = await transport.requestPlan(req, active.signal);
    expect(netRes.ok).toBe(false);
    if (!netRes.ok) {
      expect(netRes.retryable).toBe(true);
      expect(netRes.reason).toContain("[REDACTED]");
      expect(netRes.reason).not.toContain("sk-test-999");
    }

    const abortErrorTransport = new HttpAgentTransport({
      fetchImpl: () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        return Promise.reject(err);
      },
    });
    const abortRes = await abortErrorTransport.requestPlan(req, active.signal);
    expect(abortRes).toEqual({
      ok: false,
      retryable: true,
      reason: "Agent request timed out or aborted.",
    });
  });

  it("supports MockAgentTransport scripted plans, handlers, abortable delays, and schema checks", async () => {
    const req = makeRequest();
    const planA: AgentPlan = {
      thought: "Step A",
      actions: [{ action: "move", dir: "left", amount: 1 }],
    };

    const scripted = new MockAgentTransport({
      responses: [
        planA,
        { ok: false, retryable: true, reason: "Transient glitch" },
      ],
      repeatLast: false,
    });

    const sig = new AbortController().signal;
    const r1 = await scripted.requestPlan(req, sig);
    const r2 = await scripted.requestPlan(req, sig);
    const r3 = await scripted.requestPlan(req, sig);
    expect(r1).toEqual({
      ok: true,
      plan: planA,
      costUsd: 0.00003,
      latencyMs: 12,
    });
    expect(r2).toEqual({
      ok: false,
      retryable: true,
      reason: "Transient glitch",
    });
    expect(r3).toEqual({
      ok: true,
      plan: NEUTRAL_WAIT_PLAN,
      costUsd: 0.00003,
      latencyMs: 12,
    });
    expect(scripted.requests).toHaveLength(3);

    // Invalid plan guard
    const invalidMock = new MockAgentTransport({
      responses: [{ thought: "bad", actions: [] }],
    });
    const badRes = await invalidMock.requestPlan(req, sig);
    expect(badRes.ok).toBe(false);

    // Delay + abort cancellation
    const delayed = new MockAgentTransport({
      delayMs: 50,
      handler: () => ({
        ok: true,
        plan: planA,
        costUsd: 0.0001,
        latencyMs: 50,
      }),
    });
    const ac = new AbortController();
    const pending = delayed.requestPlan(req, ac.signal);
    ac.abort();
    const aborted = await pending;
    expect(aborted.ok).toBe(false);

    // Completed delay + invalid { ok: true, plan: bad } + repeatLast
    const okDelay = await delayed.requestPlan(
      req,
      new AbortController().signal,
    );
    expect(okDelay).toEqual({
      ok: true,
      plan: planA,
      costUsd: 0.0001,
      latencyMs: 50,
    });

    const repeatTransport = new MockAgentTransport({
      responses: [
        {
          ok: true,
          plan: { thought: "bad", actions: [] },
          costUsd: 0,
          latencyMs: 1,
        },
      ],
      repeatLast: true,
    });
    expect((await repeatTransport.requestPlan(req, sig)).ok).toBe(false);
    expect((await repeatTransport.requestPlan(req, sig)).ok).toBe(false);
  });
});
