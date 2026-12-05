export const SIM_TICK_RATE_HZ = 60;
export const SIM_RULES_VERSION = "0.1.0-m0";

/** Metadata describing the pure fixed-timestep simulation core. */
export interface SimBootstrapInfo {
  readonly title: string;
  readonly tickRateHz: number;
  readonly rulesVersion: string;
}

/** Return static metadata for the pure simulation core bootstrap. */
export function getSimBootstrapInfo(): SimBootstrapInfo {
  return {
    title: "Tide Poppers",
    tickRateHz: SIM_TICK_RATE_HZ,
    rulesVersion: SIM_RULES_VERSION,
  };
}
