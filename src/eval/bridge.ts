import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_PLAN_JSON_SCHEMA,
  AgentPlanSchema,
  CLASSIC_CAMPAIGN_LEVELS,
  MAX_RECENT_SNAPSHOT_EVENTS,
  NEUTRAL_WAIT_PLAN,
  SHOWCASE_LEVELS,
  buildAgentMessages,
  compileAgentPlan,
  compileAgentPlanStep,
  createInitialRunState,
  formatArenaSnapshotForPrompt,
  hashRunState,
  sanitizeStrategyPrompt,
  serializeArenaSnapshot,
  stepSimulation,
  type AgentChatMessage,
  type AgentPlan,
  type ArenaSnapshot,
  type BonusMultiplier,
  type GameMode,
  type Intent,
  type LevelDefinition,
  type RunPhase,
  type RunState,
  type SimEvent,
} from "../index.js";
import {
  BridgeRequestSchema,
  MAX_BRIDGE_LINE_BYTES,
  MAX_RAW_PLAN_BYTES,
  MAX_RETURNED_EVENTS,
  MAX_STEP_TICKS,
  normalizeParsedRunState,
  normalizeParsedSimEvent,
  type ParsedBridgeRequest,
} from "./schemas.js";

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

export interface BridgeErrorResponse {
  readonly ok: false;
  readonly id?: BridgeRequestId;
  readonly error: {
    readonly code:
      | "PAYLOAD_TOO_LARGE"
      | "INVALID_JSON"
      | "INVALID_REQUEST"
      | "UNKNOWN_LEVEL"
      | "NO_ACTIVE_SESSION"
      | "INVALID_STATE"
      | "INTERNAL_ERROR";
    readonly message: string;
  };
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

export interface StepResponse {
  readonly ok: true;
  readonly id?: BridgeRequestId;
  readonly command: "step";
  readonly stateSummary: BridgeStateSummary;
  readonly events: readonly SimEvent[];
  readonly eventsTruncated: boolean;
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

export interface EvaluatePlanResponse {
  readonly ok: true;
  readonly id?: BridgeRequestId;
  readonly command: "evaluate_plan";
  readonly jsonValid: boolean;
  readonly schemaValid: boolean;
  readonly validationErrors: readonly string[];
  readonly plan: AgentPlan | null;
  readonly actionCount: number;
  readonly plannedTicks: number;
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
  readonly events: readonly SimEvent[];
  readonly eventsTruncated: boolean;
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

const NEUTRAL_INTENT: Intent = Object.freeze({ move: null, push: false });

const LEVEL_LOOKUP = new Map<string, LevelDefinition>(
  [...CLASSIC_CAMPAIGN_LEVELS, ...SHOWCASE_LEVELS].map((level) => [
    level.id,
    level,
  ]),
);

function countRemainingEnemies(state: Readonly<RunState>): number {
  return state.arena.enemies.filter((enemy) => enemy.state !== "eliminated")
    .length;
}

function isDonePhase(phase: RunPhase): boolean {
  return (
    phase === "level_clear" || phase === "run_won" || phase === "game_over"
  );
}

function buildStateSummary(state: Readonly<RunState>): BridgeStateSummary {
  return {
    levelId: state.levelId,
    mode: state.mode,
    phase: state.phase,
    tick: state.tick,
    score: state.score,
    lives: state.lives,
    bonusMultiplier: state.bonusMultiplier,
    enemiesRemaining: countRemainingEnemies(state),
    bossHp: state.arena.boss?.hp ?? null,
    levelTicksRemaining: state.arena.levelTicksRemaining,
    pipAlive: state.arena.pip.alive,
    pipX: Number(state.arena.pip.x.toFixed(3)),
    pipY: Number(state.arena.pip.y.toFixed(3)),
    stateHash: hashRunState(state),
  };
}

function makeErrorResponse(
  code: BridgeErrorResponse["error"]["code"],
  message: string,
  id?: BridgeRequestId,
): BridgeErrorResponse {
  return {
    ok: false,
    ...(id !== undefined ? { id } : {}),
    error: { code, message },
  };
}

function extractRequestId(raw: unknown): BridgeRequestId | undefined {
  if (typeof raw !== "object" || raw === null || !("id" in raw)) {
    return undefined;
  }
  const candidate = (raw as { readonly id?: unknown }).id;
  if (typeof candidate === "string" && candidate.length <= 128) {
    return candidate;
  }
  if (typeof candidate === "number" && Number.isInteger(candidate)) {
    return candidate;
  }
  return undefined;
}

function formatZodIssues(
  issues: readonly {
    readonly path: readonly PropertyKey[];
    readonly message: string;
  }[],
): string[] {
  return issues.map((issue) => {
    const path =
      issue.path.length > 0 ? issue.path.map(String).join(".") : "<root>";
    return `${path}: ${issue.message}`;
  });
}

interface RawPlanParseResult {
  readonly jsonValid: boolean;
  readonly schemaValid: boolean;
  readonly validationErrors: readonly string[];
  readonly plan: AgentPlan | null;
}

function parseRawAgentPlanText(rawPlanText: string): RawPlanParseResult {
  if (Buffer.byteLength(rawPlanText, "utf8") > MAX_RAW_PLAN_BYTES) {
    return {
      jsonValid: false,
      schemaValid: false,
      validationErrors: [
        `rawPlanText exceeds ${String(MAX_RAW_PLAN_BYTES)} byte limit.`,
      ],
      plan: null,
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawPlanText) as unknown;
  } catch {
    return {
      jsonValid: false,
      schemaValid: false,
      validationErrors: ["Invalid JSON payload."],
      plan: null,
    };
  }

  const parsed = AgentPlanSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return {
      jsonValid: true,
      schemaValid: false,
      validationErrors: formatZodIssues(parsed.error.issues),
      plan: null,
    };
  }

