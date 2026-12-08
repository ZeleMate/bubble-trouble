import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_MAX_RUN_USD,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_REQUEST_TIMEOUT_MS,
  MAX_CONSECUTIVE_AGENT_FAILURES,
  MAX_SESSION_USD,
  NEUTRAL_WAIT_PLAN,
  compileAgentPlanWithSteps,
  parseAgentPlan,
  resolveReasoningEffort,
  type AgentPlan,
  type AgentPlanStep,
  type CompiledAgentIntent,
  type PinnedAgentModel,
  type ReasoningEffort,
} from "./agentPlanSchema.js";
import type {
  AgentPlanRequest,
  AgentPlanResult,
  AgentTransport,
} from "./agentTransport.js";
import { serializeArenaSnapshot } from "./arenaSnapshot.js";
import { sanitizeStrategyPrompt } from "./promptBuilder.js";
import type {
  InputController,
  Intent,
  PollIntentResult,
  RunPhase,
  RunState,
  SimEvent,
} from "../sim/index.js";

export type AgentPacingMode = "tactical" | "arcade_live";

export type AgentRunStatus =
  "idle" | "thinking" | "executing" | "paused" | "halted" | "stopped";

export interface AgentTelemetrySnapshot {
  readonly status: AgentRunStatus;
  readonly pacing: AgentPacingMode;
  readonly model: PinnedAgentModel;
  readonly reasoningEffort: ReasoningEffort;
  readonly thought: string;
  readonly plannedActions: readonly AgentPlanStep[];
  readonly activeActionIndex: number;
  readonly queuedIntentsRemaining: number;
  readonly spentUsd: number;
  readonly maxRunUsd: number;
  readonly lastLatencyMs: number | null;
  readonly consecutiveFailures: number;
  readonly decisionCount: number;
  readonly haltReason: string | null;
  readonly requiresHumanTakeover: boolean;
}

export interface AgentRunAdapterOptions {
  readonly transport: AgentTransport;
  readonly model?: PinnedAgentModel;
  readonly reasoningEffort?: ReasoningEffort;
  readonly strategyPrompt?: string;
  readonly pacing?: AgentPacingMode;
  readonly maxRunUsd?: number;
  readonly requestTimeoutMs?: number;
  readonly prefetchThresholdTicks?: number;
  readonly maxConsecutiveFailures?: number;
  readonly onTelemetry?: (telemetry: AgentTelemetrySnapshot) => void;
}

interface ActiveCompiledPlan {
  readonly levelIndex: number;
  readonly thought: string;
  readonly actions: readonly AgentPlanStep[];
  readonly compiled: readonly CompiledAgentIntent[];
  cursor: number;
}

interface BufferedSimEvent {
  readonly seq: number;
  readonly event: SimEvent;
}

interface MutableInFlightRequest {
  readonly runEpoch: number;
  readonly epoch: number;
  readonly levelIndexAtDispatch: number;
  readonly phaseAtDispatch: RunPhase;
  readonly eventSeqAtDispatch: number;
  readonly controller: AbortController;
  readonly timeoutId: ReturnType<typeof setTimeout> | null;
  promise: Promise<void>;
}

const NEUTRAL_INTENT: Intent = Object.freeze({ move: null, push: false });
const MAX_BUFFERED_EVENTS = 24;
const USD_EPSILON = 1e-9;

function normalizePositiveUsd(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.min(MAX_SESSION_USD, value);
}

function normalizePositiveInt(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.max(1, Math.round(value));
}

function hasRemainingIntents(
  plan: ActiveCompiledPlan | null,
): plan is ActiveCompiledPlan {
  return plan !== null && plan.cursor < plan.compiled.length;
}

function remainingIntentCount(plan: ActiveCompiledPlan | null): number {
  if (plan === null) {
    return 0;
  }
  return Math.max(0, plan.compiled.length - plan.cursor);
}

