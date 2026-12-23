import type { RenderFrame, ResolvedRendererOptions } from "../renderer.js";
import type { RetroVfxState } from "./retroEffects.js";
import { planBubbles } from "./scene/planBubbles.js";
import {
  planAmbientBubbles,
  planDrifters,
  planExplosions,
  planFlashes,
  planScatterStars,
  planScorePopups,
  planStarbursts,
  planVfxDraws,
} from "./scene/planEffects.js";
import {
  planEnemies,
  planInkTraps,
  planKnockouts,
} from "./scene/planEnemies.js";
import {
  planAmmoSpawners,
  planCurrents,
  planFloorHighlights,
  planTiles,
} from "./scene/planFloor.js";
import { planBoss, planTentacles } from "./scene/planKraken.js";
import type { RetroScenePlan } from "./scene/plannedDraws.js";
import { planGhost, planPip } from "./scene/planPip.js";
import { createSceneContext, type FrameCounter } from "./scene/sceneContext.js";
import { SPRITE_DEFINITIONS } from "./spriteManifest.js";

export type * from "./scene/plannedDraws.js";
export { krakenSpriteId } from "./scene/planKraken.js";

const proceduralFrameCount: FrameCounter = (spriteId) =>
  SPRITE_DEFINITIONS[spriteId].frameCount;

/**
 * Plan the complete pixel-snapped 2D Retro Arena draw list for a single RenderFrame.
 * `frameCount` reads how many frames a sprite has in the active atlas.
 */
export function planRetroScene(
  frame: RenderFrame,
  vfxState: RetroVfxState,
  options: Pick<ResolvedRendererOptions, "reducedMotion">,
  frameCount: FrameCounter = proceduralFrameCount,
): RetroScenePlan {
  const ctx = createSceneContext(frame, vfxState, options, frameCount);
  return {
    tiles: planTiles(frame.currState),
    currents: planCurrents(ctx),
    ammoSpawners: planAmmoSpawners(ctx),
    floorHighlights: planFloorHighlights(ctx),
    ambientBubbles: planAmbientBubbles(ctx),
    bubbles: planBubbles(ctx),
    boss: planBoss(ctx),
    enemies: planEnemies(ctx),
    knockouts: planKnockouts(ctx),
    inkTraps: planInkTraps(ctx),
    pip: planPip(ctx),
    ghost: planGhost(ctx),
    drifters: planDrifters(ctx),
    tentacles: planTentacles(ctx),
    explosions: planExplosions(ctx),
    vfx: planVfxDraws(ctx),
    flashes: planFlashes(ctx),
    starbursts: planStarbursts(ctx),
    scatterStars: planScatterStars(ctx),
    scorePopups: planScorePopups(ctx),
  };
}
