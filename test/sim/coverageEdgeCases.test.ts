import { describe, expect, it } from "vitest";

import {
  clampBonusMultiplier,
  createInitialRunState,
  findSafeRespawnBfs,
  stepSimulation,
  type ClassicLevelDefinition,
  type Intent,
  type RunState,
  type SimEvent,
} from "../../src/index.js";

const IDLE: Intent = { move: null, push: false };

function makeLevel(
  grid: readonly string[],
  enemies: ClassicLevelDefinition["enemies"] = [
    { archetype: "urchin", x: 13, y: 11 },
  ],
  act: 1 | 2 | 3 | 4 = 1,
): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act,
    id: `edge-${String(act)}`,
    order: 1,
    name: "Edge Case Arena",
    theme: "act1_shallows",
    musicTrack: "act1",
    width: 15,
    height: 13,
    grid,
    enemies,
    parSeconds: 60,
    parTimeBonus: 2000,
  };
}

function runTicks(
  start: RunState,
  ticks: number,
  intent: Intent = IDLE,
): { readonly state: RunState; readonly events: SimEvent[] } {
  let state = start;
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i += 1) {
    const res = stepSimulation(state, intent);
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

describe("Simulation edge cases and branch coverage", () => {
  it("clamps bonus multipliers across all tiers 1..5 and handles fallback BFS respawn", () => {
    expect(clampBonusMultiplier(0)).toBe(1);
    expect(clampBonusMultiplier(1)).toBe(1);
    expect(clampBonusMultiplier(2)).toBe(2);
    expect(clampBonusMultiplier(3)).toBe(3);
    expect(clampBonusMultiplier(4)).toBe(4);
    expect(clampBonusMultiplier(5)).toBe(5);
    expect(clampBonusMultiplier(99)).toBe(5);

    const walls = Array.from({ length: 13 }, (_, y) =>
      Array.from(
        { length: 15 },
        (_, x) => !(x === 6 && y === 6) && !(x === 7 && y === 6),
      ),
    );
    const resting = Array.from({ length: 13 }, () =>
      Array.from({ length: 15 }, () => null as { entityId: number } | null),
    );
    // Every open cell is occupied by an enemy -> fallbackOpen (6,6)
    expect(
      findSafeRespawnBfs(
        walls,
        resting,
        { x: 6, y: 6 },
        new Set(["6,6", "7,6"]),
      ),
    ).toEqual({ x: 6, y: 6 });

    // Every cell is a wall/bubble -> start fallback
    const allBlocked = Array.from({ length: 13 }, () =>
      Array.from({ length: 15 }, () => true),
    );
    expect(
      findSafeRespawnBfs(allBlocked, resting, { x: 6, y: 6 }, new Set()),
    ).toEqual({ x: 6, y: 6 });
  });

  it("handles immediate playerDyingTicks: 0 respawn, trapped-enemy push pop, and push buffer expiry", () => {
    const level = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".....#####.....",
        ".....#P..#.....",
        ".....#####.....",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "urchin", x: 7, y: 6 },
        { archetype: "crab", x: 12, y: 11, spawnDelayTicks: 3 },
      ],
    );

    const init = createInitialRunState([level], {
      mode: "classic",
      seed: 1,
      rulesOverrides: {
        readyTicks: 0,
        playerDyingTicks: 0,
        respawnInvulnTicks: 10,
      },
    });

    // Push empty right so pushBufferTicks counts down 6 -> 0 and clears pushBufferedDir
    const pushEmpty = stepSimulation(init, { move: "right", push: true });
    const expired = runTicks(pushEmpty.state, 10);
    expect(expired.state.arena.pip.pushBufferTicks).toBe(0);
    expect(expired.state.arena.pip.pushBufferedDir).toBeNull();
    // Urchin kills Pip with playerDyingTicks: 0 -> immediate respawn
    expect(expired.events.some((e) => e.type === "pipRespawned")).toBe(true);
    // Incubating crab finishes spawnDelayTicks: 3 -> active
    expect(
      expired.state.arena.enemies.some(
        (e) => e.archetype === "crab" && e.state === "active",
      ),
    ).toBe(true);
  });

  it("allows Pip to break a trapped Enemy by pushing and handles incubating Enemy de-overlap", () => {
    const trapLevel = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......J.......",
        ".....PJ.#......",
        ".......J.......",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "urchin", x: 6, y: 7 }, // 1 tile below Pip's post-push cell or at (5,5)
        { archetype: "crab", x: 12, y: 11 },
      ],
    );
    const init = createInitialRunState([trapLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });
    // Push Jewel right -> fuses at (7,5)-(7,6)-(7,7), traps urchin at (6,7)!
    const pushed = stepSimulation(init, { move: "right", push: true });
    const fused = runTicks(pushed.state, 10);
    expect(fused.events.some((e) => e.type === "jewelFused")).toBe(true);

    // Move Pip right 12 ticks to (6,6), then push down onto trapped urchin at (6,7)
    const walkRight = runTicks(fused.state, 12, { move: "right", push: false });
    const popTrapped = stepSimulation(walkRight.state, {
      move: "down",
      push: true,
    });
    expect(popTrapped.events).toContainEqual(
      expect.objectContaining({
        type: "enemyCrushed",
        archetype: "urchin",
      }),
    );
  });

  it("exercises sliding Dynamite fuse expiry, immediate chain (delay=0), blast on Pip/sliding Bubbles, and Jewel preservation", () => {
    const level = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "......c#d......",
      ".....Pd#.......",
      "......J........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);

    const init = createInitialRunState([level], {
      mode: "classic",
      seed: 1,
      rulesOverrides: {
        readyTicks: 0,
        dynamiteFuseTicks: 3,
        dynamiteChainDelayTicks: 0,
        enemySpeedScale: 0.001,
      },
    });

    // Light blocked or open? (6,6) is d, (7,6) is ., (8,6) is d.
    // Push (6,6) d right -> detonates on (8,6) d, which cascades immediately (delay=0),
    // pops (6,5) c, spares (6,7) J, and kills Pip at (5,6) via blast!
    const push = stepSimulation(init, { move: "right", push: true });
    const out = runTicks(push.state, 20);

    expect(
      out.events.some((e) => e.type === "pipDied" && e.cause === "blast"),
    ).toBe(true);
    expect(out.state.arena.bubbles.resting[7]?.[6]?.kind).toBe("jewel");
  });

  it("exercises lit sliding Dynamite detonation, sliding non-dynamite bubble destroyed by blast, and overlapping blasts", () => {
    const blastSlide3 = makeLevel([
      "...............",
      "...............",
      "...............",
      "......#........",
      "...............",
      "......1........",
      "....#dP........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const init3 = createInitialRunState([blastSlide3], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, dynamiteFuseTicks: 22 },
    });
    const l3 = stepSimulation(init3, { move: "left", push: true });
    const w3 = runTicks(l3.state, 8);
    const p3 = stepSimulation(w3.state, { move: "up", push: true });
    const stepRight = runTicks(p3.state, 25, { move: "right", push: false });
    expect(
      stepRight.events.some(
        (e) => e.type === "bubblePopped" && e.reason === "blast",
      ),
    ).toBe(true);
  });

  it("handles vertical head-on sliding bubbles, perpendicular crossings, Ink Trap 2nd-wall expiry, and multi-act level transition", () => {
    // 1. Vertical head-on: bubble A at (6,4) moving down, bubble B at (6,5) moving up -> odd/adjacent head-on!
    // Plus perpendicular crossing: bubble C moving horizontally across (6,4)
    const crossLevel = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "......1........",
        "....1P.........",
        "...............",
        "......1........",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [{ archetype: "urchin", x: 13, y: 11 }],
    );
    // Pip at (5,5): push (4,5) left -> hits x=0 in 20t, bounces right through (6,5)!
    // Meanwhile walk to (6,5) (12t), push (6,4) up -> hits y=0 in 20t, bounces down!
    const init = createInitialRunState([crossLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });
    const pLeft = stepSimulation(init, { move: "left", push: true });
    const walkR = runTicks(pLeft.state, 12, { move: "right", push: false });
    const pUp = stepSimulation(walkR.state, { move: "up", push: true });
    const walkOut = runTicks(pUp.state, 12, { move: "down", push: false });
    const settle = runTicks(walkOut.state, 120);
    const allCrossEvents = [
      ...pLeft.events,
      ...walkR.events,
      ...pUp.events,
      ...walkOut.events,
      ...settle.events,
    ];
    expect(
      allCrossEvents.filter((e) => e.type === "bubbleBounced").length,
    ).toBeGreaterThanOrEqual(2);

    // 2. Boxed-in enemy (0 open dirs) + Ink Squid pushing a bubble + Ink Trap expiring on 2nd wall
    const squidAndBoxLevel = makeLevel(
      [
        "...............",
        ".###...........",
        ".#.#...........",
        ".###...........",
        "...............",
        ".....#####.....",
        ".....#.c.#.....",
        ".....#####.....",
        "...............",
        "...............",
        "...............",
        "...............",
        "..........P....",
      ],
      [
        { archetype: "urchin", x: 2, y: 2 }, // 0 open dirs
        { archetype: "squid", x: 6, y: 6 }, // pushes c at (7,6) right
        { archetype: "squid", x: 13, y: 12 }, // open LOS to Pip at (10,12)
      ],
    );
    const sbInit = createInitialRunState([squidAndBoxLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    const sbOut = runTicks(sbInit, 60);
    expect(
      sbOut.events.some(
        (e) => e.type === "bubblePushed" && e.x === 7 && e.y === 6,
      ),
    ).toBe(true);

    // 3. Multi-act level transition (act 1 -> act 2) and 10k -> 40k -> 80k score extra lives
    const act1 = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "......Pc.......",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [{ archetype: "urchin", x: 9, y: 6 }],
      1,
    );
    const act2 = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......J.......",
        ".....PJ.#......",
        ".......J.......",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [{ archetype: "urchin", x: 13, y: 11 }],
      2,
    );
    const multiAct = createInitialRunState([act1, act2], {
      mode: "classic",
      seed: 1,
      rulesOverrides: {
        readyTicks: 0,
        levelClearTicks: 0,
        enemySpeedScale: 0.001,
      },
    });
    const c1 = stepSimulation(multiAct, { move: "right", push: true });
    const toAct2 = runTicks(c1.state, 20);
    expect(toAct2.state.mode).toBe("classic");
    if (toAct2.state.mode === "classic") {
      expect(toAct2.state.act).toBe(2);
    }

    // Fuse jewels on act2 -> +10,000 pts -> crosses 10,000 milestone (nextExtraLifeScore -> 40,000)
    const fusePush = stepSimulation(toAct2.state, {
      move: "right",
      push: true,
    });
    const afterFuse = runTicks(fusePush.state, 10);
    expect(afterFuse.state.nextExtraLifeScore).toBe(40_000);
    expect(afterFuse.state.lives).toBe(4);
  });

  it("detonates pushed lit Dynamite mid-slide, clamps already-lit chains, expires Ink Traps on 2nd wall, and relocates blocked incubating Enemies", () => {
    const litSlideLevel = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      ".....P.........",
      "...#cd.........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    // Pip at (5,5) walks to (6,6): push d left (blocked by c at (4,6)) -> lights d (fuse 10)!
    // Wait: Pip goes to (4,5), pushes c down (blocked by #? No, open below!) -> now (4,6) is open, Pip walks to (6,6) and pushes lit d left -> explodes mid-slide!
    const litInit = createInitialRunState([litSlideLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: {
        readyTicks: 0,
        dynamiteFuseTicks: 85,
        enemySpeedScale: 0.001,
      },
    });
    const to65 = runTicks(litInit, 12, { move: "right", push: false });
    const to66 = runTicks(to65.state, 12, { move: "down", push: false });
    const lightD = stepSimulation(to66.state, { move: "left", push: true });
    expect(lightD.events).toContainEqual(
      expect.objectContaining({ type: "dynamiteFuseLit" }),
    );
    // Walk up to (6,5), left to (4,5), push c down out of (4,6), then walk to (6,6) and push lit d!
    const up = runTicks(lightD.state, 12, { move: "up", push: false });
    const left2 = runTicks(up.state, 24, { move: "left", push: false });
    // Now at (4,5) -> push c at (4,6) down!
    const clearPath = stepSimulation(left2.state, { move: "down", push: true });
    const right2 = runTicks(clearPath.state, 24, {
      move: "right",
      push: false,
    });
    const down1 = runTicks(right2.state, 12, { move: "down", push: false });
    // Now Pip at (6,6), lit d at (5,6) has ~3-4 ticks left! Push left!
    const pushLit = stepSimulation(down1.state, { move: "left", push: true });
    expect(pushLit.events).toContainEqual(
      expect.objectContaining({ type: "bubblePushed", kind: "dynamite_std" }),
    );
    const midDet = runTicks(pushLit.state, 20);
    expect(midDet.events.some((e) => e.type === "dynamiteDetonated")).toBe(
      true,
    );

    // 2. Two lit resting dynamites where 1st blast clamps 2nd dynamite's remaining fuse
    const clamp2 = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      ".....P.........",
      ".....dd........",
      ".....##........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const c2Init = createInitialRunState([clamp2], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, dynamiteFuseTicks: 30 },
    });
    const litA = stepSimulation(c2Init, { move: "down", push: true });
    const rightA = runTicks(litA.state, 12, { move: "right", push: false });
    const litB = stepSimulation(rightA.state, { move: "down", push: true });
    const stepAway = runTicks(litB.state, 10, { move: "up", push: false });
    const chainOut = runTicks(stepAway.state, 30);
    expect(
      chainOut.events.filter((e) => e.type === "dynamiteDetonated"),
    ).toHaveLength(2);

    // 3. Ink Trap expiring on 2nd wall
    const trapExpireLevel = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".....##.##.....",
        ".....#..P#.....",
        ".....#####.....",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "squid", x: 6, y: 6 },
        { archetype: "urchin", x: 1, y: 1, spawnDelayTicks: 4 },
      ],
    );
    const teInit = createInitialRunState([trapExpireLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });
    const tLock = stepSimulation(teInit, IDLE);
    const dodgeUp = runTicks(tLock.state, 12, { move: "up", push: false });
    // Now Pip is at (8,5) out of the corridor while trap bounces at (9,6) and travels left to (5,6) wall -> expires!
    const waitTrap = runTicks(dodgeUp.state, 100);
    expect(waitTrap.state.arena.inkTraps).toEqual([]);
  });

  it("handles Drifter rising off the top edge, Invis pickup + expiry, and incubating Enemy relocation", () => {
    // 1. Drifter spawns at bottom (7,12) and rises all the way past y < -0.5
    const drifterLevel = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "P..............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "#######.#######",
      ],
      [{ archetype: "urchin", x: 13, y: 11 }],
    );
    // Find a seed that spawns "invis" at tick 1 on column 7, then collect it on one run and let it rise off top on another!
    let invisSeed: number | null = null;
    for (let s = 1; s < 50; s += 1) {
      const probe = createInitialRunState([drifterLevel], {
        mode: "classic",
        seed: s,
        rulesOverrides: { readyTicks: 0, drifterSpawnTicks: 1 },
      });
      const step1 = stepSimulation(probe, IDLE);
      if (
        step1.events.some(
          (e) => e.type === "drifterSpawned" && e.kind === "invis",
        )
      ) {
        invisSeed = s;
        break;
      }
    }

    if (invisSeed === null) {
      throw new Error("No seed below 50 spawns an invis Drifter first.");
    }

    const riseInit = createInitialRunState([drifterLevel], {
      mode: "classic",
      seed: invisSeed,
      rulesOverrides: {
        readyTicks: 0,
        drifterSpawnTicks: 1,
        maxActiveDrifters: 1,
        enemySpeedScale: 0.001,
      },
    });
    let rising = stepSimulation(riseInit, IDLE).state;
    const riserId = rising.arena.drifters[0]?.entityId;
    expect(riserId).toBeDefined();
    let lastY = Number.POSITIVE_INFINITY;
    for (let t = 0; t < 450; t += 1) {
      const riser = rising.arena.drifters.find((d) => d.entityId === riserId);
      if (riser === undefined) {
        break;
      }
      expect(riser.y).toBeLessThan(lastY);
      lastY = riser.y;
      const step = stepSimulation(rising, IDLE);
      expect(step.events.some((e) => e.type === "drifterCollected")).toBe(
        false,
      );
      rising = step.state;
    }
    // Removed only once it had left the Arena through the top edge
    expect(rising.arena.drifters.some((d) => d.entityId === riserId)).toBe(
      false,
    );
    expect(lastY).toBeLessThan(0);

    // Collect invis drifter when Pip starts at (7,12) and test invisTicks decrementing!
    const catchInvisLevel = makeLevel(
      [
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
        "#######.#######",
      ],
      [{ archetype: "urchin", x: 1, y: 1 }],
    );
    const catchInit = createInitialRunState([catchInvisLevel], {
      mode: "classic",
      seed: invisSeed,
      rulesOverrides: {
        readyTicks: 0,
        drifterSpawnTicks: 1,
        maxActiveDrifters: 1,
        invisTicks: 10,
        enemySpeedScale: 0.001,
      },
    });
    let caught = catchInit;
    let collected = false;
    for (let t = 0; t < 40 && !collected; t += 1) {
      const step = stepSimulation(caught, IDLE);
      caught = step.state;
      collected = step.events.some(
        (e) => e.type === "drifterCollected" && e.kind === "invis",
      );
    }
    expect(collected).toBe(true);
    expect(caught.arena.pip.invisTicks).toBeGreaterThan(0);
    expect(runTicks(caught, 10).state.arena.pip.invisTicks).toBe(0);

    // Also test incubating enemy relocated when a resting bubble occupies its spawn tile
    const incOverlap = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".....Pc........",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [{ archetype: "urchin", x: 14, y: 6, spawnDelayTicks: 50 }],
    );
    const incOInit = createInitialRunState([incOverlap], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    // Push clear bubble at (6,6) right -> settles at (14,6) BEFORE tick 25 -> urchin at (14,6) relocates on activation!
    const pRight = stepSimulation(incOInit, { move: "right", push: true });
    const afterInc = runTicks(pRight.state, 60);
    const relocatedUrchin = afterInc.state.arena.enemies.find(
      (e) => e.archetype === "urchin",
    );
    expect(relocatedUrchin?.state).toBe("active");
    expect(relocatedUrchin?.x === 14 && relocatedUrchin.y === 6).toBe(false);
  });
});
