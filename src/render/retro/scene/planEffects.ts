import type { DrifterState } from "../../../sim/index.js";
import {
  HUD_DIVIDER_Y,
  RETRO_PLAYFIELD_WIDTH,
  interiorCellToLogicalPixels,
} from "../layoutPlanner.js";
import {
  AMBIENT_BUBBLE_DIAMETERS,
  AMBIENT_WOBBLE_STEPS,
  CAPTURE_FLASH_FRAME_COUNT,
  STARBURST_FRAME_COUNT,
  type ScatterStarRotationStep,
} from "../retroVfx.js";
import type { SpriteId } from "../spriteManifest.js";
import type {
  PlannedAmbientBubbleDraw,
  PlannedCaptureFlashDraw,
  PlannedScatterStarDraw,
  PlannedScorePopupDraw,
  PlannedSpriteDraw,
  PlannedStarburstDraw,
} from "./plannedDraws.js";
import {
  loopFrame,
  pairWithPrevious,
  placeMoving,
  plainSprite,
  playOnceFrame,
  type SceneContext,
} from "./sceneContext.js";

const DRIFTER_CYCLE_TICKS = 72;
/** Frames of flight the stars start with, so they do not appear as one clump. */
const HIT_STAR_HEAD_START = 5;
/** Pixels the score pop-up starts above a hit, so it does not cover the starburst. */
const SCORE_POPUP_LIFT_PX = 22;
/** Frames an air bubble holds each wobble shape. */
const AMBIENT_WOBBLE_FRAMES = 5;

function drifterSpriteId(drifter: DrifterState): SpriteId {
  switch (drifter.kind) {
    case "pearl": {
      const letter = drifter.letter.toLowerCase() as
        "p" | "e" | "a" | "r" | "l";
      return `drifter_pearl_${letter}`;
    }
    case "freeze":
      return "drifter_freeze";
    default:
      return "drifter_invis";
  }
}

export function planDrifters(ctx: SceneContext): PlannedSpriteDraw[] {
  const { prevState, currState } = ctx.frame;
  return pairWithPrevious(
    prevState.arena.drifters,
    currState.arena.drifters,
  ).map(({ prev, curr }) => {
    const spriteId = drifterSpriteId(curr);
    // Offset by ID so that they do not glitter in step.
    const ownTick = currState.tick + curr.entityId * 23;
    return plainSprite(
      spriteId,
      loopFrame(ctx, spriteId, ownTick, DRIFTER_CYCLE_TICKS),
      placeMoving(ctx, prev, curr),
    );
  });
}

export function planExplosions(ctx: SceneContext): PlannedSpriteDraw[] {
  const { arena, rules } = ctx.frame.currState;
  const total = Math.max(1, rules.blastLethalTicks);
  return arena.explosions.map((tile) => {
    const spriteId = tile.isCore ? "vfx_blast_core" : "vfx_blast_arm";
    return plainSprite(
      spriteId,
      playOnceFrame(
        ctx.frameCount(spriteId),
        total - tile.ticksRemaining,
        total,
      ),
      interiorCellToLogicalPixels(tile.x, tile.y),
    );
  });
}

export function planVfxDraws(ctx: SceneContext): PlannedSpriteDraw[] {
  return ctx.vfx.effects.map((fx) =>
    plainSprite(
      fx.spriteId,
      playOnceFrame(
        ctx.frameCount(fx.spriteId),
        fx.ageFrames,
        fx.durationFrames,
      ),
      fx,
    ),
  );
}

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

export function planAmbientBubbles(
  ctx: SceneContext,
): PlannedAmbientBubbleDraw[] {
  return ctx.playful
    ? planRisingAirBubbles(ctx.vfx.ambientTick, HUD_DIVIDER_Y)
    : [];
}

export function planFlashes(ctx: SceneContext): PlannedCaptureFlashDraw[] {
  return ctx.playful
    ? ctx.vfx.flashes.map((flash) => ({
        kind: flash.kind,
        frameIndex: playOnceFrame(
          CAPTURE_FLASH_FRAME_COUNT,
          flash.ageFrames,
          flash.durationFrames,
        ),
        x: Math.round(flash.x),
        y: Math.round(flash.y),
        alpha: 1,
      }))
    : [];
}

export function planStarbursts(ctx: SceneContext): PlannedStarburstDraw[] {
  return ctx.playful
    ? ctx.vfx.starbursts.map((burst) => ({
        variant: burst.variant,
        frameIndex: playOnceFrame(
          STARBURST_FRAME_COUNT,
          burst.ageFrames,
          burst.durationFrames,
        ),
        x: Math.round(burst.x),
        y: Math.round(burst.y),
        alpha: 1,
      }))
    : [];
}

export function planScatterStars(ctx: SceneContext): PlannedScatterStarDraw[] {
  if (!ctx.playful) {
    return [];
  }
  const draws: PlannedScatterStarDraw[] = [];
  for (const s of ctx.vfx.stars) {
    const t = s.ageFrames;
    if (t < 0) {
      continue;
    }
    const progress = t / Math.max(1, s.durationFrames);
    const x = Math.round(s.originX + s.vx * (t + HIT_STAR_HEAD_START) * 0.85);
    const y = Math.round(
      s.originY + s.vy * (t + HIT_STAR_HEAD_START) * 0.85 + 0.055 * t * t,
    );
    if (
      x < 6 ||
      x > RETRO_PLAYFIELD_WIDTH - 6 ||
      y < 6 ||
      y >= HUD_DIVIDER_Y - 10
    ) {
      continue;
    }
    const alpha = progress > 0.7 ? Math.max(0.15, (1 - progress) / 0.3) : 1;
    const rotationStep = ((s.baseRotStep + Math.floor(t / 4)) %
      4) as ScatterStarRotationStep;
    draws.push({
      color: s.color,
      sizeVariant: s.sizeVariant,
      rotationStep,
      x,
      y,
      alpha,
    });
  }
  return draws;
}

export function planScorePopups(ctx: SceneContext): PlannedScorePopupDraw[] {
  if (ctx.fastForward) {
    return [];
  }
  return ctx.vfx.scorePopups.map((p) => {
    const progress = p.ageFrames / Math.max(1, p.durationFrames);
    const rise = ctx.reducedMotion ? 0 : Math.round(progress * 18);
    const alpha = progress > 0.75 ? Math.max(0.15, (1 - progress) / 0.25) : 1;
    return {
      points: p.points,
      paletteOffset: p.paletteOffset,
      x: Math.max(24, Math.min(RETRO_PLAYFIELD_WIDTH - 24, Math.round(p.x))),
      y: Math.max(
        16,
        Math.min(
          HUD_DIVIDER_Y - 22,
          Math.round(p.y - SCORE_POPUP_LIFT_PX - rise),
        ),
      ),
      alpha,
    };
  });
}
