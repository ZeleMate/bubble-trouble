import { refuse, roundUsd, type ProxyFailure } from "./outcome.js";

/** Costs this small are rounding errors. */
const USD_EPSILON = 1e-9;

/** Keeps the spending of one server session under its cap and the key's own limit. */
export class SpendLedger {
  private spentUsd = 0;
  private keyUsd: number | undefined;

  constructor(readonly capUsd: number) {}

  get sessionSpendUsd(): number {
    return this.spentUsd;
  }

  /** What the key may still spend. Undefined if it has no limit or was not checked yet. */
  get keyRemainingUsd(): number | undefined {
    return this.keyUsd;
  }

  setKeyRemaining(remainingUsd: number | undefined): void {
    this.keyUsd = remainingUsd;
  }

  record(costUsd: number): void {
    this.spentUsd = roundUsd(this.spentUsd + costUsd);
    if (this.keyUsd !== undefined) {
      this.keyUsd = roundUsd(this.keyUsd - costUsd);
    }
  }

  /** The reason not to spend any more, or null. */
  refusal(): ProxyFailure | null {
    if (this.spentUsd >= this.capUsd - USD_EPSILON) {
      return refuse(
        402,
        "session_cap_reached",
        `Local BFF session USD cap reached ($${this.spentUsd.toFixed(4)} / $${this.capUsd.toFixed(2)}).`,
      );
    }
    if (this.keyUsd !== undefined && this.keyUsd <= USD_EPSILON) {
      return refuse(
        402,
        "key_limit_exhausted",
        "OpenRouter key daily spend limit exhausted.",
      );
    }
    return null;
  }
}

export interface CircuitBreakerOptions {
  readonly maxFailures: number;
  readonly cooldownMs: number;
  readonly nowMs: () => number;
}

/** Stops asking a broken upstream for a while. After the cooldown, one failure trips it again. */
export class CircuitBreaker {
  private failures = 0;
  private openedAtMs = Number.NEGATIVE_INFINITY;

  constructor(private readonly options: CircuitBreakerOptions) {}

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.options.maxFailures) {
      this.openedAtMs = this.options.nowMs();
    }
  }

  reset(): void {
    this.failures = 0;
    this.openedAtMs = Number.NEGATIVE_INFINITY;
  }

  /** The reason not to ask upstream now, or null. */
  refusal(): ProxyFailure | null {
    return this.options.nowMs() - this.openedAtMs < this.options.cooldownMs
      ? refuse(
          503,
          "circuit_breaker_open",
          `Agent proxy circuit breaker open after ${String(this.failures)} consecutive failures.`,
        )
      : null;
  }
}
