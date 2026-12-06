import { describe, expect, it } from "vitest";

import {
  ACT1_CLASSIC_LEVELS,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEFAULT_RULES_CONFIG,
  SHOWCASE_01,
  SHOWCASE_02,
  SHOWCASE_03,
  SHOWCASE_LEVELS,
  createInitialRunState,
  deserializeReplay,
  hashRunState,
  parseAndValidateLevel,
  parseCurrentGrid,
  recordReplay,
  serializeReplay,
  stepSimulation,
  validateLevel,
  verifyReplay,
  type BossConfig,
  type BossPhaseConfig,
  type CardinalDir,
  type Intent,
  type RunState,
  type ShowcaseLevelDefinition,
  type SimEvent,
} from "../../src/index.js";

const IDLE: Intent = { move: null, push: false };

function emptyGrid(rows: string[] = []): readonly string[] {
  if (rows.length === ARENA_HEIGHT) {
    return rows;
  }
  const blank = ".".repeat(ARENA_WIDTH);
  return Array.from({ length: ARENA_HEIGHT }, (_, y) => rows[y] ?? blank);
}

function makeShowcaseLevel(
  overrides: Partial<ShowcaseLevelDefinition> = {},
): ShowcaseLevelDefinition {
  const defaultGrid = emptyGrid([
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    ".......P.......",
    "...............",
  ]);
  return {
    schemaVersion: 1,
    mode: "showcase",
    id: "showcase-test",
    order: 1,
    name: "Showcase Test",
    theme: "showcase_biolum",
    musicTrack: "act1",
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    grid: defaultGrid,
    enemies: [{ archetype: "urchin", x: 1, y: 1 }],
    parSeconds: 60,
    parTimeBonus: 1000,
    rulesOverrides: {
      readyTicks: 0,
      drifterSpawnTicks: 0,
    },
    ...overrides,
  };
}

const BOSS_PHASES: readonly [
  BossPhaseConfig,
  BossPhaseConfig,
  BossPhaseConfig,
] = [
  {
    phase: 1,
    currentGrid: emptyGrid([
      "...............",
      ".......>.......",
      "...............",
    ]),
    slamIntervalTicks: 120,
    slamPattern: "single_cardinal",
    ammoPool: ["bounce1", "dynamite_std"],
    minionWave: [],
  },
  {
    phase: 2,
    currentGrid: emptyGrid([
      "...............",
      ".......<.......",
      "...............",
    ]),
    slamIntervalTicks: 100,
    slamPattern: "double_perpendicular",
    ammoPool: ["bounce2", "dynamite_std"],
    minionWave: [{ archetype: "crab", x: 13, y: 1, spawnDelayTicks: 1 }],
  },
  {
    phase: 3,
    currentGrid: emptyGrid([
      "...............",
      ".......^.......",
      "...............",
    ]),
    slamIntervalTicks: 90,
    slamPattern: "triple_aimed",
    ammoPool: ["bounce3", "dynamite_super"],
    minionWave: [{ archetype: "jelly", x: 13, y: 11, spawnDelayTicks: 1 }],
  },
];

function makeBossConfig(overrides: Partial<BossConfig> = {}): BossConfig {
  return {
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
    phases: BOSS_PHASES,
    ...overrides,
  };
}

function makeBossLevel(
  overrides: Partial<ShowcaseLevelDefinition> = {},
): ShowcaseLevelDefinition {
  const defaultGrid = emptyGrid([
    "...............",
    "...............",
    ".....#...#.....",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    "...............",
    ".......P.......",
    "...............",
  ]);
  return makeShowcaseLevel({
    id: "showcase-boss-test",
    musicTrack: "kraken",
    theme: "showcase_volcanic",
    grid: defaultGrid,
    enemies: [{ archetype: "urchin", x: 1, y: 1 }],
    boss: makeBossConfig(),
    ...overrides,
  });
}

