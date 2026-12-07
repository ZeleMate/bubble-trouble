import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  type ClassicLevelDefinition,
  type LevelDefinition,
  LevelDefinitionSchema,
  type ShowcaseLevelDefinition,
  parseAndValidateLevel,
  validateLevel,
} from "../../src/sim/index.js";

const CLASSIC_01: ClassicLevelDefinition = {
  schemaVersion: 1,
  mode: "classic",
  act: 1,
  id: "classic-01",
  order: 1,
  name: "Tidepool Warmup",
  theme: "act1_shallows",
  musicTrack: "act1",
  width: 15,
  height: 13,
  grid: [
    "...............",
    ".##...c.c...##.",
    ".#..c.....c..#.",
    ".....c...c.....",
    "...c.......c...",
    "......c.c......",
    "..c.........c..",
    "......c.c......",
    "...c.......c...",
    "...............",
    ".#..c..P..c..#.",
    ".##...c.c...##.",
    "...............",
  ],
  enemies: [
    { archetype: "urchin", x: 7, y: 2 },
    { archetype: "urchin", x: 3, y: 5 },
    { archetype: "urchin", x: 11, y: 5 },
  ],
  parSeconds: 60,
  parTimeBonus: 2000,
};

const CLASSIC_02: ClassicLevelDefinition = {
  schemaVersion: 1,
  mode: "classic",
  act: 1,
  id: "classic-02",
  order: 2,
  name: "Reef Ricochet",
  theme: "act1_shallows",
  musicTrack: "act1",
  width: 15,
  height: 13,
  grid: [
    "...............",
    "...#...1...#...",
    "..c..c...c..c..",
    ".#...#...#...#.",
    "....1.....1....",
    "..c...c.c...c..",
    ".....#...#.....",
    "..c...c.c...c..",
    "....1.....1....",
    ".#...#...#...#.",
    "..c..c.P.c..c..",
    "...#...1...#...",
    "...............",
  ],
  enemies: [
    { archetype: "urchin", x: 1, y: 1 },
    { archetype: "urchin", x: 13, y: 1 },
    { archetype: "urchin", x: 3, y: 6 },
    { archetype: "urchin", x: 11, y: 6 },
  ],
  parSeconds: 65,
  parTimeBonus: 2000,
};

const CLASSIC_07: ClassicLevelDefinition = {
  schemaVersion: 1,
  mode: "classic",
  act: 3,
  id: "classic-07",
  order: 1,
  name: "Emerald Vault",
  theme: "act3_kelp",
  musicTrack: "act3",
  width: 15,
  height: 13,
  grid: [
    "...............",
    "..c..#...#..c..",
    "..J..1...1..J..",
    "..#.........#..",
    "....c..3..c....",
    ".#..2.....2..#.",
    "....c..J..c....",
    ".#..1.....1..#.",
    "....c..3..c....",
    "..#.........#..",
    "..c....P....c..",
    ".....#...#.....",
    "...............",
  ],
  enemies: [
    { archetype: "urchin", x: 7, y: 1 },
    { archetype: "urchin", x: 1, y: 6 },
    { archetype: "crab", x: 13, y: 6 },
    { archetype: "squid", x: 13, y: 3 },
    { archetype: "crab", x: 1, y: 3, spawnDelayTicks: 660 },
  ],
  parSeconds: 75,
  parTimeBonus: 4000,
};

const SHOWCASE_01: ShowcaseLevelDefinition = {
  schemaVersion: 1,
  mode: "showcase",
  id: "showcase-01",
  order: 1,
  name: "Sunbeam Slipstream",
  theme: "act1_shallows",
  musicTrack: "act1",
  width: 15,
  height: 13,
  grid: [
    "...............",
    "..c....1....c..",
    "..##..c.c..##..",
    "..#..2...2..#..",
    "....1..#..1....",
    ".c...d...d...c.",
    "....2..3..2....",
    ".c...1...1...c.",
    "....c..#..c....",
    "..#.........#..",
    "..##...P...##..",
    "..c....3....c..",
    "...............",
  ],
  currentGrid: [
    "...............",
    ".>>>>>>>>>>>>v.",
    ".^...........v.",
    ".^...>>>>v...v.",
    ".^...^...v...v.",
    ".^...^...v...v.",
    ".^...^...v...v.",
    ".^...^...v...v.",
    ".^...^...v...v.",
    ".^...^<<<<...v.",
    ".^...........v.",
    ".^<<<<<<<<<<<<.",
    "...............",
  ],
  enemies: [
    { archetype: "urchin", x: 5, y: 1 },
    { archetype: "urchin", x: 9, y: 1 },
    { archetype: "crab", x: 1, y: 6 },
    { archetype: "crab", x: 13, y: 6 },
    { archetype: "squid", x: 7, y: 2, spawnDelayTicks: 660 },
  ],
  parSeconds: 75,
  parTimeBonus: 4000,
};

