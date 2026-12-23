import {
  DIR_DELTA,
  isWalkableCell,
  type EnemyState,
  type RunState,
  type SimEvent,
} from "../sim/index.js";

/** Vivid 1996 arcade 5-pointed star scatter palette. */
export const SCATTER_STAR_COLORS = Object.freeze([
  "#FF384B",
  "#2CEEFF",
  "#FF3EA5",
  "#5EFF4A",
  "#FFD426",
] as const);

/** How many tiles away an Enemy sees a sliding Bubble coming. */
export const DREAD_TILES = 7;

/** Beats of the party after a win, in seconds. */
export const PARTY_BEAT_SEC = 0.5;

/** First a crushed Enemy flattens, then it flies off and tumbles away. */
export const KNOCKOUT_SPLAT_SEC = 0.11;
export const KNOCKOUT_DURATION_SEC = 1.05;

/** How long Pip cheers for a big moment, and how many spins come with it. */
export interface CheerSpec {
  readonly durationSec: number;
  readonly spins: number;
}

/** The cheer triggered by a simulation event, or null if the moment is ordinary. */
export function cheerSpecForEvent(event: SimEvent): CheerSpec | null {
  switch (event.type) {
    case "enemyCrushed": {
      const { comboCount, bounces } = event;
      const feat = Math.min(4, comboCount + bounces);
      return {
        durationSec: 0.5 + feat * 0.18,
        spins: comboCount >= 4 ? 2 : feat >= 2 ? 1 : 0,
      };
    }
    case "jewelFused":
      return { durationSec: 1.4, spins: 2 };
    case "bossDamaged":
      return { durationSec: 0.9, spins: 1 };
    case "drifterCollected":
      return {
        durationSec: event.pearlCompleted === true ? 1.4 : 0.6,
        spins: event.pearlCompleted === true ? 2 : 1,
      };
    default:
      return null;
  }
}

/** 0 to 1: how sure an active Enemy is that a sliding Bubble is about to flatten it. */
export function enemyDread(
  enemy: EnemyState,
  state: Readonly<RunState>,
): number {
  let dread = 0;
  const boss =
    state.arena.boss !== undefined && state.arena.boss.hp > 0
      ? state.arena.boss
      : undefined;
  for (const bubble of state.arena.bubbles.sliding) {
    const step = DIR_DELTA[bubble.dir];
    const dx = enemy.x - bubble.x;
    const dy = enemy.y - bubble.y;
    const ahead = dx * step.x + dy * step.y;
    const aside = Math.abs(dx * step.y) + Math.abs(dy * step.x);
    if (ahead <= 0 || ahead > DREAD_TILES || aside > 0.6) {
      continue;
    }
    let blocked = false;
    for (let i = 1; i < Math.round(ahead) && !blocked; i += 1) {
      const x = Math.round(bubble.x + step.x * i);
      const y = Math.round(bubble.y + step.y * i);
      blocked = !isWalkableCell(
        state.arena.walls,
        state.arena.bubbles.resting,
        x,
        y,
        boss,
      );
    }
    if (!blocked) {
      dread = Math.max(dread, 1 - (ahead - 1) / DREAD_TILES);
    }
  }
  return dread;
}
