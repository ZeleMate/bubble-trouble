import type {
  BossConfig,
  RestingBubble,
  RunState,
} from "../../../sim/index.js";
import { canInterpolateStates, clampAlpha } from "../../interpolation.js";
import type { RenderFrame, ResolvedRendererOptions } from "../../renderer.js";
import { arenaTileToWorld, type Vec3Tuple } from "../cameraPlanner.js";
import type { ModernVfxState } from "../vfx/vfxState.js";

/** Whatever moves further than this in one Tick has jumped, and is not drawn in between. */
const JUMP_TILES = 1.5;

/** Everything the planners of one frame share. */
export interface SceneContext {
  readonly frame: RenderFrame;
  readonly state: Readonly<RunState>;
  readonly vfx: ModernVfxState;
  readonly reducedMotion: boolean;
  /** No effects: with reduced motion, and in fast Replays. */
  readonly still: boolean;
  /** False across a jump, such as a respawn or a new Level. */
  readonly interpolate: boolean;
  /** The clock for looped motion. It stands still with reduced motion. */
  readonly motionSec: number;
  /** Row by row. Most of the grid is empty, so it is walked only once per frame. */
  readonly resting: readonly RestingBubble[];
}

function listResting({ arena }: Readonly<RunState>): RestingBubble[] {
  const resting: RestingBubble[] = [];
  for (const row of arena.bubbles.resting) {
    for (const bubble of row) {
      if (bubble !== null) resting.push(bubble);
    }
  }
  return resting;
}

export function isFastForward(frame: RenderFrame): boolean {
  return (frame.simSpeedMultiplier ?? 1) > 1;
}

export function createSceneContext(
  frame: RenderFrame,
  vfx: ModernVfxState,
  { reducedMotion }: Pick<ResolvedRendererOptions, "reducedMotion">,
): SceneContext {
  return {
    frame,
    state: frame.currState,
    vfx,
    reducedMotion,
    still: reducedMotion || isFastForward(frame),
    interpolate: canInterpolateStates(frame.prevState, frame.currState),
    motionSec: reducedMotion ? 0 : vfx.elapsedSec,
    resting: listResting(frame.currState),
  };
}

interface TilePosition {
  readonly x: number;
  readonly y: number;
}

/** Where something that moves is between its last two Ticks, in tiles. */
export function placeMoving(
  ctx: SceneContext,
  prev: TilePosition | undefined,
  curr: TilePosition,
): TilePosition {
  if (
    !ctx.interpolate ||
    prev === undefined ||
    Math.abs(curr.x - prev.x) + Math.abs(curr.y - prev.y) > JUMP_TILES
  ) {
    return { x: curr.x, y: curr.y };
  }
  const t = clampAlpha(ctx.frame.alpha);
  return {
    x: prev.x + (curr.x - prev.x) * t,
    y: prev.y + (curr.y - prev.y) * t,
  };
}

/** The Kraken's settings in this Level, if it has one. */
export function bossConfigOf(
  state: Readonly<RunState>,
): BossConfig | undefined {
  const level = state.levels[state.levelIndex];
  return level?.mode === "showcase" ? level.boss : undefined;
}

/** The middle of the Kraken at this height, or null when there is none. */
export function bossCentre(
  { arena: { boss } }: Readonly<RunState>,
  height: number,
): Vec3Tuple | null {
  return boss === undefined
    ? null
    : arenaTileToWorld(
        boss.anchorX + (boss.width - 1) * 0.5,
        boss.anchorY + (boss.height - 1) * 0.5,
        height,
      );
}
