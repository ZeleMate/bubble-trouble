import {
  MAX_REPLAY_JSON_BYTES,
  MAX_REPLAY_TICKS,
  ReplayController,
  ReplayVerifier,
  deserializeReplay,
  isReplayJsonWithinByteLimit,
  recordReplay,
  serializeReplay,
  type ReplayArtifact,
  type ReplayMismatch,
} from "../../controllers/index.js";
import {
  SIM_RULES_VERSION,
  createInitialRunState,
  type GameMode,
  type InputController,
  type Intent,
  type LevelDefinition,
  type RunState,
} from "../../sim/index.js";
import type { ReplaySpeed, ReplayUiState } from "../shell.js";

const MAX_STATUS_TEXT_LENGTH = 140;

export interface ExportedReplayResult {
  readonly filename: string;
  readonly json: string;
  readonly replay: ReplayArtifact;
}

export type ReplayLoadResult =
  | { readonly ok: true; readonly replay: ReplayArtifact }
  | { readonly ok: false; readonly error: string };

type ReplayStartResult =
  | {
      readonly ok: true;
      readonly replay: ReplayArtifact;
      readonly initialState: RunState;
    }
  | { readonly ok: false; readonly error: string };

/** What a live Run was started with, so that it can be recorded. */
interface LiveRun {
  readonly levels: readonly LevelDefinition[];
  readonly startLevelIndex: number;
  readonly mode: GameMode;
  readonly seed: number;
}

interface Playback {
  readonly controller: ReplayController;
  readonly verifier: ReplayVerifier;
  mismatch: ReplayMismatch | null;
}

/** Fit a message, possibly built from a loaded file, on one line of the shell. */
function toStatusLine(text: string): string {
  const cleaned = text.replace(/[\r\n\t]+/g, " ").trim();
  return cleaned.length <= MAX_STATUS_TEXT_LENGTH
    ? cleaned
    : `${cleaned.slice(0, MAX_STATUS_TEXT_LENGTH - 3)}...`;
}

function describeMismatch(mismatch: ReplayMismatch): string {
  switch (mismatch.reason) {
    case "checkpoint_hash_mismatch":
      return `Hash mismatch at tick ${String(mismatch.tick)}.`;
    case "missing_checkpoint":
      return `Missing checkpoint at tick ${String(mismatch.tick)}.`;
    case "outcome_mismatch":
      return "Replay outcome mismatch.";
  }
}

/**
 * The Replay side of the host: records the live Run, exports it, plays a loaded Replay
 * back and checks every Tick of it, and words all of that for the Replay drawer.
 */
export class ReplaySession {
  private playback: Playback | null = null;
  private chosenSpeed: ReplaySpeed = 1;
  private recordedIntents: Intent[] = [];
  private message = "Live run";
  private error: string | null = null;

  /** Drives the Run while a Replay plays, null during live play. */
  get controller(): InputController | null {
    return this.playback?.controller ?? null;
  }

  get active(): boolean {
    return this.playback !== null;
  }

  get speed(): ReplaySpeed {
    return this.chosenSpeed;
  }

  /** The chosen speed counts only while a Replay plays. */
  get speedMultiplier(): ReplaySpeed {
    return this.playback === null ? 1 : this.chosenSpeed;
  }

  /** True while a Replay plays that has no Intents left by this Tick. */
  endsBefore(tick: number): boolean {
    return this.playback !== null && this.playback.controller.totalTicks < tick;
  }

  setSpeed(speed: ReplaySpeed): void {
    this.error = null;
    this.chosenSpeed = speed;
  }

  /** Leave any playback and record a new live Run from its first Tick. */
  beginLiveRun(): void {
    this.stop();
    this.message = "Live run";
    this.recordedIntents = [];
  }

  /** Record a live Tick, or check a played back one. */
  observeTick(intent: Intent, state: Readonly<RunState>): void {
    if (this.playback !== null) {
      this.playback.mismatch ??= this.playback.verifier.check(state);
    } else if (this.recordedIntents.length < MAX_REPLAY_TICKS) {
      this.recordedIntents.push(intent);
    }
  }