  return {
    jsonValid: true,
    schemaValid: true,
    validationErrors: [],
    plan: parsed.data,
  };
}

function countEventsByType(
  events: readonly SimEvent[],
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const event of events) {
    counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  }
  return counts;
}

function boundReturnedEvents(events: readonly SimEvent[]): {
  readonly events: readonly SimEvent[];
  readonly eventsTruncated: boolean;
} {
  if (events.length <= MAX_RETURNED_EVENTS) {
    return { events, eventsTruncated: false };
  }
  const significant = events.filter((event) => event.type !== "pipMoved");
  return {
    events:
      significant.length <= MAX_RETURNED_EVENTS
        ? significant
        : significant.slice(significant.length - MAX_RETURNED_EVENTS),
    eventsTruncated: true,
  };
}

function hasNextLevel(state: Readonly<RunState>): boolean {
  return state.levels[state.levelIndex + 1] !== undefined;
}

/**
 * Run compiled Plan Intents until they are exhausted or the Plan no longer applies: Pip
 * dies, the Level is cleared, or the next Level starts. A Plan sent during `level_clear`
 * only runs down that phase, and only when there is a next Level.
 */
function simulateIntentSequence(
  initialState: Readonly<RunState>,
  intents: readonly Intent[],
  maxTicks: number,
): {
  readonly state: RunState;
  readonly events: SimEvent[];
  readonly executedTicks: number;
} {
  let current: RunState = initialState;
  const collectedEvents: SimEvent[] = [];
  let executedTicks = 0;
  const startedInPlay = initialState.phase === "playing";
  const startedInLevelClear =
    initialState.phase === "level_clear" && hasNextLevel(initialState);
  const limit = Math.min(intents.length, maxTicks);

  for (let i = 0; i < limit; i += 1) {
    if (isDonePhase(current.phase) && !startedInLevelClear) {
      break;
    }

    const intent = intents[i] ?? NEUTRAL_INTENT;
    const stepResult = stepSimulation(current, intent);
    current = stepResult.state;
    executedTicks += 1;
    for (const event of stepResult.events) {
      collectedEvents.push(event);
    }

    if (current.levelIndex !== initialState.levelIndex) {
      break;
    }
    if (isDonePhase(current.phase) && !startedInLevelClear) {
      break;
    }
    if (startedInPlay && current.phase !== "playing") {
      break;
    }
  }

  return {
    state: current,
    events: collectedEvents,
    executedTicks,
  };
}

/** Stateful zero-network JSON-lines evaluation session bridging Python Inspect AI to src/sim & src/controllers. */
export class EvalBridgeSession {
  private currentState: RunState | null = null;
  private recentEvents: SimEvent[] = [];
  private defaultStrategyPrompt: string | undefined = undefined;

  getState(): Readonly<RunState> | null {
    return this.currentState;
  }

  reset(): void {
    this.currentState = null;
    this.recentEvents = [];
    this.defaultStrategyPrompt = undefined;
  }

