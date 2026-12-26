import { isLowOnTime, type RunState, type SimEvent } from "../sim/index.js";
import type { AudioStatus, AudioSyncState } from "./audioSink.js";

/**
 * Follows a Run for an AudioSink. RunState does not record why an Enemy is trapped, and an
 * Ink Trap or a Jewel Fusion also traps Enemies without being a Freeze, so the reason comes
 * from the Sim Events. It has to see every sync, also those that nobody can hear.
 */
export class AudioStateTracker {
  /** Enemies trapped by an Arena-wide freeze (Freeze Drifter or PEARL). */
  private frozenEnemyIds: ReadonlySet<number> = new Set();

  /** Take in one sync and tell what there is to hear. */
  observe(
    state: Readonly<RunState>,
    { inShot = false, ...status }: AudioStatus,
    events: readonly SimEvent[],
  ): AudioSyncState {
    this.trackFreeze(state, inShot ? [] : events);
    return {
      ...status,
      phase: state.phase,
      musicTrack: state.arena.musicTrack,
      bossPhase: state.arena.boss?.phase ?? 0,
      bonusMultiplier: state.bonusMultiplier,
      freezeActive: this.frozenEnemyIds.size > 0,
      lowTime: isLowOnTime(state),
    };
  }

  private trackFreeze(
    state: Readonly<RunState>,
    events: readonly SimEvent[],
  ): void {
    const frozen = new Set(this.frozenEnemyIds);
    for (const event of events) {
      if (event.type !== "enemyTrapped") {
        continue;
      }
      if (event.source === "freeze" || event.source === "pearl") {
        frozen.add(event.entityId);
      } else {
        frozen.delete(event.entityId);
      }
    }
    const trappedIds = new Set(
      state.arena.enemies
        .filter((enemy) => enemy.state === "trapped")
        .map((enemy) => enemy.entityId),
    );
    this.frozenEnemyIds = new Set(
      [...frozen].filter((id) => trappedIds.has(id)),
    );
  }
}
