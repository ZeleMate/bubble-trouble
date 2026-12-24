import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  CLASSIC_CAMPAIGN_LEVELS,
  createInitialRunState,
  deserializeReplay,
  hashRunState,
  stepSimulation,
  validateLevel,
  type ClassicLevelDefinition,
} from "../../src/index.js";
import { decodeIntentRuns } from "../../src/controllers/replay/artifact.js";
import {
  ACT1_CLASSIC_LEVELS,
  CLASSIC_01,
  CLASSIC_02,
  CLASSIC_03,
} from "../../src/sim/levels/act1.js";
import {
  ACT2_CLASSIC_LEVELS,
  ACT3_CLASSIC_LEVELS,
  ACT4_CLASSIC_LEVELS,
  CLASSIC_04,
  CLASSIC_05,
  CLASSIC_06,
  CLASSIC_07,
  CLASSIC_08,
  CLASSIC_09,
  CLASSIC_10,
  CLASSIC_11,
  CLASSIC_12,
} from "../../src/sim/levels/classic.js";
import { parseAndValidateLevel } from "../../src/sim/levels/validateLevel.js";

const EXPECTED_CAMPAIGN: readonly {
  readonly level: ClassicLevelDefinition;
  readonly id: string;
  readonly act: 1 | 2 | 3 | 4;
  readonly order: 1 | 2 | 3;
  readonly theme: "act1_shallows" | "act2_coral" | "act3_kelp" | "act4_abyss";
  readonly musicTrack: "act1" | "act2" | "act3" | "act4";
}[] = [
  {
    level: CLASSIC_01,
    id: "classic-01",
    act: 1,
    order: 1,
    theme: "act1_shallows",
    musicTrack: "act1",
  },
  {
    level: CLASSIC_02,
    id: "classic-02",
    act: 1,
    order: 2,
    theme: "act1_shallows",
    musicTrack: "act1",
  },
  {
    level: CLASSIC_03,
    id: "classic-03",
    act: 1,
    order: 3,
    theme: "act1_shallows",
    musicTrack: "act1",
  },
  {
    level: CLASSIC_04,
    id: "classic-04",
    act: 2,
    order: 1,
    theme: "act2_coral",
    musicTrack: "act2",
  },
  {
    level: CLASSIC_05,
    id: "classic-05",
    act: 2,
    order: 2,
    theme: "act2_coral",
    musicTrack: "act2",
  },
  {
    level: CLASSIC_06,
    id: "classic-06",
    act: 2,
    order: 3,
    theme: "act2_coral",
    musicTrack: "act2",
  },
  {
    level: CLASSIC_07,
    id: "classic-07",
    act: 3,
    order: 1,
    theme: "act3_kelp",
    musicTrack: "act3",
  },
  {
    level: CLASSIC_08,
    id: "classic-08",
    act: 3,
    order: 2,
    theme: "act3_kelp",
    musicTrack: "act3",
  },
  {
    level: CLASSIC_09,
    id: "classic-09",
    act: 3,
    order: 3,
    theme: "act3_kelp",
    musicTrack: "act3",
  },
  {
    level: CLASSIC_10,
    id: "classic-10",
    act: 4,
    order: 1,
    theme: "act4_abyss",
    musicTrack: "act4",
  },
  {
    level: CLASSIC_11,
    id: "classic-11",
    act: 4,
    order: 2,
    theme: "act4_abyss",
    musicTrack: "act4",
  },
  {
    level: CLASSIC_12,
    id: "classic-12",
    act: 4,
    order: 3,
    theme: "act4_abyss",
    musicTrack: "act4",
  },
];

