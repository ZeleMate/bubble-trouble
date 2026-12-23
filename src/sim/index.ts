import { SIM_RULES_VERSION, SIM_TICK_RATE_HZ } from "./rules.js";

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

export * from "./rules.js";
export * from "./types.js";
export * from "./closedSets.js";
export * from "./prng.js";
export * from "./grid.js";
export * from "./jewelFusion.js";
export * from "./levels/schema.js";
export { withoutUndefined } from "./withoutUndefined.js";
export * from "./levels/validateLevel.js";
export * from "./levels/act1.js";
export * from "./levels/showcase.js";
export * from "./levels/classic.js";
export * from "./createRunState.js";
export * from "./stepSimulation.js";
export * from "./hash.js";