/**
 * Pure InputController driving Agent Run mode behind the AgentTransport seam.
 * Supports Tactical (pause-on-think + Single Decision Step) and Arcade Live
 * (non-blocking prefetch + stale-response discard) pacing with zero hardcoded tactics.
 */
export class AgentRunAdapter implements InputController {
  private readonly transport: AgentTransport;
  private readonly requestTimeoutMs: number;
  private readonly prefetchThresholdTicks: number;
  private readonly maxConsecutiveFailures: number;
  private readonly onTelemetry:
    ((telemetry: AgentTelemetrySnapshot) => void) | undefined;

  private model: PinnedAgentModel;
  private reasoningEffort: ReasoningEffort;
  private strategyPrompt: string;
  private pacing: AgentPacingMode;
  private maxRunUsd: number;

  private status: AgentRunStatus = "idle";
  private paused = false;
  private pauseAfterCurrentPlan = false;
  private awaitingSingleStepPlan = false;
  private stopped = false;
  private fatalHalt = false;
  private budgetExceeded = false;
  private requiresHumanTakeover = false;
  private haltReason: string | null = null;

  private spentUsd = 0;
  private lastLatencyMs: number | null = null;
  private consecutiveFailures = 0;
  private decisionCount = 0;

  private lastThought = "";
  private lastPlannedActions: readonly AgentPlanStep[] = [];
  private activeActionIndex = 0;

  private activePlan: ActiveCompiledPlan | null = null;
  private queuedNextPlan: ActiveCompiledPlan | null = null;
  private inFlight: MutableInFlightRequest | null = null;

  private runEpoch = 0;
  private epoch = 0;
  private lastObservedPhase: RunPhase | null = null;
  private lastObservedLevelIndex: number | null = null;

  private nextEventSeq = 1;
  private readonly eventBuffer: BufferedSimEvent[] = [];

  constructor(options: AgentRunAdapterOptions) {
    this.transport = options.transport;
    this.model = options.model ?? DEFAULT_AGENT_MODEL;
    this.reasoningEffort = options.reasoningEffort ?? DEFAULT_REASONING_EFFORT;
    this.strategyPrompt = sanitizeStrategyPrompt(options.strategyPrompt);
    this.pacing = options.pacing ?? "tactical";
    this.maxRunUsd = normalizePositiveUsd(
      options.maxRunUsd,
      DEFAULT_MAX_RUN_USD,
    );
    this.requestTimeoutMs = normalizePositiveInt(
      options.requestTimeoutMs,
      DEFAULT_REQUEST_TIMEOUT_MS,
    );
    this.prefetchThresholdTicks = normalizePositiveInt(
      options.prefetchThresholdTicks,
      12,
    );
    this.maxConsecutiveFailures = normalizePositiveInt(
      options.maxConsecutiveFailures,
      MAX_CONSECUTIVE_AGENT_FAILURES,
    );
    this.onTelemetry = options.onTelemetry;
  }

  start(state: Readonly<RunState>): void {
    this.runEpoch += 1;
    this.epoch += 1;
    this.cancelInFlight();
    this.clearPlans();
    this.eventBuffer.length = 0;

    this.status = "idle";
    this.paused = false;
    this.pauseAfterCurrentPlan = false;
    this.awaitingSingleStepPlan = false;
    this.stopped = false;
    this.fatalHalt = false;
    this.budgetExceeded = false;
    this.requiresHumanTakeover = false;
    this.haltReason = null;

    this.spentUsd = 0;
    this.lastLatencyMs = null;
    this.consecutiveFailures = 0;
    this.decisionCount = 0;
    this.lastThought = "";
    this.lastPlannedActions = [];
    this.activeActionIndex = 0;

    this.lastObservedPhase = state.phase;
    this.lastObservedLevelIndex = state.levelIndex;
    this.emitTelemetry();
  }

  dispose(): void {
    this.stop();
  }

