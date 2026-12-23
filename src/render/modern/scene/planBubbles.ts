import {
  DIR_DELTA,
  initialBouncesForKind,
  type BubbleKind,
  type RestingBubble,
  type SlidingBubble,
} from "../../../sim/index.js";
import { collectBubblePositions } from "../../interpolation.js";
import { arenaTileToWorld, yawForCardinalDir } from "../cameraPlanner.js";
import { MODERN_ENTITY_COLORS, getModernBounceColor } from "../palette3d.js";
import type {
  ActiveBubbleDeform3d,
  ActiveBubbleNudge3d,
} from "../vfx/vfxState.js";
import { FUSE_URGENT_TICKS } from "./planTelegraphs.js";
import type { PlannedBubble3d } from "./plannedScene.js";
import { placeMoving, type SceneContext } from "./sceneContext.js";

const MODEL_ID: Readonly<Record<BubbleKind, PlannedBubble3d["modelId"]>> = {
  clear: "bubble_clear",
  bounce1: "bubble_bounce_1",
  bounce2: "bubble_bounce_2",
  bounce3: "bubble_bounce_3",
  dynamite_std: "dynamite_std",
  dynamite_super: "dynamite_super",
  jewel: "jewel",
};

function bubbleColor(kind: BubbleKind, remainingBounces: number): string {
  switch (kind) {
    case "clear":
      return MODERN_ENTITY_COLORS.bubbleClear;
    case "dynamite_std":
      return MODERN_ENTITY_COLORS.dynamiteStd;
    case "dynamite_super":
      return MODERN_ENTITY_COLORS.dynamiteSuper;
    case "jewel":
      return MODERN_ENTITY_COLORS.jewel;
    default:
      return getModernBounceColor(remainingBounces);
  }
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

type PlannedFuse = Pick<
  PlannedBubble3d,
  "fuseLit" | "fuseUrgency" | "fuseFinalUrgency"
>;

function planFuse(
  { fuseTicksRemaining: left }: RestingBubble | SlidingBubble,
  fuseTicks: number,
): PlannedFuse {
  return left === undefined
    ? { fuseLit: false, fuseUrgency: 0, fuseFinalUrgency: 0 }
    : {
        fuseLit: true,
        fuseUrgency: clamp01(1 - left / fuseTicks),
        fuseFinalUrgency: clamp01(
          (FUSE_URGENT_TICKS - left) / FUSE_URGENT_TICKS,
        ),
      };
}

type Scales = Pick<PlannedBubble3d, "scale" | "scaleX" | "scaleY" | "scaleZ">;

function scales(x: number, y: number, z: number): Scales {
  return { scale: (x + y + z) / 3, scaleX: x, scaleY: y, scaleZ: z };
}

/** How far a Bubble is squashed right now. It swings a few times and settles. */
function squashOf(
  deform: ActiveBubbleDeform3d | undefined,
  swings: number,
  strength: number,
): number {
  if (deform === undefined) return 0;
  const p = deform.ageSec / Math.max(0.01, deform.durationSec);
  return Math.sin(p * Math.PI * swings) * (1 - p) * strength * deform.intensity;
}

function scaleResting(
  { fuseLit, fuseUrgency, fuseFinalUrgency }: PlannedFuse,
  deform: ActiveBubbleDeform3d | undefined,
  { vfx, still }: SceneContext,
): Scales {
  if (still) return scales(1, 1, 1);
  const pulse = fuseLit
    ? 1 +
      fuseFinalUrgency * 0.08 +
      Math.sin(
        vfx.elapsedSec * (10 + fuseUrgency * 16 + fuseFinalUrgency * 14),
      ) *
        (0.06 + fuseFinalUrgency * 0.08)
    : 1;
  const squash = squashOf(deform, 2.5, 0.18);
  const along = pulse * (1 - squash);
  const across = pulse * (1 + squash * 0.55);
  return deform?.dir === "left" || deform?.dir === "right"
    ? scales(along, across, across)
    : scales(across, across, along);
}

/** A sliding Bubble is drawn out along its way, which is its own +Z. */
function scaleSliding(
  { fuseLit, fuseFinalUrgency }: PlannedFuse,
  deform: ActiveBubbleDeform3d | undefined,
  still: boolean,
): Scales {
  if (still) return scales(1, 1, 1);
  const size = fuseLit ? 1.04 + fuseFinalUrgency * 0.08 : 1;
  const squash = squashOf(deform, 3, 0.24);
  const across = size * 0.945 * (1 + squash * 0.58);
  return scales(across, across, size * 1.12 * (1 - squash));
}

function isBounceKind(kind: BubbleKind): boolean {
  return kind === "bounce1" || kind === "bounce2" || kind === "bounce3";
}

/** The dots that count bounces. A Bounce Bubble without any left shows a hollow ring, -1. */
function bouncePips(kind: BubbleKind, remaining: number): number {
  if (!isBounceKind(kind)) return 0;
  return remaining <= 0 ? -1 : Math.min(3, remaining);
}

/** One of these per Bubble and frame: fields are written out, as spreads cost four times more. */
function planResting(
  bubble: RestingBubble,
  nudge: ActiveBubbleNudge3d | undefined,
  deform: ActiveBubbleDeform3d | undefined,
  ctx: SceneContext,
): PlannedBubble3d {
  const { state, vfx, still } = ctx;
  const { entityId, kind, x, y } = bubble;
  const { resting } = state.arena.bubbles;
  const isJewel = kind === "jewel";
  const bounces = initialBouncesForKind(kind);
  const fuse = planFuse(bubble, state.rules.dynamiteFuseTicks);
  const shove =
    nudge === undefined || still
      ? 0
      : Math.sin((nudge.ageSec / nudge.durationSec) * Math.PI) * 0.12;
  const towards = DIR_DELTA[nudge?.dir ?? "up"];
  const at = arenaTileToWorld(x + towards.x * shove, y + towards.y * shove, 0);
  const size = scaleResting(fuse, deform, ctx);
  return {
    entityId,
    modelId: MODEL_ID[kind],
    x: at.x,
    y: at.y,
    z: at.z,
    scale: size.scale,
    scaleX: size.scaleX,
    scaleY: size.scaleY,
    scaleZ: size.scaleZ,
    yaw: isJewel && !still ? vfx.elapsedSec * 1.1 + entityId * 0.3 : 0,
    color: bubbleColor(kind, bounces),
    remainingBounces: bounces,
    bouncePipCount: bouncePips(kind, bounces),
    isSliding: false,
    isInstancedClear:
      kind === "clear" && nudge === undefined && deform === undefined,
    fuseLit: fuse.fuseLit,
    fuseUrgency: fuse.fuseUrgency,
    fuseFinalUrgency: fuse.fuseFinalUrgency,
    adjacentJewelLink:
      isJewel &&
      Object.values(DIR_DELTA).some(
        (delta) => resting[y + delta.y]?.[x + delta.x]?.kind === "jewel",
      ),
  };
}

function planSliding(
  bubble: SlidingBubble,
  prev: { readonly x: number; readonly y: number } | undefined,
  deform: ActiveBubbleDeform3d | undefined,
  ctx: SceneContext,
): PlannedBubble3d {
  const { entityId, kind, remainingBounces } = bubble;
  const fuse = planFuse(bubble, ctx.state.rules.dynamiteFuseTicks);
  const at = placeMoving(ctx, prev, bubble);
  return {
    entityId,
    modelId: MODEL_ID[kind],
    ...arenaTileToWorld(at.x, at.y, 0.03),
    ...scaleSliding(fuse, deform, ctx.still),
    yaw: yawForCardinalDir(bubble.dir),
    color: bubbleColor(kind, remainingBounces),
    remainingBounces,
    bouncePipCount: bouncePips(kind, remainingBounces),
    isSliding: true,
    isInstancedClear: false,
    ...fuse,
    adjacentJewelLink: false,
  };
}

export function planBubbles(ctx: SceneContext): PlannedBubble3d[] {
  const { sliding } = ctx.state.arena.bubbles;
  const before = collectBubblePositions(ctx.frame.prevState);
  const nudges = new Map(ctx.vfx.nudges.map((n) => [n.entityId, n]));
  const deforms = new Map(ctx.vfx.bubbleDeforms.map((d) => [d.entityId, d]));
  return [
    ...ctx.resting.map((bubble) =>
      planResting(
        bubble,
        nudges.get(bubble.entityId),
        deforms.get(bubble.entityId),
        ctx,
      ),
    ),
    ...[...sliding]
      .sort((a, b) => a.entityId - b.entityId)
      .map((bubble) =>
        planSliding(
          bubble,
          before.get(bubble.entityId),
          deforms.get(bubble.entityId),
          ctx,
        ),
      ),
  ];
}
