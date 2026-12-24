import {
  stepSimulation,
  type Intent,
  type RunPhase,
  type RunState,
  type SimEvent,
} from "../../sim/index.js";
import { MAX_STEP_TICKS } from "./protocol.js";

const NEUTRAL_INTENT: Intent = Object.freeze({ move: null, push: false });

/** What happened while the simulation ran for some Ticks. */
export interface PlanRun {
  readonly state: RunState;
  readonly events: readonly SimEvent[];
  readonly executedTicks: number;
}

/** Whether a Plan has nothing more to do in this phase. */
export function isDonePhase(phase: RunPhase): boolean {
  return (
    phase === "level_clear" || phase === "run_won" || phase === "game_over"
  );
}

function hasNextLevel(state: Readonly<RunState>): boolean {
  return state.levels[state.levelIndex + 1] !== undefined;
}

/** Step until the Intents run out or `isOver` says so. It is asked before every Tick. */
function runWhile(
  start: RunState,
  intents: Iterable<Intent>,
  isOver: (state: RunState) => boolean,
): PlanRun {
  let state = start;
  let executedTicks = 0;
  const events: SimEvent[] = [];
  for (const intent of intents) {
    if (isOver(state)) {
      break;
    }
    const result = stepSimulation(state, intent);
    state = result.state;
    events.push(...result.events);
    executedTicks += 1;
  }
  return { state, events, executedTicks };
}

/** Run a single Tick, in whatever phase the Run is. */
export function runTick(start: RunState, intent: Intent): PlanRun {
  return runWhile(start, [intent], () => false);
}

/**
 * Run compiled Plan Intents until they are exhausted or the Plan no longer applies: Pip
 * dies, the Level is cleared, or the next Level starts. A Plan sent during `level_clear`
 * only runs down that phase, and only when there is a next Level.
 */
export function runPlan(
  start: RunState,
  intents: readonly Intent[],
  maxTicks: number,
): PlanRun {
  const isInLevelClear = start.phase === "level_clear" && hasNextLevel(start);
  return runWhile(
    start,
    intents.slice(0, maxTicks),
    (state) =>
      state.levelIndex !== start.levelIndex ||
      (isDonePhase(state.phase) && !isInLevelClear) ||
      (start.phase === "playing" && state.phase !== "playing"),
  );
}

/** Let a phase that needs no Plan run down: a death, or a cleared Level before the next. */
export function settle(run: PlanRun): PlanRun {
  const { state } = run;
  const canSettle =
    state.phase === "player_dying" ||
    (state.phase === "level_clear" && hasNextLevel(state));
  if (!canSettle) {
    return run;
  }
  const ticks = Math.min(
    MAX_STEP_TICKS - run.executedTicks,
    state.phaseTicksRemaining + 1,
  );
  const settled = runWhile(
    state,
    Array.from({ length: Math.max(0, ticks) }, () => NEUTRAL_INTENT),
    ({ phase }) => phase !== state.phase,
  );
  return {
    state: settled.state,
    events: [...run.events, ...settled.events],
    executedTicks: run.executedTicks + settled.executedTicks,
  };
}
