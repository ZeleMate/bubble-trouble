import { nextWeightedIndex, pickOne } from "../prng.js";
import { ARENA_HEIGHT, ARENA_WIDTH, PEARL_LETTERS } from "../rules.js";
import type { DrifterKind, PearlLetter } from "../types.js";
import type { MutableDrifterState, TickContext } from "./context.js";

const DRIFTER_WEIGHTS: readonly number[] = [45, 30, 25];
const DRIFTER_KINDS: readonly DrifterKind[] = ["pearl", "freeze", "invis"];

/** Pass 7: Advance active Drifters, spawn new Drifters on cadence, and tick Pip timers. */
export function tickDriftersAndTimers(ctx: TickContext): void {
  if (ctx.pip.invulnTicks > 0) {
    ctx.pip.invulnTicks -= 1;
  }
  if (ctx.pip.invisTicks > 0) {
    ctx.pip.invisTicks -= 1;
  }

  const riseStep = ctx.rules.drifterSpeed / ctx.rules.tickRateHz;
  const remainingDrifters: MutableDrifterState[] = [];
  for (const drifter of ctx.drifters) {
    drifter.y -= riseStep;
    if (drifter.y >= -0.5) {
      remainingDrifters.push(drifter);
    }
  }
  ctx.drifters = remainingDrifters;

  ctx.drifterSpawnTimerTicks -= 1;
  if (ctx.drifterSpawnTimerTicks <= 0) {
    ctx.drifterSpawnTimerTicks = ctx.rules.drifterSpawnTicks;

    if (ctx.drifters.length < ctx.rules.maxActiveDrifters) {
      const kindPick = nextWeightedIndex(ctx.rngState, DRIFTER_WEIGHTS);
      ctx.rngState = kindPick.nextState;
      const kind = DRIFTER_KINDS[kindPick.value] ?? "pearl";

      const bottomRow = ARENA_HEIGHT - 1;
      const openCols: number[] = [];
      for (let x = 0; x < ARENA_WIDTH; x += 1) {
        if (ctx.walls[bottomRow]?.[x] !== true) {
          openCols.push(x);
        }
      }

      if (openCols.length > 0) {
        const colPick = pickOne(ctx.rngState, openCols);
        ctx.rngState = colPick.nextState;
        const spawnX = colPick.value;
        const spawnY = bottomRow;
        const entityId = ctx.nextEntityId;
        ctx.nextEntityId += 1;

        if (kind === "pearl") {
          const letter: PearlLetter =
            PEARL_LETTERS.find((l) => !ctx.pearlProgress.includes(l)) ?? "P";
          ctx.drifters.push({
            entityId,
            kind: "pearl",
            letter,
            x: spawnX,
            y: spawnY,
            spawnTick: ctx.tick,
          });
          ctx.events.push({
            type: "drifterSpawned",
            tick: ctx.tick,
            entityId,
            kind,
            x: spawnX,
            y: spawnY,
            letter,
          });
        } else {
          ctx.drifters.push({
            entityId,
            kind,
            x: spawnX,
            y: spawnY,
            spawnTick: ctx.tick,
          });
          ctx.events.push({
            type: "drifterSpawned",
            tick: ctx.tick,
            entityId,
            kind,
            x: spawnX,
            y: spawnY,
          });
        }
      }
    }
  }
}
