import { EPS, type CardinalDir, type PipState } from "../../../sim/index.js";
import { PARTY_BEAT_SEC } from "../../reactions.js";
import {
  PIP_PUSH_TICKS,
  SWIM_HOLD_TICKS,
  viewForDir,
  type CastView,
} from "../castMotion.js";
import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import { FRAMES_PER_SEC } from "../retroEffects.js";
import type { SpriteId } from "../spriteManifest.js";
import type { PlannedPipDraw, PlannedGhostDraw } from "./plannedDraws.js";
import {
  loopFrame,
  placeMoving,
  plainSprite,
  playOnceFrame,
  spriteForView,
  type SceneContext,
  type ViewSprites,
} from "./sceneContext.js";

const PIP_SWIM_CYCLE_TICKS = 24;
const PIP_IDLE_CYCLE_TICKS = 144;
const PIP_IDLE_VIEWS: ViewSprites = [
  "pip_idle_h",
  "pip_turn_up_h",
  "pip_idle_up",
  "pip_turn_down_h",
  "pip_idle",
];
const PIP_SWIM_VIEWS: ViewSprites = [
  "pip_swim_h",
  "pip_turn_up_h",
  "pip_swim_up",
  "pip_turn_down_h",
  "pip_swim_down",
];

const PIP_PUSH_SPRITES: Readonly<Record<CardinalDir, SpriteId>> = {
  up: "pip_push_up",
  down: "pip_push_down",
  left: "pip_push_h",
  right: "pip_push_h",
};

type PipSprite = Pick<PlannedPipDraw, "spriteId" | "frameIndex" | "flipX">;

function isSwimming(ctx: SceneContext): boolean {
  const { prevState, currState, events } = ctx.frame;
  const { pip } = currState.arena;
  const prevPip = prevState.arena.pip;
  const lastMovedTick = ctx.vfx.cast.pip?.lastMovedTick ?? -Infinity;
  return (
    events.some((e) => e.type === "pipMoved") ||
    Math.abs(pip.x - prevPip.x) + Math.abs(pip.y - prevPip.y) > EPS ||
    currState.tick - lastMovedTick <= SWIM_HOLD_TICKS
  );
}

/** Ticks since Pip pushed the Bubble in front of it, or Infinity. */
function ticksSincePush(ctx: SceneContext): number {
  const { arena, rules, tick } = ctx.frame.currState;
  const { pip } = arena;
  const motion = ctx.vfx.cast.pip;
  if (motion !== null) {
    return motion.push?.dir === pip.facing
      ? tick - motion.push.startTick
      : Infinity;
  }
  // Without motion history, the push cooldown tells how long ago Pip pushed.
  const elapsed = rules.pushCooldownTicks - pip.pushCooldownTicks;
  return elapsed < 5 ? elapsed : Infinity;
}

/** Pick Pip's sprite for swimming, pushing, turning or idling. */
function getPipSpriteChoice(ctx: SceneContext): PipSprite {
  const { arena, tick } = ctx.frame.currState;
  const { facing } = arena.pip;
  const motion = ctx.vfx.cast.pip;
  const facingView = viewForDir(facing);
  const view = motion?.turn.view ?? facingView;

  // A push that starts mid-turn waits for Pip to face the Bubble.
  const pushElapsed = ticksSincePush(ctx);
  if (pushElapsed < PIP_PUSH_TICKS && view === facingView) {
    const spriteId = PIP_PUSH_SPRITES[facing];
    return {
      spriteId,
      frameIndex: ctx.reducedMotion
        ? 0
        : playOnceFrame(ctx.frameCount(spriteId), pushElapsed, PIP_PUSH_TICKS),
      flipX: facing === "left",
    };
  }

  const swimming = isSwimming(ctx);
  const turning = view % 2 === 1;
  const { spriteId, flipX } = spriteForView(
    swimming ? PIP_SWIM_VIEWS : PIP_IDLE_VIEWS,
    view,
  );
  if (swimming || turning) {
    return {
      spriteId,
      frameIndex: loopFrame(ctx, spriteId, tick, PIP_SWIM_CYCLE_TICKS),
      flipX,
    };
  }
  // Each rest starts the idle loop from its first frame, so the glances and
  // the blink always come within one loop.
  const idleSince = Math.max(
    0,
    (motion?.lastMovedTick ?? -Infinity) + SWIM_HOLD_TICKS,
    motion?.push != null ? motion.push.startTick + PIP_PUSH_TICKS : 0,
  );
  return {
    spriteId,
    frameIndex: loopFrame(
      ctx,
      spriteId,
      Math.max(0, tick - idleSince),
      PIP_IDLE_CYCLE_TICKS,
    ),
    flipX,
  };
}

/** Pip after turning on the spot by a number of eighths. */
function spunSprite(ctx: SceneContext, eighths: number): PipSprite {
  const { arena, tick } = ctx.frame.currState;
  const from = ctx.vfx.cast.pip?.turn.view ?? viewForDir(arena.pip.facing);
  const view = ((from + eighths) % 8) as CastView;
  const { spriteId, flipX } = spriteForView(PIP_IDLE_VIEWS, view);
  return {
    spriteId,
    frameIndex: loopFrame(ctx, spriteId, tick, PIP_SWIM_CYCLE_TICKS),
    flipX,
  };
}

interface Joy {
  readonly cheer: number;
  readonly hopPx: number;
  readonly celebrating: boolean;
  /** Replaces the normal sprite while Pip spins. */
  readonly spin: PipSprite | null;
}

