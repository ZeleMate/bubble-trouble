import { describe, expect, it } from "vitest";

import { createDailyReef, reefDateOf } from "../../src/app/dailyLevels.js";
import {
  DAILY_REEF_STORAGE_KEY,
  DailyRecords,
  reefDateAt,
  withoutOldReefs,
} from "../../src/app/dailyReef.js";
import type { StorageLike } from "../../src/app/hudState.js";
import { validateLevel } from "../../src/sim/index.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function memoryStorage(initial?: string): StorageLike & { raw: string | null } {
  return {
    raw: initial ?? null,
    getItem(key) {
      expect(key).toBe(DAILY_REEF_STORAGE_KEY);
      return this.raw;
    },
    setItem(_key, value) {
      this.raw = value;
    },
  };
}

describe("createDailyReef", () => {
  it("makes three fair Levels a day, and none twice in 250 days", () => {
    const grids = new Set<string>();
    for (let i = 0; i < 250; i += 1) {
      const date = new Date(Date.UTC(2026, 0, 1) + i * DAY_MS)
        .toISOString()
        .slice(0, 10);
      const { levels } = createDailyReef(date);
      expect(levels.map(({ id }) => id)).toEqual([
        `daily-${date}-1`,
        `daily-${date}-2`,
        `daily-${date}-3`,
      ]);
      expect(new Set(levels.map(({ theme }) => theme)).size).toBe(3);
      for (const level of levels) {
        expect(validateLevel(level)).toEqual({ ok: true });
        const mirrored = level.grid.map((row) =>
          Array.from(row).reverse().join(""),
        );
        grids.add([level.grid.join(""), mirrored.join("")].sort()[0] ?? "");
      }
    }
    expect(grids.size).toBe(750);
  });

  it("shares no half between the Levels of a day", () => {
    for (const day of ["2026-12-23", "2026-12-24", "2026-12-25"]) {
      const { levels } = createDailyReef(day);
      const edges = levels.flatMap(({ grid }) =>
        [grid[0] ?? "", grid.at(-1) ?? ""].map((row) =>
          [row, Array.from(row).reverse().join("")].sort().join(),
        ),
      );
      expect(new Set(edges).size).toBe(6);
    }
  });

  it("gives everyone the same reef on the same day", () => {
    expect(createDailyReef("2026-12-23")).toEqual(
      createDailyReef("2026-12-23"),
    );
    expect(createDailyReef("2026-12-24").levels[0]?.grid).not.toEqual(
      createDailyReef("2026-12-23").levels[0]?.grid,
    );
  });

  it("knows its own Levels by their id", () => {
    expect(reefDateOf("daily-2026-12-23-2")).toBe("2026-12-23");
    expect(reefDateOf("daily-2026-12-23-4")).toBeNull();
    expect(reefDateOf("daily-2026-99-99-1")).toBeNull();
    expect(reefDateOf("daily-2026-02-31-1")).toBeNull();
    expect(reefDateOf("daily-2028-02-29-1")).toBe("2028-02-29");
    expect(reefDateOf("classic-01")).toBeNull();
  });
});

describe("reefDateAt", () => {
  it("changes at midnight where the player is", () => {
    expect(reefDateAt(new Date(2026, 0, 5, 23, 59).getTime())).toBe(
      "2026-01-05",
    );
    expect(reefDateAt(new Date(2026, 0, 6, 0, 0).getTime())).toBe("2026-01-06");
  });
});

describe("withoutOldReefs", () => {
  it("drops all reefs but the newest, and no other Level", () => {
    const kept = withoutOldReefs(
      new Map([
        ["classic-01", 1],
        ["daily-2026-12-22-1", 2],
        ["daily-2026-12-23-1", 3],
        ["daily-2026-12-23-3", 4],
      ]),
      "classic-01",
    );
    expect([...kept.values()]).toEqual([1, 3, 4]);
    expect(
      withoutOldReefs(new Map([["classic-01", 1]]), "classic-01").size,
    ).toBe(1);
  });

  it("keeps the reef that is played, even if a wrong clock left a later one", () => {
    const kept = withoutOldReefs(
      new Map([
        ["daily-2027-12-23-1", 1],
        ["daily-2026-12-23-1", 2],
      ]),
      "daily-2026-12-23-1",
    );
    expect([...kept.values()]).toEqual([2]);
  });
});

