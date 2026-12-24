import { hashRunState, type RunState, type SimEvent } from "../../sim/index.js";
import type { PlanRun } from "./planRun.js";
import {
  MAX_RETURNED_EVENTS,
  type BridgeStateSummary,
  type PlanOutcome,
  type ReturnedEvents,
} from "./protocol.js";

function countRemainingEnemies({ arena }: RunState): number {
  return arena.enemies.filter((enemy) => enemy.state !== "eliminated").length;
}

export function summarizeState(state: RunState): BridgeStateSummary {
  const { arena } = state;
  return {
    levelId: state.levelId,
    mode: state.mode,
    phase: state.phase,
    tick: state.tick,
    score: state.score,
    lives: state.lives,
    bonusMultiplier: state.bonusMultiplier,
    enemiesRemaining: countRemainingEnemies(state),
    bossHp: arena.boss?.hp ?? null,
    levelTicksRemaining: arena.levelTicksRemaining,
    pipAlive: arena.pip.alive,
    pipX: Number(arena.pip.x.toFixed(3)),
    pipY: Number(arena.pip.y.toFixed(3)),
    stateHash: hashRunState(state),
  };
}

/** `pipMoved` occurs in almost every Tick and says little. */
export function withoutMoves(events: readonly SimEvent[]): SimEvent[] {
  return events.filter((event) => event.type !== "pipMoved");
}

/** Keep a response small: first the moves are left out, and then the oldest events. */
export function boundEvents(events: readonly SimEvent[]): ReturnedEvents {
  return events.length <= MAX_RETURNED_EVENTS
    ? { events, eventsTruncated: false }
    : {
        events: withoutMoves(events).slice(-MAX_RETURNED_EVENTS),
        eventsTruncated: true,
      };
}

/** Say what a Plan achieved, from the state before it and the Run after it. */
export function describeOutcome(before: RunState, run: PlanRun): PlanOutcome {
  const { state: after, events } = run;
  const count = (type: SimEvent["type"]): number =>
    events.filter((event) => event.type === type).length;
  const { phase } = after;
  const pipDied = count("pipDied") > 0;
  return {
    executedTicks: run.executedTicks,
    survived: !pipDied && phase !== "game_over",
    pipDied,
    kills: count("enemyCrushed"),
    enemiesTrapped: count("enemyTrapped"),
    bossDamaged: count("bossDamaged"),
    bossDefeated: count("bossDefeated") > 0,
    bubblesPushed: count("bubblePushed"),
    blockedPushes: count("bubblePushBlocked"),
    bubblesPopped: count("bubblePopped"),
    dynamitesLit: count("dynamiteFuseLit"),
    dynamitesDetonated: count("dynamiteDetonated"),
    jewelsFused: count("jewelFused"),
    driftersCollected: count("drifterCollected"),
    scoreDelta: after.score - before.score,
    livesDelta: after.lives - before.lives,
    enemiesRemainingBefore: countRemainingEnemies(before),
    enemiesRemainingAfter: countRemainingEnemies(after),
    outcomePhase: phase,
    levelCleared:
      count("levelCleared") > 0 ||
      phase === "level_clear" ||
      phase === "run_won",
    runWon: phase === "run_won",
    gameOver: phase === "game_over",
  };
}