  /** Record factual SimEvents produced by stepSimulation for the next ArenaSnapshot. */
  recordSimEvents(events: readonly SimEvent[]): void {
    let invalidatedByEvent = false;
    for (const event of events) {
      if (
        event.type === "pipDied" ||
        event.type === "levelCleared" ||
        event.type === "runWon" ||
        event.type === "gameOver"
      ) {
        invalidatedByEvent = true;
      }
      if (event.type === "pipMoved") {
        continue;
      }
      this.eventBuffer.push({ seq: this.nextEventSeq, event });
      this.nextEventSeq += 1;
    }

    if (this.eventBuffer.length > MAX_BUFFERED_EVENTS) {
      this.eventBuffer.splice(0, this.eventBuffer.length - MAX_BUFFERED_EVENTS);
    }

    if (invalidatedByEvent) {
      this.invalidateActiveExecution();
    }
  }

  pause(): void {
    if (this.stopped) {
      return;
    }
    this.paused = true;
    this.pauseAfterCurrentPlan = false;
    this.awaitingSingleStepPlan = false;
    this.epoch += 1;
    this.cancelInFlight();
    if (!this.fatalHalt && this.status !== "halted") {
      this.status = "paused";
    }
    this.emitTelemetry();
  }

  resume(): void {
    if (this.stopped) {
      return;
    }
    if (this.fatalHalt) {
      if (!this.budgetExceeded || this.isBudgetReached()) {
        return;
      }
      this.fatalHalt = false;
      this.budgetExceeded = false;
    }

    this.paused = false;
    this.pauseAfterCurrentPlan = false;
    this.awaitingSingleStepPlan = false;
    this.consecutiveFailures = 0;
    this.requiresHumanTakeover = false;
    this.haltReason = null;
    this.status = hasRemainingIntents(this.activePlan)
      ? "executing"
      : this.inFlight !== null
        ? "thinking"
        : "idle";
    this.emitTelemetry();
  }

  /**
   * Execute at most one LLM decision (or complete the active paused Plan) and pause
   * cleanly before requesting the subsequent Plan.
   */
  stepDecision(): void {
    if (this.stopped) {
      return;
    }
    if (this.fatalHalt) {
      if (!this.budgetExceeded || this.isBudgetReached()) {
        return;
      }
      this.fatalHalt = false;
      this.budgetExceeded = false;
    }

    const hasQueued = hasRemainingIntents(this.activePlan);
    if (hasQueued && this.inFlight !== null) {
      this.epoch += 1;
      this.cancelInFlight();
    }
    this.paused = false;
    this.pauseAfterCurrentPlan = true;
    this.awaitingSingleStepPlan = !hasQueued;
    this.consecutiveFailures = 0;
    this.requiresHumanTakeover = false;
    this.haltReason = null;
    this.status = hasQueued
      ? "executing"
      : this.inFlight !== null
        ? "thinking"
        : "idle";
    this.emitTelemetry();
  }

  stop(): void {
    if (this.stopped && this.inFlight === null && this.activePlan === null) {
      return;
    }
    this.runEpoch += 1;
    this.epoch += 1;
    this.stopped = true;
    this.paused = false;
    this.pauseAfterCurrentPlan = false;
    this.awaitingSingleStepPlan = false;
    this.cancelInFlight();
    this.clearPlans();
    this.status = "stopped";
    this.emitTelemetry();
  }

  setModel(model: PinnedAgentModel): void {
    this.model = model;
    this.emitTelemetry();
  }

  setReasoningEffort(effort: ReasoningEffort): void {
    this.reasoningEffort = effort;
    this.emitTelemetry();
  }

  setStrategyPrompt(prompt: string): void {
    this.strategyPrompt = sanitizeStrategyPrompt(prompt);
    this.emitTelemetry();
  }

  setPacing(pacing: AgentPacingMode): void {
    this.pacing = pacing;
    this.emitTelemetry();
  }

