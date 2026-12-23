import { z } from "zod";
import {
  SIM_RULES_VERSION,
  createInitialRunState,
  hashRunState,
  stepSimulation,
  type CardinalDir,
  type GameMode,
  type InputController,
  type Intent,
  type LevelDefinition,
  type PollIntentResult,
  type RunPhase,
  type RunState,
} from "../sim/index.js";

export const REPLAY_SCHEMA_VERSION = 1 as const;
export const REPLAY_CHECKPOINT_INTERVAL_TICKS = 60;
export const MAX_REPLAY_TICKS = 216_000;
export const MAX_REPLAY_JSON_BYTES = 4 * 1024 * 1024;
const UTF8_ENCODER = new TextEncoder();

/** Return true when a JSON string's UTF-8 byte length does not exceed maxBytes. */
export function isReplayJsonWithinByteLimit(
  json: string,
  maxBytes: number = MAX_REPLAY_JSON_BYTES,
): boolean {
  if (json.length > maxBytes) {
    return false;
  }
  return UTF8_ENCODER.encode(json).length <= maxBytes;
}

const TERMINAL_CHECKPOINT_PHASES: ReadonlySet<RunPhase> = new Set([
  "level_clear",
  "run_won",
  "game_over",
]);

export type ReplayInputRun = readonly [
  durationTicks: number,
  move: CardinalDir | null,
  push: boolean,
];

export interface ReplayCheckpoint {
  readonly tick: number;
  readonly stateHash: string;
}

export interface ReplayExpectedOutcome {
  readonly phase: RunPhase;
  readonly score: number;
  readonly lives: number;
}

export interface ReplayArtifact {
  readonly schemaVersion: 1;
  readonly rulesVersion: string;
  readonly levelId: string;
  readonly mode: GameMode;
  readonly seed: number;
  readonly totalTicks: number;
  readonly inputs: readonly ReplayInputRun[];
  readonly checkpoints: readonly ReplayCheckpoint[];
  readonly expectedOutcome: ReplayExpectedOutcome;
}

const CardinalDirSchema = z.enum(["up", "down", "left", "right"]);
const RunPhaseSchema = z.enum([
  "ready",
  "playing",
  "player_dying",
  "level_clear",
  "run_won",
  "game_over",
]);

const ReplayInputRunSchema = z.tuple([
  z.number().int().min(1).max(MAX_REPLAY_TICKS),
  CardinalDirSchema.nullable(),
  z.boolean(),
]);

const ReplayCheckpointSchema = z
  .object({
    tick: z.number().int().min(0),
    stateHash: z.string().regex(/^[0-9a-f]{16}$/),
  })
  .strict();

export const ReplayArtifactSchema = z
  .object({
    schemaVersion: z.literal(REPLAY_SCHEMA_VERSION),
    rulesVersion: z.string().min(1).max(64),
    levelId: z.string().min(1).max(64),
    mode: z.enum(["classic", "showcase"]),
    seed: z.number().int(),
    totalTicks: z.number().int().min(0).max(MAX_REPLAY_TICKS),
    inputs: z.array(ReplayInputRunSchema).max(MAX_REPLAY_TICKS),
    checkpoints: z.array(ReplayCheckpointSchema).max(MAX_REPLAY_TICKS + 1),
    expectedOutcome: z
      .object({
        phase: RunPhaseSchema,
        score: z.number().int().min(0),
        lives: z.number().int().min(0),
      })
      .strict(),
  })
  .strict()
  .superRefine((data, ctx) => {
    let durationSum = 0;
    for (const [duration] of data.inputs) {
      durationSum += duration;
    }
    if (durationSum !== data.totalTicks) {
      ctx.addIssue({
        code: "custom",
        path: ["inputs"],
        message: `Sum of input run durations (${String(durationSum)}) must equal totalTicks (${String(data.totalTicks)}).`,
      });
    }

    let prevTick = -1;
    for (let i = 0; i < data.checkpoints.length; i += 1) {
      const cp = data.checkpoints[i];
      if (cp === undefined) {
        continue;
      }
      if (cp.tick > data.totalTicks) {
        ctx.addIssue({
          code: "custom",
          path: ["checkpoints", i, "tick"],
          message: `Checkpoint tick ${String(cp.tick)} exceeds totalTicks (${String(data.totalTicks)}).`,
        });
      }
      if (cp.tick <= prevTick) {
        ctx.addIssue({
          code: "custom",
          path: ["checkpoints", i, "tick"],
          message: `Checkpoint tick ${String(cp.tick)} must be strictly greater than previous tick (${String(prevTick)}).`,
        });
      }
      prevTick = cp.tick;
    }
  });

export interface ReplayValidationIssue {
  readonly path: string;
  readonly message: string;
}

export type ParseReplayResult =
  | { readonly ok: true; readonly replay: ReplayArtifact }
  | { readonly ok: false; readonly issues: readonly ReplayValidationIssue[] };

