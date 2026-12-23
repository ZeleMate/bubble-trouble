import type { Intent, RulesConfig } from "../../sim/index.js";
import {
  NEUTRAL_WAIT_PLAN,
  compileAgentPlanWithSteps,
  type AgentPlan,
  type AgentPlanStep,
  type CompiledAgentIntent,
} from "../agentPlanSchema.js";

interface QueuedPlan {
  readonly plan: AgentPlan;
  readonly intents: readonly CompiledAgentIntent[];
}

/** The Plan that the player sees. It stays visible after its last Tick. */
export interface ShownPlan {
  readonly thought: string;
  readonly actions: readonly AgentPlanStep[];
  readonly actionIndex: number;
}

export interface TakenIntent {
  readonly intent: Intent;
  /** True when the player should now see another Plan or another action of it. */
  readonly isNewAction: boolean;
}

const NOTHING_SHOWN: ShownPlan = { thought: "", actions: [], actionIndex: 0 };

/** The Plan being played, one Intent per Tick, and at most one that waits behind it. */
export class PlanQueue {
  private current: QueuedPlan | null = null;
  private next: QueuedPlan | null = null;
  private cursor = 0;
  private shownPlan = NOTHING_SHOWN;

  get shown(): ShownPlan {
    return this.shownPlan;
  }

  get isPlaying(): boolean {
    return this.remainingInCurrent > 0;
  }

  get hasNext(): boolean {
    return this.next !== null;
  }

  get remainingTicks(): number {
    return this.remainingInCurrent + (this.next?.intents.length ?? 0);
  }

  private get remainingInCurrent(): number {
    return (this.current?.intents.length ?? 0) - this.cursor;
  }

  /** Play this Plan now, or after the current one. */
  add(
    plan: AgentPlan,
    rules: Pick<RulesConfig, "tickRateHz" | "pipSpeed">,
  ): void {
    const queued = { plan, intents: compileAgentPlanWithSteps(plan, rules) };
    if (this.isPlaying) this.next = queued;
    else this.play(queued);
  }

  /**
   * Make sure that a Decision of the model comes next, not the wait that stands in for one
   * that failed. False when there is none to play.
   */
  prepareDecision(): boolean {
    if (this.next?.plan === NEUTRAL_WAIT_PLAN) this.next = null;
    if (this.current?.plan === NEUTRAL_WAIT_PLAN) this.current = null;
    if (this.current === null) this.cursor = 0;
    this.advance();
    return this.isPlaying;
  }

  /** The Intent for this Tick, or null when there is no Plan left to play. */
  take(): TakenIntent | null {
    let isNewAction = this.advance();
    const entry = this.current?.intents[this.cursor];
    if (entry === undefined) return null;

    this.cursor += 1;
    if (entry.stepIndex !== this.shownPlan.actionIndex) {
      this.shownPlan = { ...this.shownPlan, actionIndex: entry.stepIndex };
      isNewAction = true;
    }
    return { intent: entry.intent, isNewAction };
  }

  /** Stop playing. The last Plan stays visible. */
  clear(): void {
    this.current = null;
    this.next = null;
    this.cursor = 0;
  }

  reset(): void {
    this.clear();
    this.shownPlan = NOTHING_SHOWN;
  }

  /** Go on to the waiting Plan if the current one is over. True when that happened. */
  private advance(): boolean {
    if (this.isPlaying || this.next === null) return false;
    this.play(this.next);
    this.next = null;
    return true;
  }

  private play(queued: QueuedPlan): void {
    this.current = queued;
    this.cursor = 0;
    this.shownPlan = {
      thought: queued.plan.thought,
      actions: queued.plan.actions,
      actionIndex: 0,
    };
  }
}
