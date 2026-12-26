import {
  AGENT_REASONING_EFFORTS,
  MAX_STRATEGY_PROMPT_LENGTH,
  PINNED_AGENT_MODELS,
  isReasoningEffortSupported,
} from "../../controllers/index.js";
import {
  AGENT_STRATEGY_PRESETS,
  createDefaultAgentHudSnapshot,
  type AgentHudSnapshot,
} from "../agentHud.js";
import type { GameShellCallbacks } from "./contract.js";
import { blurFocusedElement, type ControlKit } from "./controlKit.js";
import {
  setAttr,
  setDisabled,
  setFlag,
  setHidden,
  setRangeValue,
  setText,
  setValue,
} from "../dom.js";
import { Drawer } from "./drawer.js";

type PlanSteps = AgentHudSnapshot["planSteps"];

function findPresetIdForPrompt(prompt: string): string {
  const trimmed = prompt.trim();
  const match = AGENT_STRATEGY_PRESETS.find(
    (preset) => preset.prompt.trim() === trimmed,
  );
  return match?.id ?? "custom";
}

function samePlanSteps(a: PlanSteps, b: PlanSteps): boolean {
  return (
    a.length === b.length &&
    a.every(
      (step, i) => step.label === b[i]?.label && step.active === b[i].active,
    )
  );
}

/** Everything an Agent Run is set up, driven and watched with. */
export class AgentDrawer {
  readonly drawer: Drawer;
  private readonly status: HTMLElement;
  private readonly health: HTMLElement;
  private readonly model: HTMLSelectElement;
  private readonly reasoning: HTMLSelectElement;
  private readonly tactical: HTMLButtonElement;
  private readonly arcade: HTMLButtonElement;
  private readonly cap: HTMLInputElement;
  private readonly capValue: HTMLElement;
  private readonly preset: HTMLSelectElement;
  private readonly prompt: HTMLTextAreaElement;
  private readonly start: HTMLButtonElement;
  private readonly pause: HTMLButtonElement;
  private readonly step: HTMLButtonElement;
  private readonly stop: HTMLButtonElement;
  private readonly takeOver: HTMLButtonElement;
  private readonly spend: HTMLElement;
  private readonly latency: HTMLElement;
  private readonly decisions: HTMLElement;
  private readonly haltReason: HTMLElement;
  private readonly thought: HTMLElement;
  private readonly planList: HTMLOListElement;
  /** The plan on screen, or null before the first update. */
  private shownPlan: PlanSteps | null = null;

