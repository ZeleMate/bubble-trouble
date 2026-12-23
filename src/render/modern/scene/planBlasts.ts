import {
  ARENA_WIDTH,
  type GridCoord,
  type RunState,
} from "../../../sim/index.js";
import {
  blastLethalSec,
  planTileAir,
  planTilePuffs,
  type PlannedPuff3d,
} from "../blastPuffs.js";
import { arenaTileToWorld } from "../cameraPlanner.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import type { ModernVfxState } from "../vfx/vfxState.js";
import type { PlannedExplosion3d, PlannedParticle3d } from "./plannedScene.js";
import type { SceneContext } from "./sceneContext.js";

function tileKey({ x, y }: GridCoord): number {
  return y * ARENA_WIDTH + x;
}

/** The tiles that kill right now. */
function burningTiles({ arena }: Readonly<RunState>): Set<number> {
  return new Set(arena.explosions.map(tileKey));
}

export function planExplosions({
  rules,
  arena,
}: Readonly<RunState>): PlannedExplosion3d[] {
  const total = Math.max(1, rules.blastLethalTicks);
  return arena.explosions.map(({ x, y, ticksRemaining, isCore }) => {
    const progress = 1 - ticksRemaining / total;
    return {
      ...arenaTileToWorld(x, y, 0.42),
      scale: 0.55 + Math.sin(Math.min(1, progress) * Math.PI) * 0.65,
      isCore,
      color: isCore
        ? MODERN_ENTITY_COLORS.blastCore
        : MODERN_ENTITY_COLORS.blastOuter,
    };
  });
}

function planFire({ state, still }: SceneContext): PlannedPuff3d[] {
  const { explosions } = state.arena;
  const lethalSec = blastLethalSec(state);
  const cores = explosions.filter((tile) => tile.isCore);
  return explosions.flatMap((tile) => {
    const at = arenaTileToWorld(tile.x, tile.y);
    const fromCore =
      cores.length === 0
        ? 1
        : Math.min(
            ...cores.map((core) =>
              Math.hypot(core.x - tile.x, core.y - tile.y),
            ),
          );
    const ageSec = lethalSec - tile.ticksRemaining / 60;
    return planTilePuffs(at.x, at.z, fromCore, ageSec, lethalSec, !still);
  });
}

function planVapour({ state, vfx }: SceneContext): PlannedPuff3d[] {
  const lethalSec = blastLethalSec(state);
  const burning = burningTiles(state);
  return vfx.blasts.flatMap((blast) =>
    blast.tiles
      .filter((tile) => !burning.has(tileKey(tile)))
      .flatMap((tile) => {
        const at = arenaTileToWorld(tile.x, tile.y);
        const fromCore = Math.hypot(at.x - blast.x, at.z - blast.z);
        const ageSec = Math.max(lethalSec, blast.ageSec);
        return planTilePuffs(at.x, at.z, fromCore, ageSec, lethalSec);
      }),
  );
}

/** Fire on the tiles that kill, and vapour on those that no longer do. */
export function planPuffs(ctx: SceneContext): PlannedPuff3d[] {
  return [...planFire(ctx), ...planVapour(ctx)];
}

/** The air that rises from blasted tiles once the fire on them is out. */
export function planBlastAir(
  state: Readonly<RunState>,
  vfx: ModernVfxState,
  stride: number,
): PlannedParticle3d[] {
  const lethalSec = blastLethalSec(state);
  // Air over fire would make it look harmless.
  const done = burningTiles(state);
  const air: PlannedParticle3d[] = [];
  // The latest blast comes first, and each tile lets out its air only once.
  for (const { tiles, ageSec } of vfx.blasts.toReversed()) {
    for (const tile of tiles) {
      if (done.has(tileKey(tile))) continue;
      done.add(tileKey(tile));
      const at = arenaTileToWorld(tile.x, tile.y);
      for (const bubble of planTileAir(at.x, at.z, ageSec, lethalSec, stride)) {
        air.push({ ...bubble, color: "#E8FBFF" });
      }
    }
  }
  return air;
}