  /** Validate a Replay and start to play it. On failure the current Run goes on. */
  load(
    json: string,
    levelsOf: (replay: ReplayArtifact) => readonly LevelDefinition[],
  ): ReplayStartResult {
    if (!isReplayJsonWithinByteLimit(json)) {
      return this.fail(
        `Replay JSON exceeds ${String(MAX_REPLAY_JSON_BYTES)} bytes.`,
      );
    }
    const parsed = deserializeReplay(json);
    if (!parsed.ok) {
      const issue = parsed.issues[0];
      return this.fail(
        issue !== undefined
          ? `Invalid replay (${issue.path}): ${issue.message}`
          : "Invalid replay JSON.",
      );
    }
    const { replay } = parsed;
    if (replay.rulesVersion !== SIM_RULES_VERSION) {
      return this.fail(
        `Rules mismatch: ${replay.rulesVersion} != ${SIM_RULES_VERSION}`,
      );
    }
    const levels = levelsOf(replay);
    const startLevelIndex = levels.findIndex(
      (level) => level.id === replay.levelId && level.mode === replay.mode,
    );
    if (startLevelIndex < 0) {
      return this.fail(`Level "${replay.levelId}" (${replay.mode}) not found.`);
    }

    const initialState = createInitialRunState(levels, {
      mode: replay.mode,
      seed: replay.seed,
      startLevelIndex,
    });
    const verifier = new ReplayVerifier(replay);
    const mismatch = verifier.check(initialState);
    if (mismatch?.reason === "checkpoint_hash_mismatch") {
      return this.fail("Checkpoint hash mismatch at tick 0.");
    }

    this.stop();
    const controller = new ReplayController(replay);
    controller.start(initialState);
    this.playback = { controller, verifier, mismatch };
    return { ok: true, replay, initialState };
  }

  /** The Replay that plays, or else the live Run so far, ready to be saved to a file. */
  export(run: LiveRun): ExportedReplayResult {
    this.error = null;
    let replay = this.playback?.controller.artifact;
    if (replay === undefined) {
      const startLevel = run.levels[run.startLevelIndex];
      if (startLevel === undefined) {
        throw new RangeError("Cannot export replay without loaded levels.");
      }
      replay = recordReplay(run.levels, {
        levelId: startLevel.id,
        mode: run.mode,
        seed: run.seed,
        intents: this.recordedIntents,
      }).replay;
      this.message = toStatusLine(
        `Exported ${replay.levelId} (${String(replay.totalTicks)}t)`,
      );
    }
    return {
      filename: `tide-poppers-${replay.levelId}-seed${String(replay.seed)}.replay.json`,
      json: serializeReplay(replay),
      replay,
    };
  }

  /** Show why a Replay could not be loaded. */
  fail(reason: string): { readonly ok: false; readonly error: string } {
    const error = toStatusLine(reason);
    this.message = error;
    this.error = error;
    return { ok: false, error };
  }

  uiState(tick: number): ReplayUiState {
    return {
      active: this.active,
      speed: this.chosenSpeed,
      statusText: this.statusText(tick),
    };
  }

  /** End the playback, if there is one, and forget its errors. */
  stop(): void {
    this.playback?.controller.dispose();
    this.playback = null;
    this.error = null;
  }

  private statusText(tick: number): string {
    if (this.error !== null) {
      return this.error;
    }
    if (this.playback === null) {
      return this.message;
    }
    const { controller, mismatch } = this.playback;
    if (mismatch !== null) {
      return describeMismatch(mismatch);
    }
    const progress = `${String(tick)}/${String(controller.totalTicks)}`;
    const speed = `${String(this.chosenSpeed)}×`;
    return controller.isFinished(tick)
      ? `Replay done (${progress}) · ${speed}`
      : `Replay ${progress} · ${speed}`;
  }
}
