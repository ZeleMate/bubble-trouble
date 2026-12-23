import {
  SIM_RULES_VERSION,
  hashRunState,
  stepSimulation,
  type GameMode,
  type Intent,
  type LevelDefinition,
  type RunState,
} from "../../sim/index.js";
import { ReplayController } from "../replayController.js";
import {
  createReplayStart,
  type ReplayArtifact,
  type ReplayExpectedOutcome,
} from "./artifact.js";

const NEUTRAL_INTENT: Intent = { move: null, push: false };

export interface VerifyReplayOptions {
  readonly ignoreRulesVersion?: boolean;
}

/** How a Run differs from the Replay that should reproduce it. */
export type ReplayMismatch =
  | {
      readonly reason: "checkpoint_hash_mismatch";
      readonly tick: number;
      readonly expectedHash: string;
      readonly actualHash: string;
    }
  | { readonly reason: "missing_checkpoint"; readonly tick: number }
  | {
      readonly reason: "outcome_mismatch";
      readonly expected: ReplayExpectedOutcome;
      readonly actual: ReplayExpectedOutcome;
    };

export type ReplayVerificationResult =
  | {
      readonly ok: true;
      readonly finalState: RunState;
      readonly verifiedCheckpoints: number;
    }
  | {
      readonly ok: false;
      readonly reason: "rules_version_mismatch";
      readonly expected: string;
      readonly actual: string;
    }
  | {
      readonly ok: false;
      readonly reason: "level_not_found";
      readonly levelId: string;
      readonly mode: GameMode;
    }
  | ({ readonly ok: false } & ReplayMismatch);

/** Checks a Run against the checkpoints and outcome of a Replay, one Tick at a time. */
export class ReplayVerifier {
  private readonly replay: ReplayArtifact;
  private readonly hashByTick: ReadonlyMap<number, string>;
  private readonly visitedTicks = new Set<number>();

  constructor(replay: ReplayArtifact) {
    this.replay = replay;
    this.hashByTick = new Map(
      replay.checkpoints.map((cp) => [cp.tick, cp.stateHash]),
    );
  }

  get verifiedCheckpoints(): number {
    return this.visitedTicks.size;
  }

  /** Call once per Tick, starting with the initial state. Returns the first difference. */
  check(state: Readonly<RunState>): ReplayMismatch | null {
    const expectedHash = this.hashByTick.get(state.tick);
    if (expectedHash !== undefined) {
      this.visitedTicks.add(state.tick);
      const actualHash = hashRunState(state);
      if (actualHash !== expectedHash) {
        return {
          reason: "checkpoint_hash_mismatch",
          tick: state.tick,
          expectedHash,
          actualHash,
        };
      }
    }
    return state.tick >= this.replay.totalTicks ? this.checkEnd(state) : null;
  }

  private checkEnd(state: Readonly<RunState>): ReplayMismatch | null {
    for (const { tick } of this.replay.checkpoints) {
      if (!this.visitedTicks.has(tick)) {
        return { reason: "missing_checkpoint", tick };
      }
    }
    const expected = this.replay.expectedOutcome;
    const actual: ReplayExpectedOutcome = {
      phase: state.phase,
      score: state.score,
      lives: state.lives,
    };
    return actual.phase === expected.phase &&
      actual.score === expected.score &&
      actual.lives === expected.lives
      ? null
      : { reason: "outcome_mismatch", expected, actual };
  }
}

/** Play a Replay to its end and say whether it still leads to the same Run. */
export function verifyReplay(
  replay: ReplayArtifact,
  levels: readonly LevelDefinition[],
  options?: VerifyReplayOptions,
): ReplayVerificationResult {
  const { rulesVersion, levelId, mode } = replay;
  if (
    options?.ignoreRulesVersion !== true &&
    rulesVersion !== SIM_RULES_VERSION
  ) {
    return {
      ok: false,
      reason: "rules_version_mismatch",
      expected: SIM_RULES_VERSION,
      actual: rulesVersion,
    };
  }
  const start = createReplayStart(levels, replay);
  if (start === null) {
    return { ok: false, reason: "level_not_found", levelId, mode };
  }

  let state = start;
  const controller = new ReplayController(replay);
  const verifier = new ReplayVerifier(replay);
  let mismatch = verifier.check(state);
  while (mismatch === null && state.tick < replay.totalTicks) {
    const polled = controller.pollIntent(state, state.tick);
    const intent = polled.kind === "intent" ? polled.intent : NEUTRAL_INTENT;
    state = stepSimulation(state, intent).state;
    mismatch = verifier.check(state);
  }
  return mismatch === null
    ? {
        ok: true,
        finalState: state,
        verifiedCheckpoints: verifier.verifiedCheckpoints,
      }
    : { ok: false, ...mismatch };
}