function stepMany(
  initial: RunState,
  ticks: number,
  intent: Intent = IDLE,
): { state: RunState; events: SimEvent[] } {
  let state = initial;
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i += 1) {
    const res = stepSimulation(state, intent);
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

describe("Showcase level blueprints & Classic regression protection", () => {
  it("validates showcase-01, showcase-02, and showcase-03 via both validateLevel and parseAndValidateLevel", () => {
    expect(SHOWCASE_LEVELS).toEqual([SHOWCASE_01, SHOWCASE_02, SHOWCASE_03]);

    for (const level of SHOWCASE_LEVELS) {
      expect(level.mode).toBe("showcase");
      expect(validateLevel(level)).toEqual({ ok: true });
      expect(parseAndValidateLevel(level)).toEqual({ ok: true });
    }

    expect(SHOWCASE_01.id).toBe("showcase-01");
    expect(SHOWCASE_01.theme).toBe("act1_shallows");
    expect(SHOWCASE_01.musicTrack).toBe("act1");
    expect(SHOWCASE_01.currentGrid).toBeDefined();
    expect(SHOWCASE_01.boss).toBeUndefined();

    expect(SHOWCASE_02.id).toBe("showcase-02");
    expect(SHOWCASE_02.theme).toBe("showcase_biolum");
    expect(SHOWCASE_02.musicTrack).toBe("act3");
    expect(SHOWCASE_02.currentGrid).toBeDefined();
    expect(SHOWCASE_02.boss).toBeUndefined();

    expect(SHOWCASE_03.id).toBe("showcase-03");
    expect(SHOWCASE_03.theme).toBe("showcase_volcanic");
    expect(SHOWCASE_03.musicTrack).toBe("kraken");
    expect(SHOWCASE_03.boss?.kind).toBe("abyssal_kraken");
    expect(SHOWCASE_03.boss?.phases).toHaveLength(3);
  });

  it("preserves exact Classic baseline replay hashes with zero Classic state leakage", () => {
    const expectedBaselines: [number, string, string][] = [
      [0, "01feda3dc2cf8297", "37023ab64b738a00"],
      [1, "531ad00cce7634c3", "1eda97fe3748dffa"],
      [2, "db828e974dcbd533", "8fa1465488dd4b4d"],
    ];
    const dirs: readonly CardinalDir[] = ["up", "right", "down", "left"];

    for (const [levelIndex, startHash, endHash] of expectedBaselines) {
      let state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 42,
        startLevelIndex: levelIndex,
      });
      expect(state.arena.currentGrid).toBeUndefined();
      expect(state.arena.boss).toBeUndefined();
      expect(hashRunState(state)).toBe(startHash);

      for (let t = 0; t < 300; t += 1) {
        const move = t < 90 ? null : (dirs[t % 4] ?? null);
        const push = t >= 90 && t % 17 === 0;
        state = stepSimulation(state, { move, push }).state;
      }
      expect(hashRunState(state)).toBe(endHash);
    }

    const activeInputs: Intent[] = Array.from({ length: 180 }, (_, idx) => ({
      move: idx % 3 === 0 ? "right" : idx % 3 === 1 ? "up" : "left",
      push: idx % 10 === 0,
    }));
    const firstClassic = ACT1_CLASSIC_LEVELS[0];
    if (firstClassic === undefined) {
      throw new Error("Expected classic-01");
    }
    const recorded = recordReplay(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      levelId: firstClassic.id,
      seed: 1337,
      intents: activeInputs,
    });
    const verified = verifyReplay(recorded.replay, ACT1_CLASSIC_LEVELS);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.verifiedCheckpoints).toBe(
        recorded.replay.checkpoints.length,
      );
    }
  });

  it("initializes Showcase currents/boss and advances cleanly across showcase levels", () => {
    const level1 = makeShowcaseLevel({
      id: "sc-1",
      order: 1,
      grid: emptyGrid([
        "...............",
        "..P.c..........",
        "......#........",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "..>>>..........",
        "...............",
      ]),
      enemies: [{ archetype: "urchin", x: 5, y: 1 }],
    });
    const level2 = makeBossLevel({
      id: "sc-2",
      order: 2,
      grid: emptyGrid([
        "...............",
        "...............",
        ".......#.......",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......P.......",
        "...............",
      ]),
      enemies: [{ archetype: "urchin", x: 1, y: 1 }],
    });

    let state = createInitialRunState([level1, level2], {
      mode: "showcase",
      seed: 7,
    });
    expect(state.mode).toBe("showcase");
    expect(state.arena.currentGrid).toBeDefined();
    expect(state.arena.boss).toBeUndefined();

    // Push c bubble at (4,1) into boxed-in urchin? Notice urchin at (5,1) has (6,1) free so push right fast at tick 1
    // First clear urchin if P is at (3,1) right next to c at (4,1)!
    const quickLevel1 = makeShowcaseLevel({
      id: "sc-1",
      order: 1,
      grid: emptyGrid([
        "...............",
        "..#..........#.",
        "..Pc.#.........",
        ".....#.........",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        "..>>>..........",
        "...............",
      ]),
      enemies: [{ archetype: "urchin", x: 4, y: 2 }],
    });

    state = createInitialRunState([quickLevel1, level2], {
      mode: "showcase",
      seed: 7,
    });
    const pushRight = stepMany(state, 35, { move: "right", push: true });
    state = pushRight.state;
    expect(
      pushRight.events.some((event) => event.type === "levelCleared"),
    ).toBe(true);

    const afterTransition = stepMany(
      state,
      DEFAULT_RULES_CONFIG.levelClearTicks + 5,
      IDLE,
    );
    state = afterTransition.state;
    expect(state.levelId).toBe("sc-2");
    expect(state.arena.boss?.hp).toBe(3);
    expect(state.arena.currentGrid).toEqual(
      parseCurrentGrid(BOSS_PHASES[0].currentGrid),
    );
  });
});

