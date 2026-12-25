import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_MAX_RUN_USD,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_STRATEGY_PROMPT,
  MAX_CONSECUTIVE_AGENT_FAILURES,
  type AgentPacingMode,
  type AgentRunStatus,
  type AgentTelemetrySnapshot,
  type PinnedAgentModel,
  type ReasoningEffort,
} from "../controllers/index.js";
import type { RunState } from "../sim/index.js";

const USD_EPSILON = 1e-9;

export type ControlMode = "human" | "agent";
export type AgentHealthCheckState = "unknown" | "checking" | "ready" | "error";

export interface AgentHealthStatus {
  readonly configured: boolean;
  readonly allowlistedModels: readonly PinnedAgentModel[];
  readonly sessionSpendUsd: number;
  readonly sessionCapUsd: number;
  readonly keyRemainingUsd?: number;
}

export interface AgentStrategyPreset {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
}

export const AGENT_STRATEGY_PRESETS: readonly AgentStrategyPreset[] =
  Object.freeze([
    {
      id: "balanced",
      label: "Balanced (Default)",
      prompt: DEFAULT_STRATEGY_PROMPT,
    },
    {
      id: "aggressive",
      label: "Aggressive Hunter",
      prompt:
        "Hunt enemies aggressively by lining up open-backed bubbles for multi-kill bounces, while staying clear of active enemy corridors and rebounding bubbles after 6 launch grace ticks.",
    },
    {
      id: "cautious",
      label: "Cautious Survival",
      prompt:
        "Prioritize Pip survival above speed: wait in safe alcoves when enemies approach, avoid narrow lanes with rebounding bubbles, and detonate dynamite only when Pip has clear escape space.",
    },
    {
      id: "pearl_combo",
      label: "PEARL & Jewels",
      prompt:
        "Prioritize safe PEARL drifters when reachable without danger, align jewels toward Jewel Fusion, and set up multi-enemy bubble pushes to build the bonus multiplier.",
    },
  ]);

export interface AgentHudStepView {
  readonly label: string;
  readonly active: boolean;
}

export interface AgentHudSnapshot {
  readonly controlMode: ControlMode;
  readonly status: AgentRunStatus;
  readonly statusLabel: string;
  readonly pacing: AgentPacingMode;
  readonly model: PinnedAgentModel;
  readonly reasoningEffort: ReasoningEffort;
  readonly strategyPrompt: string;
  readonly spendText: string;
  readonly latencyText: string;
  readonly decisionsText: string;
  readonly thoughtText: string;
  readonly planSteps: readonly AgentHudStepView[];
  readonly haltReason: string | null;
  readonly requiresHumanTakeover: boolean;
  readonly canStart: boolean;
  readonly canPauseResume: boolean;
  readonly pauseResumeLabel: string;
  readonly agentPaused: boolean;
  readonly canStep: boolean;
  readonly canStop: boolean;
  readonly canTakeOver: boolean;
  readonly maxRunUsd: number;
  readonly maxRunUsdText: string;
  readonly healthText: string;
  readonly healthConfigured: boolean | null;
}

export interface DeriveAgentHudOptions {
  readonly controlMode: ControlMode;
  readonly telemetry: AgentTelemetrySnapshot;
  readonly strategyPrompt: string;
  readonly health: AgentHealthStatus | null;
  readonly healthState: AgentHealthCheckState;
  readonly runPhase: RunState["phase"];
}

function formatAgentStatusLabel(
  controlMode: ControlMode,
  status: AgentRunStatus,
): string {
  if (controlMode === "human") {
    return "Human Control";
  }
  switch (status) {
    case "idle":
      return "Ready";
    case "thinking":
      return "Thinking…";
    case "executing":
      return "Executing";
    case "paused":
      return "Paused";
    case "halted":
      return "Halted — Take Over";
    case "stopped":
      return "Stopped";
  }
}

function isRecoverableAgentHalt(telemetry: AgentTelemetrySnapshot): boolean {
  if (telemetry.status !== "halted") {
    return true;
  }
  const isCircuitBreakerHalt =
    telemetry.consecutiveFailures >= MAX_CONSECUTIVE_AGENT_FAILURES &&
    (telemetry.haltReason?.startsWith("Paused after ") ?? false);
  if (
    isCircuitBreakerHalt &&
    telemetry.spentUsd < telemetry.maxRunUsd - USD_EPSILON
  ) {
    return true;
  }
  const budgetReached = telemetry.spentUsd >= telemetry.maxRunUsd - USD_EPSILON;
  return (
    !budgetReached &&
    (telemetry.haltReason?.startsWith("Run USD budget cap reached") ?? false)
  );
}

