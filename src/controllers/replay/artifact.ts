import { z } from "zod";
import {
  CardinalDirSchema,
  GameModeSchema,
  RunPhaseSchema,
  createInitialRunState,
  type CardinalDir,
  type GameMode,
  type Intent,
  type LevelDefinition,
  type RunPhase,
  type RunState,
} from "../../sim/index.js";

export const REPLAY_SCHEMA_VERSION = 1 as const;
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
    mode: GameModeSchema,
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

/** The state that a Replay starts from, or null when these Levels do not have its Level. */
export function createReplayStart(
  levels: readonly LevelDefinition[],
  { levelId, mode, seed }: Pick<ReplayArtifact, "levelId" | "mode" | "seed">,
): RunState | null {
  const startLevelIndex = levels.findIndex(
    (level) => level.id === levelId && level.mode === mode,
  );
  return startLevelIndex < 0
    ? null
    : createInitialRunState(levels, { mode, seed, startLevelIndex });
}
