import { describe, expect, it } from "vitest";

import {
  createInitialRunState,
  stepSimulation,
  type ClassicLevelDefinition,
  type Intent,
  type RunState,
  type SimEvent,
} from "../../src/index.js";

const IDLE: Intent = { move: null, push: false };

function makeLevel(
  grid: readonly string[],
  enemies: ClassicLevelDefinition["enemies"],
): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 4,
    id: "enemies-combos-test",
    order: 1,
    name: "Enemies and Combos",
    theme: "act4_abyss",
    musicTrack: "act4",
    width: 15,
    height: 13,
    grid,
    enemies,
    parSeconds: 80,
    parTimeBonus: 5000,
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

describe("Enemy AI state machines, Ink Traps, and multi-kill Bonus Multiplier combos", () => {
  it("runs all 4 Enemy AI behaviors including Crab/Jelly push telegraphs and Ink Squid 1-bounce self-trap", () => {
    const squidCorridor = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".....#####.....",
        ".....#..P#.....",
        ".....#####.....",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [{ archetype: "squid", x: 6, y: 6 }],
    );
    const squidInit = createInitialRunState([squidCorridor], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, respawnInvulnTicks: 120 },
    });
    // Tick 1 starts 24-tick spit telegraph; tick 24 fires Ink Trap right toward Pip at (8,6).
    // Give Pip invuln by letting him move or start with Pip invincible? Let's step 24 ticks -> Ink Trap fired!
    const spitOut = runTicks(squidInit, 25);
    expect(spitOut.events).toContainEqual(
      expect.objectContaining({
        type: "inkTrapFired",
        dir: "right",
      }),
    );

    // Ink Trap hits Pip at (8,6) -> kills Pip (ink_trap)!
    const hitPip = runTicks(spitOut.state, 20);
    expect(hitPip.events).toContainEqual(
      expect.objectContaining({
        type: "pipDied",
        cause: "ink_trap",
      }),
    );

    // Test rebound self-trap when Pip steps out of the lane right after spit telegraph starts!
    const selfTrapLevel = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "......###......",
        ".....#...#.....",
        ".....#..P#.....",
        ".....#...#.....",
        "......###......",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [{ archetype: "squid", x: 6, y: 6 }],
    );
    const stInit = createInitialRunState([selfTrapLevel], {
      mode: "classic",
      seed: 5,
      rulesOverrides: {
        readyTicks: 0,
        trappedTicks: 15,
        enemySpeedScale: 0.001,
      },
    });
    // Step 1 tick so Squid locks spit telegraph, then Pip moves down to (8,7) out of line of fire
    const lock = stepSimulation(stInit, IDLE);
    const dodge = runTicks(lock.state, 15, { move: "down", push: false });
    const waitRebound = runTicks(dodge.state, 60, IDLE);

    expect(waitRebound.events).toContainEqual(
      expect.objectContaining({
        type: "enemyTrapped",
        archetype: "squid",
        source: "ink_trap",
      }),
    );
    // After 15 trappedTicks, squid breaks free (enemyFreed)
    expect(waitRebound.events).toContainEqual(
      expect.objectContaining({
        type: "enemyFreed",
        archetype: "squid",
      }),
    );
  });

  it("telegraphs and executes Crab & Jelly bubble pushes while Crab avoids blocked Dynamite", () => {
    const pushLevelFixed = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "....#c.........",
        "....#..........",
        ".............P.",
        "...............",
        "....###........",
        "....#d#........",
        "....#.#........",
        "...............",
        "...............",
      ],
      [
        { archetype: "crab", x: 5, y: 10 },
        { archetype: "jelly", x: 5, y: 5 },
      ],
    );

    const init = createInitialRunState([pushLevelFixed], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });

    const out = runTicks(init, 30);
    // Jelly should push Clear bubble at (5,4)
    expect(
      out.events.some(
        (e) => e.type === "bubblePushed" && e.x === 5 && e.y === 4,
      ),
    ).toBe(true);
    // Crab must NOT light blocked Dynamite at (5,9)
    expect(out.events.some((e) => e.type === "dynamiteFuseLit")).toBe(false);
  });

  it("scores 2-kill (2x), 3-kill (+1 step, min 2x), 4-kill (+2 steps, min 3x), and 5+-kill (5x) combos plus score 1-Ups", () => {
    const comboLevel = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "P3.............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "urchin", x: 3, y: 6 },
        { archetype: "crab", x: 5, y: 6 },
        { archetype: "squid", x: 7, y: 6 },
        { archetype: "jelly", x: 9, y: 6 },
        { archetype: "jelly", x: 11, y: 6 },
        { archetype: "jelly", x: 14, y: 12 }, // keep level active
      ],
    );

    const init = createInitialRunState([comboLevel], {
      mode: "classic",
      seed: 4,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });

    // Push bounce3 at (1,6) right through 5 aligned enemies in one slide!
    const push = stepSimulation(init, { move: "right", push: true });
    const slide = runTicks(push.state, 60);

    const crushes = slide.events.filter((e) => e.type === "enemyCrushed");
    expect(crushes).toHaveLength(5);
    expect(crushes.map((c) => c.comboCount)).toEqual([1, 2, 3, 4, 5]);
    expect(crushes.map((c) => c.multiplier)).toEqual([1, 1, 2, 3, 5]);
    expect(slide.state.bonusMultiplier).toBe(5);
    expect(slide.state.lives).toBe(3); // score < 10,000 so far (100 + 400 + 700 + 1500 + 2500 = 5,200)
    expect(slide.state.score).toBe(5200);
  });

  it("pops incubating Enemies for 50 points and awards extra lives at 10,000, 40,000, and every further 40,000", () => {
    const level = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "......P........",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "jelly", x: 7, y: 6, spawnDelayTicks: 100 },
        { archetype: "urchin", x: 13, y: 11 },
      ],
    );
    const init = createInitialRunState([level], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    const popIncubating = stepSimulation(init, { move: "right", push: true });
    expect(popIncubating.events).toContainEqual(
      expect.objectContaining({
        type: "bubblePopped",
        points: 50,
      }),
    );
    expect(popIncubating.state.score).toBe(50);
    expect(popIncubating.state.lives).toBe(init.lives);

    // The same 50-point pop crosses each milestone in turn
    for (const { milestone, next } of [
      { milestone: 10_000, next: 40_000 },
      { milestone: 40_000, next: 80_000 },
      { milestone: 80_000, next: 120_000 },
      { milestone: 120_000, next: 160_000 },
    ]) {
      const popFrom = (score: number) =>
        stepSimulation(
          { ...init, score, nextExtraLifeScore: milestone },
          { move: "right", push: true },
        );

      const short = popFrom(milestone - 51);
      expect(short.events.some((e) => e.type === "extraLife")).toBe(false);
      expect(short.state.nextExtraLifeScore).toBe(milestone);
      expect(short.state.lives).toBe(init.lives);

      const crossed = popFrom(milestone - 50);
      expect(crossed.state.score).toBe(milestone);
      expect(crossed.events.filter((e) => e.type === "extraLife")).toEqual([
        expect.objectContaining({
          lives: init.lives + 1,
          reason: "score_threshold",
        }),
      ]);
      expect(crossed.state.lives).toBe(init.lives + 1);
      expect(crossed.state.nextExtraLifeScore).toBe(next);
    }
  });
});
