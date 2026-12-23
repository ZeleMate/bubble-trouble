import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import type {
  ArenaState,
  BossSlamState,
  BossState,
  EnemyState,
  InkTrapState,
  PipState,
  RestingBubble,
  SlidingBubble,
} from "../types.js";

/** `T` as the passes work on it: writable, and with every optional field spelled out. */
export type Working<T> = { -readonly [K in keyof Required<T>]: T[K] };

export type WorkingPip = Working<PipState>;
export type WorkingSlidingBubble = Working<SlidingBubble>;
export type WorkingEnemy = Working<EnemyState>;
export type WorkingInkTrap = Working<InkTrapState>;
export type WorkingBoss = Omit<Working<BossState>, "slamState"> & {
  slamState: Working<BossSlamState>;
};

/** A flat, writable copy of an ArenaState. Only what the passes write to is copied. */
export interface WorkingArena extends Omit<
  Working<ArenaState>,
  | "width"
  | "height"
  | "pip"
  | "bubbles"
  | "enemies"
  | "inkTraps"
  | "drifters"
  | "explosions"
  | "boss"
> {
  pip: WorkingPip;
  /** Rows are writable, the Bubbles in them are not: put a new one in its place. */
  resting: (RestingBubble | null)[][];
  sliding: WorkingSlidingBubble[];
  enemies: WorkingEnemy[];
  inkTraps: WorkingInkTrap[];
  drifters: ArenaState["drifters"];
  explosions: ArenaState["explosions"];
  boss: WorkingBoss | undefined;
}

/** Copy an ArenaState so that the passes can write to it. */
export function thawArena(arena: ArenaState): WorkingArena {
  const { bubbles, boss } = arena;
  return {
    theme: arena.theme,
    musicTrack: arena.musicTrack,
    walls: arena.walls,
    pipSpawn: arena.pipSpawn,
    pip: { ...arena.pip },
    resting: bubbles.resting.map((row) => [...row]),
    sliding: bubbles.sliding.map((bubble) => ({
      ...bubble,
      fuseTicksRemaining: bubble.fuseTicksRemaining,
    })),
    enemies: arena.enemies.map((enemy) => ({
      ...enemy,
      telegraphKind: enemy.telegraphKind,
      telegraphTicksRemaining: enemy.telegraphTicksRemaining,
      pushTarget: enemy.pushTarget,
    })),
    inkTraps: arena.inkTraps.map((trap) => ({ ...trap })),
    drifters: arena.drifters,
    explosions: arena.explosions,
    drifterSpawnTimerTicks: arena.drifterSpawnTimerTicks,
    levelTicksRemaining: arena.levelTicksRemaining,
    parTicks: arena.parTicks,
    parTimeBonus: arena.parTimeBonus,
    nextEntityId: arena.nextEntityId,
    currentGrid: arena.currentGrid,
    boss:
      boss === undefined
        ? undefined
        : { ...boss, slamState: { ...boss.slamState } },
  };
}

function freezeSliding({
  fuseTicksRemaining,
  ...bubble
}: WorkingSlidingBubble): SlidingBubble {
  return fuseTicksRemaining === undefined
    ? bubble
    : { ...bubble, fuseTicksRemaining };
}

function freezeEnemy({
  telegraphKind,
  telegraphTicksRemaining,
  pushTarget,
  ...enemy
}: WorkingEnemy): EnemyState {
  return {
    ...enemy,
    ...(telegraphKind === undefined ? {} : { telegraphKind }),
    ...(telegraphTicksRemaining === undefined
      ? {}
      : { telegraphTicksRemaining }),
    ...(pushTarget === undefined ? {} : { pushTarget }),
  };
}

/** Turn a working arena into an ArenaState. It must not be written to after this. */
export function freezeArena(arena: WorkingArena): ArenaState {
  const { currentGrid, boss } = arena;
  return {
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    theme: arena.theme,
    musicTrack: arena.musicTrack,
    walls: arena.walls,
    pipSpawn: arena.pipSpawn,
    pip: arena.pip,
    bubbles: {
      resting: arena.resting,
      sliding: arena.sliding.map(freezeSliding),
    },
    enemies: arena.enemies.map(freezeEnemy),
    inkTraps: arena.inkTraps,
    drifters: arena.drifters,
    explosions: arena.explosions,
    drifterSpawnTimerTicks: arena.drifterSpawnTimerTicks,
    levelTicksRemaining: arena.levelTicksRemaining,
    parTicks: arena.parTicks,
    parTimeBonus: arena.parTimeBonus,
    nextEntityId: arena.nextEntityId,
    ...(currentGrid === undefined ? {} : { currentGrid }),
    ...(boss === undefined ? {} : { boss }),
  };
}
