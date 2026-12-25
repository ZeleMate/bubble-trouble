import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import { SANCTUARY_BRAZIER_COORDS, type ShrineLamp } from "../shrineLamps.js";
import type { PlannedParticle3d } from "./plannedScene.js";

const SPARKS = 5;
const SPARK_COLORS = [
  MODERN_ENTITY_COLORS.pearlGold,
  "#FFB347",
  "#FFF1B8",
] as const;

/** Sparks that rise from the pearls that are awake, higher when all four are. */
export function planLampSparks(
  lamps: readonly ShrineLamp[],
  elapsedSec: number,
  /** 2 leaves out every other spark. */
  stride = 1,
): readonly PlannedParticle3d[] {
  const height = 2.2 + 1.4 * Math.min(...lamps.map((lamp) => lamp.lit));
  return lamps.flatMap((lamp, i) => {
    const at = SANCTUARY_BRAZIER_COORDS[i];
    if (at === undefined || lamp.lit <= 0) {
      return [];
    }
    return Array.from(
      { length: Math.ceil(SPARKS / stride) },
      (_, k): PlannedParticle3d => {
        const n = k * stride;
        const life = (elapsedSec * 0.42 + n / SPARKS + i * 0.13) % 1;
        const turn = n * 2.4 + i + life * 2.2;
        const wide = 0.16 + life * 0.34;
        return {
          shape: "ember",
          x: at.x + Math.cos(turn) * wide,
          y: at.y + 0.8 + life * height,
          z: at.z + Math.sin(turn) * wide,
          scale: lamp.lit * 0.13 * Math.sin(Math.PI * Math.min(1, life + 0.12)),
          color: SPARK_COLORS[n % SPARK_COLORS.length] ?? SPARK_COLORS[0],
        };
      },
    );
  });
}
