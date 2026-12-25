import type { ModelId } from "../modelManifest.js";

/** Models that come from the cast in `src/render/cast/`, which both renderers share. */
const SHARED_CAST_MODEL_IDS = [
  "pip",
  "drift_urchin",
  "pinch_crab",
  "ink_squid",
  "volt_jelly",
  "abyssal_kraken",
  "kraken_tentacle",
] as const;

export type SharedCastModelId = (typeof SHARED_CAST_MODEL_IDS)[number];

export function isSharedCastModelId(
  modelId: ModelId,
): modelId is SharedCastModelId {
  return SHARED_CAST_MODEL_IDS.some((id) => id === modelId);
}