  setMaxRunUsd(maxRunUsd: number): void {
    this.maxRunUsd = normalizePositiveUsd(maxRunUsd, DEFAULT_MAX_RUN_USD);
    this.emitTelemetry();
  }

  getTelemetry(): AgentTelemetrySnapshot {
    return {
      status: this.status,
      pacing: this.pacing,
      model: this.model,
      reasoningEffort: resolveReasoningEffort(this.model, this.reasoningEffort),
      thought: this.lastThought,
      plannedActions: this.lastPlannedActions,
      activeActionIndex: this.activeActionIndex,
      queuedIntentsRemaining:
        remainingIntentCount(this.activePlan) +
        remainingIntentCount(this.queuedNextPlan),
      spentUsd: this.spentUsd,
      maxRunUsd: this.maxRunUsd,
      lastLatencyMs: this.lastLatencyMs,
      consecutiveFailures: this.consecutiveFailures,
      decisionCount: this.decisionCount,
      haltReason: this.haltReason,
      requiresHumanTakeover: this.requiresHumanTakeover,
    };
  }

  /** Wait for any currently in-flight transport request to settle (useful for deterministic tests/evals). */
  async waitForPendingDecision(): Promise<void> {
    if (this.inFlight !== null) {
      await this.inFlight.promise;
    }
  }

  pollIntent(
    state: Readonly<RunState>,
    tick: number = state.tick,
  ): PollIntentResult {
    // Defensively guard synthetic or malformed negative ticks alongside halted states.
    if (this.paused || this.stopped || this.fatalHalt || tick < 0) {
      return { kind: "waiting" };
    }

    const levelChanged =
      this.lastObservedLevelIndex !== null &&
      state.levelIndex !== this.lastObservedLevelIndex;
    const phaseChangedAwayFromPlay = state.phase !== "playing";

    this.lastObservedPhase = state.phase;
    this.lastObservedLevelIndex = state.levelIndex;

    if (levelChanged) {
      this.invalidateActiveExecution();
      this.eventBuffer.length = 0;
    }

    if (phaseChangedAwayFromPlay) {
      this.invalidateActiveExecution();
      return { kind: "intent", intent: NEUTRAL_INTENT };
    }

    if (
      this.activePlan !== null &&
      this.activePlan.levelIndex !== state.levelIndex
    ) {
      this.activePlan = null;
    }
    if (
      this.queuedNextPlan !== null &&
      this.queuedNextPlan.levelIndex !== state.levelIndex
    ) {
      this.queuedNextPlan = null;
    }

    if (this.pacing === "tactical") {
      return this.pollTactical(state);
    }

    return this.pollArcadeLive(state);
  }

  private pollTactical(state: Readonly<RunState>): PollIntentResult {
    const nextStep = this.consumeNextQueuedIntent();
    if (nextStep !== null) {
      return { kind: "intent", intent: nextStep };
    }

    if (this.pauseAfterCurrentPlan && !this.awaitingSingleStepPlan) {
      this.pauseAfterCurrentPlan = false;
      this.paused = true;
      this.status = "paused";
      this.emitTelemetry();
      return { kind: "waiting" };
    }

    if (this.inFlight === null) {
      this.dispatchPlanRequest(state);
    }

    return { kind: "waiting" };
  }

  private pollArcadeLive(state: Readonly<RunState>): PollIntentResult {
    const totalRemaining =
      remainingIntentCount(this.activePlan) +
      remainingIntentCount(this.queuedNextPlan);

    if (
      totalRemaining <= this.prefetchThresholdTicks &&
      this.inFlight === null &&
      this.queuedNextPlan === null &&
      !this.pauseAfterCurrentPlan &&
      !this.isBudgetReached()
    ) {
      this.dispatchPlanRequest(state);
    }

    const nextStep = this.consumeNextQueuedIntent();
    if (nextStep !== null) {
      return { kind: "intent", intent: nextStep };
    }

    if (this.pauseAfterCurrentPlan && !this.awaitingSingleStepPlan) {
      this.pauseAfterCurrentPlan = false;
      this.paused = true;
      this.epoch += 1;
      this.cancelInFlight();
      this.status = "paused";
      this.emitTelemetry();
      return { kind: "waiting" };
    }

    if (this.inFlight === null) {
      this.dispatchPlanRequest(state);
      if (this.fatalHalt || this.paused) {
        return { kind: "waiting" };
      }
    }

    return { kind: "intent", intent: NEUTRAL_INTENT };
  }

