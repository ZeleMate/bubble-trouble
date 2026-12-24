import {
  AGENT_PLAN_JSON_SCHEMA,
  MAX_RECENT_SNAPSHOT_EVENTS,
  NEUTRAL_WAIT_PLAN,
  buildAgentMessages,
  compileAgentPlan,
  compileAgentPlanStep,
  formatArenaSnapshotForPrompt,
  sanitizeStrategyPrompt,
  serializeArenaSnapshot,
  type AgentPlan,
} from "../../controllers/index.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  hashRunState,
  type Intent,
  type LevelDefinition,
  type RunState,
  type SimEvent,
} from "../../sim/index.js";
import {
  isDonePhase,
  runPlan,
  runTick,
  settle,
  type PlanRun,
} from "./planRun.js";
import { formatZodIssues, parsePlanText } from "./planText.js";
import {
  BridgeRequestSchema,
  MAX_BRIDGE_LINE_BYTES,
  MAX_STEP_TICKS,
  makeErrorResponse,
  type BridgeErrorCode,
  type BridgeRequestId,
  type BridgeResponse,
  type CompileSnapshotResponse,
  type EvaluatePlanResponse,
  type ParsedBridgeRequest,
  type StartResponse,
  type StepResponse,
} from "./protocol.js";
import {
  boundEvents,
  describeOutcome,
  summarizeState,
  withoutMoves,
} from "./report.js";
import {
  toRunState,
  toSimEvent,
  type ParsedRunState,
} from "./runStateSchema.js";

type RequestFor<Command extends ParsedBridgeRequest["command"]> = Extract<
  ParsedBridgeRequest,
  { command: Command }
>;

/** A response without the request id, which is the same for every command. */
type Reply<Response extends BridgeResponse> = Omit<Response, "id">;

/** A request that is well-formed but cannot be carried out. */
class RequestError extends Error {
  readonly code: BridgeErrorCode;

