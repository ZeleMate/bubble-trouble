import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  CLASSIC_CAMPAIGN_LEVELS,
  type BossConfig,
  type ClassicLevelDefinition,
  type LevelDefinition,
  SHOWCASE_LEVELS,
  validateLevel,
} from "../../src/sim/index.js";
import { LevelDefinitionSchema } from "../../src/sim/levels/schema.js";
import { parseAndValidateLevel } from "../../src/sim/levels/validateLevel.js";
import type { ShowcaseLevelDefinition } from "../../src/sim/types.js";
import { arenaGrid } from "../support/arena.js";

// Pip starts at (4, 5). Rows 1, 3 and 7 hold 15 pushable Bubbles, one of them a Bounce Bubble.
const CLASSIC_BASE: ClassicLevelDefinition = {
  schemaVersion: 1,
  mode: "classic",
  act: 2,
  id: "validate-classic",
  order: 1,
  name: "Validate Classic",
  theme: "act2_coral",
  musicTrack: "act2",
  width: ARENA_WIDTH,
  height: ARENA_HEIGHT,
  grid: arenaGrid([
    "",
    ".c.c.c.c.1",
    "",
    ".c.c.c.c.c",
    "",
    "....P",
    "",
    ".c.c.c.c.c",
  ]),
  enemies: [
    { archetype: "urchin", x: 9, y: 0 },
    { archetype: "urchin", x: 0, y: 8 },
  ],
  parSeconds: 60,
  parTimeBonus: 2000,
};

const SHOWCASE_NO_CURRENTS: ShowcaseLevelDefinition = {
  schemaVersion: 1,
  mode: "showcase",
  id: "validate-showcase",
  order: 1,
  name: "Validate Showcase",
  theme: "showcase_biolum",
  musicTrack: "act1",
  width: ARENA_WIDTH,
  height: ARENA_HEIGHT,
  grid: arenaGrid([
    "",
    ".c.c.c.c.1",
    "..#",
    ".c.c.c.c.c",
    "",
    "....P",
    "",
    ".c.c.c.c.c",
  ]),
  enemies: [
    { archetype: "urchin", x: 9, y: 0 },
    { archetype: "urchin", x: 0, y: 8 },
  ],
  parSeconds: 75,
  parTimeBonus: 4000,
};

const SHOWCASE_BASE: ShowcaseLevelDefinition = {
  ...SHOWCASE_NO_CURRENTS,
  currentGrid: arenaGrid(["", "", "", "", "", "", "", "", ".>>>v"]),
};

// A 3x3 Kraken at (6..8, 4..6) with Pip below it at (7, 9).
const BOSS: BossConfig = {
  kind: "abyssal_kraken",
  anchorX: 6,
  anchorY: 4,
  width: 3,
  height: 3,
  maxHp: 3,
  shieldTicks: 60,
  slamTelegraphTicks: 60,
  slamLanes: {
    N: [
      { x: 7, y: 1 },
      { x: 7, y: 2 },
      { x: 7, y: 3 },
    ],
    S: [
      { x: 7, y: 7 },
      { x: 7, y: 8 },
    ],
    W: [
      { x: 3, y: 5 },
      { x: 4, y: 5 },
      { x: 5, y: 5 },
    ],
    E: [
      { x: 9, y: 5 },
      { x: 10, y: 5 },
      { x: 11, y: 5 },
    ],
  },
  ammoSpawners: [
    { x: 4, y: 2 },
    { x: 10, y: 2 },
    { x: 4, y: 8 },
    { x: 10, y: 8 },
  ],
  minActiveAmmo: 4,
  refillIntervalTicks: 180,
  emergencyRefillTicks: 60,
  phases: [
    {
      phase: 1,
      currentGrid: arenaGrid([".>>>>v"]),
      slamIntervalTicks: 240,
      slamPattern: "single_cardinal",
      ammoPool: ["bounce1", "bounce2", "dynamite_std"],
      minionWave: [],
    },
    {
      phase: 2,
      currentGrid: arenaGrid(),
      slamIntervalTicks: 210,
      slamPattern: "double_perpendicular",
      ammoPool: ["bounce2", "dynamite_std"],
      minionWave: [{ archetype: "crab", x: 2, y: 8, spawnDelayTicks: 60 }],
    },
    {
      phase: 3,
      currentGrid: arenaGrid(),
      slamIntervalTicks: 180,
      slamPattern: "triple_aimed",
      ammoPool: ["bounce3", "dynamite_super"],
      minionWave: [{ archetype: "jelly", x: 12, y: 8, spawnDelayTicks: 60 }],
    },
  ],
};

