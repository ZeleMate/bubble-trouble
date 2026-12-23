import { canInterpolateStates } from "../../interpolation.js";
import type { RenderFrame, ResolvedRendererOptions } from "../../renderer.js";
import type { CastView } from "../castMotion.js";
import { snapTilePositionToLogicalPixels } from "../layoutPlanner.js";
import type { RetroVfxState } from "../retroEffects.js";
import type { SpriteId } from "../spriteManifest.js";
import type { PlannedSpriteDraw } from "./plannedDraws.js";

/** Reads how many frames a sprite has from the active atlas. */
export type FrameCounter = (spriteId: SpriteId) => number;

/** Everything the planners of one Frame share. */
export interface SceneContext {
  readonly frame: RenderFrame;
  readonly vfx: RetroVfxState;
  readonly frameCount: FrameCounter;
  readonly reducedMotion: boolean;
  /** Decoration that only moves for fun is off with reduced motion and in fast Replays. */
  readonly playful: boolean;
  readonly fastForward: boolean;
  /** False across a jump, such as a respawn or a new Level. */
  readonly interpolate: boolean;
}

export function createSceneContext(
  frame: RenderFrame,
  vfx: RetroVfxState,
  options: Pick<ResolvedRendererOptions, "reducedMotion">,
  frameCount: FrameCounter,
): SceneContext {
  const { reducedMotion } = options;
  const fastForward = (frame.simSpeedMultiplier ?? 1) > 1;
  return {
    frame,
    vfx,
    frameCount,
    reducedMotion,
    fastForward,
    playful: !reducedMotion && !fastForward,
    interpolate: canInterpolateStates(frame.prevState, frame.currState),
  };
}

interface Entity {
  readonly entityId: number;
  readonly x: number;
  readonly y: number;
}

/** Whole-pixel position of something that moves, between its last two Ticks. */
export function placeMoving(
  ctx: SceneContext,
  prev: { readonly x: number; readonly y: number } | undefined,
  curr: { readonly x: number; readonly y: number },
  interpolate = ctx.interpolate,
): { readonly x: number; readonly y: number } {
  return snapTilePositionToLogicalPixels(
    prev?.x,
    prev?.y,
    curr.x,
    curr.y,
    ctx.frame.alpha,
    interpolate,
  );
}

/** Entities in a stable draw order, each with where it was one Tick ago. */
export function pairWithPrevious<T extends Entity>(
  prev: readonly T[],
  curr: readonly T[],
): { readonly prev: T | undefined; readonly curr: T }[] {
  const prevById = new Map(prev.map((entity) => [entity.entityId, entity]));
  return [...curr]
    .sort((a, b) => a.entityId - b.entityId)
    .map((entity) => ({ prev: prevById.get(entity.entityId), curr: entity }));
}

/** Frame of a loop that takes `cycleTicks`, spread evenly over all its frames. */
export function loopFrame(
  ctx: SceneContext,
  spriteId: SpriteId,
  tick: number,
  cycleTicks: number,
): number {
  if (ctx.reducedMotion) {
    return 0;
  }
  const progress = (tick % cycleTicks) / cycleTicks;
  return Math.floor(progress * ctx.frameCount(spriteId));
}

/** Frame of an animation that plays once over `totalTicks` and holds its last frame. */
export function playOnceFrame(
  count: number,
  elapsedTicks: number,
  totalTicks: number,
): number {
  const progress = Math.max(0, elapsedTicks) / Math.max(1, totalTicks);
  return Math.min(count - 1, Math.floor(progress * count));
}

export type ViewSprites = readonly [
  right: SpriteId,
  upRight: SpriteId,
  up: SpriteId,
  downRight: SpriteId,
  down: SpriteId,
];

/** Sprite and mirroring for a drawn heading. Only right-facing views exist. */
export function spriteForView(
  views: ViewSprites,
  view: CastView,
): { readonly spriteId: SpriteId; readonly flipX: boolean } {
  const [right, upRight, up, downRight, down] = views;
  switch (view) {
    case 0:
      return { spriteId: right, flipX: false };
    case 1:
      return { spriteId: upRight, flipX: false };
    case 2:
      return { spriteId: up, flipX: false };
    case 3:
      return { spriteId: upRight, flipX: true };
    case 4:
      return { spriteId: right, flipX: true };
    case 5:
      return { spriteId: downRight, flipX: true };
    case 6:
      return { spriteId: down, flipX: false };
    case 7:
      return { spriteId: downRight, flipX: false };
  }
}

/** A sprite as it is: not mirrored and fully opaque. */
export function plainSprite(
  spriteId: SpriteId,
  frameIndex: number,
  at: { readonly x: number; readonly y: number },
  alpha = 1,
): PlannedSpriteDraw {
  return { spriteId, frameIndex, x: at.x, y: at.y, flipX: false, alpha };
}