function formatAgentHealthText(
  health: AgentHealthStatus | null,
  healthState: AgentHealthCheckState,
): string {
  if (healthState === "checking") {
    return "BFF: Checking…";
  }
  if (healthState === "error") {
    return "BFF: Offline";
  }
  if (health === null) {
    return "BFF: Local Proxy";
  }
  if (!health.configured) {
    return "Key: Missing (OPENROUTER_API_KEY)";
  }
  const base = `Key: Ready · Session $${health.sessionSpendUsd.toFixed(2)}/$${health.sessionCapUsd.toFixed(2)}`;
  if (health.keyRemainingUsd !== undefined) {
    return `${base} · Key $${health.keyRemainingUsd.toFixed(2)} left`;
  }
  return base;
}

/** Create an initial idle AgentHudSnapshot before an Agent Run has started. */
export function createDefaultAgentHudSnapshot(): AgentHudSnapshot {
  return {
    controlMode: "human",
    status: "idle",
    statusLabel: "Human Control",
    pacing: "tactical",
    model: DEFAULT_AGENT_MODEL,
    reasoningEffort: DEFAULT_REASONING_EFFORT,
    strategyPrompt: DEFAULT_STRATEGY_PROMPT,
    spendText: `$0.0000 / $${DEFAULT_MAX_RUN_USD.toFixed(2)}`,
    latencyText: "--",
    decisionsText: "0",
    thoughtText: "No active plan yet.",
    planSteps: [],
    haltReason: null,
    requiresHumanTakeover: false,
    canStart: true,
    canPauseResume: false,
    pauseResumeLabel: "Pause",
    agentPaused: false,
    canStep: false,
    canStop: false,
    canTakeOver: false,
    maxRunUsd: DEFAULT_MAX_RUN_USD,
    maxRunUsdText: `$${DEFAULT_MAX_RUN_USD.toFixed(2)}`,
    healthText: "BFF: Local Proxy",
    healthConfigured: null,
  };
}

/** Derive a pure, immutable Agent Run HUD view-model from adapter telemetry and host state. */
export function deriveAgentHudSnapshot(
  options: DeriveAgentHudOptions,
): AgentHudSnapshot {
  const {
    controlMode,
    telemetry,
    strategyPrompt,
    health,
    healthState,
    runPhase,
  } = options;
  const isTerminalPhase = runPhase === "run_won" || runPhase === "game_over";
  const agentActive = controlMode === "agent";
  const recoverable = isRecoverableAgentHalt(telemetry);
  const agentPaused =
    agentActive &&
    (telemetry.status === "paused" || telemetry.status === "halted");

  const thoughtText =
    telemetry.thought.length > 0
      ? telemetry.thought
      : agentActive && telemetry.status === "thinking"
        ? "Waiting for model decision…"
        : "No active plan yet.";

  const planSteps: AgentHudStepView[] = telemetry.plannedActions.map(
    (step, idx) => ({
      label: `${String(idx + 1)}. ${step.action.toUpperCase()} ${step.dir} ×${String(step.amount)}`,
      active:
        agentActive &&
        telemetry.status === "executing" &&
        idx === telemetry.activeActionIndex,
    }),
  );

  return {
    controlMode,
    status: telemetry.status,
    statusLabel: formatAgentStatusLabel(controlMode, telemetry.status),
    pacing: telemetry.pacing,
    model: telemetry.model,
    reasoningEffort: telemetry.reasoningEffort,
    strategyPrompt,
    spendText: `$${telemetry.spentUsd.toFixed(4)} / $${telemetry.maxRunUsd.toFixed(2)}`,
    latencyText:
      telemetry.lastLatencyMs !== null
        ? `${String(Math.round(telemetry.lastLatencyMs))} ms`
        : "--",
    decisionsText: String(telemetry.decisionCount),
    thoughtText,
    planSteps,
    haltReason: telemetry.haltReason,
    requiresHumanTakeover: agentActive && telemetry.requiresHumanTakeover,
    canStart:
      !agentActive ||
      isTerminalPhase ||
      telemetry.status === "stopped" ||
      telemetry.status === "halted",
    canPauseResume:
      agentActive &&
      !isTerminalPhase &&
      telemetry.status !== "stopped" &&
      recoverable,
    pauseResumeLabel: agentPaused ? "Resume" : "Pause",
    agentPaused,
    canStep:
      agentActive &&
      !isTerminalPhase &&
      telemetry.status !== "stopped" &&
      recoverable,
    canStop: agentActive && telemetry.status !== "stopped",
    canTakeOver: agentActive,
    maxRunUsd: telemetry.maxRunUsd,
    maxRunUsdText: `$${telemetry.maxRunUsd.toFixed(2)}`,
    healthText: formatAgentHealthText(health, healthState),
    healthConfigured: health?.configured ?? null,
  };
}