const BOSS_BASE: ShowcaseLevelDefinition = {
  ...SHOWCASE_NO_CURRENTS,
  id: "validate-boss",
  name: "Validate Boss",
  theme: "showcase_volcanic",
  musicTrack: "kraken",
  grid: arenaGrid([
    "",
    "",
    "..1.........d",
    "",
    "",
    "",
    "",
    "",
    "",
    ".......P",
  ]),
  enemies: [
    { archetype: "urchin", x: 2, y: 1 },
    { archetype: "urchin", x: 12, y: 1 },
  ],
  boss: BOSS,
};

function withCell(
  grid: readonly string[],
  x: number,
  y: number,
  ch: string,
): readonly string[] {
  return grid.map((row, idx) =>
    idx === y ? row.slice(0, x) + ch + row.slice(x + 1) : row,
  );
}

function withCells(
  grid: readonly string[],
  cells: readonly (readonly [number, number, string])[],
): readonly string[] {
  return cells.reduce((acc, [x, y, ch]) => withCell(acc, x, y, ch), grid);
}

function withRow(
  grid: readonly string[],
  y: number,
  newRow: string,
): readonly string[] {
  return grid.map((row, idx) => (idx === y ? newRow : row));
}

function getCodes(result: ReturnType<typeof validateLevel>): string[] {
  if (result.ok) {
    return [];
  }
  return result.issues.map((issue) => issue.code);
}