  constructor(
    private readonly kit: ControlKit,
    callbacks: GameShellCallbacks,
  ) {
    this.drawer = new Drawer(kit, {
      name: "agent",
      ariaLabel: "Agent Run Controls",
      title: "Agent run",
    });

    this.status = kit.tagged(
      "div",
      "agent-status",
      "agent-status",
      "Human Control",
    );
    this.health = kit.tagged(
      "div",
      "agent-health-status",
      "agent-health",
      "BFF: Local Proxy",
    );

    this.model = kit.select(
      "agent-model",
      PINNED_AGENT_MODELS.map((id) => ({ value: id, label: id })),
      (value) => {
        const model = PINNED_AGENT_MODELS.find((id) => id === value);
        if (model !== undefined) {
          callbacks.onAgentChangeModel?.(model);
        }
      },
    );
    this.reasoning = kit.select(
      "agent-reasoning",
      AGENT_REASONING_EFFORTS.map((effort) => ({
        value: effort,
        label: effort === "none" ? "off" : effort,
      })),
      (value) => {
        const effort = AGENT_REASONING_EFFORTS.find((e) => e === value);
        if (effort !== undefined) {
          callbacks.onAgentChangeReasoning?.(effort);
        }
      },
    );

    this.tactical = kit.button("Tactical", "agent-pacing-tactical", () => {
      callbacks.onAgentChangePacing?.("tactical");
    });
    this.tactical.setAttribute("aria-pressed", "true");
    this.arcade = kit.button("Arcade Live", "agent-pacing-arcade", () => {
      callbacks.onAgentChangePacing?.("arcade_live");
    });
    this.arcade.setAttribute("aria-pressed", "false");
    const pacing = kit.el("div", "button-row");
    pacing.append(this.tactical, this.arcade);

    this.capValue = kit.tagged(
      "span",
      "agent-max-usd-value",
      "agent-cap-val",
      "$0.25",
    );
    const capHead = kit.el("div", "setting-row");
    capHead.append(kit.settingLabel("Run USD Cap"), this.capValue);
    this.cap = kit.range("agent-max-usd", {
      min: "0.05",
      max: "1.00",
      step: "0.05",
    });
    setRangeValue(this.cap, "0.25");
    const capField = this.field("label", capHead, this.cap);
    kit.onRange(capField, this.cap, (value) => {
      callbacks.onAgentChangeMaxRunUsd?.(value);
    });

    this.preset = kit.select(
      "agent-preset",
      [
        ...AGENT_STRATEGY_PRESETS.map(({ id, label }) => ({
          value: id,
          label,
        })),
        { value: "custom", label: "Custom" },
      ],
      (value) => {
        const preset = AGENT_STRATEGY_PRESETS.find(({ id }) => id === value);
        if (preset !== undefined) {
          this.prompt.value = preset.prompt;
          callbacks.onAgentChangeStrategyPrompt?.(preset.prompt);
        }
      },
      { ariaLabel: "Strategy Preset", className: "agent-preset" },
    );
    const promptHead = kit.el("div", "setting-row");
    promptHead.append(kit.settingLabel("Strategy"), this.preset);
    this.prompt = kit.tagged(
      "textarea",
      "agent-strategy-prompt",
      "agent-textarea",
    );
    this.prompt.rows = 4;
    this.prompt.maxLength = MAX_STRATEGY_PROMPT_LENGTH;
    this.prompt.setAttribute("aria-label", "Strategy Prompt");
    kit.listen(this.prompt, "input", () => {
      this.preset.value = findPresetIdForPrompt(this.prompt.value);
      callbacks.onAgentChangeStrategyPrompt?.(this.prompt.value);
    });

    this.start = kit.button("Start Agent", "agent-start", () => {
      callbacks.onAgentStart?.();
    });
    this.pause = kit.button("Pause", "agent-pause", () => {
      callbacks.onAgentPauseToggle?.();
    });
    this.pause.setAttribute("aria-pressed", "false");
    this.step = kit.button("Step", "agent-step", () => {
      callbacks.onAgentStep?.();
    });
    this.stop = kit.button("Stop", "agent-stop", () => {
      callbacks.onAgentStop?.();
    });
    const controls = kit.el("div", "button-row");
    controls.append(this.start, this.pause, this.step, this.stop);
    this.takeOver = kit.button(
      "Take Over (Human)",
      "agent-takeover",
      () => {
        blurFocusedElement(kit.doc);
        callbacks.onAgentTakeOver?.();
      },
      "agent-takeover",
    );

    const metric = (testId: string, initial: string): HTMLElement =>
      kit.tagged("span", testId, "agent-metric", initial);
    this.spend = metric("agent-spend", "$0.0000 / $0.25");
    this.latency = metric("agent-latency", "--");
    this.decisions = metric("agent-decisions", "0");
    const metrics = kit.el("div", "agent-metrics");
    metrics.append(this.spend, this.latency, this.decisions);
    this.haltReason = kit.tagged("div", "agent-halt-reason", "agent-halt");
    this.haltReason.hidden = true;
    this.thought = kit.tagged("div", "agent-thought", "agent-thought");
    this.planList = kit.tagged("ol", "agent-plan-list", "agent-plan-list");
    const telemetry = kit.el("div", "agent-telemetry");
    telemetry.append(
      metrics,
      this.haltReason,
      kit.settingLabel("Thought"),
      this.thought,
      kit.settingLabel("Active plan"),
      this.planList,
    );

    this.drawer.panel.append(
      this.status,
      this.health,
      this.field("label", kit.settingLabel("Model"), this.model),
      this.field("label", kit.settingLabel("Reasoning"), this.reasoning),
      this.field("div", kit.settingLabel("Pacing"), pacing),
      capField,
      this.field("div", promptHead, this.prompt),
      controls,
      this.takeOver,
      telemetry,
    );
    this.update(createDefaultAgentHudSnapshot());
  }

