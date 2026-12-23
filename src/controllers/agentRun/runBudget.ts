import { DEFAULT_MAX_RUN_USD, MAX_SESSION_USD } from "../agentPlanSchema.js";

/** Sums of small USD amounts are not exact, so compare them with some room. */
const USD_EPSILON = 1e-9;

function normalizeMaxUsd(value: number | undefined): number {
  return value === undefined || !Number.isFinite(value) || value <= 0
    ? DEFAULT_MAX_RUN_USD
    : Math.min(MAX_SESSION_USD, value);
}

/** What one Run may spend on its model, and what it has spent. */
export class RunBudget {
  private spent = 0;
  private max: number;

  constructor(maxUsd: number | undefined) {
    this.max = normalizeMaxUsd(maxUsd);
  }

  get spentUsd(): number {
    return this.spent;
  }

  get maxUsd(): number {
    return this.max;
  }

  set maxUsd(value: number) {
    this.max = normalizeMaxUsd(value);
  }

  get remainingUsd(): number {
    return Number(Math.max(0, this.max - this.spent).toFixed(9));
  }

  /** Nothing is left for another request. */
  get isUsedUp(): boolean {
    return this.spent >= this.max - USD_EPSILON;
  }

  get isExceeded(): boolean {
    return this.spent > this.max + USD_EPSILON;
  }

  /** False when the cost makes no sense. Then the limit can no longer be kept. */
  charge(costUsd: number | undefined): boolean {
    if (costUsd === undefined || !Number.isFinite(costUsd) || costUsd < 0) {
      return false;
    }
    this.spent += costUsd;
    return true;
  }

  reset(): void {
    this.spent = 0;
  }
}
