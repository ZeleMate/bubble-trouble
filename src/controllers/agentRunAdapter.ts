import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_REQUEST_TIMEOUT_MS,
  MAX_CONSECUTIVE_AGENT_FAILURES,
  NEUTRAL_WAIT_PLAN,
  parseAgentPlan,
  resolveReasoningEffort,
  type AgentPlan,
  type AgentPlanStep,
  type PinnedAgentModel,
  type ReasoningEffort,
} from "./agentPlanSchema.js";
import { EventLog } from "./agentRun/eventLog.js";
import { PlanQueue } from "./agentRun/planQueue.js";
import { RunBudget } from "./agentRun/runBudget.js";
import type {
  AgentPlanRequest,
  AgentPlanResult,
  AgentTransport,
} from "./agentTransport.js";
import { serializeArenaSnapshot } from "./arenaSnapshot.js";
import { positiveIntOr } from "./positiveInt.js";
import { sanitizeStrategyPrompt } from "./promptBuilder.js";
import type {
  InputController,
  Intent,
  PollIntentResult,
  RulesConfig,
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

interface InFlightRequest {
  /** Which Run asked. An answer that comes after that Run ended is ignored. */
  readonly run: number;
  readonly eventMark: number;
  readonly rules: RulesConfig;
  readonly controller: AbortController;
  readonly timeoutId: ReturnType<typeof setTimeout>;
}

const NEUTRAL_INTENT: Intent = Object.freeze({ move: null, push: false });
const WAITING: PollIntentResult = Object.freeze({ kind: "waiting" });
const DEFAULT_PREFETCH_THRESHOLD_TICKS = 12;

/** After these events the current Plan no longer fits the Arena. */
const PLAN_ENDING_EVENTS: ReadonlySet<SimEvent["type"]> = new Set([
  "pipDied",
  "levelCleared",
  "runWon",
  "gameOver",
]);

/**
 * Lets a model play: asks the transport for Plans and plays them one Intent per Tick, without
 * any tactics of its own. In Tactical pacing the Run waits while the model thinks. In Arcade
 * Live it goes on, and the next Plan is asked for before the current one ends.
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

  private readonly budget: RunBudget;
  private readonly plans = new PlanQueue();
  private readonly eventLog = new EventLog();

  private run = 0;
  private status: AgentRunStatus = "idle";
  private paused = false;
  private stopped = false;
  /** Set while playing one Decision: first its Plan is awaited, then it is played. */
  private singleStep: "awaiting_plan" | "playing" | null = null;
  /** A budget halt ends when the limit is raised. A fatal one needs a new Run. */
  private halt: "budget" | "fatal" | null = null;
  private requiresHumanTakeover = false;
  private haltReason: string | null = null;

  private lastLatencyMs: number | null = null;
  private consecutiveFailures = 0;
  private decisionCount = 0;

  private inFlight: InFlightRequest | null = null;
  private pendingDecision: Promise<void> = Promise.resolve();
  private lastLevelIndex: number | null = null;

  constructor(options: AgentRunAdapterOptions) {
    this.transport = options.transport;
    this.model = options.model ?? DEFAULT_AGENT_MODEL;
    this.reasoningEffort = options.reasoningEffort ?? DEFAULT_REASONING_EFFORT;
    this.strategyPrompt = sanitizeStrategyPrompt(options.strategyPrompt);
    this.pacing = options.pacing ?? "tactical";
    this.budget = new RunBudget(options.maxRunUsd);
    this.requestTimeoutMs = positiveIntOr(
      options.requestTimeoutMs,
      DEFAULT_REQUEST_TIMEOUT_MS,
    );
    this.prefetchThresholdTicks = positiveIntOr(
      options.prefetchThresholdTicks,
      DEFAULT_PREFETCH_THRESHOLD_TICKS,
    );
    this.maxConsecutiveFailures = positiveIntOr(
      options.maxConsecutiveFailures,
      MAX_CONSECUTIVE_AGENT_FAILURES,
    );
    this.onTelemetry = options.onTelemetry;
  }

  start(state: Readonly<RunState>): void {
    this.run += 1;
    this.cancelInFlight();
    this.plans.reset();
    this.eventLog.clear();
    this.budget.reset();

    this.status = "idle";
    this.paused = false;
    this.stopped = false;
    this.singleStep = null;
    this.halt = null;
    this.clearFailures();
    this.lastLatencyMs = null;
    this.decisionCount = 0;
    this.lastLevelIndex = state.levelIndex;
    this.emitTelemetry();
  }

  dispose(): void {
    this.stop();
  }

  /** Tell the model about these with its next request. */
  recordSimEvents(events: readonly SimEvent[]): void {
    this.eventLog.record(events);
    if (events.some((event) => PLAN_ENDING_EVENTS.has(event.type))) {
      this.abandonPlans();
    }
  }

  pause(): void {
    if (this.stopped) return;
    this.paused = true;
    this.singleStep = null;
    this.cancelInFlight();
    if (this.status !== "halted") this.status = "paused";
    this.emitTelemetry();
  }

  resume(): void {
    if (this.stopped || !this.liftBudgetHalt()) return;
    this.singleStep = null;
    this.continueRun();
  }

  /** Play one Decision, or what is left of the current one, and then pause. */
  stepDecision(): void {
    if (this.stopped || !this.liftBudgetHalt()) return;
    this.plans.advance();
    if (this.plans.isPlaying) {
      this.cancelInFlight();
      this.singleStep = "playing";
    } else {
      this.singleStep = "awaiting_plan";
    }
    this.continueRun();
  }

  stop(): void {
    if (this.stopped) return;
    this.run += 1;
    this.stopped = true;
    this.paused = false;
    this.singleStep = null;
    this.cancelInFlight();
    this.plans.clear();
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
    this.budget.maxUsd = maxRunUsd;
    this.emitTelemetry();
  }

  getTelemetry(): AgentTelemetrySnapshot {
    const { thought, actions, actionIndex } = this.plans.shown;
    return {
      status: this.status,
      pacing: this.pacing,
      model: this.model,
      reasoningEffort: resolveReasoningEffort(this.model, this.reasoningEffort),
      thought,
      plannedActions: actions,
      activeActionIndex: actionIndex,
      queuedIntentsRemaining: this.plans.remainingTicks,
      spentUsd: this.budget.spentUsd,
      maxRunUsd: this.budget.maxUsd,
      lastLatencyMs: this.lastLatencyMs,
      consecutiveFailures: this.consecutiveFailures,
      decisionCount: this.decisionCount,
      haltReason: this.haltReason,
      requiresHumanTakeover: this.requiresHumanTakeover,
    };
  }

  /** Resolves when the current request, if any, has been answered and handled. */
  async waitForPendingDecision(): Promise<void> {
    if (this.inFlight !== null) await this.pendingDecision;
  }

  pollIntent(
    state: Readonly<RunState>,
    tick: number = state.tick,
  ): PollIntentResult {
    if (this.paused || this.stopped || this.halt !== null || tick < 0) {
      return WAITING;
    }

    if (
      this.lastLevelIndex !== null &&
      state.levelIndex !== this.lastLevelIndex
    ) {
      this.abandonPlans();
      this.eventLog.clear();
    }
    this.lastLevelIndex = state.levelIndex;

    if (state.phase !== "playing") {
      this.abandonPlans();
      return { kind: "intent", intent: NEUTRAL_INTENT };
    }

    if (this.singleStep === "playing" && !this.plans.isPlaying) {
      this.plans.clear();
      this.pause();
      return WAITING;
    }

    return this.pacing === "tactical"
      ? this.pollTactical(state)
      : this.pollArcadeLive(state);
  }

  private pollTactical(state: Readonly<RunState>): PollIntentResult {
    const intent = this.takePlannedIntent();
    if (intent !== null) return { kind: "intent", intent };
    this.requestPlanUnlessBusy(state);
    return WAITING;
  }

  private pollArcadeLive(state: Readonly<RunState>): PollIntentResult {
    if (
      this.plans.remainingTicks <= this.prefetchThresholdTicks &&
      !this.plans.hasNext &&
      this.singleStep === null &&
      !this.budget.isUsedUp
    ) {
      this.requestPlanUnlessBusy(state);
    }

    const intent = this.takePlannedIntent();
    if (intent !== null) return { kind: "intent", intent };
    this.requestPlanUnlessBusy(state);
    return this.halt === null
      ? { kind: "intent", intent: NEUTRAL_INTENT }
      : WAITING;
  }

  private takePlannedIntent(): Intent | null {
    const taken = this.plans.take();
    if (taken === null) return null;
    const wasExecuting = this.status === "executing";
    this.status = "executing";
    if (taken.isNewAction || !wasExecuting) this.emitTelemetry();
    return taken.intent;
  }

  private requestPlanUnlessBusy(state: Readonly<RunState>): void {
    if (this.inFlight !== null) return;
    if (this.budget.isUsedUp) {
      this.haltForBudget();
      return;
    }

    const { events, mark } = this.eventLog.unseen();
    const request: AgentPlanRequest = {
      model: this.model,
      reasoningEffort: resolveReasoningEffort(this.model, this.reasoningEffort),
      strategyPrompt: this.strategyPrompt,
      snapshot: serializeArenaSnapshot(state, events),
      maxRunUsd: this.budget.remainingUsd,
    };
    const controller = new AbortController();
    const entry: InFlightRequest = {
      run: this.run,
      eventMark: mark,
      rules: state.rules,
      controller,
      timeoutId: setTimeout(() => {
        controller.abort();
      }, this.requestTimeoutMs),
    };
    this.inFlight = entry;

    if (!this.plans.isPlaying) {
      this.status = "thinking";
      this.emitTelemetry();
    }
    this.pendingDecision = this.decide(entry, request);
  }

  private async decide(
    entry: InFlightRequest,
    request: AgentPlanRequest,
  ): Promise<void> {
    let result: AgentPlanResult;
    try {
      result = await this.transport.requestPlan(
        request,
        entry.controller.signal,
      );
    } catch (err) {
      result = {
        ok: false,
        retryable: true,
        reason: err instanceof Error ? err.message : "Agent transport failed.",
      };
    }
    clearTimeout(entry.timeoutId);

    const wasCancelled = this.inFlight !== entry;
    if (!wasCancelled) this.inFlight = null;
    if (entry.run !== this.run) return;

    // A cancelled request may still cost money, and that counts towards the limit.
    const spentBefore = this.budget.spentUsd;
    const hasCost = result.ok || result.costUsd !== undefined;
    if (hasCost && !this.budget.charge(result.costUsd)) {
      this.haltRun("fatal", "Invalid agent cost metadata.");
    } else if (this.budget.isExceeded) {
      this.haltForBudget();
    } else if (!wasCancelled) {
      this.applyResult(entry, result);
    } else if (this.budget.spentUsd > spentBefore) {
      this.emitTelemetry();
    }
  }

  private applyResult(entry: InFlightRequest, result: AgentPlanResult): void {
    if (!result.ok) {
      if (result.retryable) this.recordFailure(entry, result.reason);
      else this.haltRun("fatal", result.reason);
      return;
    }
    const parsed = parseAgentPlan(result.plan);
    if (!parsed.ok) {
      this.recordFailure(entry, parsed.reason);
      return;
    }

    this.clearFailures();
    this.decisionCount += 1;
    this.lastLatencyMs = Number.isFinite(result.latencyMs)
      ? Math.max(0, result.latencyMs)
      : null;
    this.eventLog.forget(entry.eventMark);
    this.addPlan(entry, parsed.plan);
  }

  /** Wait a moment and ask again, or give up after too many failures in a row. */
  private recordFailure(entry: InFlightRequest, reason: string): void {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures < this.maxConsecutiveFailures) {
      this.haltReason = reason;
      this.addPlan(entry, NEUTRAL_WAIT_PLAN);
      return;
    }
    this.paused = true;
    this.showHalt(
      `Paused after ${String(this.consecutiveFailures)} consecutive agent failures: ${reason}`,
    );
  }

  private addPlan({ rules }: InFlightRequest, plan: AgentPlan): void {
    if (this.singleStep !== null) this.singleStep = "playing";
    if (!this.plans.isPlaying) this.status = "executing";
    this.plans.add(plan, rules);
    this.emitTelemetry();
  }

  private haltForBudget(): void {
    const { spentUsd, maxUsd } = this.budget;
    this.haltRun(
      "budget",
      `Run USD budget cap reached ($${spentUsd.toFixed(4)} / $${maxUsd.toFixed(2)}).`,
    );
  }

  private haltRun(halt: "budget" | "fatal", reason: string): void {
    if (this.halt === "fatal") {
      // The first reason is the one to show, but the cost may be new.
      this.emitTelemetry();
      return;
    }
    this.cancelInFlight();
    this.halt = halt;
    this.showHalt(reason);
  }

  private showHalt(reason: string): void {
    this.plans.clear();
    this.singleStep = null;
    this.status = "halted";
    this.requiresHumanTakeover = true;
    this.haltReason = reason;
    this.emitTelemetry();
  }

  /** False while the Run must stay halted. */
  private liftBudgetHalt(): boolean {
    if (this.halt === "fatal") return false;
    if (this.halt === "budget" && this.budget.isUsedUp) return false;
    this.halt = null;
    return true;
  }

  private continueRun(): void {
    this.paused = false;
    this.clearFailures();
    if (this.plans.isPlaying) this.status = "executing";
    else this.status = this.inFlight !== null ? "thinking" : "idle";
    this.emitTelemetry();
  }

  private clearFailures(): void {
    this.consecutiveFailures = 0;
    this.requiresHumanTakeover = false;
    this.haltReason = null;
  }

  /** The Arena has changed too much for the current Plan and for the one being made. */
  private abandonPlans(): void {
    this.cancelInFlight();
    this.plans.clear();
    if (this.status === "thinking" || this.status === "executing") {
      this.status = "idle";
      this.emitTelemetry();
    }
  }

  private cancelInFlight(): void {
    if (this.inFlight === null) return;
    clearTimeout(this.inFlight.timeoutId);
    this.inFlight.controller.abort();
    this.inFlight = null;
  }

  private emitTelemetry(): void {
    this.onTelemetry?.(this.getTelemetry());
  }
}
