import { EPS } from "../../../sim/index.js";
import type { RenderFrame } from "../../renderer.js";
import { arenaTileToWorld, yawForCardinalDir } from "../cameraPlanner.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import { GASP_SEC, type ActiveCheer3d } from "../vfx/vfxState.js";
import type { PlannedGhost3d, PlannedPip3d } from "./plannedScene.js";
import { placeMoving, type SceneContext } from "./sceneContext.js";

const GREETING_FIRST_SEC = 1.2;
const GREETING_EVERY_SEC = 4.5;
const GREETING_SEC = 0.9;

/** Pip's hop behind the Title Screen. Every third one comes with a spin. */
function greetingAt(elapsedSec: number): ActiveCheer3d | null {
  const since = elapsedSec - GREETING_FIRST_SEC;
  if (since < 0) return null;
  const ageSec = since % GREETING_EVERY_SEC;
  const turn = Math.floor(since / GREETING_EVERY_SEC);
  return ageSec < GREETING_SEC
    ? { ageSec, durationSec: GREETING_SEC, spins: turn % 3 === 2 ? 1 : 0 }
    : null;
}

function pipAnimState({
  frame,
  state,
}: SceneContext): "idle" | "move" | "push" {
  const { pip } = state.arena;
  const prev = frame.prevState.arena.pip;
  if (pip.pushCooldownTicks > Math.max(0, state.rules.pushCooldownTicks - 5)) {
    return "push";
  }
  return frame.events.some((event) => event.type === "pipMoved") ||
    Math.abs(pip.x - prev.x) + Math.abs(pip.y - prev.y) > EPS
    ? "move"
    : "idle";
}

/** Pip fades while Enemies cannot see it or cannot hurt it, and blinks before that ends. */
function planStatus({
  state,
  reducedMotion,
}: SceneContext): Pick<PlannedPip3d, "alpha" | "statusColor"> {
  const { rules, tick } = state;
  const { invisTicks, invulnTicks } = state.arena.pip;
  if (invisTicks > 0) {
    const statusColor = MODERN_ENTITY_COLORS.invisViolet;
    if (reducedMotion) return { alpha: 0.55, statusColor };
    const blinks =
      invisTicks <= rules.invisWarningTicks && Math.floor(tick / 6) % 2 === 1;
    return { alpha: blinks ? 0.85 : 0.45, statusColor };
  }
  if (invulnTicks > 0) {
    const statusColor = MODERN_ENTITY_COLORS.pipBody;
    if (reducedMotion) return { alpha: 0.85, statusColor };
    return { alpha: Math.floor(tick / 4) % 2 === 0 ? 0.55 : 1, statusColor };
  }
  return { alpha: 1, statusColor: null };
}

function planDying(
  ctx: SceneContext,
  at: ReturnType<typeof arenaTileToWorld>,
): PlannedPip3d {
  const { phaseTicksRemaining, rules, arena } = ctx.state;
  const progress =
    1 - Math.max(0, phaseTicksRemaining) / Math.max(1, rules.playerDyingTicks);
  return {
    ...at,
    y: ctx.reducedMotion ? 0 : Math.sin(progress * Math.PI) * 0.35,
    yaw: yawForCardinalDir(arena.pip.facing),
    animState: "dying",
    animPhase: progress,
    scale: Math.max(0.25, 1 - progress * 0.75),
    alpha: 1,
    statusColor: null,
    isInvisible: false,
    celebrating: false,
    cheer: 0,
    gasp: 0,
  };
}

export function planPip(ctx: SceneContext): PlannedPip3d {
  const { frame, state, vfx, reducedMotion } = ctx;
  const { pip } = state.arena;
  const tile = placeMoving(ctx, frame.prevState.arena.pip, pip);
  const at = arenaTileToWorld(tile.x, tile.y, 0);
  if (state.phase === "player_dying" || !pip.alive) return planDying(ctx, at);

  const animState = pipAnimState(ctx);

  // On the Title Screen, Pip looks out at the player and hops now and then.
  const greets = frame.openingShot === true;
  const act = greets ? greetingAt(vfx.elapsedSec) : vfx.cheer;
  const actAge = act?.ageSec ?? 0;
  const actPart = act === null || reducedMotion ? 1 : actAge / act.durationSec;
  const cheer = Math.min(1, (1 - actPart) * 2.5);
  // Two quick hops and a spin, but never away from the tile that Pip stands on.
  const hop =
    cheer *
    Math.abs(Math.sin(actAge * 10.5)) *
    (animState === "idle" ? 0.34 : 0.16);
  const spin =
    act === null ? 0 : act.spins * Math.PI * 2 * (1 - (1 - actPart) ** 2);

  // A fright is one jump.
  const gaspSec = vfx.gaspSec ?? GASP_SEC;
  const gasp = reducedMotion ? 0 : Math.min(1, (1 - gaspSec / GASP_SEC) * 2);
  const jump = gasp * 0.3 * Math.max(0, Math.sin(gaspSec * 11));

  return {
    ...at,
    y: Math.max(hop, jump),
    yaw: yawForCardinalDir(greets ? "down" : pip.facing) + spin,
    animState,
    animPhase: ctx.motionSec,
    scale: animState === "push" && !reducedMotion ? 1.08 : 1,
    ...planStatus(ctx),
    isInvisible: pip.invisTicks > 0,
    celebrating: state.phase === "level_clear" || state.phase === "run_won",
    cheer,
    gasp,
  };
}

export function planGhost({ ghost }: RenderFrame): PlannedGhost3d | null {
  if (ghost === undefined) return null;
  const { x, z } = arenaTileToWorld(ghost.x, ghost.y, 0);
  return {
    x,
    z,
    yaw: yawForCardinalDir(ghost.facing),
    moving: ghost.moving,
    opacity: ghost.opacity,
    byAgent: ghost.byAgent,
  };
}
