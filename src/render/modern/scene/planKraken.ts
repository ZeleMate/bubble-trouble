import type { RunState } from "../../../sim/index.js";
import {
  planKrakenFall,
  planKrakenHeat,
  planShieldScale,
} from "../bossDrama.js";
import { arenaTileToWorld } from "../cameraPlanner.js";
import type { PlannedBoss3d, PlannedTentacle3d } from "./plannedScene.js";
import { bossCentre, bossConfigOf, type SceneContext } from "./sceneContext.js";

export function planKraken(ctx: SceneContext): PlannedBoss3d | null {
  const { state, vfx, motionSec } = ctx;
  const { boss } = state.arena;
  const at = bossCentre(state, 0);
  if (boss === undefined || at === null) return null;
  // A beaten Kraken is only there while it goes down.
  const fallSec = boss.hp === 0 ? vfx.bossFallSec : null;
  if (boss.hp <= 0 && fallSec === null) return null;

  const hurtFlash = vfx.bossHurtFlashSec > 0;
  const fullShieldTicks = bossConfigOf(state)?.shieldTicks ?? boss.shieldTicks;
  return {
    ...at,
    hp: boss.hp,
    maxHp: boss.maxHp,
    phase: boss.phase,
    shielded: boss.shieldTicks > 0,
    // The clock stands still when motion is off.
    shieldScale:
      vfx.elapsedSec === 0
        ? 1
        : planShieldScale(boss.shieldTicks, fullShieldTicks, vfx.elapsedSec),
    hurtFlash,
    heat: planKrakenHeat(boss.phase, motionSec, hurtFlash || fallSec !== null),
    fallSec,
    presence: fallSec === null ? 1 : planKrakenFall(fallSec).presence,
    loosePlate: vfx.loosePlate,
    animPhase: motionSec,
  };
}

export function planTentacles(state: Readonly<RunState>): PlannedTentacle3d[] {
  const { boss } = state.arena;
  const config = bossConfigOf(state);
  if (boss === undefined || boss.hp <= 0 || config === undefined) return [];
  const { status, ticksRemaining, activeLanes } = boss.slamState;
  if (status === "idle") return [];
  const scaleY =
    status === "striking"
      ? 1
      : Math.max(0.25, 0.45 - (ticksRemaining / 60) * 0.2);
  return activeLanes.flatMap((lane) =>
    config.slamLanes[lane].map(({ x, y }) => ({
      ...arenaTileToWorld(x, y, 0),
      status,
      scaleY,
    })),
  );
}
