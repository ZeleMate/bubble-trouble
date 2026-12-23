import { z } from "zod";
import {
  AgentRunAdapter,
  DEFAULT_STRATEGY_PROMPT,
  PinnedAgentModelSchema,
  type AgentTelemetrySnapshot,
  type AgentTransport,
} from "../../controllers/index.js";
import type { RunState } from "../../sim/index.js";
import {
  deriveAgentHudSnapshot,
  type AgentHealthCheckState,
  type AgentHealthStatus,
  type AgentHudSnapshot,
  type ControlMode,
} from "../hudState.js";
import type { HostFetch } from "./browserEnvironment.js";

const AgentHealthStatusSchema = z.object({
  configured: z.boolean(),
  allowlistedModels: z.array(PinnedAgentModelSchema),
  sessionSpendUsd: z.number().min(0),
  sessionCapUsd: z.number().positive(),
  keyRemainingUsd: z.number().min(0).optional(),
});

export interface AgentSessionConfig {
  readonly transport: AgentTransport;
  /** Where to ask for the proxy's health, or null to never ask. */
  readonly health: {
    readonly endpoint: string;
    readonly fetchImpl: HostFetch;
  } | null;
  /** Telemetry can arrive at any time, also between two Ticks of a Frame. */
  readonly onTelemetry: () => void;
  readonly onHealthChange: () => void;
}

/** Who drives the Run, human or Agent, and everything the Agent Run drawer shows about it. */
export class AgentSession {
  /** Model, pacing and budget settings go straight to the adapter. */
  readonly adapter: AgentRunAdapter;
  private mode: ControlMode = "human";
  private lastTelemetry: AgentTelemetrySnapshot;
  private strategyPrompt = DEFAULT_STRATEGY_PROMPT;
  private health: AgentHealthStatus | null = null;
  private healthState: AgentHealthCheckState = "unknown";
  private healthRequest: AbortController | null = null;
  private disposed = false;

  constructor(private readonly config: AgentSessionConfig) {
    this.adapter = new AgentRunAdapter({
      transport: config.transport,
      strategyPrompt: this.strategyPrompt,
      onTelemetry: (telemetry) => {
        this.lastTelemetry = telemetry;
        config.onTelemetry();
      },
    });
    this.lastTelemetry = this.adapter.getTelemetry();
  }

  get controlMode(): ControlMode {
    return this.mode;
  }

  get inControl(): boolean {
    return this.mode === "agent";
  }

  get telemetry(): AgentTelemetrySnapshot {
    return this.lastTelemetry;
  }

  /** The Arena stands still because the Agent is thinking. */
  get holdsTheRun(): boolean {
    return (
      this.inControl &&
      this.lastTelemetry.pacing === "tactical" &&
      this.lastTelemetry.status === "thinking"
    );
  }

  hudSnapshot(runPhase: RunState["phase"]): AgentHudSnapshot {
    return deriveAgentHudSnapshot({
      controlMode: this.mode,
      telemetry: this.lastTelemetry,
      strategyPrompt: this.strategyPrompt,
      health: this.health,
      healthState: this.healthState,
      runPhase,
    });
  }

  setStrategyPrompt(prompt: string): void {
    this.strategyPrompt = prompt;
    this.adapter.setStrategyPrompt(prompt);
  }

  /** Hand the controls to the Agent. It starts to think at the next beginRun(). */
  engage(): void {
    this.mode = "agent";
  }

  /** Let the Agent play on from this state, if it has the controls. */
  beginRun(state: Readonly<RunState>): void {
    if (this.inControl) {
      this.adapter.start(state);
      this.lastTelemetry = this.adapter.getTelemetry();
    }
  }

  /** Give the controls back to the human. */
  release(): void {
    if (this.inControl) {
      this.adapter.stop();
      this.lastTelemetry = this.adapter.getTelemetry();
      this.mode = "human";
    }
  }

  /** Ask the proxy for its health. A newer request replaces one that is still running. */
  async refreshHealth(): Promise<AgentHealthStatus | null> {
    if (this.disposed || this.config.health === null) {
      return this.health;
    }
    this.healthRequest?.abort();
    const request = new AbortController();
    this.healthRequest = request;
    this.setHealthState("checking");

    const health = await this.fetchHealth(this.config.health, request.signal);
    if (!request.signal.aborted) {
      this.healthRequest = null;
      this.health = health ?? this.health;
      this.setHealthState(health === null ? "error" : "ready");
    }
    return this.health;
  }

  dispose(): void {
    this.disposed = true;
    this.healthRequest?.abort();
    this.healthRequest = null;
    this.adapter.dispose();
  }

  private async fetchHealth(
    source: NonNullable<AgentSessionConfig["health"]>,
    signal: AbortSignal,
  ): Promise<AgentHealthStatus | null> {
    try {
      const response = await source.fetchImpl(source.endpoint, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal,
      });
      if (!response.ok) {
        return null;
      }
      const parsed = AgentHealthStatusSchema.safeParse(await response.json());
      if (!parsed.success) {
        return null;
      }
      const { keyRemainingUsd, ...rest } = parsed.data;
      return keyRemainingUsd === undefined
        ? rest
        : { ...rest, keyRemainingUsd };
    } catch {
      return null;
    }
  }

  private setHealthState(state: AgentHealthCheckState): void {
    this.healthState = state;
    this.config.onHealthChange();
  }
}
