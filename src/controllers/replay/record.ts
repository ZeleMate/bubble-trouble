import {
  hashRunState,
  stepSimulation,
  type GameMode,
  type Intent,
  type LevelDefinition,
  type RunPhase,
  type RunState,
} from "../../sim/index.js";
import {
  REPLAY_SCHEMA_VERSION,
  createReplayStart,
  decodeIntentRuns,
  encodeIntentRuns,
  type ReplayArtifact,
  type ReplayCheckpoint,
} from "./artifact.js";

export const REPLAY_CHECKPOINT_INTERVAL_TICKS = 60;

const TERMINAL_PHASES: ReadonlySet<RunPhase> = new Set([
  "level_clear",
  "run_won",
  "game_over",
]);

const NEUTRAL_INTENT: Intent = { move: null, push: false };

export interface RecordReplayOptions {
  readonly levelId: string;
  readonly mode: GameMode;
  readonly seed: number;
  readonly intents: readonly Intent[];
}

export interface RecordReplayResult {
  readonly replay: ReplayArtifact;
  readonly finalState: RunState;
}

/**
 * Play these Intents and write the Run down as a Replay, with a checkpoint at the start, at
 * the end, every second and at each Level clear, win or game over.
 *
 * There is no way to pass rules overrides for the Run: a Replay has no field for them, so it
 * could not be reproduced. Use the Level's own `rulesOverrides` instead.
 */
export function recordReplay(
  levels: readonly LevelDefinition[],
  options: RecordReplayOptions,
): RecordReplayResult {
  const { levelId, mode, seed, intents } = options;
  const start = createReplayStart(levels, options);
  if (start === null) {
    throw new RangeError(`Level "${levelId}" (${mode}) was not found.`);
  }

  let state = start;
  const checkpoints: ReplayCheckpoint[] = [];
  const addCheckpoint = (): void => {
    checkpoints.push({ tick: state.tick, stateHash: hashRunState(state) });
  };

  addCheckpoint();
  intents.forEach((intent, i) => {
    const phaseBefore = state.phase;
    state = stepSimulation(state, intent).state;
    if (
      state.tick % REPLAY_CHECKPOINT_INTERVAL_TICKS === 0 ||
      (state.phase !== phaseBefore && TERMINAL_PHASES.has(state.phase)) ||
      i === intents.length - 1
    ) {
      addCheckpoint();
    }
  });

  return {
    replay: {
      schemaVersion: REPLAY_SCHEMA_VERSION,
      rulesVersion: start.rulesVersion,
      levelId,
      mode,
      seed,
      totalTicks: intents.length,
      inputs: encodeIntentRuns(intents),
      checkpoints,
      expectedOutcome: {
        phase: state.phase,
        score: state.score,
        lives: state.lives,
      },
    },
    finalState: state,
  };
}

/** Play a Replay under the current rules, and write down where that leads now. */
export function rehashReplay(
  replay: ReplayArtifact,
  levels: readonly LevelDefinition[],
): ReplayArtifact {
  const { levelId, mode, seed, inputs, totalTicks } = replay;
  const decoded = decodeIntentRuns(inputs);
  const intents = Array.from(
    { length: totalTicks },
    (_, tick) => decoded[tick] ?? NEUTRAL_INTENT,
  );
  const rerun = recordReplay(levels, { levelId, mode, seed, intents });
  return { ...rerun.replay, inputs };
}