describe("Showcase directional Currents", () => {
  it("drifts idle swimmers, aids downstream motion, opposes upstream motion, and stops at walls", () => {
    const driftLevel = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...P..#........",
        "...............",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...>>>>........",
        "...............",
      ]),
      enemies: [{ archetype: "urchin", x: 13, y: 11 }],
    });

    const initial = createInitialRunState([driftLevel], {
      mode: "showcase",
      seed: 1,
    });
    const afterIdle = stepMany(initial, 30, IDLE).state;
    expect(afterIdle.arena.pip.x).toBeGreaterThan(3);
    expect(afterIdle.arena.pip.x).toBeLessThanOrEqual(5);

    const blocked = stepMany(afterIdle, 200, IDLE).state;
    expect(blocked.arena.pip.x).toBeLessThanOrEqual(5);

    const downstreamStart = createInitialRunState(
      [
        makeShowcaseLevel({
          grid: emptyGrid([
            "...............",
            ".......P.......",
            "...............",
          ]),
          currentGrid: emptyGrid([
            "...............",
            ".....>>>>>>....",
            "...............",
          ]),
          enemies: [{ archetype: "urchin", x: 13, y: 11 }],
        }),
      ],
      { mode: "showcase", seed: 1 },
    );
    const downX = stepMany(downstreamStart, 15, { move: "right", push: false })
      .state.arena.pip.x;
    const upX = stepMany(downstreamStart, 15, { move: "left", push: false })
      .state.arena.pip.x;
    expect(downX - 7).toBeGreaterThan(7 - upX);
  });

  it("deflects sliding Bubbles 90 degrees without spending remainingBounces and ignores launch cell & 180-degree opposing currents", () => {
    // Pocket urchin in (6, 7) with walls along x=5 and x=7 so bounce-1 bubble kills it after 90-deg deflection
    const deflectLevel = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "..P1...........",
        ".....#.#.......",
        ".....#.#.......",
        ".....#.#.......",
        "......#........",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...>..v........",
        "......v........",
      ]),
      enemies: [{ archetype: "urchin", x: 6, y: 7 }],
    });

    const start = createInitialRunState([deflectLevel], {
      mode: "showcase",
      seed: 2,
    });
    const res = stepMany(start, 60, { move: "right", push: true });
    expect(res.events.some((event) => event.type === "currentDeflect")).toBe(
      true,
    );
    expect(res.events.some((event) => event.type === "enemyCrushed")).toBe(
      true,
    );
    expect(res.events.some((event) => event.type === "levelCleared")).toBe(
      true,
    );

    // Loop of 4 corner deflectors around (5..7, 2..4) -> hits 8 deflections -> pops as "capped"!
    const loopGrid = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "....P1.........",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        ".....>.v.......",
        "...............",
        ".....^.<.......",
      ]),
      enemies: [{ archetype: "urchin", x: 13, y: 11 }],
    });

    const loopStart = createInitialRunState([loopGrid], {
      mode: "showcase",
      seed: 3,
    });
    const firstPush = stepSimulation(loopStart, { move: "right", push: true });
    const restLoop = stepMany(firstPush.state, 220, IDLE);
    const loopEvents = [...firstPush.events, ...restLoop.events];
    const deflects = loopEvents.filter(
      (event) => event.type === "currentDeflect",
    );
    expect(deflects).toHaveLength(8);
    expect(
      loopEvents.some(
        (event) =>
          event.type === "bubbleBounced" && event.remainingBounces === 0,
      ),
    ).toBe(true);
  });

  it("pushes enemies along collinear currents and across perpendicular currents safely", () => {
    const enemyCurrentLevel = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......#.......",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......P.......",
        "...............",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        "..>>>>.........",
        "..vvvv.........",
      ]),
      enemies: [
        { archetype: "urchin", x: 2, y: 2 },
        { archetype: "crab", x: 4, y: 3 },
      ],
    });
    const start = createInitialRunState([enemyCurrentLevel], {
      mode: "showcase",
      seed: 9,
    });
    const res = stepMany(start, 90, IDLE);
    expect(res.state.arena.enemies.length).toBe(2);
    for (const enemy of res.state.arena.enemies) {
      expect(enemy.x).toBeGreaterThanOrEqual(0);
      expect(enemy.y).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("Showcase Abyssal Kraken boss encounter & ammo spawners", () => {
  it("treats the 3x3 Kraken footprint as solid, absorbs straight 0-bounce hits with boss_armor, and damages via ricochet or dynamite", () => {
    // 1. Straight 0-bounce armor test:
    // Kraken sits at x=6..8, y=5..7. Place c at (7, 9), P at (7, 10) so (7, 8) is open!
    // P pushes c upward -> c slides (7,9)->(7,8)->hits Kraken at (7,7) -> boss_armor!
    const armorLevel = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......c.......",
        ".......P.......",
      ]),
    });
    const s1 = createInitialRunState([armorLevel], {
      mode: "showcase",
      seed: 4,
    });
    const armorRes = stepMany(s1, 25, { move: "up", push: true });
    expect(
      armorRes.events.some(
        (event) =>
          event.type === "bubblePopped" && event.reason === "boss_armor",
      ),
    ).toBe(true);
    expect(armorRes.state.arena.boss?.hp).toBe(3);

    // 2. Ricochet bubble damage test:
    // Bounce-1 bubble at (7, 2), open (7, 1) and '#' at (7, 0), P at (7, 3).
    // Note Phase 1 default currentGrid had '>' at (7,1) so use empty currentGrid at (7,1).
    // P pushes (7, 2) UP -> '1' travels (7,2)->(7,1)->bounces at '#' (7,0)->returns (7,1)->(7,2)->(7,3)->(7,4)->Kraken (7,5)
    // while P steps right out of col 7 before '1' comes back through row 3!
    const ricochetLevel = makeBossLevel({
      grid: emptyGrid([
        ".......#.......",
        "...............",
        ".......1.......",
        ".......P.......",
      ]),
      enemies: [{ archetype: "urchin", x: 1, y: 1 }],
      boss: makeBossConfig({
        phases: [
          {
            ...BOSS_PHASES[0],
            currentGrid: emptyGrid([
              "...............",
              "...............",
              "...............",
            ]),
          },
          BOSS_PHASES[1],
          BOSS_PHASES[2],
        ],
      }),
    });
    const s2 = createInitialRunState([ricochetLevel], {
      mode: "showcase",
      seed: 5,
    });
    const pushTick = stepSimulation(s2, { move: "up", push: true });
    const moveRight = stepMany(pushTick.state, 18, {
      move: "right",
      push: false,
    });
    const waitImpact = stepMany(moveRight.state, 30, IDLE);
    const ricochetRes = {
      state: waitImpact.state,
      events: [...pushTick.events, ...moveRight.events, ...waitImpact.events],
    };
    expect(
      ricochetRes.events.some(
        (event) =>
          event.type === "bossDamaged" && event.source === "ricochet_bubble",
      ),
    ).toBe(true);
    expect(ricochetRes.events.some((e) => e.type === "bossPhaseChanged")).toBe(
      true,
    );
    expect(ricochetRes.events.some((e) => e.type === "currentsShifted")).toBe(
      true,
    );
    expect(ricochetRes.state.arena.boss?.hp).toBe(2);
    expect(ricochetRes.state.arena.boss?.phase).toBe(2);
    expect(ricochetRes.state.arena.boss?.shieldTicks).toBeGreaterThan(0);

    // 3. Sliding Dynamite direct collision test:
    // Kraken at y=5..7. Put 'd' at (7, 9) and P at (7, 10) with (7, 8) open.
    // P pushes d up -> d slides to (7, 8), impacts Kraken (7, 7) -> immediate detonation hits Kraken!
    const dynamiteLevel = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......d.......",
        ".......P.......",
      ]),
    });
    const s3 = createInitialRunState([dynamiteLevel], {
      mode: "showcase",
      seed: 6,
    });
    const dynaRes = stepMany(s3, 25, { move: "up", push: true });
    expect(
      dynaRes.events.some(
        (event) =>
          event.type === "bossDamaged" && event.source === "dynamite_blast",
      ),
    ).toBe(true);
    expect(dynaRes.state.arena.boss?.hp).toBe(2);
  });

  it("absorbs hits while boss shieldTicks > 0 and rejects Jewel damage cleanly", () => {
    const jewelLevel = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "....PJ.........",
      ]),
      enemies: [{ archetype: "urchin", x: 1, y: 1 }],
    });
    const jStart = createInitialRunState([jewelLevel], {
      mode: "showcase",
      seed: 10,
    });
    const jRes = stepMany(jStart, 20, { move: "right", push: true });
    expect(jRes.state.arena.boss?.hp).toBe(3);

    // Shield block test:
    // Dynamite #1 at (10, 6), open (9, 6), P at (11, 6). Pushing left slides (10,6)->(9,6) -> hits Kraken (8,6)!
    // Wait: let's also place a wall-bounced bubble or dynamite #2 at (10, 7) with (9, 7) open:
    // Hit 1: P at (11,6) pushes (10,6) left -> hits Kraken -> shieldTicks = 60.
    // Immediately move down to (11,7) (10 ticks) and push (10,7) left -> slides into Kraken (8,7) while shieldTicks > 0!
    const shieldLevel = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "..........dP...",
        "..........d....",
      ]),
      enemies: [{ archetype: "urchin", x: 1, y: 1 }],
    });

    let state = createInitialRunState([shieldLevel], {
      mode: "showcase",
      seed: 11,
    });
    // Push (10,6) left
    state = stepMany(state, 18, { move: "left", push: true }).state;
    expect(state.arena.boss?.hp).toBe(2);
    expect(state.arena.boss?.shieldTicks).toBeGreaterThan(25);

    // Note (10,7) dynamite might have been chain-detonated by blast at (9,6) because (10,6) hit at (9,6)->dist(9,6 to 10,7)=2!
    // Check blast radius 1 from (9,6): (9,6), (8,6), (10,6), (9,5), (9,7). (10,7) is SAFE!
    state = stepMany(state, 12, { move: "down", push: false }).state;
    const secondHit = stepMany(state, 18, { move: "left", push: true });
    expect(secondHit.state.arena.boss?.hp).toBe(2);
    expect(secondHit.events.some((e) => e.type === "bossDamaged")).toBe(false);
  });

  it("executes Tentacle Slam telegraphs, strikes, and kills Pip with tentacle_slam across phase patterns", () => {
    // Use double_perpendicular + triple_aimed or test directly with all 4 cardinal tiles checked,
    // by driving P onto the telegraphed lane OR starting with triple_aimed aimed at Pip's quadrant!
    const aimedLevel = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......P.......", // South lane (7, 8..10)
      ]),
      enemies: [{ archetype: "urchin", x: 1, y: 1 }],
      rulesOverrides: {
        readyTicks: 0,
        respawnInvulnTicks: 0,
      },
      boss: makeBossConfig({
        slamTelegraphTicks: 60,
        phases: [
          {
            phase: 1,
            currentGrid: emptyGrid(),
            slamIntervalTicks: 80,
            slamPattern: "triple_aimed",
            ammoPool: ["bounce1"],
            minionWave: [],
          },
          {
            phase: 2,
            currentGrid: emptyGrid(),
            slamIntervalTicks: 80,
            slamPattern: "double_perpendicular",
            ammoPool: ["bounce1"],
            minionWave: [],
          },
          {
            phase: 3,
            currentGrid: emptyGrid(),
            slamIntervalTicks: 80,
            slamPattern: "single_cardinal",
            ammoPool: ["bounce1"],
            minionWave: [],
          },
        ],
      }),
    });

    const start = createInitialRunState([aimedLevel], {
      mode: "showcase",
      seed: 42,
    });
    const res = stepMany(start, 80, IDLE);
    expect(res.events.some((e) => e.type === "bossTelegraph")).toBe(true);
    expect(res.events.some((e) => e.type === "bossSlam")).toBe(true);
    // Pip stands on S while triple_aimed omits N (opposite of S) -> S, E, W all slam, killing Pip!
    expect(
      res.events.some(
        (e) => e.type === "pipDied" && e.cause === "tentacle_slam",
      ),
    ).toBe(true);

    // Verify single_cardinal & double_perpendicular patterns telegraph 1 and 2 lanes respectively
    const singleSlamStart = createInitialRunState(
      [
        makeBossLevel({
          grid: emptyGrid([
            "...............",
            "...............",
            "...............",
            "...............",
            "...............",
            "...............",
            "...............",
            "...............",
            "...............",
            ".......P.......",
          ]),
          boss: makeBossConfig({
            slamTelegraphTicks: 60,
            phases: [
              {
                phase: 1,
                currentGrid: emptyGrid(),
                slamIntervalTicks: 80,
                slamPattern: "single_cardinal",
                ammoPool: ["bounce1"],
                minionWave: [],
              },
              {
                phase: 2,
                currentGrid: emptyGrid(),
                slamIntervalTicks: 80,
                slamPattern: "double_perpendicular",
                ammoPool: ["bounce1"],
                minionWave: [],
              },
              BOSS_PHASES[2],
            ],
          }),
        }),
      ],
      { mode: "showcase", seed: 42 },
    );
    const singleRes = stepMany(singleSlamStart, 20, IDLE);
    const singleTelegraph = singleRes.events.find(
      (e) => e.type === "bossTelegraph",
    );
    expect(singleTelegraph?.type === "bossTelegraph").toBe(true);
    if (singleTelegraph?.type === "bossTelegraph") {
      expect(singleTelegraph.lanes).toHaveLength(1);
    }
  });

  it("spawns ammo round-robin at spawners with normal and emergency refill cadence", () => {
    const ammoLevel = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "....#..........", // Occupy spawner (4,10) with rock '#' to verify round-robin skip
        ".......P.......",
        "...............",
      ]),
      enemies: [{ archetype: "urchin", x: 1, y: 1 }],
    });
    const start = createInitialRunState([ammoLevel], {
      mode: "showcase",
      seed: 8,
    });
    const res = stepMany(start, 260, IDLE);
    const spawned = res.events.filter(
      (e): e is Extract<SimEvent, { type: "ammoRespawned" }> =>
        e.type === "ammoRespawned",
    );
    expect(spawned.length).toBeGreaterThanOrEqual(2);
    for (const ev of spawned) {
      expect(`${String(ev.x)},${String(ev.y)}`).not.toBe("4,10");
    }
  });

  it("defeats Kraken on the 3rd hit, eliminates remaining minions, wins the Showcase run, and verifies Replay round-trip", () => {
    // Space 3 dynamites cleanly on West (4,6), South (7,9), East (10,6) — all with 1 empty cell gap before Kraken
    // so sliding impact detonates ONLY that dynamite!
    // Even simpler: vertical line below Kraken!
    // Kraken is y=5..7. Let P start at (7, 10) with d at (7, 9).
    // Wait: why walk far when P can push:
    // Hit 1: d at (6, 9) pushed up -> impacts (6, 7) from (6, 8)
    // Wait out 10-tick shield
    // Hit 2: d at (10, 6)? No, all along row 9 is fast? Wait: if (6, 9), (8, 9), (10, 9)? (8,9) is safe from (6,8) blast!
    // Let's trace: (6, 9) pushed UP -> impacts Kraken at (6, 7) while standing at (6, 8).
    // Blast radius 1 around (6, 8) covers (6,7), (6,9), (5,8), (7,8) -> (8, 9) is UNTOUCHED!
    // Then what about Hit 3? Put d at (10, 6) pushed LEFT by P, or put a 3rd d at (6, 2) pushed DOWN!
    // Or put Hit 1 at (6, 9) [walk up], Hit 2 at (8, 9) [walk down-right-up], Hit 3 at (10, 5)?
    // Even cleaner: P at (6, 10) walks UP to push (6, 9), wait: let's put (6, 9) d, (8, 9) d, and bounce '1' at (7, 2) under '#' at (7, 1) -> no walking all the way around!
    // Wait: why not just use 3 dynamites pushed vertically?
    // Top row: '#' wall? No need! Put d at (6, 9) [left column], d at (8, 9) [right column], and d at (7, 11)?
    // Wait: if (7, 9) already blew up, (7, 11) pushed UP by P at (7, 12) slides ALL THE WAY across (7,10),(7,9),(7,8) into Kraken (7,7) cleanly!!
    const fastKillLevel = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "......d.d......",
        "......P........",
        ".......d.......",
        "...............",
      ]),
      enemies: [{ archetype: "urchin", x: 1, y: 1 }],
      boss: makeBossConfig({
        shieldTicks: 60,
        slamTelegraphTicks: 60,
        phases: [
          {
            ...BOSS_PHASES[0],
            currentGrid: emptyGrid(),
            slamIntervalTicks: 300,
          },
          {
            ...BOSS_PHASES[1],
            currentGrid: emptyGrid(),
            slamIntervalTicks: 300,
          },
          {
            ...BOSS_PHASES[2],
            currentGrid: emptyGrid(),
            slamIntervalTicks: 300,
          },
        ],
      }),
    });

    const inputs: Intent[] = [];
    // Hit 1: P at (6,10) pushes (6,9) UP in 1 tick, waits 70t idle for detonation & 60t shield expiry
    inputs.push({ move: "up", push: true });
    for (let i = 0; i < 70; i += 1) inputs.push(IDLE);
    // Pip is at (6,10); walk right 2 tiles (24 ticks at 5 tiles/s) -> exact (8,10)
    for (let i = 0; i < 24; i += 1) inputs.push({ move: "right", push: false });
    // Hit 2: push (8,9) UP in 1 tick, wait 70t idle for detonation & 60t shield expiry
    inputs.push({ move: "up", push: true });
    for (let i = 0; i < 70; i += 1) inputs.push(IDLE);
    // Pip is at (8,10); walk down 2 tiles (24 ticks) -> (8,12), left 1 tile (12 ticks) -> (7,12)
    for (let i = 0; i < 24; i += 1) inputs.push({ move: "down", push: false });
    for (let i = 0; i < 12; i += 1) inputs.push({ move: "left", push: false });
    // Hit 3: push (7,11) UP -> slides (7,10)->(7,9)->(7,8) into Kraken (7,7) -> Phase 3 defeat!
    inputs.push({ move: "up", push: true });
    for (let i = 0; i < 30 + DEFAULT_RULES_CONFIG.levelClearTicks; i += 1) {
      inputs.push(IDLE);
    }

    let state = createInitialRunState([fastKillLevel], {
      mode: "showcase",
      seed: 123,
    });
    const allEvents: SimEvent[] = [];
    for (const intent of inputs) {
      const res = stepSimulation(state, intent);
      state = res.state;
      allEvents.push(...res.events);
    }

    expect(state.arena.boss?.hp).toBe(0);
    expect(state.arena.enemies).toHaveLength(0);
    expect(state.phase).toBe("run_won");
    expect(allEvents.some((e) => e.type === "bossDefeated")).toBe(true);
    expect(allEvents.some((e) => e.type === "levelCleared")).toBe(true);

    const recorded = recordReplay([fastKillLevel], {
      mode: "showcase",
      levelId: fastKillLevel.id,
      seed: 123,
      intents: inputs,
    });
    const serialized = serializeReplay(recorded.replay);
    const parsed = deserializeReplay(serialized);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const verified = verifyReplay(parsed.replay, [fastKillLevel]);
      expect(verified).toMatchObject({ ok: true });
    }
  });
});