/** Run-length encode a per-tick Intent stream into [durationTicks, move, push] tuples. */
export function encodeIntentRuns(intents: readonly Intent[]): ReplayInputRun[] {
  const runs: ReplayInputRun[] = [];
  for (const intent of intents) {
    const prev = runs[runs.length - 1];
    if (prev?.[1] === intent.move && prev[2] === intent.push) {
      runs[runs.length - 1] = [prev[0] + 1, prev[1], prev[2]];
    } else {
      runs.push([1, intent.move, intent.push]);
    }
  }
  return runs;
}

/** Expand RLE [durationTicks, move, push] runs back into per-tick Intents. */
export function decodeIntentRuns(runs: readonly ReplayInputRun[]): Intent[] {
  const intents: Intent[] = [];
  for (const [duration, move, push] of runs) {
    for (let i = 0; i < duration; i += 1) {
      intents.push({ move, push });
    }
  }
  return intents;
}

/** Serialize a ReplayArtifact to pretty-printed JSON with a trailing newline. */
export function serializeReplay(artifact: ReplayArtifact): string {
  return `${JSON.stringify(artifact, null, 2)}\n`;
}

/** Validate an unknown object as a ReplayArtifact without throwing. */
export function parseReplayArtifact(input: unknown): ParseReplayResult {
  const parsed = ReplayArtifactSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join(".") : "<root>",
        message: issue.message,
      })),
    };
  }
  return { ok: true, replay: parsed.data };
}

