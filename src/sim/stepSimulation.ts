import { advanceProjectiles } from "./passes/advanceProjectiles.js";
import { applyPlayerIntent } from "./passes/applyPlayerIntent.js";
import { createTickContext, finalizeRunState } from "./passes/context.js";
import { advanceClock, evaluateOutcome } from "./passes/evaluateAndClock.js";
import { moveActors } from "./passes/moveActors.js";
import { resolveCollisions } from "./passes/resolveCollisions.js";
import { tickDriftersAndTimers } from "./passes/tickDriftersAndTimers.js";
import { tickEnemyAI } from "./passes/tickEnemyAI.js";
import { tickFusesAndExplosions } from "./passes/tickFusesAndExplosions.js";
import type { Intent, RunState, StepResult } from "./types.js";

/** Advance the pure 60 Hz simulation by exactly one fixed Tick. */
export function stepSimulation(
  state: Readonly<RunState>,
  intent: Intent,
): StepResult {
  const ctx = createTickContext(state, intent);

  if (ctx.phase === "playing") {
    applyPlayerIntent(ctx);
    tickEnemyAI(ctx);
    moveActors(ctx);
    advanceProjectiles(ctx);
    resolveCollisions(ctx);
    tickFusesAndExplosions(ctx);
    tickDriftersAndTimers(ctx);
  }

  evaluateOutcome(ctx);
  advanceClock(ctx);

  return {
    state: finalizeRunState(ctx),
    events: ctx.events,
  };
}
