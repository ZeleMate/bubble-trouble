import { z } from "zod";

import { StoredValue, type StorageLike } from "./storage.js";

export const HIGH_SCORE_STORAGE_KEY = "tide_poppers_high_score_v1";

const highScoreSchema = z
  .number()
  .nonnegative()
  .transform((score) => Math.floor(score));

/** The best score of any Run in this browser. */
export class HighScore {
  private readonly stored: StoredValue<number>;
  private best: number;

  constructor(storage: StorageLike | null) {
    this.stored = new StoredValue(
      storage,
      HIGH_SCORE_STORAGE_KEY,
      highScoreSchema,
      0,
    );
    this.best = this.stored.read();
  }

  get value(): number {
    return this.best;
  }

  /** Keep this score if it is the best so far. */
  offer(score: number): void {
    if (score > this.best) {
      this.best = Math.floor(score);
      this.stored.write(this.best);
    }
  }
}
