import {
  initialBouncesForKind,
  type BubbleKind,
  type GridCoord,
  type RestingBubble,
  type SlidingBubble,
} from "../../../sim/index.js";
import { collectBubblePositions } from "../../interpolation.js";
import {
  dirOffsetPixels,
  interiorCellToLogicalPixels,
} from "../layoutPlanner.js";
import { RETRO_FOREGROUND_PALETTE, getBounceTierColor } from "../palette.js";
import type { ActiveRetroWave } from "../retroEffects.js";
import { RETRO_TILE_SIZE, type SpriteId } from "../spriteManifest.js";
import type {
  BouncePipOverlay,
  PlannedBubbleDraw,
  PlannedSpriteDraw,
} from "./plannedDraws.js";
import {
  loopFrame,
  placeMoving,
  plainSprite,
  type SceneContext,
} from "./sceneContext.js";

const JEWEL_CYCLE_TICKS = 72;
const FUSE_CYCLE_TICKS = 24;
const PARTY_WAVE_WIDTH_PX = 46;

/** Sprite of a Bubble. Lit Dynamite burns and a Jewel glitters, the others keep still. */
function bubbleSprite(
  ctx: SceneContext,
  bubble: RestingBubble | SlidingBubble,
  at: GridCoord,
): PlannedSpriteDraw {
  const still = (spriteId: SpriteId): PlannedSpriteDraw =>
    plainSprite(spriteId, 0, at);
  const looping = (spriteId: SpriteId, cycle: number): PlannedSpriteDraw =>
    plainSprite(
      spriteId,
      loopFrame(ctx, spriteId, ctx.frame.currState.tick, cycle),
      at,
    );
  const lit = bubble.fuseTicksRemaining !== undefined;
  switch (bubble.kind) {
    case "clear":
      return still("bubble_clear");
    case "bounce1":
      return still("bubble_bounce_1");
    case "bounce2":
      return still("bubble_bounce_2");
    case "bounce3":
      return still("bubble_bounce_3");
    case "dynamite_std":
      return lit
        ? looping("dynamite_std_fuse", FUSE_CYCLE_TICKS)
        : still("dynamite_std_idle");
    case "dynamite_super":
      return lit
        ? looping("dynamite_super_fuse", FUSE_CYCLE_TICKS)
        : still("dynamite_super_idle");
    case "jewel":
      return looping("jewel", JEWEL_CYCLE_TICKS);
  }
}

function getBouncePipOverlay(
  kind: BubbleKind,
  remainingBounces: number,
): BouncePipOverlay | null {
  if (kind !== "bounce1" && kind !== "bounce2" && kind !== "bounce3") {
    return null;
  }
  if (remainingBounces <= 0) {
    return {
      mode: "hollow_ring",
      count: 0,
      color: RETRO_FOREGROUND_PALETTE.bubbleClear,
    };
  }
  return {
    mode: "solid",
    count: Math.min(3, remainingBounces),
    color: getBounceTierColor(remainingBounces),
  };
}

/** How many pixels a passing party wave lifts a resting Bubble at (cx, cy). */
function retroWaveHopPx(
  waves: readonly ActiveRetroWave[],
  cx: number,
  cy: number,
): number {
  let height = 0;
  for (const wave of waves) {
    const left = Math.max(0, 1 - wave.ageFrames / wave.durationFrames);
    const radius = wave.reachPx * (1 - left ** 1.8);
    const strength = left ** 1.2;
    const offset =
      (Math.hypot(cx - wave.x, cy - wave.y) - radius) / PARTY_WAVE_WIDTH_PX;
    height += strength * 9 * Math.exp(-offset * offset * 1.6);
  }
  return Math.round(Math.min(12, height));
}

function planRestingBubble(
  ctx: SceneContext,
  bubble: RestingBubble,
): PlannedBubbleDraw {
  const { vfx } = ctx;
  const cell = interiorCellToLogicalPixels(bubble.x, bubble.y);
  const nudge = ctx.reducedMotion
    ? undefined
    : vfx.nudges.findLast((n) => n.entityId === bubble.entityId);
  const shift =
    nudge === undefined
      ? { x: 0, y: 0 }
      : dirOffsetPixels(nudge.dir, nudge.ageFrames < 4 ? 2 : 1);
  const hopPx =
    ctx.playful && vfx.partyWaves.length > 0
      ? retroWaveHopPx(
          vfx.partyWaves,
          cell.x + RETRO_TILE_SIZE * 0.5,
          cell.y + RETRO_TILE_SIZE * 0.5,
        )
      : 0;
  return {
    ...bubbleSprite(ctx, bubble, {
      x: cell.x + shift.x,
      y: cell.y + shift.y - hopPx,
    }),
    bouncePips: getBouncePipOverlay(
      bubble.kind,
      initialBouncesForKind(bubble.kind),
    ),
    hopPx,
  };
}

export function planBubbles(ctx: SceneContext): PlannedBubbleDraw[] {
  const { prevState, currState } = ctx.frame;
  const { resting, sliding } = currState.arena.bubbles;
  const prevPositions = collectBubblePositions(prevState);
  return [
    ...resting
      .flat()
      .filter((bubble) => bubble !== null)
      .map((bubble) => planRestingBubble(ctx, bubble)),
    ...[...sliding]
      .sort((a, b) => a.entityId - b.entityId)
      .map((bubble) => ({
        ...bubbleSprite(
          ctx,
          bubble,
          placeMoving(ctx, prevPositions.get(bubble.entityId), bubble),
        ),
        bouncePips: getBouncePipOverlay(bubble.kind, bubble.remainingBounces),
        hopPx: 0,
      })),
  ];
}
