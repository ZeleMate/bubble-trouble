import { describe, expect, it, vi } from "vitest";

import type { StorageLike } from "../../src/app/hudState.js";
import {
  REACHED_LEVELS_STORAGE_KEY,
  ReachedLevels,
  deriveLevelBoard,
  type LevelRecords,
} from "../../src/app/levelBoard.js";
import { ControlKit } from "../../src/app/shell/controlKit.js";
import { LevelBoardView } from "../../src/app/shell/levelBoardView.js";
import { drawLevelMap, planLevelMap } from "../../src/app/shell/levelMap.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
} from "../../src/sim/index.js";

const LEVELS = { classic: CLASSIC_CAMPAIGN_LEVELS, showcase: SHOWCASE_LEVELS };

function sharedStorage(initial?: string): StorageLike & { raw: string | null } {
  return {
    raw: initial ?? null,
    getItem() {
      return this.raw;
    },
    setItem(_key, value) {
      this.raw = value;
    },
  };
}

const NOT_PLAYED = { bestScore: null, streak: 0 };

const records = (over: Partial<LevelRecords> = {}): LevelRecords => ({
  hasReached: () => false,
  medalsOf: () => [],
  bestTicksOf: () => null,
  hasSolved: () => false,
  ...over,
});

describe("ReachedLevels", () => {
  it("remembers Levels and keeps those of another tab", () => {
    const storage = sharedStorage();
    const setItem = vi.spyOn(storage, "setItem");
    const first = new ReachedLevels(storage);
    const second = new ReachedLevels(storage);
    first.add("classic-02");
    first.add("classic-02");
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(setItem.mock.calls[0]?.[0]).toBe(REACHED_LEVELS_STORAGE_KEY);
    second.add("classic-03");
    expect(JSON.parse(storage.raw ?? "")).toEqual(["classic-02", "classic-03"]);
    expect(new ReachedLevels(storage).has("classic-02")).toBe(true);
  });

  it("works without storage and with broken data", () => {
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
      sharedStorage("{"),
      sharedStorage('{"a":1}'),
    ]) {
      const reached = new ReachedLevels(storage);
      expect(reached.has("classic-02")).toBe(false);
      reached.add("classic-02");
      expect(reached.has("classic-02")).toBe(true);
    }
  });
});

describe("deriveLevelBoard", () => {
  it("opens only the first Level of each mode at the start", () => {
    const { entries, medalsWon, medalsTotal } = deriveLevelBoard(
      LEVELS,
      records(),
      null,
      NOT_PLAYED,
    );
    expect(entries).toHaveLength(15);
    expect(
      entries.filter(({ open }) => open).map(({ level }) => level.id),
    ).toEqual(["classic-01", "showcase-01"]);
    expect([medalsWon, medalsTotal]).toEqual([0, 45]);
    expect(new Set(entries.map(({ group }) => group))).toEqual(
      new Set(["ACT 1", "ACT 2", "ACT 3", "ACT 4", "SHOWCASE"]),
    );
  });

  it("opens a Level that was reached, has a Medal or has a best time", () => {
    const { entries, medalsWon } = deriveLevelBoard(
      LEVELS,
      records({
        hasReached: (id) => id === "classic-02",
        medalsOf: (id) => (id === "classic-03" ? ["safe"] : []),
        bestTicksOf: (id) => (id === "classic-04" ? 1266 : null),
      }),
      "classic-02",
      NOT_PLAYED,
    );
    expect(entries.slice(0, 5).map(({ open }) => open)).toEqual([
      true,
      true,
      true,
      true,
      // The fourth was cleared, which leads to the fifth.
      true,
    ]);
    expect(entries[5]?.open).toBe(false);
    expect(entries.map(({ current }) => current).indexOf(true)).toBe(1);
    expect(entries[2]?.medals.map(({ won }) => won)).toEqual([
      false,
      true,
      false,
    ]);
    expect(entries[3]?.bestText).toBe("21.1 S");
    expect(medalsWon).toBe(1);
  });
});