  handleLine(rawLine: string): BridgeResponse {
    if (Buffer.byteLength(rawLine, "utf8") > MAX_BRIDGE_LINE_BYTES) {
      return makeErrorResponse(
        "PAYLOAD_TOO_LARGE",
        `Request line exceeds ${String(MAX_BRIDGE_LINE_BYTES)} byte limit.`,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawLine) as unknown;
    } catch {
      return makeErrorResponse(
        "INVALID_JSON",
        "Request line is not valid JSON.",
      );
    }

    const requestId = extractRequestId(parsedJson);
    const validated = BridgeRequestSchema.safeParse(parsedJson);
    if (!validated.success) {
      return makeErrorResponse(
        "INVALID_REQUEST",
        formatZodIssues(validated.error.issues).join("; "),
        requestId,
      );
    }

    try {
      return this.handleRequest(validated.data);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return makeErrorResponse(
        "INTERNAL_ERROR",
        `Unhandled bridge execution error: ${detail}`,
        requestId,
      );
    }
  }

  handleRequest(req: ParsedBridgeRequest): BridgeResponse {
    switch (req.command) {
      case "start":
        return this.handleStart(req);
      case "step":
        return this.handleStep(req);
      case "compile_snapshot":
        return this.handleCompileSnapshot(req);
      case "evaluate_plan":
        return this.handleEvaluatePlan(req);
    }
  }

  private handleStart(
    req: Extract<ParsedBridgeRequest, { command: "start" }>,
  ): BridgeResponse {
    const level = LEVEL_LOOKUP.get(req.levelId);
    if (level === undefined) {
      return makeErrorResponse(
        "UNKNOWN_LEVEL",
        `Unknown levelId "${req.levelId}".`,
        req.id,
      );
    }

    const singleLevel = req.singleLevel ?? true;
    const levels: readonly LevelDefinition[] = singleLevel
      ? [level]
      : level.mode === "classic"
        ? CLASSIC_CAMPAIGN_LEVELS
        : SHOWCASE_LEVELS;
    const startLevelIndex = singleLevel
      ? 0
      : Math.max(
          0,
          levels.findIndex((item) => item.id === level.id),
        );

    const skipReady = req.skipReady ?? true;
    const seed = req.seed ?? 1;
    const initialState = createInitialRunState(levels, {
      mode: level.mode,
      seed,
      startLevelIndex,
      ...(skipReady ? { rulesOverrides: { readyTicks: 0 } } : {}),
    });

    this.currentState = initialState;
    this.recentEvents = [];
    this.defaultStrategyPrompt =
      req.strategyPrompt !== undefined
        ? sanitizeStrategyPrompt(req.strategyPrompt)
        : undefined;

    const snapshot = serializeArenaSnapshot(initialState, []);
    const promptMessages = buildAgentMessages({
      snapshot,
      ...(this.defaultStrategyPrompt !== undefined
        ? { strategyPrompt: this.defaultStrategyPrompt }
        : {}),
    });

    return {
      ok: true,
      ...(req.id !== undefined ? { id: req.id } : {}),
      command: "start",
      rulesVersion: initialState.rulesVersion,
      snapshot,
      stateSummary: buildStateSummary(initialState),
      promptMessages,
      planJsonSchema: AGENT_PLAN_JSON_SCHEMA,
    };
  }

