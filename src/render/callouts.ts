import {
  DIR_DELTA,
  isWalkableCell,
  type CardinalDir,
  type GridCoord,
  type RunState,
  type SimEvent,
} from "../sim/index.js";

/**
 * A moment that the rules don't know, but that deserves a cheer. It never changes the score
 * (docs/decisions/0012-living-reef-and-playful-reactions.md).
 */
export type Callout =
  /** Pip left the lane of a Bubble or an Ink Trap just before it came past. */
  | { readonly kind: "close_call"; readonly x: number; readonly y: number }
  /** A rebounding Ink Trap caught an Enemy, or even the Squid that fired it. */
  | {
      readonly kind: "friendly_fire";
      readonly x: number;
      readonly y: number;
      readonly entityId: number;
      readonly ownGoal: boolean;
    };

/** Pip was in the way at most this long ago. */
const LAST_MOMENT_TICKS = 18;
/** How far beside Pip it still counts as close, in tiles. */
const CLOSE_TILES = 1.15;
/** A dodge gets one callout, not one per Bubble. */
const COOLDOWN_TICKS = 60;

interface Mover extends GridCoord {
  readonly entityId: number;
  readonly dir: CardinalDir;
}

/** Where Pip is from something that moves: how far ahead of it, and how far to the side. */
function pipFrom(
  mover: Mover,
  pip: GridCoord,
): { readonly ahead: number; readonly aside: number } {
  const step = DIR_DELTA[mover.dir];
  const dx = pip.x - mover.x;
  const dy = pip.y - mover.y;
  return {
    ahead: dx * step.x + dy * step.y,
    aside: Math.abs(dx * step.y) + Math.abs(dy * step.x),
  };
}

function laneIsClear(
  mover: Mover,
  ahead: number,
  { arena }: Readonly<RunState>,
): boolean {
  const step = DIR_DELTA[mover.dir];
  const boss =
    arena.boss !== undefined && arena.boss.hp > 0 ? arena.boss : undefined;
  for (let i = 1; i < Math.round(ahead); i += 1) {
    const x = Math.round(mover.x + step.x * i);
    const y = Math.round(mover.y + step.y * i);
    if (!isWalkableCell(arena.walls, arena.bubbles.resting, x, y, boss)) {
      return false;
    }
  }
  return true;
}

/** Whether the Ink Trap that caught the Enemy, and is gone now, was its own. */
function isOwnGoal(
  victim: GridCoord & { readonly entityId: number },
  before: Readonly<RunState>,
  after: Readonly<RunState>,
): boolean {
  const left = new Set(after.arena.inkTraps.map((trap) => trap.entityId));
  // Another one can end at a wall or at Pip in the same Tick. Only a rebound traps Enemies.
  const [culprit] = before.arena.inkTraps
    .filter((trap) => !left.has(trap.entityId))
    .map((trap) => ({
      ownerId: trap.ownerId,
      rank:
        Math.hypot(trap.x - victim.x, trap.y - victim.y) +
        (trap.hasBounced ? 0 : CLOSE_TILES),
    }))
    .sort((a, b) => a.rank - b.rank);
  return culprit?.ownerId === victim.entityId;
}

/** Watches a Run Tick by Tick, so it sees the same on every display. */
export class CalloutWatcher {
  private levelId = "";
  private lastTick = -1;
  /** For everything that was about to hit Pip: when it last was, and which way it went. */
  private readonly threats = new Map<
    number,
    { readonly tick: number; readonly dir: CardinalDir }
  >();
  private quietUntilTick = 0;

  /** The callouts of one Tick. */
  observe(
    before: Readonly<RunState>,
    after: Readonly<RunState>,
    events: readonly SimEvent[],
  ): readonly Callout[] {
    if (before.levelId !== this.levelId || before.tick !== this.lastTick) {
      this.threats.clear();
      this.quietUntilTick = 0;
    }
    this.levelId = after.levelId;
    this.lastTick = after.tick;

    const callouts: Callout[] = [];
    for (const event of events) {
      if (event.type === "enemyTrapped" && event.source === "ink_trap") {
        const { entityId, x, y } = event;
        callouts.push({
          kind: "friendly_fire",
          x,
          y,
          entityId,
          ownGoal: isOwnGoal(event, before, after),
        });
      }
    }
    if (this.sawDodge(after)) {
      const { x, y } = after.arena.pip;
      callouts.push({ kind: "close_call", x, y });
    }
    return callouts;
  }

  private sawDodge(state: Readonly<RunState>): boolean {
    const { tick, phase, rules } = state;
    const { pip, bubbles, inkTraps } = state.arena;
    if (phase !== "playing" || !pip.alive || pip.invulnTicks > 0) {
      this.threats.clear();
      return false;
    }
    const bubbleHit = rules.actorHitRadius + rules.bubbleHitRadius;
    const trapHit = rules.actorHitRadius * 2;
    // What can't hurt Pip is no threat: a Bubble just pushed, or ink while invisible.
    const movers = [
      ...bubbles.sliding
        .filter((bubble) => bubble.launchGraceTicks === 0)
        .map((mover) => ({ mover, hit: bubbleHit })),
      ...(pip.invisTicks > 0 ? [] : inkTraps).map((mover) => ({
        mover,
        hit: trapHit,
      })),
    ];

    let dodged = false;
    for (const { mover, hit } of movers) {
      const { ahead, aside } = pipFrom(mover, pip);
      if (ahead > 0) {
        if (aside <= hit && laneIsClear(mover, ahead, state)) {
          this.threats.set(mover.entityId, { tick, dir: mover.dir });
        }
        continue;
      }
      const threat = this.threats.get(mover.entityId);
      this.threats.delete(mover.entityId);
      if (
        threat !== undefined &&
        tick - threat.tick <= LAST_MOMENT_TICKS &&
        // If a Current turned it away, Pip did nothing.
        threat.dir === mover.dir &&
        aside > hit &&
        aside <= CLOSE_TILES &&
        tick >= this.quietUntilTick
      ) {
        dodged = true;
        this.quietUntilTick = tick + COOLDOWN_TICKS;
      }
    }
    return dodged;
  }
}