describe("level map", () => {
  it("has a dot for each piece and Enemy, inside the Arena", () => {
    for (const level of [...LEVELS.classic, ...LEVELS.showcase]) {
      const pieces = level.grid.join("").replaceAll(".", "").length;
      const dots = planLevelMap(level);
      expect(dots).toHaveLength(
        pieces + level.enemies.length + ("boss" in level ? 1 : 0),
      );
    }
  });

  it("shows the Kraken in the middle of its footprint", () => {
    const kraken = SHOWCASE_LEVELS.find(({ boss }) => boss !== undefined);
    if (kraken?.boss === undefined) {
      throw new Error("No Level has a Kraken.");
    }
    const { anchorX, anchorY } = kraken.boss;
    expect(planLevelMap(kraken)).toContainEqual(
      expect.objectContaining({ x: anchorX + 1, y: anchorY + 1, radius: 1.4 }),
    );
  });

  it("draws the dots", () => {
    const canvas = document.createElement("canvas");
    const arc = vi.fn();
    vi.spyOn(canvas, "getContext").mockReturnValue({
      beginPath: vi.fn(),
      fill: vi.fn(),
      arc,
    } as unknown as RenderingContext);
    drawLevelMap(canvas, [{ x: 1, y: 2, radius: 0.5, color: "#fff" }]);
    expect(arc).toHaveBeenCalledWith(15, 25, 5, 0, Math.PI * 2);
  });
});

