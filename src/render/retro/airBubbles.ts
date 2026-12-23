import { RETRO_PLAYFIELD_WIDTH } from "./layoutPlanner.js";
import { AMBIENT_BUBBLE_DIAMETERS, AMBIENT_WOBBLE_STEPS } from "./retroVfx.js";
import type { PlannedAmbientBubbleDraw } from "./scene/plannedDraws.js";

/** Frames an air bubble holds each wobble shape. */
const AMBIENT_WOBBLE_FRAMES = 5;

/** Plan the rising, wobbling air bubbles above `floorY` after `t` frames of drift. */
export function planRisingAirBubbles(
  t: number,
  floorY: number,
): PlannedAmbientBubbleDraw[] {
  const bubbleCount = 12;
  const spanY = floorY + 26;
  const draws: PlannedAmbientBubbleDraw[] = [];

  for (let i = 0; i < bubbleCount; i += 1) {
    const diameterPx =
      AMBIENT_BUBBLE_DIAMETERS[i % AMBIENT_BUBBLE_DIAMETERS.length] ?? 22;
    const baseX = Math.round(
      ((i * 53 + 22) % (RETRO_PLAYFIELD_WIDTH - 36)) + 8,
    );
    const speed = 0.55 + (i % 4) * 0.22;
    const phaseOffset = i * 39;
    const rawY = floorY - ((t * speed + phaseOffset) % spanY);
    const sway = Math.round(Math.sin(t * 0.045 + i * 1.3) * 3);
    const y = Math.round(rawY);
    if (y >= floorY - 4 || y + diameterPx <= 0) {
      continue;
    }
    const layer: "back" | "front" = i % 3 === 0 ? "front" : "back";
    draws.push({
      x: Math.max(
        2,
        Math.min(RETRO_PLAYFIELD_WIDTH - diameterPx - 2, baseX + sway),
      ),
      y,
      diameterPx,
      wobbleStep:
        (Math.floor(t / AMBIENT_WOBBLE_FRAMES) + i * 5) % AMBIENT_WOBBLE_STEPS,
      layer,
      alpha: layer === "front" ? 0.78 : 0.62,
    });
  }

  return draws;
}
