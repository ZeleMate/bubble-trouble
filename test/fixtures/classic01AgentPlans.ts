import type { AgentPlan } from "../../src/index.js";

/**
 * Scripted Agent Plans that clear classic-01 from its start without losing a life.
 * Golden Replay 08 is recorded from them and the eval bridge test plays them, so a
 * new classic-01 layout needs new Plans in this one place only.
 */
export const CLASSIC_01_AGENT_PLANS: readonly AgentPlan[] = [
  {
    thought: "Walk to (3, 6) and push the Bubble above.",
    actions: [
      { action: "move", dir: "up", amount: 2 },
      { action: "move", dir: "left", amount: 2 },
      { action: "move", dir: "up", amount: 2 },
      { action: "move", dir: "left", amount: 2 },
      { action: "push", dir: "up", amount: 9 },
      { action: "wait", dir: "none", amount: 30 },
    ],
  },
  {
    thought: "Walk to (7, 2) and push the Bubble below.",
    actions: [
      { action: "move", dir: "left", amount: 3 },
      { action: "move", dir: "up", amount: 2 },
      { action: "move", dir: "right", amount: 2 },
      { action: "move", dir: "up", amount: 2 },
      { action: "move", dir: "right", amount: 5 },
      { action: "push", dir: "down", amount: 9 },
      { action: "wait", dir: "none", amount: 30 },
    ],
  },
  {
    thought: "Walk to (10, 4) and push the Bubble on the right.",
    actions: [
      { action: "move", dir: "right", amount: 2 },
      { action: "move", dir: "down", amount: 2 },
      { action: "move", dir: "right", amount: 1 },
      { action: "push", dir: "right", amount: 9 },
      { action: "wait", dir: "none", amount: 30 },
    ],
  },
];
