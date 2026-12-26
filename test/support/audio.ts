import type { AudioStatus, AudioSyncState } from "../../src/audio/audioSink.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  type MusicTrackId,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";

/** Nothing special is going on in the host. */
export const LIVE: AudioStatus = { paused: false, simSpeedMultiplier: 1 };

/** Plain play, as the planners behind an AudioSink get it. */
export const PLAYING_SYNC: AudioSyncState = {
  ...LIVE,
  phase: "playing",
  musicTrack: "act1",
  bossPhase: 0,
  bonusMultiplier: 1,
  freezeActive: false,
  lowTime: false,
};

const CLASSIC = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
  mode: "classic",
  seed: 1,
});
const KRAKEN_LAIR = createInitialRunState(SHOWCASE_LEVELS, {
  mode: "showcase",
  seed: 1,
  startLevelIndex: SHOWCASE_LEVELS.findIndex(({ boss }) => boss !== undefined),
});

function enemyIdAt(index: number): number {
  const enemy = CLASSIC.arena.enemies[index];
  if (enemy === undefined) {
    throw new Error(`The first Level has no Enemy ${String(index)}.`);
  }
  return enemy.entityId;
}

/** Two Enemies of `runIn()`. */
export const FIRST_ENEMY = enemyIdAt(0);
export const SECOND_ENEMY = enemyIdAt(1);

/** A Run in a phase, as far as an AudioSink can tell one from another. */
export function runIn(
  phase: RunState["phase"],
  {
    musicTrack = "act1",
    bossPhase,
    secondsLeft = 60,
    trapped = [],
  }: {
    readonly musicTrack?: MusicTrackId;
    readonly bossPhase?: 1 | 2 | 3;
    readonly secondsLeft?: number;
    /** The Enemies that are trapped, whatever the reason. */
    readonly trapped?: readonly number[];
  } = {},
): RunState {
  const { boss } = KRAKEN_LAIR.arena;
  return {
    ...CLASSIC,
    phase,
    arena: {
      ...CLASSIC.arena,
      musicTrack,
      levelTicksRemaining: secondsLeft * CLASSIC.rules.tickRateHz,
      enemies: CLASSIC.arena.enemies.map((enemy) => ({
        ...enemy,
        state: trapped.includes(enemy.entityId) ? "trapped" : "active",
      })),
      ...(boss !== undefined && bossPhase !== undefined
        ? { boss: { ...boss, phase: bossPhase } }
        : {}),
    },
  };
}

/** The Sim Event of an Enemy that gets trapped. */
export function trappedBy(
  source: Extract<SimEvent, { type: "enemyTrapped" }>["source"],
  entityId = FIRST_ENEMY,
): SimEvent {
  return {
    type: "enemyTrapped",
    tick: 1,
    entityId,
    archetype: "urchin",
    x: 4,
    y: 4,
    source,
  };
}
