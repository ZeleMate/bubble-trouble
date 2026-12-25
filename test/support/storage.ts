import type { StorageLike } from "../../src/app/storage.js";

/** Storage that keeps what it is given, and lets a test look into it. */
export function memoryStorage(
  initial: Readonly<Record<string, string>> = {},
): StorageLike & { readonly items: Map<string, string> } {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

/** Storage that the browser does not let the page use. */
export const BLOCKED_STORAGE: StorageLike = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};