const SHOWCASE_02: ShowcaseLevelDefinition = {
  schemaVersion: 1,
  mode: "showcase",
  id: "showcase-02",
  order: 2,
  name: "Bioluminescent Rift",
  theme: "showcase_biolum",
  musicTrack: "act3",
  width: 15,
  height: 13,
  grid: [
    "...............",
    ".#..c..3..c..#.",
    "...1..#.#..1...",
    ".c..J..d..J..c.",
    "..#...2.2...#..",
    "...d..D.D..d...",
    "..c...#.#...c..",
    "...1..J.c..1...",
    "..#...2.2...#..",
    ".c....3.c....c.",
    "...c...P...c...",
    ".#....1.c....#.",
    "...............",
  ],
  currentGrid: [
    "...............",
    "....v.....^....",
    "....v.....^....",
    "....v.....^....",
    "....v.....^....",
    "..>>>.....<<<..",
    "....v.....^....",
    "..>>>.....<<<..",
    "....v.....^....",
    "....v.....^....",
    "....v.....^....",
    "....v.....^....",
    "...............",
  ],
  enemies: [
    { archetype: "crab", x: 0, y: 2 },
    { archetype: "squid", x: 13, y: 2 },
    { archetype: "squid", x: 1, y: 8 },
    { archetype: "jelly", x: 7, y: 0 },
    { archetype: "crab", x: 14, y: 8, spawnDelayTicks: 540 },
    { archetype: "jelly", x: 7, y: 6, spawnDelayTicks: 840 },
  ],
  parSeconds: 85,
  parTimeBonus: 5000,
};

