import { describe, expect, it } from "vitest";

import { RunSelection } from "../../../src/app/host/runSelection.js";
import { TRICK_LEVELS } from "../../../src/app/trickLevels.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
} from "../../../src/sim/index.js";

function setup() {
  const clock = { today: "2026-12-25" };
  const selection = new RunSelection({
    levels: { classic: CLASSIC_CAMPAIGN_LEVELS, showcase: SHOWCASE_LEVELS },
    mode: "classic",
    baseSeed: 7,
    today: () => clock.today,
  });
  return { selection, clock };
}

describe("RunSelection", () => {
  it("gives every Run the next seed, unless it is told one", () => {
    const { selection } = setup();
    const seeds = [undefined, undefined, 99, undefined].map((seed) => {
      selection.begin(seed);
      return selection.seed;
    });
    expect(seeds).toEqual([7, 8, 99, 10]);
  });

  it("starts the same choice again until there is another", () => {
    const { selection } = setup();
    expect(selection.selectMode("showcase", 1)).toBe(true);
    expect(selection.begin().levelId).toBe("showcase-02");
    expect(selection.begin().levelId).toBe("showcase-02");
    expect(selection.selectMode("classic")).toBe(true);
    expect(selection.begin().levelId).toBe("classic-01");
  });

  it("stays with the old choice when there is no such Level", () => {
    const { selection } = setup();
    selection.selectMode("classic", 2);
    expect(selection.selectMode("showcase", 9)).toBe(false);
    expect(selection.selectTricks(TRICK_LEVELS.length)).toBe(false);
    expect(selection.begin().levelId).toBe("classic-03");
  });

  it("begins the reef of the day, also after midnight", () => {
    const { selection, clock } = setup();
    selection.selectDaily();
    expect(selection.isMode("classic")).toBe(false);
    expect(selection.begin().levelId).toBe("daily-2026-12-25-1");
    expect(selection.seed).toBe(20261225);
    clock.today = "2026-12-26";
    expect(selection.begin().levelId).toBe("daily-2026-12-26-1");
    expect(selection.liveRun).toMatchObject({
      startLevelIndex: 0,
      mode: "classic",
      seed: 20261226,
    });
  });

  it("begins at any Trick Shot", () => {
    const { selection } = setup();
    selection.selectTricks(3);
    expect(selection.isTrickShot).toBe(true);
    expect(selection.begin().levelId).toBe(TRICK_LEVELS[3]?.id);
  });

  it("finds the Levels of a Replay, whatever is selected", () => {
    const { selection } = setup();
    const idsOf = (levelId: string, mode: "classic" | "showcase") =>
      selection.levelsOf({ levelId, mode }).map(({ id }) => id);
    expect(idsOf("showcase-01", "showcase")).toContain("showcase-03");
    expect(idsOf("trick-02", "classic")).toHaveLength(TRICK_LEVELS.length);
    expect(idsOf("daily-2026-01-02-3", "classic")).toEqual([
      "daily-2026-01-02-1",
      "daily-2026-01-02-2",
      "daily-2026-01-02-3",
    ]);
  });

  it.each([
    // The player's own start stays when the Replay was of the same Levels.
    { levelId: "classic-05", mode: "classic", next: "classic-03" },
    { levelId: "showcase-02", mode: "showcase", next: "showcase-01" },
    { levelId: "trick-04", mode: "classic", next: "trick-04" },
    {
      levelId: "daily-2026-01-02-1",
      mode: "classic",
      next: "daily-2026-12-25-1",
    },
  ] as const)(
    "goes on with $next after a Replay of $levelId",
    ({ levelId, mode, next }) => {
      const { selection } = setup();
      selection.selectMode("classic", 2);
      const state = selection.begin();
      const levels = selection.levelsOf({ levelId, mode });
      const levelIndex = levels.findIndex(({ id }) => id === levelId);
      selection.selectReplay({ levelId, mode }, { ...state, levelIndex });
      expect(selection.begin().levelId).toBe(next);
    },
  );
});