  private handleStep(
    req: Extract<ParsedBridgeRequest, { command: "step" }>,
  ): BridgeResponse {
    if (this.currentState === null) {
      return makeErrorResponse(
        "NO_ACTIVE_SESSION",
        "No active RunState. Send 'start' before 'step'.",
        req.id,
      );
    }

    const strategyPrompt =
      req.strategyPrompt !== undefined
        ? sanitizeStrategyPrompt(req.strategyPrompt)
        : this.defaultStrategyPrompt;
    const maxTicks = req.maxTicks ?? MAX_STEP_TICKS;
    const prevLevelIndex = this.currentState.levelIndex;

    if (req.intent !== undefined) {
      const stepResult = stepSimulation(this.currentState, req.intent);
      this.currentState = stepResult.state;
      this.recordEvents(stepResult.events, prevLevelIndex);

      const snapshot = serializeArenaSnapshot(
        this.currentState,
        this.recentEvents,
      );
      const bounded = boundReturnedEvents(stepResult.events);
      return {
        ok: true,
        ...(req.id !== undefined ? { id: req.id } : {}),
        command: "step",
        stateSummary: buildStateSummary(this.currentState),
        events: bounded.events,
        eventsTruncated: bounded.eventsTruncated,
        done: isDonePhase(this.currentState.phase),
        executedTicks: 1,
        snapshot,
        promptMessages: buildAgentMessages({
          snapshot,
          ...(strategyPrompt !== undefined ? { strategyPrompt } : {}),
        }),
      };
    }

    let planValid = true;
    let parseError: string | undefined;
    let planThought: string | undefined;
    let compiledIntents: Intent[];

    if (req.rawPlanText !== undefined) {
      const parsed = parseRawAgentPlanText(req.rawPlanText);
      planValid = parsed.schemaValid;
      if (parsed.plan !== null) {
        planThought = parsed.plan.thought;
        compiledIntents = compileAgentPlan(
          parsed.plan,
          this.currentState.rules,
        );
      } else {
        parseError = parsed.validationErrors.join("; ");
        compiledIntents = compileAgentPlan(
          NEUTRAL_WAIT_PLAN,
          this.currentState.rules,
        );
      }
    } else if (req.plan !== undefined) {
      planThought = req.plan.thought;
      compiledIntents = compileAgentPlan(req.plan, this.currentState.rules);
    } else {
      const planStep = req.planStep;
      compiledIntents =
        planStep !== undefined
          ? compileAgentPlanStep(planStep, this.currentState.rules)
          : [];
    }

    const simRun = simulateIntentSequence(
      this.currentState,
      compiledIntents,
      maxTicks,
    );
    let nextState = simRun.state;
    const collectedEvents = [...simRun.events];
    let executedTicks = simRun.executedTicks;

    const settleNonPlaying = req.settleNonPlaying ?? true;
    const settlePhase = nextState.phase;
    if (
      settleNonPlaying &&
      (settlePhase === "player_dying" ||
        (settlePhase === "level_clear" && hasNextLevel(nextState)))
    ) {
      const maxSettle = Math.min(
        MAX_STEP_TICKS - executedTicks,
        nextState.phaseTicksRemaining + 1,
      );
      for (
        let i = 0;
        i < maxSettle && nextState.phase === settlePhase;
        i += 1
      ) {
        const settleRes = stepSimulation(nextState, NEUTRAL_INTENT);
        nextState = settleRes.state;
        executedTicks += 1;
        for (const event of settleRes.events) {
          collectedEvents.push(event);
        }
      }
    }

    this.currentState = nextState;
    this.recordEvents(collectedEvents, prevLevelIndex);

    const snapshot = serializeArenaSnapshot(
      this.currentState,
      this.recentEvents,
    );
    const bounded = boundReturnedEvents(collectedEvents);

    return {
      ok: true,
      ...(req.id !== undefined ? { id: req.id } : {}),
      command: "step",
      stateSummary: buildStateSummary(this.currentState),
      events: bounded.events,
      eventsTruncated: bounded.eventsTruncated,
      done: isDonePhase(this.currentState.phase),
      executedTicks,
      planValid,
      ...(parseError !== undefined ? { parseError } : {}),
      ...(planThought !== undefined ? { planThought } : {}),
      snapshot,
      promptMessages: buildAgentMessages({
        snapshot,
        ...(strategyPrompt !== undefined ? { strategyPrompt } : {}),
      }),
    };
  }

  private handleCompileSnapshot(
    req: Extract<ParsedBridgeRequest, { command: "compile_snapshot" }>,
  ): BridgeResponse {
    const normalizedState = normalizeParsedRunState(req.state);
    if (!normalizedState.ok) {
      return makeErrorResponse("INVALID_STATE", normalizedState.reason, req.id);
    }

    const recentEvents = (req.recentEvents ?? []).map(normalizeParsedSimEvent);
    const snapshot = serializeArenaSnapshot(
      normalizedState.state,
      recentEvents,
    );
    const formattedSnapshot = formatArenaSnapshotForPrompt(snapshot);
    const strategyPrompt =
      req.strategyPrompt !== undefined
        ? sanitizeStrategyPrompt(req.strategyPrompt)
        : undefined;
    const promptMessages = buildAgentMessages({
      snapshot,
      ...(strategyPrompt !== undefined ? { strategyPrompt } : {}),
    });

    return {
      ok: true,
      ...(req.id !== undefined ? { id: req.id } : {}),
      command: "compile_snapshot",
      snapshot,
      formattedSnapshot,
      promptMessages,
    };
  }

