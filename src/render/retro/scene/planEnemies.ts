import { pairWithPrevious } from "../../interpolation.js";
import type {
  CardinalDir,
  EnemyArchetype,
  EnemyState,
  EnemyTelegraphKind,
} from "../../../sim/index.js";
import {
  KNOCKOUT_DURATION_SEC,
  KNOCKOUT_SPLAT_SEC,
  enemyDread,
} from "../../reactions.js";
import { ENEMY_STRIKE_TICKS, viewForDir } from "../castMotion.js";
import { FRAMES_PER_SEC } from "../retroEffects.js";
import type { SpriteId } from "../spriteManifest.js";
import type {
  PlannedEnemyDraw,
  PlannedKnockoutDraw,
  PlannedSpriteDraw,
} from "./plannedDraws.js";
import {
  loopFrame,
  placeMoving,
  plainSprite,
  playOnceFrame,
  spriteForView,
  type SceneContext,
  type ViewSprites,
} from "./sceneContext.js";

const KNOCKOUT_SPLAT_FRAMES = KNOCKOUT_SPLAT_SEC * FRAMES_PER_SEC;
const ENEMY_MOVE_CYCLE_TICKS: Readonly<Record<EnemyArchetype, number>> = {
  urchin: 80,
  crab: 56,
  squid: 80,
  jelly: 72,
};
const ENEMY_TRAPPED_CYCLE_TICKS = 48;
/** The first part of the egg animation repeats until the Enemy starts to hatch. */
const EGG_SLEEP_SHARE = 1 / 3;
const EGG_SLEEP_CYCLE_TICKS = 72;
/** Share of an attack animation that shows the warning; the rest is the strike. */
const ATTACK_WARNING_SHARE = 2 / 3;
const ENEMY_MOVE_VIEWS: Readonly<Record<EnemyArchetype, ViewSprites>> = {
  urchin: [
    "urchin_move_h",
    "urchin_turn_up_h",
    "urchin_move_up",
    "urchin_turn_down_h",
    "urchin_move",
  ],
  crab: [
    "crab_move_h",
    "crab_turn_up_h",
    "crab_move_up",
    "crab_turn_down_h",
    "crab_move_v",
  ],
  squid: [
    "squid_move_h",
    "squid_turn_up_h",
    "squid_move_up",
    "squid_turn_down_h",
    "squid_move",
  ],
  jelly: [
    "jelly_move_h",
    "jelly_turn_up_h",
    "jelly_move_up",
    "jelly_turn_down_h",
    "jelly_move",
  ],
};

interface EnemySpriteChoice {
  readonly spriteId: SpriteId;
  readonly frameIndex: number;
  readonly flipX: boolean;
  readonly telegraphDir: CardinalDir | null;
}

/** The attack an Enemy is showing, or null. Drift Urchins never attack. */
function getAttackSpriteId(
  archetype: EnemyArchetype,
  kind: EnemyTelegraphKind,
  dir: CardinalDir,
): SpriteId | null {
  if (archetype === "urchin") {
    return null;
  }
  const base =
    archetype === "squid"
      ? (`squid_${kind}_telegraph` as const)
      : (`${archetype}_telegraph` as const);
  return dir === "down" ? base : `${base}_${dir === "up" ? "up" : "h"}`;
}

function getEnemySpriteChoice(
  ctx: SceneContext,
  enemy: EnemyState,
  panicking: boolean,
): EnemySpriteChoice {
  const { tick, rules } = ctx.frame.currState;
  const motion = ctx.vfx.cast.enemies.get(enemy.entityId);
  const { archetype } = enemy;
  // Offset by ID so a group of Enemies does not move and blink in step.
  const ownTick = tick + enemy.entityId * 23;

  if (enemy.state === "incubating") {
    const spriteId = `${archetype}_incubating` as const;
    const count = ctx.frameCount(spriteId);
    const sleepFrames = Math.max(1, Math.floor(count * EGG_SLEEP_SHARE));
    const asleep = enemy.stateTicks > rules.incubationTicks;
    return {
      spriteId,
      frameIndex: ctx.reducedMotion
        ? asleep
          ? 0
          : count - 1
        : asleep
          ? Math.floor(
              ((ownTick % EGG_SLEEP_CYCLE_TICKS) / EGG_SLEEP_CYCLE_TICKS) *
                sleepFrames,
            )
          : playOnceFrame(
              count,
              rules.incubationTicks - enemy.stateTicks,
              rules.incubationTicks,
            ),
      flipX: false,
      telegraphDir: null,
    };
  }

  if (enemy.state === "trapped") {
    const spriteId = `${archetype}_trapped` as const;
    return {
      spriteId,
      frameIndex: loopFrame(ctx, spriteId, ownTick, ENEMY_TRAPPED_CYCLE_TICKS),
      flipX: false,
      telegraphDir: null,
    };
  }

  const telegraphDir = enemy.telegraphKind !== undefined ? enemy.dir : null;
  const attack = motion?.attack ?? null;
  const attackKind = enemy.telegraphKind ?? attack?.kind;
  const attackId =
    attackKind !== undefined
      ? getAttackSpriteId(archetype, attackKind, enemy.dir)
      : null;
  if (attackId !== null) {
    const count = ctx.frameCount(attackId);
    const elapsed = attack === null ? 0 : tick - attack.startTick;
    const warning = attack?.warningTicks ?? 1;
    const progress =
      elapsed < warning
        ? (elapsed / warning) * ATTACK_WARNING_SHARE
        : ATTACK_WARNING_SHARE +
          ((elapsed - warning) / ENEMY_STRIKE_TICKS) *
            (1 - ATTACK_WARNING_SHARE);
    return {
      spriteId: attackId,
      frameIndex: ctx.reducedMotion ? 0 : playOnceFrame(count, progress, 1),
      flipX: enemy.dir === "left",
      telegraphDir,
    };
  }

  const { spriteId, flipX } = spriteForView(
    ENEMY_MOVE_VIEWS[archetype],
    motion?.turn.view ?? viewForDir(enemy.dir),
  );
  const moveCycle = panicking
    ? Math.max(12, Math.round(ENEMY_MOVE_CYCLE_TICKS[archetype] * 0.5))
    : ENEMY_MOVE_CYCLE_TICKS[archetype];
  return {
    spriteId,
    frameIndex: loopFrame(ctx, spriteId, ownTick, moveCycle),
    flipX,
    telegraphDir,
  };
}