const SHOWCASE_03: ShowcaseLevelDefinition = {
  schemaVersion: 1,
  mode: "showcase",
  id: "showcase-03",
  order: 3,
  name: "Caldera of the Abyssal Kraken",
  theme: "showcase_volcanic",
  musicTrack: "kraken",
  width: 15,
  height: 13,
  grid: [
    "...............",
    "...............",
    ".....1...1.....",
    "...#.......#...",
    "..2.........2..",
    "...............",
    "...............",
    "...............",
    "..d.........d..",
    "...#.......#...",
    "...............",
    "...............",
    ".......P.......",
  ],
  enemies: [
    { archetype: "urchin", x: 2, y: 2 },
    { archetype: "urchin", x: 12, y: 2 },
  ],
  parSeconds: 120,
  parTimeBonus: 7500,
  rulesOverrides: {
    drifterSpawnTicks: 600,
  },
  boss: {
    kind: "abyssal_kraken",
    anchorX: 6,
    anchorY: 5,
    width: 3,
    height: 3,
    maxHp: 3,
    shieldTicks: 60,
    slamTelegraphTicks: 60,
    slamLanes: {
      N: [
        { x: 7, y: 2 },
        { x: 7, y: 3 },
        { x: 7, y: 4 },
      ],
      S: [
        { x: 7, y: 8 },
        { x: 7, y: 9 },
        { x: 7, y: 10 },
      ],
      W: [
        { x: 3, y: 6 },
        { x: 4, y: 6 },
        { x: 5, y: 6 },
      ],
      E: [
        { x: 9, y: 6 },
        { x: 10, y: 6 },
        { x: 11, y: 6 },
      ],
    },
    ammoSpawners: [
      { x: 4, y: 2 },
      { x: 10, y: 2 },
      { x: 4, y: 10 },
      { x: 10, y: 10 },
    ],
    minActiveAmmo: 4,
    refillIntervalTicks: 180,
    emergencyRefillTicks: 60,
    phases: [
      {
        phase: 1,
        currentGrid: [
          "...............",
          ".>>>>>>v>>>>>v.",
          ".^...........v.",
          ".^...........v.",
          ".^...........v.",
          ".^...........v.",
          ".>...........<.",
          ".^...........v.",
          ".^...........v.",
          ".^...........v.",
          ".^...........v.",
          ".^<<<<<^<<<<<<.",
          "...............",
        ],
        slamIntervalTicks: 240,
        slamPattern: "single_cardinal",
        ammoPool: ["bounce1", "bounce1", "bounce2", "dynamite_std"],
        minionWave: [],
      },
      {
        phase: 2,
        currentGrid: [
          "...............",
          ".v<<<<<v<<<<<<.",
          ".v...........^.",
          ".v...........^.",
          ".v...........^.",
          ".v...........^.",
          ".>...........<.",
          ".v...........^.",
          ".v...........^.",
          ".v...........^.",
          ".v...........^.",
          ".>>>>>>^>>>>>^.",
          "...............",
        ],
        slamIntervalTicks: 210,
        slamPattern: "double_perpendicular",
        ammoPool: ["bounce2", "bounce2", "dynamite_std", "dynamite_std"],
        minionWave: [
          { archetype: "crab", x: 2, y: 10, spawnDelayTicks: 60 },
          { archetype: "crab", x: 12, y: 10, spawnDelayTicks: 60 },
        ],
      },
      {
        phase: 3,
        currentGrid: [
          "...............",
          ".>>>>>>v<<<<<<.",
          ".^...........^.",
          ".^...........^.",
          "..>>>>v.v<<<<..",
          "...............",
          ".>...........<.",
          "...............",
          "..>>>>^.^<<<<..",
          ".v...........v.",
          ".v...........v.",
          ".>>>>>>^<<<<<<.",
          "...............",
        ],
        slamIntervalTicks: 180,
        slamPattern: "triple_aimed",
        ammoPool: ["bounce3", "bounce3", "dynamite_std", "dynamite_super"],
        minionWave: [
          { archetype: "squid", x: 2, y: 2, spawnDelayTicks: 60 },
          { archetype: "jelly", x: 12, y: 10, spawnDelayTicks: 60 },
        ],
      },
    ],
  },
};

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

  it("accepts canonical Classic and Showcase blueprints via validateLevel and parseAndValidateLevel", () => {
    const fixtures: readonly LevelDefinition[] = [
      CLASSIC_01,
      CLASSIC_02,
      CLASSIC_07,
      SHOWCASE_01,
      SHOWCASE_02,
      SHOWCASE_03,
    ];

    for (const fixture of fixtures) {
      expect(validateLevel(fixture)).toEqual({ ok: true });
      expect(parseAndValidateLevel(fixture)).toEqual({ ok: true });
    }
  });

  it("normalizes undefined optional fields cleanly in parseAndValidateLevel", () => {
    const raw = {
      ...CLASSIC_01,
      enemies: [
        { archetype: "urchin", x: 7, y: 2, spawnDelayTicks: undefined },
      ],
      rulesOverrides: { readyTicks: 60, pipSpeed: undefined },
    };

    const result = parseAndValidateLevel({
      ...raw,
      grid: CLASSIC_01.grid,
      enemies: [
        { archetype: "urchin", x: 7, y: 2, spawnDelayTicks: undefined },
        { archetype: "urchin", x: 3, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
      ],
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects malformed inputs at Zod schema boundary", () => {
    const badInputs = [
      null,
      { ...CLASSIC_01, extraUnexpectedKey: true },
      { ...CLASSIC_01, mode: "arcade" },
      { ...CLASSIC_01, rulesOverrides: { pipSpeed: -1 } },
      { ...CLASSIC_01, rulesOverrides: { tickRateHz: 30 } },
    ];

    for (const bad of badInputs) {
      const result = parseAndValidateLevel(bad);
      expect(result.ok).toBe(false);
      expect(getCodes(result)).toContain("INVALID_SCHEMA");
    }
  });

  it("rejects invalid grid dimensions and invalid characters", () => {
    const shortGrid: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: CLASSIC_01.grid.slice(0, 12),
    };
    expect(getCodes(validateLevel(shortGrid))).toEqual([
      "INVALID_GRID_DIMENSIONS",
    ]);

    const badRowLength: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: withRow(CLASSIC_01.grid, 0, "...."),
    };
    expect(getCodes(validateLevel(badRowLength))).toEqual([
      "INVALID_GRID_DIMENSIONS",
    ]);

    const badWidth = {
      ...CLASSIC_01,
      width: 14,
    } as unknown as ClassicLevelDefinition;
    expect(getCodes(validateLevel(badWidth))).toEqual([
      "INVALID_GRID_DIMENSIONS",
    ]);

    const badChar: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: withRow(CLASSIC_01.grid, 0, ".......X......."),
    };
    expect(getCodes(validateLevel(badChar))).toContain("INVALID_GRID_CHAR");
  });

  it("rejects missing, duplicate, or boxed-in Pip starts", () => {
    const noPip: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: withRow(CLASSIC_01.grid, 10, ".#..c.....c..#."),
    };
    expect(getCodes(validateLevel(noPip))).toContain("MISSING_PIP_START");

    const twoPips: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: withRow(CLASSIC_01.grid, 0, "P.............."),
    };
    expect(getCodes(validateLevel(twoPips))).toContain("DUPLICATE_PIP_START");

    const boxedPip: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: withRow(
        withRow(
          withRow(CLASSIC_01.grid, 9, ".......#......."),
          10,
          ".#..c.#P#.c..#.",
        ),
        11,
        ".##...c.c...##.",
      ),
    };
    expect(getCodes(validateLevel(boxedPip))).toContain(
      "PIP_INSUFFICIENT_OPEN_NEIGHBORS",
    );
  });

  it("validates enemy placement, reachability, proximity, and Ink Squid LOS", () => {
    const noEnemies: ClassicLevelDefinition = {
      ...CLASSIC_01,
      enemies: [],
    };
    expect(getCodes(validateLevel(noEnemies))).toContain("NO_WIN_CONDITION");

    const outOfBounds: ClassicLevelDefinition = {
      ...CLASSIC_01,
      enemies: [
        { archetype: "urchin", x: 15, y: 2 },
        { archetype: "urchin", x: 3, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
      ],
    };
    expect(getCodes(validateLevel(outOfBounds))).toContain(
      "ENEMY_OUT_OF_BOUNDS",
    );

    const onBubble: ClassicLevelDefinition = {
      ...CLASSIC_01,
      enemies: [
        { archetype: "urchin", x: 6, y: 1 },
        { archetype: "urchin", x: 3, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
      ],
    };
    expect(getCodes(validateLevel(onBubble))).toContain("ENEMY_INVALID_TILE");

    const unreachableGrid = withRow(
      withRow(
        withRow(CLASSIC_01.grid, 0, "###............"),
        1,
        "#.#...c.c...##.",
      ),
      2,
      "###.c.....c..#.",
    );
    const unreachableEnemy: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: unreachableGrid,
      enemies: [
        { archetype: "urchin", x: 1, y: 1 },
        { archetype: "urchin", x: 3, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
      ],
    };
    expect(getCodes(validateLevel(unreachableEnemy))).toContain(
      "ENEMY_UNREACHABLE",
    );

    // Distance 3 from Pip (7, 10) -> (7, 7) is 3 tiles -> rejected
    const tooClose: ClassicLevelDefinition = {
      ...CLASSIC_01,
      enemies: [
        { archetype: "urchin", x: 7, y: 7 },
        { archetype: "urchin", x: 3, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
      ],
    };
    expect(getCodes(validateLevel(tooClose))).toContain(
      "ENEMY_TOO_CLOSE_TO_PIP",
    );

    // Delayed enemy closer than 4 tiles is allowed
    const delayedClose: ClassicLevelDefinition = {
      ...CLASSIC_01,
      enemies: [
        { archetype: "urchin", x: 7, y: 8, spawnDelayTicks: 600 },
        { archetype: "urchin", x: 3, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
      ],
    };
    expect(validateLevel(delayedClose)).toEqual({ ok: true });

    // Initial Ink Squid with clear vertical LOS to Pip (7, 10) from (7, 1)
    const squidLos: ClassicLevelDefinition = {
      ...CLASSIC_01,
      enemies: [
        { archetype: "squid", x: 7, y: 1 },
        { archetype: "urchin", x: 3, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
      ],
    };
    expect(getCodes(validateLevel(squidLos))).toContain("SQUID_INITIAL_LOS");

    // Blocking cell (bubble 'c') breaks Ink Squid LOS
    const squidBlocked: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: withRow(CLASSIC_01.grid, 6, "..c....c....c.."),
      enemies: [
        { archetype: "squid", x: 7, y: 1 },
        { archetype: "urchin", x: 3, y: 5 },
        { archetype: "urchin", x: 11, y: 5 },
      ],
    };
    expect(validateLevel(squidBlocked)).toEqual({ ok: true });
  });

  it("enforces anti-starvation ammo floors and special ammo requirement after classic-01", () => {
    const lowAmmo: ClassicLevelDefinition = {
      ...CLASSIC_01,
      grid: [
        "...............",
        ".##.........##.",
        ".#...........#.",
        "...............",
        "...............",
        "......c.c......",
        "...............",
        "...............",
        "...............",
        "...............",
        ".#.....P.....#.",
        ".##.........##.",
        "...............",
      ],
    };
    expect(getCodes(validateLevel(lowAmmo))).toContain(
      "INSUFFICIENT_AMMO_FLOOR",
    );

    const noSpecialClassic02: ClassicLevelDefinition = {
      ...CLASSIC_02,
      grid: CLASSIC_02.grid.map((row) => row.replaceAll("1", "c")),
    };
    expect(getCodes(validateLevel(noSpecialClassic02))).toContain(
      "MISSING_SPECIAL_AMMO",
    );

    const noSpecialShowcase01: ShowcaseLevelDefinition = {
      ...SHOWCASE_01,
      grid: SHOWCASE_01.grid.map((row) => row.replaceAll(/[123dD]/g, "c")),
    };
    expect(getCodes(validateLevel(noSpecialShowcase01))).toContain(
      "MISSING_SPECIAL_AMMO",
    );
  });

  it("enforces Jewel counts, non-contiguity, and cardinal pushability", () => {
    const badJewelCount: ClassicLevelDefinition = {
      ...CLASSIC_07,
      grid: withRow(CLASSIC_07.grid, 6, "....c.....c...."),
    };
    expect(getCodes(validateLevel(badJewelCount))).toContain(
      "INVALID_JEWEL_COUNT",
    );

    // 4 Jewels are allowed
    const fourJewels: ClassicLevelDefinition = {
      ...CLASSIC_07,
      grid: withRow(CLASSIC_07.grid, 4, "....c.J3..c...."),
    };
    expect(validateLevel(fourJewels)).toEqual({ ok: true });

    // 3 orthogonally contiguous Jewels (L-shape) -> rejected
    const contiguousJewels: ClassicLevelDefinition = {
      ...CLASSIC_07,
      grid: withRow(
        withRow(
          withRow(CLASSIC_07.grid, 2, "..c..1...1..c.."),
          6,
          "....c.JJ..c....",
        ),
        7,
        ".#..1.J...1..#.",
      ),
    };
    expect(getCodes(validateLevel(contiguousJewels))).toContain(
      "CONTIGUOUS_INITIAL_JEWELS",
    );

    // Jewel pinned in corner (0, 0) -> unpushable along both axes
    const pinnedJewel: ClassicLevelDefinition = {
      ...CLASSIC_07,
      grid: withRow(
        withRow(CLASSIC_07.grid, 0, "J.............."),
        2,
        "..c..1...1..J..",
      ),
    };
    expect(getCodes(validateLevel(pinnedJewel))).toContain("UNPUSHABLE_JEWEL");

    // Jewel flanked by # on left and boss footprint / # on top & bottom -> unpushable
    const walledJewel: ClassicLevelDefinition = {
      ...CLASSIC_07,
      grid: withRow(
        withRow(
          withRow(CLASSIC_07.grid, 5, ".#..2.#...2..#."),
          6,
          "....c#J#..c....",
        ),
        7,
        ".#..1.#...1..#.",
      ),
    };
    expect(getCodes(validateLevel(walledJewel))).toContain("UNPUSHABLE_JEWEL");
  });

  it("validates Showcase currents and Abyssal Kraken boss geometry invariants", () => {
    const badCurrentDims: ShowcaseLevelDefinition = {
      ...SHOWCASE_01,
      currentGrid: ["..."],
    };
    expect(getCodes(validateLevel(badCurrentDims))).toContain(
      "INVALID_CURRENT_GRID_DIMENSIONS",
    );

    const badCurrentChar: ShowcaseLevelDefinition = {
      ...SHOWCASE_01,
      currentGrid: withRow(SHOWCASE_01.currentGrid ?? [], 0, ".......X......."),
    };
    expect(getCodes(validateLevel(badCurrentChar))).toContain(
      "INVALID_CURRENT_GRID_CHAR",
    );

    const currentOnWall: ShowcaseLevelDefinition = {
      ...SHOWCASE_01,
      currentGrid: withRow(SHOWCASE_01.currentGrid ?? [], 2, "..>..........v."),
    };
    expect(getCodes(validateLevel(currentOnWall))).toContain(
      "CURRENT_ON_OBSTACLE",
    );

    const baseBoss = SHOWCASE_03.boss;
    expect(baseBoss).toBeDefined();
    if (baseBoss === undefined) {
      return;
    }

    const outOfBoundsBoss: ShowcaseLevelDefinition = {
      ...SHOWCASE_03,
      boss: { ...baseBoss, anchorX: 13 },
    };
    expect(getCodes(validateLevel(outOfBoundsBoss))).toContain(
      "BOSS_FOOTPRINT_OUT_OF_BOUNDS",
    );

    // An unbounded footprint loop would never finish on these sizes
    for (const anchor of [0, -5]) {
      const hugeBoss: ShowcaseLevelDefinition = {
        ...SHOWCASE_03,
        boss: {
          ...baseBoss,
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
      ...SHOWCASE_03,
      grid: withRow(SHOWCASE_03.grid, 6, ".......#......."),
    };
    expect(getCodes(validateLevel(blockedBoss))).toContain(
      "BOSS_FOOTPRINT_BLOCKED",
    );

    const enemyInBoss: ShowcaseLevelDefinition = {
      ...SHOWCASE_03,
      enemies: [{ archetype: "urchin", x: 7, y: 6 }],
    };
    expect(getCodes(validateLevel(enemyInBoss))).toContain(
      "ENEMY_IN_BOSS_FOOTPRINT",
    );

    const duplicateSpawner: ShowcaseLevelDefinition = {
      ...SHOWCASE_03,
      boss: {
        ...baseBoss,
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
      ...SHOWCASE_03,
      boss: { ...baseBoss, ammoSpawners: [] },
    };
    expect(getCodes(validateLevel(emptySpawners))).toContain(
      "BOSS_SPAWNER_INVALID",
    );

    const badSlamLane: ShowcaseLevelDefinition = {
      ...SHOWCASE_03,
      boss: {
        ...baseBoss,
        slamLanes: {
          ...baseBoss.slamLanes,
          N: [{ x: 7, y: 6 }],
          S: [],
        },
      },
    };
    const slamCodes = getCodes(validateLevel(badSlamLane));
    expect(slamCodes).toContain("BOSS_SLAM_LANE_INVALID");

    const badPhaseOrder: ShowcaseLevelDefinition = {
      ...SHOWCASE_03,
      boss: {
        ...baseBoss,
        phases: [
          {
            ...baseBoss.phases[0],
            phase: 2,
            slamIntervalTicks: 30,
            ammoPool: [],
          },
          baseBoss.phases[1],
          {
            ...baseBoss.phases[2],
            minionWave: [{ archetype: "jelly", x: 7, y: 6 }],
          },
        ],
      },
    };
    const phaseCodes = getCodes(validateLevel(badPhaseOrder));
    expect(phaseCodes).toContain("BOSS_PHASE_INVALID");
    expect(phaseCodes).toContain("BOSS_MINION_INVALID");

    const badPhaseCount = {
      ...SHOWCASE_03,
      boss: {
        ...baseBoss,
        phases: [baseBoss.phases[0]],
      },
    } as unknown as ShowcaseLevelDefinition;
    expect(getCodes(validateLevel(badPhaseCount))).toContain(
      "BOSS_PHASE_INVALID",
    );
  });

  it("handles jewel pushability when boss footprint blocks one neighbor and unreachable spawner", () => {
    const baseBoss = SHOWCASE_03.boss;
    if (baseBoss === undefined) {
      return;
    }

    // Jewel at (6, 4) blocked below by boss (6..8, 5..7) and above by # (6, 3),
    // but horizontally open at (5, 4) and (7, 4) -> still valid.
    const jewelNearBoss: ShowcaseLevelDefinition = {
      ...SHOWCASE_03,
      grid: withRow(
        withRow(
          withRow(
            withRow(SHOWCASE_03.grid, 1, "..J.........J.."),
            3,
            "...#..#....#...",
          ),
          4,
          "..2...J.....2..",
        ),
        10,
        "...............",
      ),
    };
    // (2,1) is pushable horizontally; (12,1) horizontally; (6,4) horizontally -> valid
    expect(validateLevel(jewelNearBoss)).toEqual({ ok: true });

    // Unreachable spawner behind wall ring at (0, 0)
    const walledCorner = withRow(
      withRow(SHOWCASE_03.grid, 0, ".#............."),
      1,
      "##.............",
    );
    const unreachableSpawner: ShowcaseLevelDefinition = {
      ...SHOWCASE_03,
      grid: walledCorner,
      boss: {
        ...baseBoss,
        ammoSpawners: [{ x: 0, y: 0 }],
      },
    };
    expect(getCodes(validateLevel(unreachableSpawner))).toContain(
      "BOSS_SPAWNER_INVALID",
    );
  });
});