/** Parse and validate a bounded ReplayArtifact JSON string without throwing. */
export function deserializeReplay(json: string): ParseReplayResult {
  if (!isReplayJsonWithinByteLimit(json)) {
    return {
      ok: false,
      issues: [
        {
          path: "<root>",
          message: `Replay JSON exceeds maximum allowed length (${String(MAX_REPLAY_JSON_BYTES)} bytes).`,
        },
      ],
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(json) as unknown;
  } catch (err) {
    return {
      ok: false,
      issues: [
        {
          path: "<root>",
          message: err instanceof Error ? err.message : "Invalid JSON",
        },
      ],
    };
  }
  return parseReplayArtifact(raw);
}

/** Shared InputController adapter playing back a versioned RLE ReplayArtifact. */
export class ReplayController implements InputController {
  readonly replay: ReplayArtifact;
  private runIndex = 0;
  private runOffset = 0;
  private currentTick = 0;

  constructor(replay: ReplayArtifact) {
    this.replay = replay;
  }

  get artifact(): ReplayArtifact {
    return this.replay;
  }

  get totalTicks(): number {
    return this.replay.totalTicks;
  }

  start(state: Readonly<RunState>): void {
    this.seekToTick(state.tick);
  }

  pollIntent(_state: Readonly<RunState>, tick: number): PollIntentResult {
    if (tick < 0 || tick >= this.replay.totalTicks) {
      return { kind: "waiting" };
    }

    if (tick !== this.currentTick) {
      this.seekToTick(tick);
    }

    const run = this.replay.inputs[this.runIndex];
    if (run === undefined) {
      return { kind: "waiting" };
    }

    const intent: Intent = {
      move: run[1],
      push: run[2],
    };

    this.advanceCursor();
    return { kind: "intent", intent };
  }

  isFinished(tick: number): boolean {
    return tick >= this.replay.totalTicks;
  }

  dispose(): void {
    this.resetCursor();
  }

  private resetCursor(): void {
    this.runIndex = 0;
    this.runOffset = 0;
    this.currentTick = 0;
  }

  private advanceCursor(): void {
    const run = this.replay.inputs[this.runIndex];
    if (run === undefined) {
      return;
    }
    this.currentTick += 1;
    this.runOffset += 1;
    if (this.runOffset >= run[0]) {
      this.runIndex += 1;
      this.runOffset = 0;
    }
  }

  private seekToTick(targetTick: number): void {
    this.resetCursor();
    if (targetTick <= 0) {
      return;
    }
    let remaining = targetTick;
    while (this.runIndex < this.replay.inputs.length) {
      const run = this.replay.inputs[this.runIndex];
      if (run === undefined) {
        break;
      }
      if (remaining < run[0]) {
        this.runOffset = remaining;
        this.currentTick = targetTick;
        return;
      }
      remaining -= run[0];
      this.runIndex += 1;
    }
    this.currentTick = targetTick;
  }
}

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

function findStartLevelIndex(
  levels: readonly LevelDefinition[],
  levelId: string,
  mode: GameMode,
): number {
  return levels.findIndex(
    (level) => level.id === levelId && level.mode === mode,
  );
}

function collectReplayCheckpoints(
  initialState: RunState,
  totalTicks: number,
  stepCallback: (state: RunState) => Intent,
): { readonly checkpoints: ReplayCheckpoint[]; readonly finalState: RunState } {
  const checkpoints: ReplayCheckpoint[] = [];
  const recordedTicks = new Set<number>();

  const pushCheckpoint = (state: RunState): void => {
    if (recordedTicks.has(state.tick)) {
      return;
    }
    recordedTicks.add(state.tick);
    checkpoints.push({
      tick: state.tick,
      stateHash: hashRunState(state),
    });
  };

  let state = initialState;
  pushCheckpoint(state);

  for (let step = 0; step < totalTicks; step += 1) {
    const prevPhase = state.phase;
    const intent = stepCallback(state);
    state = stepSimulation(state, intent).state;

    const isInterval = state.tick % REPLAY_CHECKPOINT_INTERVAL_TICKS === 0;
    const isTerminalTransition =
      prevPhase !== state.phase && TERMINAL_CHECKPOINT_PHASES.has(state.phase);
    const isFinal = step === totalTicks - 1;

    if (isInterval || isTerminalTransition || isFinal) {
      pushCheckpoint(state);
    }
  }

  return { checkpoints, finalState: state };
}

/**
 * Record a deterministic RLE ReplayArtifact from an initial level, seed, and Intent stream.
 * Takes no run-level rules overrides: the artifact has no field for them, so verify and
 * rehash could not reproduce the Run. Use the Level's own `rulesOverrides` instead.
 */
export function recordReplay(
  levels: readonly LevelDefinition[],
  options: RecordReplayOptions,
): RecordReplayResult {
  const startLevelIndex = findStartLevelIndex(
    levels,
    options.levelId,
    options.mode,
  );
  if (startLevelIndex < 0) {
    throw new RangeError(
      `Level "${options.levelId}" (${options.mode}) was not found.`,
    );
  }

  const initialState = createInitialRunState(levels, {
    mode: options.mode,
    seed: options.seed,
    startLevelIndex,
  });

  const totalTicks = options.intents.length;
  const { checkpoints, finalState } = collectReplayCheckpoints(
    initialState,
    totalTicks,
    (state) => {
      const intent = options.intents[state.tick];
      return intent ?? { move: null, push: false };
    },
  );

  const replay: ReplayArtifact = {
    schemaVersion: REPLAY_SCHEMA_VERSION,
    rulesVersion: initialState.rulesVersion,
    levelId: options.levelId,
    mode: options.mode,
    seed: options.seed,
    totalTicks,
    inputs: encodeIntentRuns(options.intents),
    checkpoints,
    expectedOutcome: {
      phase: finalState.phase,
      score: finalState.score,
      lives: finalState.lives,
    },
  };

  return { replay, finalState };
}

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

/** Verify a ReplayArtifact via ReplayController against the current simulation engine. */
export function verifyReplay(
  replay: ReplayArtifact,
  levels: readonly LevelDefinition[],
  options?: VerifyReplayOptions,
): ReplayVerificationResult {
  if (
    options?.ignoreRulesVersion !== true &&
    replay.rulesVersion !== SIM_RULES_VERSION
  ) {
    return {
      ok: false,
      reason: "rules_version_mismatch",
      expected: SIM_RULES_VERSION,
      actual: replay.rulesVersion,
    };
  }

  const startLevelIndex = findStartLevelIndex(
    levels,
    replay.levelId,
    replay.mode,
  );
  if (startLevelIndex < 0) {
    return {
      ok: false,
      reason: "level_not_found",
      levelId: replay.levelId,
      mode: replay.mode,
    };
  }

  let state = createInitialRunState(levels, {
    mode: replay.mode,
    seed: replay.seed,
    startLevelIndex,
  });

  const controller = new ReplayController(replay);
  const verifier = new ReplayVerifier(replay);
  controller.start(state);
  try {
    let mismatch = verifier.check(state);
    while (mismatch === null && state.tick < replay.totalTicks) {
      const polled = controller.pollIntent(state, state.tick);
      const intent =
        polled.kind === "intent" ? polled.intent : { move: null, push: false };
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
  } finally {
    controller.dispose();
  }
}

/** Re-execute a ReplayArtifact under the current rules version and regenerate checkpoints/outcome. */
export function rehashReplay(
  replay: ReplayArtifact,
  levels: readonly LevelDefinition[],
): ReplayArtifact {
  const startLevelIndex = findStartLevelIndex(
    levels,
    replay.levelId,
    replay.mode,
  );
  if (startLevelIndex < 0) {
    throw new RangeError(
      `Level "${replay.levelId}" (${replay.mode}) was not found.`,
    );
  }

  const initialState = createInitialRunState(levels, {
    mode: replay.mode,
    seed: replay.seed,
    startLevelIndex,
  });

  const controller = new ReplayController(replay);
  controller.start(initialState);

  const { checkpoints, finalState } = collectReplayCheckpoints(
    initialState,
    replay.totalTicks,
    (state) => {
      const polled = controller.pollIntent(state, state.tick);
      return polled.kind === "intent"
        ? polled.intent
        : { move: null, push: false };
    },
  );

  controller.dispose();

  return {
    schemaVersion: REPLAY_SCHEMA_VERSION,
    rulesVersion: initialState.rulesVersion,
    levelId: replay.levelId,
    mode: replay.mode,
    seed: replay.seed,
    totalTicks: replay.totalTicks,
    inputs: replay.inputs,
    checkpoints,
    expectedOutcome: {
      phase: finalState.phase,
      score: finalState.score,
      lives: finalState.lives,
    },
  };
}