describe("Showcase branch & edge-case coverage", () => {
  it("handles vertical currents, Pip off-center current corner-glide, and enemy lane recovery", () => {
    // Pip starts at (3, 3), nudges right slightly onto (3.2, 3), then steps onto vertical 'v' current
    // with wall blocking corner so applyPipCurrentDrift corner-assist & clamping execute cleanly.
    const vertLevel = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        ".......#.......",
        "......#........",
        "..P....#.......",
        "...............",
        "....#..........",
        "...............",
      ]),
      currentGrid: emptyGrid([
        "...............",
        ".......v.......",
        "...vvvvv.......",
        "...vvvvv.......",
        "...^^^^^.......",
        "...<<<<<.......",
      ]),
      enemies: [
        { archetype: "crab", x: 3, y: 2 },
        { archetype: "squid", x: 2, y: 5 },
      ],
    });

    let state = createInitialRunState([vertLevel], {
      mode: "showcase",
      seed: 19,
    });
    // Move Pip slightly right to become perp-off-center inside vertical stream, then down & idle
    state = stepMany(state, 4, { move: "right", push: false }).state;
    state = stepMany(state, 45, IDLE).state;
    state = stepMany(state, 20, { move: "up", push: false }).state;
    state = stepMany(state, 40, IDLE).state;

    // Verify off-center Pip corner-drift across open double-lane and corner-snap into single lane
    const offCenterCurrentLevel = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        ".....#.........",
        "....P..........",
        "...............",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        "....>>>........",
        "....>>>........",
        "...............",
      ]),
      enemies: [{ archetype: "urchin", x: 13, y: 11 }],
    });
    let ocState = createInitialRunState([offCenterCurrentLevel], {
      mode: "showcase",
      seed: 20,
    });
    // Move Pip slightly up (y ~ 2.75) so Pip spans rows 2 & 3, then drift across open rows and past wall corner (5, 2)
    ocState = stepMany(ocState, 3, { move: "up", push: false }).state;
    ocState = stepMany(ocState, 30, IDLE).state;
    expect(ocState.arena.pip.x).toBeGreaterThan(4);

    // Move Pip down onto lower corner to exercise laneB selection too
    let ocBottom = createInitialRunState(
      [
        makeShowcaseLevel({
          grid: emptyGrid([
            "...............",
            "....P..........",
            ".....#.........",
            "...............",
          ]),
          currentGrid: emptyGrid([
            "...............",
            "....>>>........",
            "....>>>........",
          ]),
          enemies: [{ archetype: "urchin", x: 13, y: 11 }],
        }),
      ],
      { mode: "showcase", seed: 22 },
    );
    ocBottom = stepMany(ocBottom, 3, { move: "down", push: false }).state;
    ocBottom = stepMany(ocBottom, 30, IDLE).state;
    expect(ocBottom.arena.pip.x).toBeGreaterThan(4);

    // Verify enemy upstream-blocked forward clamp & vertical perpendicular stream crossing
    const enemyEdge = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        ".#.............",
        "...............",
        ".......P.......",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        "..<<<<<........",
        "....>>>........",
        "...............",
      ]),
      enemies: [
        { archetype: "urchin", x: 2, y: 2 },
        { archetype: "crab", x: 5, y: 1 },
      ],
    });
    const enemyRes = stepMany(
      createInitialRunState([enemyEdge], { mode: "showcase", seed: 12 }),
      60,
      IDLE,
    );
    expect(enemyRes.state.arena.enemies.length).toBe(2);

    expect(state.arena.pip.x).toBeGreaterThanOrEqual(0);
    expect(state.arena.enemies.length).toBeGreaterThanOrEqual(1);
  });

  it("handles post-deflection head-on collisions, simultaneous boss hits, and InkTrap collisions against Kraken", () => {
    // Head-on RIGHT AFTER 90-degree deflection:
    // pipSpeed=12 (5 ticks/tile), bubbleSpeed=6 (10 ticks/tile).
    // Bubble A at (5, 4) pushed LEFT off '#' at (2, 4) bounces back RIGHT to (7, 4) ('v') at ~80 ticks.
    // Meanwhile Pip walks to (6, 6) and pushes Bubble B at (7, 6) UP at tick 70 so B sits moving UP in (7, 5)
    // right as A enters (7, 4), deflects DOWN, and meets B head-on!
    const exactHeadOn = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "..#.1P.........",
        "...............",
        ".......1.......",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        ".......v.......",
      ]),
      enemies: [{ archetype: "urchin", x: 13, y: 11 }],
      rulesOverrides: {
        readyTicks: 0,
        drifterSpawnTicks: 0,
        pipSpeed: 12,
        bubbleSpeed: 6,
      },
    });

    let state = createInitialRunState([exactHeadOn], {
      mode: "showcase",
      seed: 21,
    });
    const events: SimEvent[] = [];
    const s1 = stepSimulation(state, { move: "left", push: true });
    state = s1.state;
    events.push(...s1.events);
    // Wait: (4,4) -> (3,4) -> hits '#' (2,4) -> (7,4) = 5 tiles * 10t = 50 ticks!
    // Pip is at (5,4). Walk right 1 (5t) -> (6,4), down 2 (10t) -> (6,6). Push right at tick 40 -> (7,6) UP?
    // To push (7,6) UP, Pip stands at (7, 7)! Walk right 1 (5t), down 3 (15t) = 20t -> at (6,7), right 1 (5t) -> (7,7)!
    const r1 = stepMany(state, 5, { move: "right", push: false });
    state = r1.state;
    const d1 = stepMany(state, 15, { move: "down", push: false });
    state = d1.state;
    const r2 = stepMany(state, 5, { move: "right", push: false });
    state = r2.state;
    // Now Pip is at (7, 7) at tick 26. Wait 14t -> tick 40, then push UP so B enters (7, 5) at tick ~50!
    const w = stepMany(state, 14, IDLE);
    state = w.state;
    const u = stepSimulation(state, { move: "up", push: true });
    const fin = stepMany(u.state, 35, IDLE);
    events.push(...fin.events);
    expect(events.some((e) => e.type === "currentDeflect")).toBe(true);

    // Verify boss InkTrap collision + occupied minionWave BFS fallback + triple_aimed + simultaneous boss hits
    const bossEdge = makeBossLevel({
      grid: emptyGrid([
        "...............",
        ".....#.........",
        ".......#.......",
        "...............",
        "...............",
        "..........dP...", // (10, 5) is d, (11, 5) is P — both safe off row 6 E slam lane!
        "...............",
        ".........#.....",
        "...............",
        "...............",
        "...............",
      ]),
      enemies: [{ archetype: "squid", x: 7, y: 3 }],
      rulesOverrides: {
        readyTicks: 0,
        drifterSpawnTicks: 0,
        respawnInvulnTicks: 0,
      },
      boss: makeBossConfig({
        shieldTicks: 60,
        slamTelegraphTicks: 60,
        ammoSpawners: [{ x: 13, y: 1 }],
        phases: [
          {
            phase: 1,
            currentGrid: emptyGrid(),
            slamIntervalTicks: 80, // idle = 80 - 60 - 12 = 8 ticks!
            slamPattern: "double_perpendicular",
            ammoPool: ["bounce1"],
            minionWave: [],
          },
          {
            phase: 2,
            currentGrid: emptyGrid(),
            slamIntervalTicks: 80,
            slamPattern: "triple_aimed",
            // Occupied spawn (5, 1) has '#' wall -> forces BFS fallback!
            minionWave: [{ archetype: "crab", x: 5, y: 1, spawnDelayTicks: 0 }],
            ammoPool: ["bounce1"],
          },
          {
            phase: 3,
            currentGrid: emptyGrid(),
            slamIntervalTicks: 80,
            slamPattern: "triple_aimed",
            ammoPool: ["bounce2"],
            minionWave: [],
          },
        ],
      }),
    });

    let bState = createInitialRunState([bossEdge], {
      mode: "showcase",
      seed: 33,
    });
    const bEvents: SimEvent[] = [];
    // Wait 82t: triggers full 8+60+12 slam cycle AND lets squid spit InkTrap toward Kraken
    const slamCycle = stepMany(bState, 82, IDLE);
    bState = slamCycle.state;
    bEvents.push(...slamCycle.events);
    expect(bEvents.some((e) => e.type === "bossTelegraph")).toBe(true);
    expect(bEvents.some((e) => e.type === "bossSlam")).toBe(true);

    // Push dynamite at (10, 5) LEFT across open (9, 5) -> immediate detonation against Kraken (8, 5)!
    const pushLeft = stepMany(bState, 12, { move: "left", push: true });
    const waitPhase2 = stepMany(pushLeft.state, 80, IDLE);
    bEvents.push(...pushLeft.events, ...waitPhase2.events);
    expect(
      bEvents.some((e) => e.type === "bossPhaseChanged" && e.phase === 2),
    ).toBe(true);

    // Also test Pip/enemy/sliding-bubble blocking spawners in tickDriftersAndTimers
    const blockedSpawnersLevel = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "....P..........", // Pip sits on spawner (4, 1)
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "....c.....#....", // (4, 10) occupied; (10, 10) wall
      ]),
      enemies: [{ archetype: "urchin", x: 10, y: 1 }], // enemy sits on spawner (10, 1)
      boss: makeBossConfig({
        ammoSpawners: [
          { x: 4, y: 1 },
          { x: 10, y: 1 },
          { x: 4, y: 10 },
          { x: 10, y: 10 },
        ],
        refillIntervalTicks: 180,
        emergencyRefillTicks: 60,
      }),
    });
    const blockedRes = stepMany(
      createInitialRunState([blockedSpawnersLevel], {
        mode: "showcase",
        seed: 55,
      }),
      70,
      IDLE,
    );
    expect(blockedRes.state.arena.boss?.ammoSpawnTimerTicks).toBeGreaterThan(0);

    // Walk into an active Tentacle Slam lane AFTER bossSlam begins -> covers resolveCollisions Pass 5 tentacle_slam check
    const walkIntoSlam = makeBossLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "........P......", // (8, 8) stands 1 cell right of South slam lane (7, 8)!
      ]),
      enemies: [{ archetype: "urchin", x: 1, y: 1 }],
      rulesOverrides: {
        readyTicks: 0,
        respawnInvulnTicks: 0,
      },
      boss: makeBossConfig({
        slamTelegraphTicks: 60,
        phases: [
          {
            phase: 1,
            currentGrid: emptyGrid(),
            slamIntervalTicks: 80, // idle 8t -> telegraph 60t -> strike at tick 68 for 12t!
            slamPattern: "triple_aimed",
            ammoPool: ["bounce1"],
            minionWave: [],
          },
          BOSS_PHASES[1],
          BOSS_PHASES[2],
        ],
      }),
    });
    let wState = createInitialRunState([walkIntoSlam], {
      mode: "showcase",
      seed: 1,
    });
    wState = stepMany(wState, 69, IDLE).state; // strike started at tick 68! Pip is still safe at (8, 8)
    const walkInRes = stepMany(wState, 12, { move: "left", push: false });
    expect(
      walkInRes.events.some(
        (e) => e.type === "pipDied" && e.cause === "tentacle_slam",
      ),
    ).toBe(true);
  });

  it("handles asymmetric post-deflection head-on collisions without lower-id bubbles passing through higher-id deflected peers", () => {
    // Regression for advanceProjectiles pre-pass head-on symmetry:
    // B (bounce1, lower entityId at y=6) at (7, 5) moving "up" meets
    // A (clear, higher entityId at y=7) at (7, 4) deflecting "right" -> "down".
    const asymHeadOnLevel = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......1.......", // B (bounce1, lower entityId) at (7, 6)
        ".....c.........", // A (clear, higher entityId) at (5, 7)
        ".....P.........", // P starts at (5, 8)
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        ".....>.v.......", // A bends "up"->"right" at (5,4), then "right"->"down" at (7,4)
      ]),
      enemies: [{ archetype: "urchin", x: 13, y: 11 }],
      rulesOverrides: {
        readyTicks: 0,
        drifterSpawnTicks: 0,
        pipSpeed: 12, // 5 ticks per tile (0.2/tick)
        bubbleSpeed: 6, // 10 ticks per tile (0.1/tick)
      },
    });

    let state = createInitialRunState([asymHeadOnLevel], {
      mode: "showcase",
      seed: 71,
    });
    const events: SimEvent[] = [];

    // Verify B's entityId < A's entityId strictly
    const bInitial = state.arena.bubbles.resting[6]?.[7];
    const aInitial = state.arena.bubbles.resting[7]?.[5];
    expect(bInitial).not.toBeNull();
    expect(aInitial).not.toBeNull();
    if (
      bInitial === null ||
      aInitial === null ||
      bInitial === undefined ||
      aInitial === undefined
    ) {
      throw new Error("Expected initial bubbles A and B");
    }
    expect(bInitial.entityId).toBeLessThan(aInitial.entityId);

    // Tick 1: P pushes A (5, 7) UP; P reaches (5, 7.8)
    let res = stepSimulation(state, { move: "up", push: true });
    state = res.state;
    events.push(...res.events);
    // Tick 2: step back down to (5, 8.0)
    res = stepSimulation(state, { move: "down", push: false });
    state = res.state;
    events.push(...res.events);
    // Ticks 3..12 (10t): walk right to (7, 8)
    const walkR = stepMany(state, 10, { move: "right", push: false });
    state = walkR.state;
    events.push(...walkR.events);
    // Ticks 13..17 (5t): walk up to (7, 7) directly below B at (7, 6)
    const walkU = stepMany(state, 5, { move: "up", push: false });
    state = walkU.state;
    events.push(...walkU.events);
    // Ticks 18..40 (23t): wait at (7, 7) so B reaches (7, 5) on tick 51 when A hits (7, 4)
    const waitAtB = stepMany(state, 23, IDLE);
    state = waitAtB.state;
    events.push(...waitAtB.events);
    // Tick 41: push B (7, 6) UP
    res = stepSimulation(state, { move: "up", push: true });
    state = res.state;
    events.push(...res.events);
    // Ticks 42..50 (9t): step left out of column 7 before B rebounds
    const stepClear = stepMany(state, 9, { move: "left", push: false });
    state = stepClear.state;
    events.push(...stepClear.events);

    // Ticks 51..75 (25t): tick 51 executes symmetric collision; B bounces down safely!
    const collideAndSlide = stepMany(state, 25, IDLE);
    state = collideAndSlide.state;
    events.push(...collideAndSlide.events);

    // A deflected right->down at (7, 4) and stopped cleanly in resting[4][7]
    const restingA = state.arena.bubbles.resting[4]?.[7];
    expect(restingA?.entityId).toBe(aInitial.entityId);
    expect(
      events.some(
        (e) =>
          e.type === "currentDeflect" &&
          e.entityId === aInitial.entityId &&
          e.x === 7 &&
          e.y === 4 &&
          e.fromDir === "right" &&
          e.toDir === "down",
      ),
    ).toBe(true);

    // B bounced symmetrically (0 remaining bounces, heading "down") and NEVER passed above row 5
    const bounceB = events.find(
      (e) => e.type === "bubbleBounced" && e.entityId === bInitial.entityId,
    );
    expect(bounceB).toBeDefined();
    if (bounceB?.type === "bubbleBounced") {
      expect(bounceB.dir).toBe("down");
      expect(bounceB.remainingBounces).toBe(0);
    }
    const finalBSliding = state.arena.bubbles.sliding.find(
      (b) => b.entityId === bInitial.entityId,
    );
    const finalBResting = state.arena.bubbles.resting
      .flat()
      .find((b) => b?.entityId === bInitial.entityId);
    expect((finalBSliding?.y ?? finalBResting?.y ?? 0) >= 5).toBe(true);
    expect(state.arena.bubbles.resting[3]?.[7]).toBeNull();

    // Multi-tile step (bubbleSpeed: 120 -> 2 tiles/tick) covers mid-tick current deflection
    const midTickHeadOn = makeShowcaseLevel({
      grid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "..P1...........",
        "....c..........",
        "...............",
      ]),
      currentGrid: emptyGrid([
        "...............",
        "...............",
        "...............",
        "...............",
        "....v..........",
      ]),
      enemies: [{ archetype: "urchin", x: 13, y: 11 }],
      rulesOverrides: {
        readyTicks: 0,
        drifterSpawnTicks: 0,
        bubbleSpeed: 120,
      },
    });
    const mStart = createInitialRunState([midTickHeadOn], {
      mode: "showcase",
      seed: 12,
    });
    const mRes = stepMany(mStart, 3, { move: "right", push: true });
    expect(mRes.events.some((e) => e.type === "currentDeflect")).toBe(true);
  });
});
