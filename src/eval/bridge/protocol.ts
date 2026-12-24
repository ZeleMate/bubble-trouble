import { z } from "zod";
import {
  AgentPlanSchema,
  AgentPlanStepSchema,
  MAX_AGENT_PLAN_JSON_BYTES,
  MAX_STRATEGY_PROMPT_LENGTH,
  type AgentChatMessage,
  type AgentPlan,
  type ArenaSnapshot,
} from "../../controllers/index.js";
import {
  CardinalDirSchema,
  type BonusMultiplier,
  type GameMode,
  type RunPhase,
  type SimEvent,
} from "../../sim/index.js";
import { RunStateSchema, SimEventSchema } from "./runStateSchema.js";

export const MAX_BRIDGE_LINE_BYTES = 512 * 1024;
export const MAX_RAW_PLAN_BYTES = MAX_AGENT_PLAN_JSON_BYTES;
export const MAX_STEP_TICKS = 6_000;
const MAX_RECENT_EVENTS_INPUT = 64;
export const MAX_RETURNED_EVENTS = 256;
const MAX_STRATEGY_INPUT_LENGTH = MAX_STRATEGY_PROMPT_LENGTH * 4;

const IntentSchema = z
  .object({
    move: CardinalDirSchema.nullable(),
    push: z.boolean(),
  })
  .strict();

const RequestIdSchema = z.union([z.string().max(128), z.number().int()]);

const StartRequestSchema = z
  .object({
    id: RequestIdSchema.optional(),
    command: z.literal("start"),
    levelId: z.string().min(1).max(64),
    seed: z.number().int().optional(),
    skipReady: z.boolean().optional(),
    singleLevel: z.boolean().optional(),
    strategyPrompt: z.string().max(MAX_STRATEGY_INPUT_LENGTH).optional(),
  })
  .strict();

const StepRequestSchema = z
  .object({
    id: RequestIdSchema.optional(),
    command: z.literal("step"),
    intent: IntentSchema.optional(),
    planStep: AgentPlanStepSchema.optional(),
    plan: AgentPlanSchema.optional(),
    rawPlanText: z.string().max(MAX_BRIDGE_LINE_BYTES).optional(),
    settleNonPlaying: z.boolean().optional(),
    maxTicks: z.number().int().min(1).max(MAX_STEP_TICKS).optional(),
    strategyPrompt: z.string().max(MAX_STRATEGY_INPUT_LENGTH).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const provided = [
      val.intent !== undefined,
      val.planStep !== undefined,
      val.plan !== undefined,
      val.rawPlanText !== undefined,
    ].filter(Boolean).length;

    if (provided !== 1) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message:
          "step requires exactly one of: intent, planStep, plan, or rawPlanText.",
      });
    }
  });

const CompileSnapshotRequestSchema = z
  .object({
    id: RequestIdSchema.optional(),
    command: z.literal("compile_snapshot"),
    state: RunStateSchema,
    recentEvents: z
      .array(SimEventSchema)
      .max(MAX_RECENT_EVENTS_INPUT)
      .optional(),
    strategyPrompt: z.string().max(MAX_STRATEGY_INPUT_LENGTH).optional(),
  })
  .strict();

const EvaluatePlanRequestSchema = z
  .object({
    id: RequestIdSchema.optional(),
    command: z.literal("evaluate_plan"),
    rawPlanText: z.string().max(MAX_BRIDGE_LINE_BYTES),
    state: RunStateSchema.optional(),
    commit: z.boolean().optional(),
    maxTicks: z.number().int().min(1).max(MAX_STEP_TICKS).optional(),
  })
  .strict();

export const BridgeRequestSchema = z.discriminatedUnion("command", [
  StartRequestSchema,
  StepRequestSchema,
  CompileSnapshotRequestSchema,
  EvaluatePlanRequestSchema,
]);

export type ParsedBridgeRequest = z.infer<typeof BridgeRequestSchema>;
export type BridgeRequestId = string | number;