  update(snapshot: AgentHudSnapshot): void {
    setText(this.status, snapshot.statusLabel);
    setAttr(this.status, "data-agent-status", snapshot.status);
    setText(this.health, snapshot.healthText);
    this.health.classList.toggle(
      "agent-health--warn",
      snapshot.healthConfigured === false,
    );

    setValue(this.model, snapshot.model);
    for (const [i, effort] of AGENT_REASONING_EFFORTS.entries()) {
      const option = this.reasoning.options[i];
      if (option !== undefined) {
        setDisabled(
          option,
          !isReasoningEffortSupported(snapshot.model, effort),
        );
      }
    }
    setValue(this.reasoning, snapshot.reasoningEffort);
    setFlag(this.tactical, "aria-pressed", snapshot.pacing === "tactical");
    setFlag(this.arcade, "aria-pressed", snapshot.pacing === "arcade_live");
    setRangeValue(this.cap, snapshot.maxRunUsd.toFixed(2));
    setText(this.capValue, snapshot.maxRunUsdText);

    // Never change the prompt under the player's cursor.
    if (this.kit.doc.activeElement !== this.prompt) {
      setValue(this.prompt, snapshot.strategyPrompt);
    }
    setValue(this.preset, findPresetIdForPrompt(this.prompt.value));

    setDisabled(this.start, !snapshot.canStart);
    setDisabled(this.pause, !snapshot.canPauseResume);
    setText(this.pause, snapshot.pauseResumeLabel);
    setFlag(this.pause, "aria-pressed", snapshot.agentPaused);
    setDisabled(this.step, !snapshot.canStep);
    setDisabled(this.stop, !snapshot.canStop);
    setDisabled(this.takeOver, !snapshot.canTakeOver);
    this.takeOver.classList.toggle(
      "agent-takeover--alert",
      snapshot.requiresHumanTakeover,
    );

    setText(this.spend, snapshot.spendText);
    setText(this.latency, snapshot.latencyText);
    setText(this.decisions, snapshot.decisionsText);
    setHidden(this.haltReason, snapshot.haltReason === null);
    setText(this.haltReason, snapshot.haltReason ?? "");
    setText(this.thought, snapshot.thoughtText);
    this.showPlan(snapshot.planSteps);
  }

  private showPlan(steps: PlanSteps): void {
    if (this.shownPlan !== null && samePlanSteps(this.shownPlan, steps)) {
      return;
    }
    this.shownPlan = steps.map(({ label, active }) => ({ label, active }));
    const stepClass = "agent-plan-step";
    const items = steps.map(({ label, active }) =>
      this.kit.el(
        "li",
        active ? `${stepClass} ${stepClass}--active` : stepClass,
        label,
      ),
    );
    if (items.length === 0) {
      const emptyClass = "agent-plan-empty";
      items.push(this.kit.el("li", emptyClass, "No planned actions"));
    }
    this.planList.replaceChildren(...items);
  }

  private field<K extends "label" | "div">(
    tag: K,
    head: HTMLElement,
    control: HTMLElement,
  ): HTMLElementTagNameMap[K] {
    const field = this.kit.el(tag, "agent-field");
    field.append(head, control);
    return field;
  }
}