  private handleEvaluatePlan(
    req: Extract<ParsedBridgeRequest, { command: "evaluate_plan" }>,
  ): BridgeResponse {
    let baseState: RunState;
    let usingSessionState = false;
    if (req.state !== undefined) {
      const normalizedState = normalizeParsedRunState(req.state);
      if (!normalizedState.ok) {
        return makeErrorResponse(
          "INVALID_STATE",
          normalizedState.reason,
          req.id,
        );
      }
      baseState = normalizedState.state;
    } else if (this.currentState !== null) {
      baseState = this.currentState;
      usingSessionState = true;
    } else {
      return makeErrorResponse(
        "NO_ACTIVE_SESSION",
        "evaluate_plan requires either an explicit state or an active session started via 'start'.",
        req.id,
      );
    }

    const parsed = parseRawAgentPlanText(req.rawPlanText);
    const effectivePlan = parsed.plan ?? NEUTRAL_WAIT_PLAN;
    const compiled = compileAgentPlan(effectivePlan, baseState.rules);
    const maxTicks = req.maxTicks ?? MAX_STEP_TICKS;
    const simRun = simulateIntentSequence(baseState, compiled, maxTicks);

    if (req.commit === true) {
      if (!usingSessionState) {
        this.recentEvents = [];
        this.defaultStrategyPrompt = undefined;
      }
      const prevLevelIndex = baseState.levelIndex;
      this.currentState = simRun.state;
      this.recordEvents(simRun.events, prevLevelIndex);
    }

    const counts = countEventsByType(simRun.events);
    const pipDied = (counts.get("pipDied") ?? 0) > 0;
    const kills = counts.get("enemyCrushed") ?? 0;
    const enemiesTrapped = counts.get("enemyTrapped") ?? 0;
    const bossDamaged = counts.get("bossDamaged") ?? 0;
    const bossDefeated = (counts.get("bossDefeated") ?? 0) > 0;
    const bubblesPushed = counts.get("bubblePushed") ?? 0;
    const blockedPushes = counts.get("bubblePushBlocked") ?? 0;
    const bubblesPopped = counts.get("bubblePopped") ?? 0;
    const dynamitesLit = counts.get("dynamiteFuseLit") ?? 0;
    const dynamitesDetonated = counts.get("dynamiteDetonated") ?? 0;
    const jewelsFused = counts.get("jewelFused") ?? 0;
    const driftersCollected = counts.get("drifterCollected") ?? 0;
    const sawLevelClearedEvent = (counts.get("levelCleared") ?? 0) > 0;

    const finalState = simRun.state;
    const finalSnapshotEvents = simRun.events.filter(
      (event) => event.type !== "pipMoved",
    );
    const boundedEvents = boundReturnedEvents(simRun.events);

    return {
      ok: true,
      ...(req.id !== undefined ? { id: req.id } : {}),
      command: "evaluate_plan",
      jsonValid: parsed.jsonValid,
      schemaValid: parsed.schemaValid,
      validationErrors: parsed.validationErrors,
      plan: parsed.plan,
      actionCount: parsed.plan?.actions.length ?? 0,
      plannedTicks: compiled.length,
      executedTicks: simRun.executedTicks,
      survived: !pipDied && finalState.phase !== "game_over",
      pipDied,
      kills,
      enemiesTrapped,
      bossDamaged,
      bossDefeated,
      bubblesPushed,
      blockedPushes,
      bubblesPopped,
      dynamitesLit,
      dynamitesDetonated,
      jewelsFused,
      driftersCollected,
      scoreDelta: finalState.score - baseState.score,
      livesDelta: finalState.lives - baseState.lives,
      enemiesRemainingBefore: countRemainingEnemies(baseState),
      enemiesRemainingAfter: countRemainingEnemies(finalState),
      outcomePhase: finalState.phase,
      levelCleared:
        sawLevelClearedEvent ||
        finalState.phase === "level_clear" ||
        finalState.phase === "run_won",
      runWon: finalState.phase === "run_won",
      gameOver: finalState.phase === "game_over",
      events: boundedEvents.events,
      eventsTruncated: boundedEvents.eventsTruncated,
      stateSummary: buildStateSummary(finalState),
      finalSnapshot: serializeArenaSnapshot(finalState, finalSnapshotEvents),
      stateHashBefore: hashRunState(baseState),
      stateHashAfter: hashRunState(finalState),
    };
  }