describe("level schema and validateLevel()", () => {
  it("supports z.toJSONSchema() on LevelDefinitionSchema", () => {
    const jsonSchema = z.toJSONSchema(LevelDefinitionSchema);
    expect(Array.isArray(jsonSchema.oneOf)).toBe(true);
    expect(jsonSchema.oneOf).toHaveLength(2);
  });

  it("accepts every shipped Level and the test blueprints via validateLevel and parseAndValidateLevel", () => {
    const fixtures: readonly LevelDefinition[] = [
      ...CLASSIC_CAMPAIGN_LEVELS,
      ...SHOWCASE_LEVELS,
      CLASSIC_BASE,
      SHOWCASE_BASE,
      BOSS_BASE,
    ];

    for (const fixture of fixtures) {
      expect(validateLevel(fixture), fixture.id).toEqual({ ok: true });
      expect(parseAndValidateLevel(fixture), fixture.id).toEqual({ ok: true });
    }
  });

  it("normalizes undefined optional fields cleanly in parseAndValidateLevel", () => {
    const result = parseAndValidateLevel({
      ...CLASSIC_BASE,
      enemies: [
        { archetype: "urchin", x: 9, y: 0, spawnDelayTicks: undefined },
        { archetype: "urchin", x: 0, y: 8 },
      ],
      rulesOverrides: { readyTicks: 60, pipSpeed: undefined },
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects malformed inputs at Zod schema boundary", () => {
    const badInputs = [
      null,
      { ...CLASSIC_BASE, extraUnexpectedKey: true },
      { ...CLASSIC_BASE, mode: "arcade" },
      { ...CLASSIC_BASE, rulesOverrides: { pipSpeed: -1 } },
      { ...CLASSIC_BASE, rulesOverrides: { tickRateHz: 30 } },
    ];

    for (const bad of badInputs) {
      const result = parseAndValidateLevel(bad);
      expect(result.ok).toBe(false);
      expect(getCodes(result)).toContain("INVALID_SCHEMA");
    }
  });

  it("rejects invalid grid dimensions and invalid characters", () => {
    const shortGrid: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: CLASSIC_BASE.grid.slice(0, ARENA_HEIGHT - 1),
    };
    expect(getCodes(validateLevel(shortGrid))).toEqual([
      "INVALID_GRID_DIMENSIONS",
    ]);

    const badRowLength: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withRow(CLASSIC_BASE.grid, 0, "...."),
    };
    expect(getCodes(validateLevel(badRowLength))).toEqual([
      "INVALID_GRID_DIMENSIONS",
    ]);

    const badWidth = {
      ...CLASSIC_BASE,
      width: ARENA_WIDTH - 1,
    } as unknown as ClassicLevelDefinition;
    expect(getCodes(validateLevel(badWidth))).toEqual([
      "INVALID_GRID_DIMENSIONS",
    ]);

    const badChar: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCell(CLASSIC_BASE.grid, 7, 0, "X"),
    };
    expect(getCodes(validateLevel(badChar))).toContain("INVALID_GRID_CHAR");
  });

  it("rejects missing, duplicate, or boxed-in Pip starts", () => {
    const noPip: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCell(CLASSIC_BASE.grid, 4, 5, "."),
    };
    expect(getCodes(validateLevel(noPip))).toContain("MISSING_PIP_START");

    const twoPips: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCell(CLASSIC_BASE.grid, 0, 0, "P"),
    };
    expect(getCodes(validateLevel(twoPips))).toContain("DUPLICATE_PIP_START");

    const boxedPip: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCells(CLASSIC_BASE.grid, [
        [3, 5, "#"],
        [5, 5, "#"],
        [4, 4, "#"],
      ]),
    };
    expect(getCodes(validateLevel(boxedPip))).toContain(
      "PIP_INSUFFICIENT_OPEN_NEIGHBORS",
    );
  });

  it("validates enemy placement, reachability, proximity, and Ink Squid LOS", () => {
    const noEnemies: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      enemies: [],
    };
    expect(getCodes(validateLevel(noEnemies))).toContain("NO_WIN_CONDITION");

    const outOfBounds: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      enemies: [
        { archetype: "urchin", x: ARENA_WIDTH, y: 2 },
        { archetype: "urchin", x: 0, y: 8 },
      ],
    };
    expect(getCodes(validateLevel(outOfBounds))).toContain(
      "ENEMY_OUT_OF_BOUNDS",
    );

    const onBubble: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      enemies: [
        { archetype: "urchin", x: 1, y: 1 },
        { archetype: "urchin", x: 0, y: 8 },
      ],
    };
    expect(getCodes(validateLevel(onBubble))).toContain("ENEMY_INVALID_TILE");

    // Walls close off the bottom-right corner cell.
    const right = ARENA_WIDTH - 1;
    const bottom = ARENA_HEIGHT - 1;
    const unreachableEnemy: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCells(CLASSIC_BASE.grid, [
        [right - 1, bottom, "#"],
        [right, bottom - 1, "#"],
      ]),
      enemies: [
        { archetype: "urchin", x: right, y: bottom },
        { archetype: "urchin", x: 0, y: 8 },
      ],
    };
    expect(getCodes(validateLevel(unreachableEnemy))).toContain(
      "ENEMY_UNREACHABLE",
    );

    // Pip (4, 5) -> (4, 2) is 3 tiles -> rejected
    const tooClose: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      enemies: [
        { archetype: "urchin", x: 4, y: 2 },
        { archetype: "urchin", x: 0, y: 8 },
      ],
    };
    expect(getCodes(validateLevel(tooClose))).toContain(
      "ENEMY_TOO_CLOSE_TO_PIP",
    );

    // Delayed enemy closer than 4 tiles is allowed
    const delayedClose: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      enemies: [
        { archetype: "urchin", x: 4, y: 3, spawnDelayTicks: 600 },
        { archetype: "urchin", x: 0, y: 8 },
      ],
    };
    expect(validateLevel(delayedClose)).toEqual({ ok: true });

    // Initial Ink Squid with clear vertical LOS to Pip (4, 5) from (4, 0)
    const squidLos: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      enemies: [
        { archetype: "squid", x: 4, y: 0 },
        { archetype: "urchin", x: 0, y: 8 },
      ],
    };
    expect(getCodes(validateLevel(squidLos))).toContain("SQUID_INITIAL_LOS");

    // Blocking cell (bubble 'c') breaks Ink Squid LOS
    const squidBlocked: ClassicLevelDefinition = {
      ...squidLos,
      grid: withCell(CLASSIC_BASE.grid, 4, 3, "c"),
    };
    expect(validateLevel(squidBlocked)).toEqual({ ok: true });
  });

  it("enforces anti-starvation ammo floors and special ammo requirement after classic-01", () => {
    // 5 pushable Bubbles for 2 enemies; 6 are needed.
    const lowAmmo: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: arenaGrid(["", ".c.c.c.c.1", "", "", "", "....P"]),
    };
    expect(getCodes(validateLevel(lowAmmo))).toContain(
      "INSUFFICIENT_AMMO_FLOOR",
    );

    const plainGrid = CLASSIC_BASE.grid.map((row) => row.replaceAll("1", "c"));
    const noSpecialClassic: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: plainGrid,
    };
    expect(getCodes(validateLevel(noSpecialClassic))).toContain(
      "MISSING_SPECIAL_AMMO",
    );

    const firstLevelPlain: ClassicLevelDefinition = {
      ...noSpecialClassic,
      act: 1,
      order: 1,
      theme: "act1_shallows",
      musicTrack: "act1",
    };
    expect(validateLevel(firstLevelPlain)).toEqual({ ok: true });

    const noSpecialShowcase: ShowcaseLevelDefinition = {
      ...SHOWCASE_BASE,
      grid: SHOWCASE_BASE.grid.map((row) => row.replaceAll(/[123dD]/g, "c")),
    };
    expect(getCodes(validateLevel(noSpecialShowcase))).toContain(
      "MISSING_SPECIAL_AMMO",
    );
  });

  it("enforces Jewel counts, non-contiguity, and cardinal pushability", () => {
    const threeJewels = withCells(CLASSIC_BASE.grid, [
      [1, 1, "J"],
      [5, 3, "J"],
      [9, 7, "J"],
    ]);
    expect(validateLevel({ ...CLASSIC_BASE, grid: threeJewels })).toEqual({
      ok: true,
    });

    const badJewelCount: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCell(threeJewels, 9, 7, "c"),
    };
    expect(getCodes(validateLevel(badJewelCount))).toContain(
      "INVALID_JEWEL_COUNT",
    );

    // 4 Jewels are allowed
    const fourJewels: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCell(threeJewels, 3, 7, "J"),
    };
    expect(validateLevel(fourJewels)).toEqual({ ok: true });

    // 3 orthogonally contiguous Jewels (L-shape) -> rejected
    const contiguousJewels: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCells(CLASSIC_BASE.grid, [
        [7, 1, "J"],
        [8, 1, "J"],
        [8, 2, "J"],
      ]),
    };
    expect(getCodes(validateLevel(contiguousJewels))).toContain(
      "CONTIGUOUS_INITIAL_JEWELS",
    );

    // Jewel pinned in corner (0, 0) -> unpushable along both axes
    const pinnedJewel: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCells(threeJewels, [
        [9, 7, "c"],
        [0, 0, "J"],
      ]),
    };
    expect(getCodes(validateLevel(pinnedJewel))).toContain("UNPUSHABLE_JEWEL");

    // Jewel at (5, 3) with walls on its left and above it: Pip has nowhere to stand to push it
    const walledJewel: ClassicLevelDefinition = {
      ...CLASSIC_BASE,
      grid: withCells(threeJewels, [
        [4, 3, "#"],
        [5, 2, "#"],
      ]),
    };
    expect(getCodes(validateLevel(walledJewel))).toContain("UNPUSHABLE_JEWEL");
  });

  it("validates Showcase currents and Abyssal Kraken boss geometry invariants", () => {
    const badCurrentDims: ShowcaseLevelDefinition = {
      ...SHOWCASE_BASE,
      currentGrid: ["..."],
    };
    expect(getCodes(validateLevel(badCurrentDims))).toContain(
      "INVALID_CURRENT_GRID_DIMENSIONS",
    );

    const baseCurrents = SHOWCASE_BASE.currentGrid ?? [];
    const badCurrentChar: ShowcaseLevelDefinition = {
      ...SHOWCASE_BASE,
      currentGrid: withCell(baseCurrents, 7, 0, "X"),
    };
    expect(getCodes(validateLevel(badCurrentChar))).toContain(
      "INVALID_CURRENT_GRID_CHAR",
    );

    // (2, 2) is a wall in SHOWCASE_BASE
    const currentOnWall: ShowcaseLevelDefinition = {
      ...SHOWCASE_BASE,
      currentGrid: withCell(baseCurrents, 2, 2, ">"),
    };
    expect(getCodes(validateLevel(currentOnWall))).toContain(
      "CURRENT_ON_OBSTACLE",
    );

    const currentOnBoss: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      boss: {
        ...BOSS,
        phases: [
          { ...BOSS.phases[0], currentGrid: withCell(arenaGrid(), 7, 5, "v") },
          BOSS.phases[1],
          BOSS.phases[2],
        ],
      },
    };
    expect(getCodes(validateLevel(currentOnBoss))).toContain(
      "CURRENT_ON_OBSTACLE",
    );

    const outOfBoundsBoss: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      boss: { ...BOSS, anchorX: ARENA_WIDTH - 2 },
    };
    expect(getCodes(validateLevel(outOfBoundsBoss))).toContain(
      "BOSS_FOOTPRINT_OUT_OF_BOUNDS",
    );

    // An unbounded footprint loop would never finish on these sizes
    for (const anchor of [0, -5]) {
      const hugeBoss: ShowcaseLevelDefinition = {
        ...BOSS_BASE,
        boss: {
          ...BOSS,
          anchorX: anchor,
          anchorY: anchor,
          width: Number.MAX_SAFE_INTEGER - 10,
          height: Number.MAX_SAFE_INTEGER - 10,
        },
      };
      const hugeCodes = getCodes(parseAndValidateLevel(hugeBoss));
      expect(hugeCodes).toContain("BOSS_FOOTPRINT_OUT_OF_BOUNDS");
      expect(hugeCodes).toContain("BOSS_FOOTPRINT_BLOCKED");
    }

    const blockedBoss: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      grid: withCell(BOSS_BASE.grid, 7, 5, "#"),
    };
    expect(getCodes(validateLevel(blockedBoss))).toContain(
      "BOSS_FOOTPRINT_BLOCKED",
    );

    const enemyInBoss: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      enemies: [{ archetype: "urchin", x: 7, y: 5 }],
    };
    expect(getCodes(validateLevel(enemyInBoss))).toContain(
      "ENEMY_IN_BOSS_FOOTPRINT",
    );

    const duplicateSpawner: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      boss: {
        ...BOSS,
        ammoSpawners: [
          { x: 4, y: 2 },
          { x: 4, y: 2 },
        ],
      },
    };
    expect(getCodes(validateLevel(duplicateSpawner))).toContain(
      "BOSS_SPAWNER_INVALID",
    );

    const emptySpawners: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      boss: { ...BOSS, ammoSpawners: [] },
    };
    expect(getCodes(validateLevel(emptySpawners))).toContain(
      "BOSS_SPAWNER_INVALID",
    );

    const badSlamLane: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      boss: {
        ...BOSS,
        slamLanes: {
          ...BOSS.slamLanes,
          N: [{ x: 7, y: 5 }],
          S: [],
        },
      },
    };
    const slamCodes = getCodes(validateLevel(badSlamLane));
    expect(slamCodes).toContain("BOSS_SLAM_LANE_INVALID");

    const badPhaseOrder: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      boss: {
        ...BOSS,
        phases: [
          {
            ...BOSS.phases[0],
            phase: 2,
            slamIntervalTicks: 30,
            ammoPool: [],
          },
          BOSS.phases[1],
          {
            ...BOSS.phases[2],
            minionWave: [{ archetype: "jelly", x: 7, y: 5 }],
          },
        ],
      },
    };
    const phaseCodes = getCodes(validateLevel(badPhaseOrder));
    expect(phaseCodes).toContain("BOSS_PHASE_INVALID");
    expect(phaseCodes).toContain("BOSS_MINION_INVALID");

    const badPhaseCount = {
      ...BOSS_BASE,
      boss: {
        ...BOSS,
        phases: [BOSS.phases[0]],
      },
    } as unknown as ShowcaseLevelDefinition;
    expect(getCodes(validateLevel(badPhaseCount))).toContain(
      "BOSS_PHASE_INVALID",
    );
  });

  it("handles jewel pushability when boss footprint blocks one neighbor and unreachable spawner", () => {
    // Jewel at (6, 3) has the boss below and a wall above,
    // but is open at (5, 3) and (7, 3) -> still pushable horizontally.
    const jewelNearBoss: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      grid: withCells(BOSS_BASE.grid, [
        [2, 2, "J"],
        [12, 2, "J"],
        [6, 2, "#"],
        [6, 3, "J"],
      ]),
    };
    expect(validateLevel(jewelNearBoss)).toEqual({ ok: true });

    // A boss whose Jewel sits between the footprint and a wall on its only open axis.
    const jewelPinnedByBoss: ShowcaseLevelDefinition = {
      ...jewelNearBoss,
      grid: withCell(jewelNearBoss.grid, 5, 3, "#"),
    };
    expect(getCodes(validateLevel(jewelPinnedByBoss))).toContain(
      "UNPUSHABLE_JEWEL",
    );

    // Unreachable spawner behind a wall ring at (0, 0)
    const unreachableSpawner: ShowcaseLevelDefinition = {
      ...BOSS_BASE,
      grid: withCells(BOSS_BASE.grid, [
        [1, 0, "#"],
        [0, 1, "#"],
        [1, 1, "#"],
      ]),
      boss: {
        ...BOSS,
        ammoSpawners: [{ x: 0, y: 0 }],
      },
    };
    expect(getCodes(validateLevel(unreachableSpawner))).toContain(
      "BOSS_SPAWNER_INVALID",
    );
  });
});