  constructor(code: BridgeErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const LEVELS_BY_ID = new Map<string, LevelDefinition>(
  [...CLASSIC_CAMPAIGN_LEVELS, ...SHOWCASE_LEVELS].map((level) => [
    level.id,
    level,
  ]),
);

/** The request id, if the request is good enough to have one. */
function readRequestId(raw: unknown): BridgeRequestId | undefined {
  if (typeof raw !== "object" || raw === null || !("id" in raw)) {
    return undefined;
  }
  const { id } = raw;
  const isValid =
    (typeof id === "string" && id.length <= 128) ||
    (typeof id === "number" && Number.isInteger(id));
  return isValid ? id : undefined;
}

function readRunState(raw: ParsedRunState): RunState {
  const result = toRunState(raw);
  if (!result.ok) {
    throw new RequestError("INVALID_STATE", result.reason);
  }
  return result.state;
}

function sanitizeOptional(prompt: string | undefined): string | undefined {
  return prompt === undefined ? undefined : sanitizeStrategyPrompt(prompt);
}

/** The Snapshot of a state, and the messages that would be sent to an LLM with it. */
function promptFor(
  state: RunState,
  recentEvents: readonly SimEvent[],
  strategyPrompt: string | undefined,
): Pick<StepResponse, "snapshot" | "promptMessages"> {
  const snapshot = serializeArenaSnapshot(state, recentEvents);
  return {
    snapshot,
    promptMessages: buildAgentMessages({
      snapshot,
      ...(strategyPrompt === undefined ? {} : { strategyPrompt }),
    }),
  };
}

type PlanReport = Pick<
  StepResponse,
  "planValid" | "parseError" | "planThought"
>;

/** Compile what a `step` request asks for. A Plan that is not valid becomes a wait. */
function compileStep(
  { rawPlanText, plan, planStep }: RequestFor<"step">,
  { rules }: RunState,
): { readonly intents: readonly Intent[]; readonly report: PlanReport } {
  const compile = (valid: AgentPlan): ReturnType<typeof compileStep> => ({
    intents: compileAgentPlan(valid, rules),
    report: { planValid: true, planThought: valid.thought },
  });
  if (rawPlanText !== undefined) {
    const parsed = parsePlanText(rawPlanText);
    return parsed.plan !== null
      ? compile(parsed.plan)
      : {
          intents: compileAgentPlan(NEUTRAL_WAIT_PLAN, rules),
          report: {
            planValid: false,
            parseError: parsed.validationErrors.join("; "),
          },
        };
  }
  if (plan !== undefined) {
    return compile(plan);
  }
  return {
    intents:
      planStep === undefined ? [] : compileAgentPlanStep(planStep, rules),
    report: { planValid: true },
  };
}

/** Stateful zero-network JSON-lines evaluation session bridging Python Inspect AI to src/sim & src/controllers. */
export class EvalBridgeSession {
  private currentState: RunState | null = null;
  private recentEvents: readonly SimEvent[] = [];
  private strategyPrompt: string | undefined;

  getState(): Readonly<RunState> | null {
    return this.currentState;
  }

  reset(): void {
    this.currentState = null;
    this.recentEvents = [];
    this.strategyPrompt = undefined;
  }

  /** Answer one line of JSON. Never throws. */
  handleLine(rawLine: string): BridgeResponse {
    if (Buffer.byteLength(rawLine, "utf8") > MAX_BRIDGE_LINE_BYTES) {
      return makeErrorResponse(
        "PAYLOAD_TOO_LARGE",
        `Request line exceeds ${String(MAX_BRIDGE_LINE_BYTES)} byte limit.`,
      );
    }
    let json: unknown;
    try {
      json = JSON.parse(rawLine);
    } catch {
      return makeErrorResponse(
        "INVALID_JSON",
        "Request line is not valid JSON.",
      );
    }

    const id = readRequestId(json);
    const request = BridgeRequestSchema.safeParse(json);
    if (!request.success) {
      const issues = formatZodIssues(request.error.issues).join("; ");
      return makeErrorResponse("INVALID_REQUEST", issues, id);
    }
    try {
      return this.handleRequest(request.data);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return makeErrorResponse(
        "INTERNAL_ERROR",
        `Unhandled bridge execution error: ${detail}`,
        id,
      );
    }
  }

  handleRequest(request: ParsedBridgeRequest): BridgeResponse {
    const { id } = request;
    try {
      const reply = this.reply(request);
      return id === undefined ? reply : { ...reply, id };
    } catch (error) {
      if (error instanceof RequestError) {
        return makeErrorResponse(error.code, error.message, id);
      }
      throw error;
    }
  }

  private reply(request: ParsedBridgeRequest) {
    switch (request.command) {
      case "start":
        return this.start(request);
      case "step":
        return this.step(request);
      case "compile_snapshot":
        return this.compileSnapshot(request);
      case "evaluate_plan":
        return this.evaluatePlan(request);
    }
  }

  private start(request: RequestFor<"start">): Reply<StartResponse> {
    const level = LEVELS_BY_ID.get(request.levelId);
    if (level === undefined) {
      throw new RequestError(
        "UNKNOWN_LEVEL",
        `Unknown levelId "${request.levelId}".`,
      );
    }
    const campaign: readonly LevelDefinition[] =
      level.mode === "classic" ? CLASSIC_CAMPAIGN_LEVELS : SHOWCASE_LEVELS;
    const levels = (request.singleLevel ?? true) ? [level] : campaign;
    const state = createInitialRunState(levels, {
      mode: level.mode,
      seed: request.seed ?? 1,
      startLevelIndex: levels.indexOf(level),
      ...((request.skipReady ?? true)
        ? { rulesOverrides: { readyTicks: 0 } }
        : {}),
    });

    this.currentState = state;
    this.recentEvents = [];
    this.strategyPrompt = sanitizeOptional(request.strategyPrompt);
    return {
      ok: true,
      command: "start",
      rulesVersion: state.rulesVersion,
      stateSummary: summarizeState(state),
      ...promptFor(state, [], this.strategyPrompt),
      planJsonSchema: AGENT_PLAN_JSON_SCHEMA,
    };
  }

  private step(request: RequestFor<"step">): Reply<StepResponse> {
    const before = this.currentState;
    if (before === null) {
      throw new RequestError(
        "NO_ACTIVE_SESSION",
        "No active RunState. Send 'start' before 'step'.",
      );
    }
    let run: PlanRun;
    let report: PlanReport = {};
    if (request.intent !== undefined) {
      run = runTick(before, request.intent);
    } else {
      const compiled = compileStep(request, before);
      report = compiled.report;
      run = runPlan(
        before,
        compiled.intents,
        request.maxTicks ?? MAX_STEP_TICKS,
      );
      if (request.settleNonPlaying ?? true) {
        run = settle(run);
      }
    }

    this.advance(before, run);
    return {
      ok: true,
      command: "step",
      stateSummary: summarizeState(run.state),
      ...boundEvents(run.events),
      done: isDonePhase(run.state.phase),
      executedTicks: run.executedTicks,
      ...report,
      ...promptFor(
        run.state,
        this.recentEvents,
        sanitizeOptional(request.strategyPrompt) ?? this.strategyPrompt,
      ),
    };
  }

  private compileSnapshot(
    request: RequestFor<"compile_snapshot">,
  ): Reply<CompileSnapshotResponse> {
    const prompt = promptFor(
      readRunState(request.state),
      (request.recentEvents ?? []).map(toSimEvent),
      sanitizeOptional(request.strategyPrompt),
    );
    return {
      ok: true,
      command: "compile_snapshot",
      ...prompt,
      formattedSnapshot: formatArenaSnapshotForPrompt(prompt.snapshot),
    };
  }

  private evaluatePlan(
    request: RequestFor<"evaluate_plan">,
  ): Reply<EvaluatePlanResponse> {
    const before =
      request.state === undefined
        ? this.currentState
        : readRunState(request.state);
    if (before === null) {
      throw new RequestError(
        "NO_ACTIVE_SESSION",
        "evaluate_plan requires either an explicit state or an active session started via 'start'.",
      );
    }

    const parsed = parsePlanText(request.rawPlanText);
    const intents = compileAgentPlan(
      parsed.plan ?? NEUTRAL_WAIT_PLAN,
      before.rules,
    );
    const run = runPlan(before, intents, request.maxTicks ?? MAX_STEP_TICKS);
    if (request.commit === true) {
      if (request.state !== undefined) {
        this.reset();
      }
      this.advance(before, run);
    }

    return {
      ok: true,
      command: "evaluate_plan",
      ...parsed,
      actionCount: parsed.plan?.actions.length ?? 0,
      plannedTicks: intents.length,
      ...describeOutcome(before, run),
      ...boundEvents(run.events),
      stateSummary: summarizeState(run.state),
      finalSnapshot: serializeArenaSnapshot(
        run.state,
        withoutMoves(run.events),
      ),
      stateHashBefore: hashRunState(before),
      stateHashAfter: hashRunState(run.state),
    };
  }

  /** Go on from where a run ended. Events from the previous Level are forgotten. */
  private advance(before: RunState, run: PlanRun): void {
    this.currentState = run.state;
    this.recentEvents =
      run.state.levelIndex === before.levelIndex
        ? [...this.recentEvents, ...withoutMoves(run.events)].slice(
            -MAX_RECENT_SNAPSHOT_EVENTS,
          )
        : [];
  }
}