describe("LevelBoardView", () => {
  function setUp() {
    const onStartLevel = vi.fn();
    const onStartDaily = vi.fn();
    const onStartTrickShots = vi.fn();
    const kit = new ControlKit(document, "modern");
    const view = new LevelBoardView(kit, {
      onStartLevel,
      onStartDaily,
      onStartTrickShots,
    });
    const opener = document.createElement("button");
    document.body.replaceChildren(opener, view.root);
    view.update(
      deriveLevelBoard(
        LEVELS,
        records({
          hasReached: (id) => id === "classic-05",
          medalsOf: (id) => (id === "classic-02" ? ["swift"] : []),
          bestTicksOf: (id) => (id === "classic-02" ? 600 : null),
          hasSolved: (id) => id === "trick-02",
        }),
        "classic-02",
        { bestScore: 12340, streak: 3 },
      ),
    );
    const focused = (): string | undefined =>
      (document.activeElement as HTMLElement).dataset.testid;
    const press = (key: string, shiftKey = false): boolean =>
      !(document.activeElement ?? view.root).dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          shiftKey,
          bubbles: true,
          cancelable: true,
        }),
      );
    const tile = (id: string): HTMLButtonElement => {
      const found = view.root.querySelector<HTMLButtonElement>(
        `[data-testid="level-tile-${id}"]`,
      );
      if (found === null) {
        throw new Error(`No tile ${id}`);
      }
      return found;
    };
    return {
      view,
      opener,
      onStartLevel,
      onStartDaily,
      onStartTrickShots,
      focused,
      press,
      tile,
    };
  }

  it("describes each Level and starts the one that is clicked", () => {
    const { view, onStartLevel, tile } = setUp();
    expect(view.root.textContent).toContain("★ 1/45");
    expect(tile("classic-2").getAttribute("aria-label")).toBe(
      `Level 2, ${CLASSIC_CAMPAIGN_LEVELS[1]?.name ?? ""}, 1 of 3 medals, best 10.0 S`,
    );
    expect(tile("classic-3").disabled).toBe(false);
    expect(tile("classic-4").getAttribute("aria-label")).toBe(
      "Level 4, not reached yet",
    );
    tile("classic-4").click();
    expect(onStartLevel).not.toHaveBeenCalled();
    tile("showcase-1").click();
    expect(onStartLevel).toHaveBeenCalledWith("showcase", 0);
  });

  it("starts the Daily Reef and shows how it went", () => {
    const { view, onStartDaily } = setUp();
    const daily = view.root.querySelector<HTMLElement>(
      '[data-testid="level-board-daily"]',
    );
    expect(daily?.textContent).toBe("DAILY REEF ★ 12,340 · 3 DAYS IN A ROW");
    daily?.click();
    expect(onStartDaily).toHaveBeenCalledOnce();
    view.update(deriveLevelBoard(LEVELS, records(), null, NOT_PLAYED));
    expect(daily?.textContent).toBe("DAILY REEF NEW!");
  });

  it("offers every Trick Shot and marks the solved ones", () => {
    const { view, onStartTrickShots } = setUp();
    const board = view.root.querySelector('[data-testid="trick-board"]');
    expect(board?.textContent).toContain("TRICK SHOTS ★ 1/10");
    const tiles = [...(board?.querySelectorAll("button") ?? [])];
    expect(tiles.map(({ textContent }) => textContent).slice(0, 3)).toEqual([
      "1",
      "★ 2",
      "3",
    ]);
    expect(tiles[1]?.getAttribute("aria-label")).toBe(
      "Trick Shot 2, There and Back, solved",
    );
    tiles[9]?.click();
    expect(onStartTrickShots).toHaveBeenCalledWith(9);
  });

  it("goes down from the Levels to the Trick Shots with the keyboard", () => {
    const { view, focused, press } = setUp();
    view.setOpen(true);
    for (const [key, next] of [
      ["ArrowDown", "level-tile-classic-3"],
      ["ArrowDown", "trick-tile-2"],
      ["ArrowLeft", "trick-tile-1"],
      ["ArrowLeft", "trick-tile-1"],
      ["ArrowRight", "trick-tile-2"],
      ["ArrowDown", "trick-tile-2"],
      ["ArrowUp", "level-tile-classic-3"],
    ] as const) {
      expect(press(key)).toBe(true);
      expect(focused()).toBe(next);
    }
    // The Trick Shot on screen has the focus when the board opens.
    view.setOpen(false);
    view.update(deriveLevelBoard(LEVELS, records(), "trick-04", NOT_PLAYED));
    view.setOpen(true);
    expect(focused()).toBe("trick-tile-4");
  });

  it("moves between open Levels with the keyboard and gives the focus back", () => {
    const { view, opener, focused, press } = setUp();
    opener.focus();
    view.setOpen(true);
    view.setOpen(true);
    expect(focused()).toBe("level-tile-classic-2");
    for (const [key, next] of [
      ["ArrowRight", "level-tile-classic-5"],
      ["ArrowRight", "level-tile-showcase-1"],
      ["ArrowRight", "level-tile-showcase-1"],
      ["ArrowLeft", "level-tile-classic-5"],
      ["ArrowLeft", "level-tile-classic-1"],
      ["ArrowDown", "level-tile-classic-2"],
      ["ArrowUp", "level-tile-classic-1"],
    ] as const) {
      expect(press(key)).toBe(true);
      expect(focused()).toBe(next);
    }
    expect(press("a")).toBe(false);
    expect(press("Tab")).toBe(false);

    // Tab goes round on the board.
    view.root
      .querySelector<HTMLElement>('[data-testid="trick-tile-10"]')
      ?.focus();
    expect(press("Tab")).toBe(true);
    expect(focused()).toBe("level-board-daily");
    expect(press("Tab", true)).toBe(true);
    expect(focused()).toBe("trick-tile-10");

    // A click beside the tiles leaves the focus on the board itself.
    view.root.focus();
    expect(document.activeElement).toBe(view.root);
    expect(press("Tab", true)).toBe(true);
    expect(focused()).toBe("trick-tile-10");
    view.root.focus();
    press("ArrowDown");
    expect(focused()).toMatch(/^level-tile-classic-/);

    // Escape closes the board and goes no further, where it would pause the Run.
    const onKey = vi.fn();
    document.body.addEventListener("keydown", onKey);
    expect(press("Escape")).toBe(true);
    document.body.removeEventListener("keydown", onKey);
    expect(view.open).toBe(false);
    expect(document.activeElement).toBe(opener);
    expect(onKey).not.toHaveBeenCalled();

    view.setOpen(true);
    view.root
      .querySelector<HTMLElement>('[data-testid="level-board-close"]')
      ?.focus();
    (document.activeElement as HTMLElement).click();
    expect(view.open).toBe(false);
    expect(document.activeElement).toBe(opener);
  });
});
