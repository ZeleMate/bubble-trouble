import { nextWeightedIndex, pickOne } from "../prng.js";
import { ARENA_HEIGHT, PEARL_LETTERS } from "../rules.js";
import type { DrifterKind } from "../types.js";
import { draw, emit, takeEntityId, type TickContext } from "./context.js";
import { tickShieldAndAmmo } from "./kraken.js";

const DRIFTER_KINDS: readonly DrifterKind[] = ["pearl", "freeze", "invis"];
const DRIFTER_WEIGHTS: readonly number[] = [45, 30, 25];
/** Drifters leave the Arena once they are half a tile above it. */
const LEAVE_Y = -0.5;

/** Let a Drifter rise from a random column. A pearl has the next letter that Pip needs. */
function spawnDrifter(ctx: TickContext): void {
  const pick = draw(ctx, nextWeightedIndex(ctx.rngState, DRIFTER_WEIGHTS));
  const kind = DRIFTER_KINDS[pick] ?? "pearl";
  const y = ARENA_HEIGHT - 1;
  const openColumns = [...(ctx.walls[y] ?? []).entries()]
    .filter(([, isWall]) => !isWall)
    .map(([x]) => x);
  if (openColumns.length === 0) {
    return;
  }
  const x = draw(ctx, pickOne(ctx.rngState, openColumns));
  const entityId = takeEntityId(ctx);
  const spawnTick = ctx.tick;
  if (kind === "pearl") {
    const letter =
      PEARL_LETTERS.find((l) => !ctx.pearlProgress.includes(l)) ?? "P";
    ctx.drifters = [
      ...ctx.drifters,
      { entityId, kind, letter, x, y, spawnTick },
    ];
    emit(ctx, { type: "drifterSpawned", entityId, kind, x, y, letter });
  } else {
    ctx.drifters = [...ctx.drifters, { entityId, kind, x, y, spawnTick }];
    emit(ctx, { type: "drifterSpawned", entityId, kind, x, y });
  }
}

/** Pass 7: Advance active Drifters, spawn new Drifters on cadence, and tick Pip timers. */
export function tickDriftersAndTimers(ctx: TickContext): void {
  const { pip, rules } = ctx;
  pip.invulnTicks = Math.max(0, pip.invulnTicks - 1);
  pip.invisTicks = Math.max(0, pip.invisTicks - 1);

  const rise = rules.drifterSpeed / rules.tickRateHz;
  ctx.drifters = ctx.drifters
    .map((drifter) => ({ ...drifter, y: drifter.y - rise }))
    .filter((drifter) => drifter.y >= LEAVE_Y);

  ctx.drifterSpawnTimerTicks -= 1;
  if (ctx.drifterSpawnTimerTicks <= 0) {
    ctx.drifterSpawnTimerTicks = rules.drifterSpawnTicks;
    if (ctx.drifters.length < rules.maxActiveDrifters) {
      spawnDrifter(ctx);
    }
  }
  tickShieldAndAmmo(ctx);
}
