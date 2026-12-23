import type { EnemyArchetype, EnemyState } from "../../../sim/index.js";
import { pairWithPrevious } from "../../interpolation.js";
import { enemyDread } from "../../reactions.js";
import { arenaTileToWorld, yawForCardinalDir } from "../cameraPlanner.js";
import { planKnockout } from "../knockouts.js";
import type {
  PlannedDrifter3d,
  PlannedEnemy3d,
  PlannedInkTrap3d,
} from "./plannedScene.js";
import { placeMoving, type SceneContext } from "./sceneContext.js";

const MODEL_ID: Readonly<Record<EnemyArchetype, PlannedEnemy3d["modelId"]>> = {
  urchin: "drift_urchin",
  crab: "pinch_crab",
  squid: "ink_squid",
  jelly: "volt_jelly",
};

function planEnemy(
  prev: EnemyState | undefined,
  enemy: EnemyState,
  ctx: SceneContext,
): PlannedEnemy3d {
  const { state, vfx, reducedMotion } = ctx;
  const { rules } = state;
  const isActive = enemy.state === "active";
  const at = isActive ? placeMoving(ctx, prev, enemy) : enemy;
  const trappedWarning =
    enemy.state === "trapped" && enemy.stateTicks <= rules.trappedWarningTicks;
  const shake =
    trappedWarning && !reducedMotion ? Math.sin(vfx.elapsedSec * 42) * 0.06 : 0;
  const pulse = reducedMotion
    ? 0.85
    : 0.65 + 0.35 * Math.sin(vfx.elapsedSec * 14);
  return {
    entityId: enemy.entityId,
    archetype: enemy.archetype,
    modelId: MODEL_ID[enemy.archetype],
    lifecycle: enemy.state,
    ...arenaTileToWorld(at.x + shake, at.y, 0),
    yaw: yawForCardinalDir(enemy.dir),
    scale:
      enemy.state === "incubating"
        ? Math.max(
            0.35,
            1 - enemy.stateTicks / Math.max(1, rules.incubationTicks),
          )
        : 1,
    animPhase: reducedMotion ? 0 : vfx.elapsedSec + enemy.entityId * 0.4,
    trappedWarning,
    telegraphKind: enemy.telegraphKind ?? null,
    telegraphIntensity: enemy.telegraphKind === undefined ? 0 : pulse,
    dread: isActive && !reducedMotion ? enemyDread(enemy, state) : 0,
  };
}

/** Every Enemy in the Arena, and then the crushed ones, which are only there for show. */
export function planEnemies(ctx: SceneContext): PlannedEnemy3d[] {
  const { frame, state, vfx } = ctx;
  const live = state.arena.enemies.filter(
    (enemy) => enemy.state !== "eliminated",
  );
  return [
    ...pairWithPrevious(frame.prevState.arena.enemies, live).map(
      ({ prev, curr }) => planEnemy(prev, curr, ctx),
    ),
    ...vfx.knockouts.map((knockout): PlannedEnemy3d => {
      const { x, y, z, scale, squash, tumble } = planKnockout(knockout);
      return {
        entityId: knockout.entityId,
        archetype: knockout.archetype,
        modelId: MODEL_ID[knockout.archetype],
        lifecycle: "eliminated",
        x,
        y,
        z,
        yaw: 0,
        scale,
        animPhase: vfx.elapsedSec,
        trappedWarning: false,
        telegraphKind: null,
        telegraphIntensity: 0,
        dread: 1,
        knockout: { squash, tumble },
      };
    }),
  ];
}

export function planInkTraps(ctx: SceneContext): PlannedInkTrap3d[] {
  const { frame, state, motionSec } = ctx;
  return pairWithPrevious(
    frame.prevState.arena.inkTraps,
    state.arena.inkTraps,
  ).map(({ prev, curr }) => {
    const at = placeMoving(ctx, prev, curr);
    return {
      entityId: curr.entityId,
      ...arenaTileToWorld(at.x, at.y, 0.25),
      yaw: yawForCardinalDir(curr.dir),
      spinRad: motionSec * 5,
      hasBounced: curr.hasBounced,
    };
  });
}

export function planDrifters(ctx: SceneContext): PlannedDrifter3d[] {
  const { frame, state, vfx, reducedMotion, motionSec } = ctx;
  return pairWithPrevious(
    frame.prevState.arena.drifters,
    state.arena.drifters,
  ).map(({ prev, curr }) => {
    const at = placeMoving(ctx, prev, curr);
    const bob = reducedMotion
      ? 0
      : Math.sin(vfx.elapsedSec * 3.2 + curr.entityId) * 0.08;
    return {
      entityId: curr.entityId,
      modelId: `drifter_${curr.kind}`,
      letter: curr.kind === "pearl" ? curr.letter : null,
      ...arenaTileToWorld(at.x, at.y, 0.15 + bob),
      spinRad: motionSec * 1.4,
    };
  });
}