describe("Full 12-Level Classic Campaign (Acts 1–4)", () => {
  it("exports Act 1–4 level groups and complete CLASSIC_CAMPAIGN_LEVELS in canonical order", () => {
    expect(ACT1_CLASSIC_LEVELS).toEqual([CLASSIC_01, CLASSIC_02, CLASSIC_03]);
    expect(ACT2_CLASSIC_LEVELS).toEqual([CLASSIC_04, CLASSIC_05, CLASSIC_06]);
    expect(ACT3_CLASSIC_LEVELS).toEqual([CLASSIC_07, CLASSIC_08, CLASSIC_09]);
    expect(ACT4_CLASSIC_LEVELS).toEqual([CLASSIC_10, CLASSIC_11, CLASSIC_12]);
    expect(CLASSIC_CAMPAIGN_LEVELS).toHaveLength(12);
    expect(CLASSIC_CAMPAIGN_LEVELS).toEqual([
      ...ACT1_CLASSIC_LEVELS,
      ...ACT2_CLASSIC_LEVELS,
      ...ACT3_CLASSIC_LEVELS,
      ...ACT4_CLASSIC_LEVELS,
    ]);
  });

  it("validates every Classic level via validateLevel and parseAndValidateLevel", () => {
    for (const [index, spec] of EXPECTED_CAMPAIGN.entries()) {
      expect(CLASSIC_CAMPAIGN_LEVELS[index]).toBe(spec.level);
      expect(spec.level.id).toBe(spec.id);
      expect(spec.level.act).toBe(spec.act);
      expect(spec.level.order).toBe(spec.order);
      expect(spec.level.theme).toBe(spec.theme);
      expect(spec.level.musicTrack).toBe(spec.musicTrack);

      const validated = validateLevel(spec.level);
      expect(validated, `${spec.id} validateLevel issues`).toEqual({
        ok: true,
      });

      const parsed = parseAndValidateLevel(spec.level);
      expect(parsed, `${spec.id} parseAndValidateLevel issues`).toEqual({
        ok: true,
      });

      const initial = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
        mode: "classic",
        seed: index + 1,
        startLevelIndex: index,
      });
      expect(initial.levelId).toBe(spec.id);
      expect(initial.mode).toBe("classic");
      if (initial.mode === "classic") {
        expect(initial.act).toBe(spec.act);
      }
      expect(initial.phase).toBe("ready");
      expect(hashRunState(initial)).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it("is playable end-to-end from classic-01 through classic-12 across Acts 1–4 to run_won", () => {
    const fixturePath = resolve(
      process.cwd(),
      "test/fixtures/replays/02-classic-01-blocked-push.replay.json",
    );
    const parsed = deserializeReplay(readFileSync(fixturePath, "utf8"));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    let state = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
      mode: parsed.replay.mode,
      seed: parsed.replay.seed,
    });
    expect(state.mode).toBe("classic");
    if (state.mode !== "classic") return;

    const visitedActs: number[] = [state.act];
    const clearedLevelIds: string[] = [];
    let won = false;

    for (const intent of decodeIntentRuns(parsed.replay.inputs)) {
      const result = stepSimulation(state, intent);
      state = result.state;
      if (
        state.mode === "classic" &&
        visitedActs[visitedActs.length - 1] !== state.act
      ) {
        visitedActs.push(state.act);
      }
      for (const ev of result.events) {
        if (ev.type === "levelCleared") {
          clearedLevelIds.push(ev.levelId);
        } else if (ev.type === "runWon") {
          won = true;
        }
      }
    }

    expect(visitedActs).toEqual([1, 2, 3, 4]);
    expect(clearedLevelIds).toEqual(EXPECTED_CAMPAIGN.map((c) => c.id));
    expect(won).toBe(true);
    expect(state.phase).toBe("run_won");
    expect(state.mode).toBe("classic");
    if (state.mode === "classic") {
      expect(state.act).toBe(4);
    }
    expect(state.levelId).toBe("classic-12");
  }, 15_000);
});

/** Every Classic Level is a dense Bubble maze (ADR 0008). */

/** Cells reachable from Pip over open floor only, without pushing a Bubble. */
function openFloorFromPip(grid: readonly string[]): Set<string> {
  const startY = grid.findIndex((row) => row.includes("P"));
  const startX = grid[startY]?.indexOf("P") ?? -1;
  const reached = new Set([`${String(startX)},${String(startY)}`]);
  const queue: [number, number][] = [[startX, startY]];
  for (const [x, y] of queue) {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      const key = `${String(nx)},${String(ny)}`;
      if (grid[ny]?.[nx] === "." && !reached.has(key)) {
        reached.add(key);
        queue.push([nx, ny]);
      }
    }
  }
  return reached;
}

describe("Dense Bubble mazes", () => {
  for (const level of CLASSIC_CAMPAIGN_LEVELS) {
    it(`${level.id} is a dense maze with open floor from Pip to every Enemy`, () => {
      const cells = level.grid.join("");
      const bubbles = cells.replace(/[.#P]/g, "").length;
      expect(bubbles).toBeGreaterThanOrEqual(62);
      expect(bubbles).toBeLessThanOrEqual(88);
      expect(cells).not.toContain("#");

      const reached = openFloorFromPip(level.grid);
      for (const enemy of level.enemies) {
        expect(
          reached.has(`${String(enemy.x)},${String(enemy.y)}`),
          `${enemy.archetype} at (${String(enemy.x)}, ${String(enemy.y)})`,
        ).toBe(true);
      }
    });
  }
});