  private consumeNextQueuedIntent(): Intent | null {
    let promotedPlan = false;
    if (!hasRemainingIntents(this.activePlan)) {
      if (this.pauseAfterCurrentPlan && !this.awaitingSingleStepPlan) {
        this.activePlan = null;
        this.queuedNextPlan = null;
        return null;
      }
      if (hasRemainingIntents(this.queuedNextPlan)) {
        this.activePlan = this.queuedNextPlan;
        this.queuedNextPlan = null;
        this.lastThought = this.activePlan.thought;
        this.lastPlannedActions = this.activePlan.actions;
        this.activeActionIndex = 0;
        promotedPlan = true;
      } else {
        this.activePlan = null;
        return null;
      }
    }

    const entry = this.activePlan.compiled[this.activePlan.cursor];
    if (entry === undefined) {
      this.activePlan = null;
      return null;
    }

    this.activePlan.cursor += 1;
    const prevActionIdx = this.activeActionIndex;
    const prevStatus = this.status;
    this.activeActionIndex = entry.stepIndex;
    this.status = "executing";

    if (
      promotedPlan ||
      prevStatus !== "executing" ||
      prevActionIdx !== this.activeActionIndex
    ) {
      this.emitTelemetry();
    }

    return entry.intent;
  }

  private dispatchPlanRequest(state: Readonly<RunState>): void {
    if (this.isBudgetReached()) {
      this.haltForBudgetCap();
      return;
    }

    const recentEvents = this.eventBuffer.map((item) => item.event);
    const eventSeqAtDispatch =
      this.eventBuffer[this.eventBuffer.length - 1]?.seq ?? 0;
    const snapshot = serializeArenaSnapshot(state, recentEvents);

    const remainingBudgetUsd = Number(
      Math.max(0, this.maxRunUsd - this.spentUsd).toFixed(9),
    );

    const request: AgentPlanRequest = {
      model: this.model,
      reasoningEffort: resolveReasoningEffort(this.model, this.reasoningEffort),
      strategyPrompt: this.strategyPrompt,
      snapshot,
      maxRunUsd: remainingBudgetUsd,
    };

    const controller = new AbortController();
    const requestEpoch = this.epoch;
    const levelIndexAtDispatch = state.levelIndex;
    const phaseAtDispatch = state.phase;
    const rulesSnapshot = {
      tickRateHz: state.rules.tickRateHz,
      pipSpeed: state.rules.pipSpeed,
    };

    const timeoutId = setTimeout(() => {
      controller.abort();
    }, this.requestTimeoutMs);

    const entry: MutableInFlightRequest = {
      runEpoch: this.runEpoch,
      epoch: requestEpoch,
      levelIndexAtDispatch,
      phaseAtDispatch,
      eventSeqAtDispatch,
      controller,
      timeoutId,
      promise: Promise.resolve(),
    };
    this.inFlight = entry;

    if (!hasRemainingIntents(this.activePlan)) {
      this.status = "thinking";
      this.emitTelemetry();
    }

    entry.promise = this.executeRequest(entry, request, rulesSnapshot);
  }