describe("DailyRecords", () => {
  it("keeps the best score of the day", () => {
    const storage = memoryStorage();
    const records = new DailyRecords(storage);
    expect(records.standingOn("2026-12-23").bestScore).toBeNull();
    expect(records.finish("2026-12-23", 500, false)).toEqual({
      bestScore: null,
      streak: 0,
    });
    expect(records.finish("2026-12-23", 300, false).bestScore).toBe(500);
    expect(new DailyRecords(storage).standingOn("2026-12-23").bestScore).toBe(
      500,
    );
    expect(records.standingOn("2026-12-24").bestScore).toBeNull();
  });

  it("counts the days in a row on which the reef was cleared", () => {
    const storage = memoryStorage();
    const records = new DailyRecords(storage);
    expect(records.finish("2026-12-30", 1, true).streak).toBe(1);
    expect(records.finish("2026-12-30", 2, true).streak).toBe(1);
    expect(records.finish("2026-12-31", 1, false).streak).toBe(1);
    expect(records.finish("2026-12-31", 1, true).streak).toBe(2);
    expect(records.finish("2027-01-01", 1, true).streak).toBe(3);
    // The day is not over yet, so the streak still stands.
    expect(records.standingOn("2027-01-02").streak).toBe(3);
    expect(records.standingOn("2027-01-03").streak).toBe(0);
    expect(records.finish("2027-01-05", 1, true).streak).toBe(1);
  });

  it("sees what another tab saved, and ignores a Run from before midnight", () => {
    const storage = memoryStorage();
    const first = new DailyRecords(storage);
    const second = new DailyRecords(storage);
    first.finish("2026-12-23", 900, true);
    expect(second.finish("2026-12-23", 400, true)).toEqual({
      bestScore: 900,
      streak: 1,
    });
    first.finish("2026-12-24", 100, true);
    const { raw } = storage;
    second.finish("2026-12-23", 5000, true, "2026-12-24");
    expect(storage.raw).toBe(raw);
  });

  it("is not held up by a record from a day when the clock was wrong", () => {
    const storage = memoryStorage();
    const records = new DailyRecords(storage);
    records.finish("2027-12-23", 900, true);
    expect(records.standingOn("2026-12-23")).toEqual({
      bestScore: null,
      streak: 0,
    });
    records.finish("2026-12-23", 300, true);
    expect(new DailyRecords(storage).standingOn("2026-12-23")).toEqual({
      bestScore: 300,
      streak: 1,
    });
  });

  it("remembers what a full storage could not take", () => {
    const storage = memoryStorage();
    const records = new DailyRecords(storage);
    records.finish("2026-12-22", 100, true);
    records.finish("2026-12-23", 500, false);
    storage.setItem = () => {
      throw new Error("full");
    };
    expect(records.finish("2026-12-23", 900, true).streak).toBe(2);
    expect(records.finish("2026-12-23", 600, true)).toEqual({
      bestScore: 900,
      streak: 2,
    });
  });

  it("works with blocked storage and broken data", () => {
    const blocked: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    for (const storage of [
      null,
      blocked,
      memoryStorage("{"),
      memoryStorage(
        '{"date":"soon","bestScore":1,"clearedOn":null,"streak":0}',
      ),
    ]) {
      const records = new DailyRecords(storage);
      expect(records.standingOn("2026-12-23")).toEqual({
        bestScore: null,
        streak: 0,
      });
      records.finish("2026-12-23", 700, true);
      expect(records.standingOn("2026-12-23")).toEqual({
        bestScore: 700,
        streak: 1,
      });
    }
  });
});
