import { z } from "zod";

/** The part of `localStorage` that the game uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * One JSON value in the player's browser. Storage can be missing, blocked, full or filled by
 * something else, and none of that may stop the game: what can't be read counts as `empty`,
 * and what can't be written is kept by the caller until the page is closed.
 */
export class StoredValue<T> {
  constructor(
    private readonly storage: StorageLike | null,
    private readonly key: string,
    private readonly schema: z.ZodType<T>,
    private readonly empty: T,
  ) {}

  /** Read it anew: another tab may have changed it since. */
  read(): T {
    try {
      const json = this.storage?.getItem(this.key) ?? null;
      if (json !== null) {
        const parsed = this.schema.safeParse(JSON.parse(json));
        return parsed.success ? parsed.data : this.empty;
      }
    } catch {
      // Blocked storage or broken JSON.
    }
    return this.empty;
  }

  /** `value` has the form that the schema reads. */
  write(value: unknown): void {
    try {
      this.storage?.setItem(this.key, JSON.stringify(value));
    } catch {
      // Blocked or full.
    }
  }
}

/** Level ids that the player has collected in some way. None is ever taken out. */
export class StoredIds {
  private readonly stored: StoredValue<readonly string[]>;
  private readonly ids: Set<string>;

  constructor(storage: StorageLike | null, key: string) {
    this.stored = new StoredValue(storage, key, z.array(z.string()), []);
    this.ids = new Set(this.stored.read());
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  /** Save an id, even a known one: an earlier write may have failed. */
  add(id: string): void {
    // Another tab may have saved some since.
    for (const known of [...this.stored.read(), id]) {
      this.ids.add(known);
    }
    this.stored.write([...this.ids]);
  }
}