  private async executeRequest(
    entry: MutableInFlightRequest,
    request: AgentPlanRequest,
    rulesSnapshot: { readonly tickRateHz: number; readonly pipSpeed: number },
  ): Promise<void> {
    let result: AgentPlanResult;
    try {
      result = await this.transport.requestPlan(
        request,
        entry.controller.signal,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Agent transport failed.";
      result = {
        ok: false,
        retryable: true,
        reason: message,
      };
    } finally {
      if (entry.timeoutId !== null) {
        clearTimeout(entry.timeoutId);
      }
      if (this.inFlight?.controller === entry.controller) {
        this.inFlight = null;
      }
    }

    this.handlePlanResult(entry, result, rulesSnapshot);
  }

  private handlePlanResult(
    entry: MutableInFlightRequest,
    result: AgentPlanResult,
    rulesSnapshot: { readonly tickRateHz: number; readonly pipSpeed: number },
  ): void {
    if (entry.runEpoch !== this.runEpoch || this.stopped) {
      return;
    }

    const isStale =
      entry.epoch !== this.epoch ||
      this.paused ||
      this.fatalHalt ||
      this.lastObservedPhase !== entry.phaseAtDispatch ||
      this.lastObservedLevelIndex !== entry.levelIndexAtDispatch;

    let costAccrued = false;
    if (result.ok || result.costUsd !== undefined) {
      const reportedCost = result.costUsd;
      if (
        reportedCost === undefined ||
        !Number.isFinite(reportedCost) ||
        reportedCost < 0
      ) {
        // Stale or not, spend that cannot be metered makes the USD cap meaningless.
        this.haltNonRetryable("Invalid agent cost metadata.");
        return;
      }
      if (reportedCost > 0) {
        this.spentUsd += reportedCost;
        costAccrued = true;
      }
    }

    if (isStale) {
      if (this.isBudgetOverrun()) {
        this.haltForBudgetCap();
      } else if (costAccrued) {
        this.emitTelemetry();
      }
      return;
    }

    if (this.isBudgetOverrun()) {
      this.haltForBudgetCap();
      return;
    }

    if (!result.ok) {
      if (!result.retryable) {
        this.haltNonRetryable(result.reason);
        return;
      }
      this.recordRetryableFailure(
        entry.levelIndexAtDispatch,
        result.reason,
        rulesSnapshot,
      );
      return;
    }

    const parsed = parseAgentPlan(result.plan);
    if (!parsed.ok) {
      this.recordRetryableFailure(
        entry.levelIndexAtDispatch,
        parsed.reason,
        rulesSnapshot,
      );
      return;
    }

    this.consecutiveFailures = 0;
    this.haltReason = null;
    this.requiresHumanTakeover = false;
    this.awaitingSingleStepPlan = false;
    this.decisionCount += 1;
    this.lastLatencyMs = Number.isFinite(result.latencyMs)
      ? Math.max(0, result.latencyMs)
      : null;

    this.discardEventsUpTo(entry.eventSeqAtDispatch);

    const compiledPlan = this.buildCompiledPlan(
      entry.levelIndexAtDispatch,
      parsed.plan,
      rulesSnapshot,
    );

    if (!hasRemainingIntents(this.activePlan)) {
      this.activePlan = compiledPlan;
      this.lastThought = compiledPlan.thought;
      this.lastPlannedActions = compiledPlan.actions;
      this.activeActionIndex = 0;
      this.status = "executing";
    } else {
      this.queuedNextPlan = compiledPlan;
    }

    this.emitTelemetry();
  }

  private buildCompiledPlan(
    levelIndex: number,
    plan: AgentPlan,
    rulesSnapshot: { readonly tickRateHz: number; readonly pipSpeed: number },
  ): ActiveCompiledPlan {
    return {
      levelIndex,
      thought: plan.thought,
      actions: plan.actions,
      compiled: compileAgentPlanWithSteps(plan, rulesSnapshot),
      cursor: 0,
    };
  }

  private recordRetryableFailure(
    levelIndex: number,
    reason: string,
    rulesSnapshot: { readonly tickRateHz: number; readonly pipSpeed: number },
  ): void {
    this.consecutiveFailures += 1;
    this.awaitingSingleStepPlan = false;
    this.haltReason = reason;

    if (this.consecutiveFailures >= this.maxConsecutiveFailures) {
      this.paused = true;
      this.pauseAfterCurrentPlan = false;
      this.awaitingSingleStepPlan = false;
      this.clearPlans();
      this.status = "halted";
      this.requiresHumanTakeover = true;
      this.haltReason = `Paused after ${String(this.consecutiveFailures)} consecutive agent failures: ${reason}`;
      this.emitTelemetry();
      return;
    }

    const fallbackPlan = this.buildCompiledPlan(
      levelIndex,
      NEUTRAL_WAIT_PLAN,
      rulesSnapshot,
    );
    if (!hasRemainingIntents(this.activePlan)) {
      this.activePlan = fallbackPlan;
      this.lastThought = "";
      this.lastPlannedActions = fallbackPlan.actions;
      this.activeActionIndex = 0;
      this.status = "executing";
    } else {
      this.queuedNextPlan = fallbackPlan;
    }
    this.emitTelemetry();
  }

  private haltForBudgetCap(): void {
    this.epoch += 1;
    this.cancelInFlight();
    this.clearPlans();
    this.fatalHalt = true;
    this.budgetExceeded = true;
    this.pauseAfterCurrentPlan = false;
    this.awaitingSingleStepPlan = false;
    this.requiresHumanTakeover = true;
    this.haltReason = `Run USD budget cap reached ($${this.spentUsd.toFixed(4)} / $${this.maxRunUsd.toFixed(2)}).`;
    this.status = "halted";
    this.emitTelemetry();
  }

  private haltNonRetryable(reason: string): void {
    this.epoch += 1;
    this.cancelInFlight();
    this.clearPlans();
    this.fatalHalt = true;
    this.budgetExceeded = false;
    this.pauseAfterCurrentPlan = false;
    this.awaitingSingleStepPlan = false;
    this.requiresHumanTakeover = true;
    this.haltReason = reason;
    this.status = "halted";
    this.emitTelemetry();
  }

  private isBudgetReached(): boolean {
    return this.spentUsd >= this.maxRunUsd - USD_EPSILON;
  }

  private isBudgetOverrun(): boolean {
    return this.spentUsd > this.maxRunUsd + USD_EPSILON;
  }

  private invalidateActiveExecution(): void {
    if (
      this.inFlight !== null ||
      this.activePlan !== null ||
      this.queuedNextPlan !== null
    ) {
      this.epoch += 1;
      this.cancelInFlight();
      this.clearPlans();
    }
    if (
      !this.paused &&
      !this.stopped &&
      !this.fatalHalt &&
      (this.status === "thinking" || this.status === "executing")
    ) {
      this.status = "idle";
      this.emitTelemetry();
    }
  }

  private clearPlans(): void {
    this.activePlan = null;
    this.queuedNextPlan = null;
  }

  private cancelInFlight(): void {
    if (this.inFlight !== null) {
      if (this.inFlight.timeoutId !== null) {
        clearTimeout(this.inFlight.timeoutId);
      }
      this.inFlight.controller.abort();
      this.inFlight = null;
    }
  }

  private discardEventsUpTo(maxSeq: number): void {
    if (maxSeq <= 0 || this.eventBuffer.length === 0) {
      return;
    }
    let keepFrom = 0;
    while (keepFrom < this.eventBuffer.length) {
      const item = this.eventBuffer[keepFrom];
      if (item !== undefined && item.seq <= maxSeq) {
        keepFrom += 1;
      } else {
        break;
      }
    }
    if (keepFrom > 0) {
      this.eventBuffer.splice(0, keepFrom);
    }
  }

  private emitTelemetry(): void {
    this.onTelemetry?.(this.getTelemetry());
  }
}
