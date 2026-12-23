import type { LevelTheme } from "../../../sim/index.js";
import { MODERN_ENTITY_COLORS, getModernThemePalette } from "../palette3d.js";
import type { ModernScenePlan, PlannedDynamicLight3d } from "./plannedScene.js";

/** Lights of what blazes. Smaller glows are painted by `ArenaGlow`, which costs far less. */
export function planDynamicLights(
  theme: LevelTheme,
  {
    bubbles,
    boss,
    explosions,
  }: Pick<ModernScenePlan, "bubbles" | "boss" | "explosions">,
  maxLights: number,
): PlannedDynamicLight3d[] {
  const lights: PlannedDynamicLight3d[] = [
    // Always on, so the Arena doesn't dim when a fuse starts to burn.
    {
      x: 0,
      y: 3.5,
      z: 0,
      color: getModernThemePalette(theme).causticTint,
      intensity: 1.2,
      distance: 14,
      priority: 1000,
    },
  ];

  const blast = explosions.find((tile) => tile.isCore) ?? explosions[0];
  if (blast !== undefined) {
    lights.push({
      x: blast.x,
      y: blast.y + 0.6,
      z: blast.z,
      color: MODERN_ENTITY_COLORS.blastCore,
      intensity: 4.5,
      distance: 7,
      priority: 100,
    });
  }
  if (boss !== null) {
    lights.push({
      x: boss.x,
      y: 1.6,
      z: boss.z,
      color: boss.hurtFlash
        ? MODERN_ENTITY_COLORS.telegraphWarn
        : MODERN_ENTITY_COLORS.krakenGlow,
      intensity: (boss.hurtFlash ? 4 : 2.2 + boss.phase * 0.4) * boss.presence,
      distance: 9,
      priority: 90,
    });
  }
  for (const { x, z, fuseLit, fuseUrgency } of bubbles) {
    if (!fuseLit) continue;
    lights.push({
      x,
      y: 0.7,
      z,
      color: MODERN_ENTITY_COLORS.dynamiteSpark,
      intensity: 2.2 + fuseUrgency * 1.4,
      distance: 4.5,
      priority: 80 + fuseUrgency * 10,
    });
  }

  return lights
    .sort((a, b) => b.priority - a.priority)
    .slice(0, Math.max(0, maxLights));
}