  private recordEvents(
    events: readonly SimEvent[],
    prevLevelIndex: number,
  ): void {
    if (
      this.currentState !== null &&
      this.currentState.levelIndex !== prevLevelIndex
    ) {
      // Execution stops on the tick the next Level starts, so all events are from the old one.
      this.recentEvents = [];
      return;
    }
    for (const event of events) {
      if (event.type === "pipMoved") {
        continue;
      }
      this.recentEvents.push(event);
    }
    if (this.recentEvents.length > MAX_RECENT_SNAPSHOT_EVENTS) {
      this.recentEvents.splice(
        0,
        this.recentEvents.length - MAX_RECENT_SNAPSHOT_EVENTS,
      );
    }
  }
}

export interface RunBridgeStdioOptions {
  readonly input?: NodeJS.ReadableStream;
  readonly output?: NodeJS.WritableStream;
  readonly session?: EvalBridgeSession;
  readonly maxLineBytes?: number;
}

/** Run the memory-bounded JSON-lines stdio loop on input/output streams until EOF. */
export async function runBridgeStdio(
  options: RunBridgeStdioOptions = {},
): Promise<void> {
  const input: NodeJS.ReadableStream = options.input ?? process.stdin;
  const output: NodeJS.WritableStream = options.output ?? process.stdout;
  const session = options.session ?? new EvalBridgeSession();
  const maxLineBytes = Math.max(
    1024,
    options.maxLineBytes ?? MAX_BRIDGE_LINE_BYTES,
  );

  const writeResponse = (response: BridgeResponse): void => {
    output.write(`${JSON.stringify(response)}\n`);
  };

  const processCompletedLine = (lineBuffer: Buffer): void => {
    const raw = lineBuffer.toString("utf8").replace(/\r$/, "");
    if (raw.trim().length === 0) {
      return;
    }
    writeResponse(session.handleLine(raw));
  };

  let chunks: Uint8Array[] = [];
  let pendingBytes = 0;
  let discardingOversizedLine = false;

  const handleChunk = (rawChunk: Buffer | string): void => {
    let buffer: Buffer =
      typeof rawChunk === "string" ? Buffer.from(rawChunk, "utf8") : rawChunk;

    while (buffer.length > 0) {
      const newlineIndex = buffer.indexOf(0x0a);
      if (newlineIndex === -1) {
        if (discardingOversizedLine) {
          break;
        }
        if (pendingBytes + buffer.length > maxLineBytes) {
          chunks = [];
          pendingBytes = 0;
          discardingOversizedLine = true;
          writeResponse(
            makeErrorResponse(
              "PAYLOAD_TOO_LARGE",
              `Request line exceeds ${String(maxLineBytes)} byte limit.`,
            ),
          );
          break;
        }
        chunks.push(buffer);
        pendingBytes += buffer.length;
        break;
      }

      const segment = buffer.subarray(0, newlineIndex);
      buffer = buffer.subarray(newlineIndex + 1);

      if (discardingOversizedLine) {
        discardingOversizedLine = false;
        chunks = [];
        pendingBytes = 0;
        continue;
      }

      if (pendingBytes + segment.length > maxLineBytes) {
        chunks = [];
        pendingBytes = 0;
        writeResponse(
          makeErrorResponse(
            "PAYLOAD_TOO_LARGE",
            `Request line exceeds ${String(maxLineBytes)} byte limit.`,
          ),
        );
        continue;
      }

      const lineBuffer =
        chunks.length > 0
          ? Buffer.concat([...chunks, segment])
          : Buffer.from(segment);
      chunks = [];
      pendingBytes = 0;
      processCompletedLine(lineBuffer);
    }
  };

  await new Promise<void>((resolveStream, rejectStream) => {
    const cleanup = (): void => {
      input.off("data", onData);
      input.off("end", onEnd);
      input.off("error", onError);
    };
    const onData = (chunk: Buffer | string): void => {
      handleChunk(chunk);
    };
    const onEnd = (): void => {
      cleanup();
      if (!discardingOversizedLine && pendingBytes > 0) {
        processCompletedLine(Buffer.concat(chunks));
      }
      resolveStream();
    };
    const onError = (err: Error): void => {
      cleanup();
      rejectStream(err);
    };

    input.on("data", onData);
    input.on("end", onEnd);
    input.on("error", onError);
  });
}

export function isDirectCliExecution(
  entry: string | undefined = process.argv[1],
  moduleUrl: string = import.meta.url,
): boolean {
  if (entry === undefined || entry.length === 0) {
    return false;
  }
  try {
    const selfPath = realpathSync(fileURLToPath(moduleUrl));
    const argPath = realpathSync(resolve(entry));
    return selfPath === argPath;
  } catch {
    return false;
  }
}

if (isDirectCliExecution()) {
  runBridgeStdio().catch(() => {
    process.exitCode = 1;
  });
}
