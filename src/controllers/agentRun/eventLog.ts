import type { SimEvent } from "../../sim/index.js";
import { MAX_RECENT_SNAPSHOT_EVENTS } from "../arenaSnapshot.js";

export interface UnseenEvents {
  readonly events: readonly SimEvent[];
  /** Pass this to `forget` once the model has answered. */
  readonly mark: number;
}

/**
 * The SimEvents that the model has not reacted to yet. They stay until a request that carried
 * them succeeds, so a failed request loses nothing.
 */
export class EventLog {
  private events: SimEvent[] = [];
  private totalRecorded = 0;

  record(events: readonly SimEvent[]): void {
    const told = events.filter((event) => event.type !== "pipMoved");
    this.totalRecorded += told.length;
    this.events = [...this.events, ...told].slice(-MAX_RECENT_SNAPSHOT_EVENTS);
  }

  unseen(): UnseenEvents {
    return { events: this.events, mark: this.totalRecorded };
  }

  forget(mark: number): void {
    const newer = this.totalRecorded - mark;
    this.events = newer > 0 ? this.events.slice(-newer) : [];
  }

  clear(): void {
    this.events = [];
  }
}
