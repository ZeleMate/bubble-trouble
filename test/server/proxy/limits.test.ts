import { describe, expect, it } from "vitest";

import {
  CircuitBreaker,
  SpendLedger,
} from "../../../src/server/proxy/limits.js";

describe("SpendLedger", () => {
  it("allows spending until the session cap is reached", () => {
    const ledger = new SpendLedger(0.3);
    ledger.record(0.1);
    ledger.record(0.1);
    expect(ledger.refusal()).toBeNull();

    // 0.1 three times is not exactly 0.3 in floating point.
    ledger.record(0.1);
    expect(ledger.sessionSpendUsd).toBe(0.3);
    expect(ledger.refusal()).toMatchObject({
      status: 402,
      retryable: false,
      errorCode: "session_cap_reached",
    });
  });

  it("counts costs against the key's own limit once it is known", () => {
    const ledger = new SpendLedger(10);
    ledger.record(5);
    expect(ledger.keyRemainingUsd).toBeUndefined();

    ledger.setKeyRemaining(0.02);
    ledger.record(0.05);
    expect(ledger.keyRemainingUsd).toBe(0);
    expect(ledger.refusal()).toMatchObject({
      errorCode: "key_limit_exhausted",
    });

    ledger.setKeyRemaining(undefined);
    expect(ledger.refusal()).toBeNull();
  });
});

describe("CircuitBreaker", () => {
  function setup() {
    const clock = { ms: 0 };
    const breaker = new CircuitBreaker({
      maxFailures: 2,
      cooldownMs: 1_000,
      nowMs: () => clock.ms,
    });
    return { clock, breaker };
  }

  it("opens after enough failures in a row and lets a try through later", () => {
    const { clock, breaker } = setup();
    breaker.recordFailure();
    expect(breaker.refusal()).toBeNull();
    breaker.recordFailure();
    expect(breaker.refusal()).toMatchObject({
      status: 503,
      errorCode: "circuit_breaker_open",
    });

    clock.ms = 1_000;
    expect(breaker.refusal()).toBeNull();
    breaker.recordFailure();
    expect(breaker.refusal()).not.toBeNull();
  });

  it("starts to count again after a success", () => {
    const { breaker } = setup();
    breaker.recordFailure();
    breaker.reset();
    breaker.recordFailure();
    expect(breaker.refusal()).toBeNull();
  });
});
