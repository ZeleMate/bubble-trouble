import type { RunState } from "../sim/index.js";

export interface LevelNote<T> {
  readonly levelId: string;
  /** False once anybody else drove a Tick of the Level than the one it is about. */
  counts: boolean;
  readonly notes: T;
}

/**
 * Keeps notes about the Level that is played, and starts blank ones for the next Level and
 * for another Run.
 */
export class LevelNotes<T> {
  private current: LevelNote<T> | null = null;
  /** The Tick that has to come next. Any other one belongs to another Run. */
  private nextTick = 0;

  constructor(private readonly blank: () => T) {}

  /** The notes for the Tick that starts from `before`. Call it for every Tick. */
  step(before: Readonly<RunState>, byDriver: boolean): LevelNote<T> {
    const note = this.at(before) ?? {
      levelId: before.levelId,
      counts: true,
      notes: this.blank(),
    };
    note.counts &&= byDriver;
    this.current = note;
    this.nextTick = before.tick + 1;
    return note;
  }

  /** The notes that lead up to this state, or null if its Level has none yet. */
  at({ levelId, tick }: Readonly<RunState>): LevelNote<T> | null {
    return this.current?.levelId === levelId && this.nextTick === tick
      ? this.current
      : null;
  }
}