/** Pip dances after a win, and hops and spins after a good hit. */
function planJoy(ctx: SceneContext): Joy {
  const { phase } = ctx.frame.currState;
  if (!ctx.playful) {
    return { cheer: 0, hopPx: 0, celebrating: false, spin: null };
  }
  if (phase === "level_clear" || phase === "run_won") {
    const partySec = (ctx.vfx.partyFrames ?? 0) / FRAMES_PER_SEC;
    return {
      cheer: 1,
      hopPx: Math.round(
        Math.abs(Math.sin((partySec * Math.PI) / PARTY_BEAT_SEC)) * 10,
      ),
      celebrating: true,
      spin: spunSprite(ctx, Math.floor(partySec * 9.6)),
    };
  }
  if (ctx.vfx.cheer === null) {
    return { cheer: 0, hopPx: 0, celebrating: false, spin: null };
  }
  const { ageFrames, durationFrames, spins } = ctx.vfx.cheer;
  const part = ageFrames / Math.max(1, durationFrames);
  const cheer = Math.min(1, Math.max(0, (1 - part) * 2.5));
  const hop = Math.abs(Math.sin((ageFrames / FRAMES_PER_SEC) * 10.5));
  const easedPart = 1 - (1 - Math.min(1, part)) ** 2;
  return {
    cheer,
    hopPx: Math.round(cheer * hop * (isSwimming(ctx) ? 6 : 11)),
    celebrating: false,
    spin: spins > 0 ? spunSprite(ctx, Math.round(spins * 8 * easedPart)) : null,
  };
}

/** Invisible and invulnerable Pip blinks. With reduced motion a ring shows it instead. */
function planStatus(
  ctx: SceneContext,
  pip: PipState,
): Pick<PlannedPipDraw, "alpha" | "statusRingColor"> {
  const { rules, tick } = ctx.frame.currState;
  const blink = (ticks: number, on: number, off: number): number =>
    Math.floor(tick / ticks) % 2 === 0 ? on : off;
  if (pip.invisTicks > 0) {
    if (ctx.reducedMotion) {
      const { invisViolet } = RETRO_FOREGROUND_PALETTE;
      return { alpha: 0.55, statusRingColor: invisViolet };
    }
    const endsSoon = pip.invisTicks <= rules.invisWarningTicks;
    return {
      alpha: endsSoon ? blink(6, 0.45, 0.85) : 0.45,
      statusRingColor: null,
    };
  }
  if (pip.invulnTicks > 0) {
    const { pipPrimary } = RETRO_FOREGROUND_PALETTE;
    return ctx.reducedMotion
      ? { alpha: 0.85, statusRingColor: pipPrimary }
      : { alpha: blink(4, 0.5, 1), statusRingColor: null };
  }
  return { alpha: 1, statusRingColor: null };
}

export function planPip(ctx: SceneContext): PlannedPipDraw {
  const { prevState, currState } = ctx.frame;
  const { pip } = currState.arena;
  const at = placeMoving(ctx, prevState.arena.pip, pip);

  if (currState.phase === "player_dying" || !pip.alive) {
    const { playerDyingTicks } = currState.rules;
    return {
      ...plainSprite(
        "pip_dying",
        playOnceFrame(
          ctx.frameCount("pip_dying"),
          playerDyingTicks - currState.phaseTicksRemaining,
          playerDyingTicks,
        ),
        at,
      ),
      statusRingColor: null,
      cheer: 0,
      hopPx: 0,
      celebrating: false,
    };
  }

  const { cheer, hopPx, celebrating, spin } = planJoy(ctx);
  const stretch = hopPx / 11;
  return {
    ...(spin ?? getPipSpriteChoice(ctx)),
    x: at.x,
    y: at.y - hopPx,
    ...planStatus(ctx, pip),
    ...(hopPx > 0
      ? { scaleX: 1 - 0.08 * stretch, scaleY: 1 + 0.1 * stretch }
      : {}),
    cheer,
    hopPx,
    celebrating,
  };
}

/** Strong enough to follow, too faint to be taken for Pip. */
const GHOST_ALPHA = 0.5;
/** The green of an old terminal, as in Modern. */
const AGENT_RING_COLOR = "#6BFF7E";
/** The ring tells whose ghost it is, so it is stronger than the ghost. */
const AGENT_RING_ALPHA = 0.9;

/** A best Run of the Level swims along in Pip's own sprites. */
export function planGhost(ctx: SceneContext): PlannedGhostDraw | null {
  const { ghost, currState } = ctx.frame;
  if (ghost === undefined) {
    return null;
  }
  const { spriteId, flipX } = spriteForView(
    ghost.moving ? PIP_SWIM_VIEWS : PIP_IDLE_VIEWS,
    viewForDir(ghost.facing),
  );
  return {
    spriteId,
    frameIndex: loopFrame(
      ctx,
      spriteId,
      currState.tick,
      ghost.moving ? PIP_SWIM_CYCLE_TICKS : PIP_IDLE_CYCLE_TICKS,
    ),
    flipX,
    ...placeMoving(ctx, undefined, ghost),
    alpha: GHOST_ALPHA * ghost.opacity,
    ring: ghost.byAgent
      ? { color: AGENT_RING_COLOR, alpha: AGENT_RING_ALPHA * ghost.opacity }
      : null,
  };
}
