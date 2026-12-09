import type { AgentPlan } from "../../src/index.js";

/**
 * Scripted Agent Plans that clear classic-01 from its start without losing a life.
 * Golden Replay 08 is recorded from them and the eval bridge test plays them, so a
 * new classic-01 layout needs new Plans in this one place only.
 */
export const CLASSIC_01_AGENT_PLANS: readonly AgentPlan[] = [
  {
    thought: "Navigate to (7, 7) and push left.",
    actions: [
      { action: "move", dir: "up", amount: 3 },
      { action: "push", dir: "left", amount: 9 },
    ],
  },
  {
    thought: "Navigate to (7, 5) and push right.",
    actions: [
      { action: "move", dir: "up", amount: 2 },
      { action: "push", dir: "right", amount: 9 },
    ],
  },
  {
    thought: "Navigate to (6, 3) and push left.",
    actions: [
      { action: "move", dir: "up", amount: 2 },
      { action: "move", dir: "left", amount: 1 },
      { action: "push", dir: "left", amount: 9 },
    ],
  },
  {
    thought: "Navigate to (6, 2) and push up.",
    actions: [
      { action: "move", dir: "up", amount: 1 },
      { action: "push", dir: "up", amount: 9 },
      { action: "wait", dir: "none", amount: 30 },
    ],
  },
];