export function planEnemies(ctx: SceneContext): PlannedEnemyDraw[] {
  const { prevState, currState } = ctx.frame;
  const { rules, tick } = currState;
  const enemies = currState.arena.enemies.filter(
    (enemy) => enemy.state !== "eliminated",
  );
  return pairWithPrevious(prevState.arena.enemies, enemies).map(
    ({ prev, curr: enemy }) => {
      const active = enemy.state === "active";
      const at = placeMoving(ctx, prev, enemy, ctx.interpolate && active);
      const dread = active && ctx.playful ? enemyDread(enemy, currState) : 0;
      const panicking = dread > 0 && enemy.telegraphKind === undefined;
      const { spriteId, frameIndex, flipX, telegraphDir } =
        getEnemySpriteChoice(ctx, enemy, panicking);
      const trappedWarning =
        enemy.state === "trapped" &&
        enemy.stateTicks <= rules.trappedWarningTicks;
      const silhouette =
        enemy.state === "incubating" || enemy.state === "trapped"
          ? enemy.state
          : null;

      let wobbleX = 0;
      if (trappedWarning && !ctx.reducedMotion) {
        wobbleX = Math.floor(tick / 3) % 2 === 0 ? -1 : 1;
      } else if (panicking) {
        const tremble = Math.sin(
          ctx.vfx.ambientTick * 1.35 + enemy.entityId * 1.7,
        );
        wobbleX = Math.round(tremble * (1 + dread * 1.5));
      }

      return {
        spriteId,
        frameIndex,
        x: at.x + wobbleX,
        y: at.y,
        flipX,
        alpha: 1,
        ...(panicking
          ? { scaleX: 1 - 0.1 * dread, scaleY: 1 + 0.14 * dread }
          : {}),
        telegraphDir,
        trappedWarningRing: trappedWarning && ctx.reducedMotion,
        silhouetteArchetype: silhouette === null ? null : enemy.archetype,
        silhouetteMode: silhouette,
        dread,
      };
    },
  );
}

/** Plan crushed Enemies flattening and tumbling off the Retro playfield. */
export function planKnockouts(ctx: SceneContext): PlannedKnockoutDraw[] {
  if (!ctx.playful) {
    return [];
  }
  return ctx.vfx.knockouts.map((k) => {
    const spriteId = ENEMY_MOVE_VIEWS[k.archetype][4];
    if (k.ageFrames < KNOCKOUT_SPLAT_FRAMES) {
      const squash = Math.min(1, k.ageFrames / (KNOCKOUT_SPLAT_FRAMES * 0.35));
      return {
        entityId: k.entityId,
        archetype: k.archetype,
        spriteId,
        frameIndex: 0,
        x: Math.round(k.originX),
        y: Math.round(k.originY),
        flipX: false,
        alpha: 1,
        scaleX: 1 + 0.42 * squash,
        scaleY: 1 - 0.62 * squash,
        rotationRad: 0,
        squash,
      };
    }
    const tSec = (k.ageFrames - KNOCKOUT_SPLAT_FRAMES) / FRAMES_PER_SEC;
    const flightSec = KNOCKOUT_DURATION_SEC - KNOCKOUT_SPLAT_SEC;
    const left = Math.max(0, 1 - tSec / flightSec);
    const fade = Math.min(1, left * 3.4);
    const baseScale =
      (1 + 0.3 * Math.sin(Math.min(1, tSec * 2.2) * Math.PI)) * fade;
    const squash = -0.3 * Math.sin(Math.min(1, tSec / 0.24) * Math.PI);
    return {
      entityId: k.entityId,
      archetype: k.archetype,
      spriteId,
      frameIndex: 0,
      x: Math.round(k.originX + k.vx * tSec),
      y: Math.round(k.originY + k.vy * tSec + 210 * tSec * tSec),
      flipX: false,
      alpha: fade,
      scaleX: baseScale * (1 + 0.3 * squash),
      scaleY: baseScale * (1 - 0.3 * squash),
      rotationRad: k.spin * tSec * 12.5,
      squash,
    };
  });
}

export function planInkTraps(ctx: SceneContext): PlannedSpriteDraw[] {
  const { prevState, currState } = ctx.frame;
  const frameIndex = loopFrame(ctx, "ink_trap", currState.tick, 32);
  return pairWithPrevious(
    prevState.arena.inkTraps,
    currState.arena.inkTraps,
  ).map(({ prev, curr }) => ({
    ...plainSprite("ink_trap", frameIndex, placeMoving(ctx, prev, curr)),
    flipX: curr.dir === "left",
  }));
}