export interface BridgeStateSummary {
  readonly levelId: string;
  readonly mode: GameMode;
  readonly phase: RunPhase;
  readonly tick: number;
  readonly score: number;
  readonly lives: number;
  readonly bonusMultiplier: BonusMultiplier;
  readonly enemiesRemaining: number;
  readonly bossHp: number | null;
  readonly levelTicksRemaining: number;
  readonly pipAlive: boolean;
  readonly pipX: number;
  readonly pipY: number;
  readonly stateHash: string;
}

export type BridgeErrorCode =
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_JSON"
  | "INVALID_REQUEST"
  | "UNKNOWN_LEVEL"
  | "NO_ACTIVE_SESSION"
  | "INVALID_STATE"
  | "INTERNAL_ERROR";

export interface BridgeErrorResponse {
  readonly ok: false;
  readonly id?: BridgeRequestId;
  readonly error: {
    readonly code: BridgeErrorCode;
    readonly message: string;
  };
}

/** Sim Events, bounded to `MAX_RETURNED_EVENTS`. */
export interface ReturnedEvents {
  readonly events: readonly SimEvent[];
  readonly eventsTruncated: boolean;
}

export interface StartResponse {
  readonly ok: true;
  readonly id?: BridgeRequestId;
  readonly command: "start";
  /** Lets the Python evals check that their copy of the rules version matches. */
  readonly rulesVersion: string;
  readonly snapshot: ArenaSnapshot;
  readonly stateSummary: BridgeStateSummary;
  readonly promptMessages: readonly AgentChatMessage[];
  readonly planJsonSchema: Readonly<Record<string, unknown>>;
}

export interface StepResponse extends ReturnedEvents {
  readonly ok: true;
  readonly id?: BridgeRequestId;
  readonly command: "step";
  readonly stateSummary: BridgeStateSummary;
  readonly done: boolean;
  readonly executedTicks: number;
  readonly planValid?: boolean;
  readonly parseError?: string;
  readonly planThought?: string;
  readonly snapshot: ArenaSnapshot;
  readonly promptMessages: readonly AgentChatMessage[];
}

export interface CompileSnapshotResponse {
  readonly ok: true;
  readonly id?: BridgeRequestId;
  readonly command: "compile_snapshot";
  readonly snapshot: ArenaSnapshot;
  readonly formattedSnapshot: string;
  readonly promptMessages: readonly AgentChatMessage[];
}

/** What a Plan achieved. */
export interface PlanOutcome {
  readonly executedTicks: number;
  readonly survived: boolean;
  readonly pipDied: boolean;
  readonly kills: number;
  readonly enemiesTrapped: number;
  readonly bossDamaged: number;
  readonly bossDefeated: boolean;
  readonly bubblesPushed: number;
  readonly blockedPushes: number;
  readonly bubblesPopped: number;
  readonly dynamitesLit: number;
  readonly dynamitesDetonated: number;
  readonly jewelsFused: number;
  readonly driftersCollected: number;
  readonly scoreDelta: number;
  readonly livesDelta: number;
  readonly enemiesRemainingBefore: number;
  readonly enemiesRemainingAfter: number;
  readonly outcomePhase: RunPhase;
  readonly levelCleared: boolean;
  readonly runWon: boolean;
  readonly gameOver: boolean;
}

export interface EvaluatePlanResponse extends PlanOutcome, ReturnedEvents {
  readonly ok: true;
  readonly id?: BridgeRequestId;
  readonly command: "evaluate_plan";
  readonly jsonValid: boolean;
  readonly schemaValid: boolean;
  readonly validationErrors: readonly string[];
  readonly plan: AgentPlan | null;
  readonly actionCount: number;
  readonly plannedTicks: number;
  readonly stateSummary: BridgeStateSummary;
  readonly finalSnapshot: ArenaSnapshot;
  readonly stateHashBefore: string;
  readonly stateHashAfter: string;
}

export type BridgeResponse =
  | BridgeErrorResponse
  | StartResponse
  | StepResponse
  | CompileSnapshotResponse
  | EvaluatePlanResponse;

export function makeErrorResponse(
  code: BridgeErrorCode,
  message: string,
  id?: BridgeRequestId,
): BridgeErrorResponse {
  return {
    ok: false,
    ...(id === undefined ? {} : { id }),
    error: { code, message },
  };
}
