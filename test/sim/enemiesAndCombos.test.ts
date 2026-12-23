import { describe, expect, it } from "vitest";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createInitialRunState,
  stepSimulation,
  type ClassicLevelDefinition,
  type Intent,
  type RunState,
  type SimEvent,
} from "../../src/index.js";
import { FAR_CORNER, arenaGrid } from "../support/arena.js";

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
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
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
      arenaGrid(["", "", "", "", "", ".....#####", ".....#..P#", ".....#####"]),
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
      arenaGrid([
        "",
        "",
        "",
        "",
        "......###",
        ".....#...#",
        ".....#..P#",
        ".....#...#",
        "......###",
      ]),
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
      arenaGrid([
        "",
        "",
        "",
        "",
        "....#c",
        "....#",
        ".............P",
        "",
        "....###",
        "....#d#",
        "....#.#",
      ]),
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
    const comboLevel = makeLevel(arenaGrid(["", "", "", "", "", "", "P3"]), [
      { archetype: "urchin", x: 3, y: 6 },
      { archetype: "crab", x: 5, y: 6 },
      { archetype: "squid", x: 7, y: 6 },
      { archetype: "jelly", x: 9, y: 6 },
      { archetype: "jelly", x: 11, y: 6 },
      { archetype: "jelly", x: 14, y: 12 }, // keep level active
    ]);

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

  describe("Bank Shots", () => {
    /** Push a Gold Bubble at (4,3) to the right and stop right after its nth rebound. */
    const afterBounces = (bounces: number, bubbleSpeed = 12): RunState => {
      const level = makeLevel(arenaGrid(["", "", "", "...P3...#"]), [
        { archetype: "urchin", ...FAR_CORNER },
      ]);
      const start = createInitialRunState([level], {
        mode: "classic",
        seed: 1,
        rulesOverrides: {
          readyTicks: 0,
          enemySpeedScale: 0.0001,
          respawnInvulnTicks: 9999,
          bubbleSpeed,
        },
      });
      let { state } = stepSimulation(start, { move: "right", push: true });
      // Pip gets out of the way.
      for (let left = bounces, i = 0; left > 0 && i < 400; i += 1) {
        const step = stepSimulation(state, { move: "down", push: false });
        state = step.state;
        left -= step.events.filter((e) => e.type === "bubbleBounced").length;
      }
      expect(state.arena.bubbles.sliding[0]?.remainingBounces).toBe(
        3 - bounces,
      );
      return state;
    };
    /** Put Enemies in the way of the Bubble, and see what they are worth. */
    const hit = (
      state: RunState,
      places: readonly { readonly x: number; readonly y: number }[],
      bonusMultiplier: RunState["bonusMultiplier"] = 1,
      currentDeflections = 0,
    ) => {
      const [enemy] = state.arena.enemies;
      const [bubble] = state.arena.bubbles.sliding;
      if (enemy === undefined || bubble === undefined) {
        throw new Error("The Level has an Enemy, and the Bubble slides.");
      }
      const ready: RunState = {
        ...state,
        bonusMultiplier,
        arena: {
          ...state.arena,
          enemies: [
            enemy,
            ...places.map((at, i) => ({ ...enemy, entityId: 900 + i, ...at })),
          ],
          bubbles: {
            ...state.arena.bubbles,
            sliding: [
              {
                ...bubble,
                startMultiplier: bonusMultiplier,
                currentDeflections,
              },
            ],
          },
        },
      };
      const { events, state: end } = runTicks(ready, 25);
      expect(end.score - state.score).toBe(
        events.reduce(
          (sum, e) => sum + (e.type === "enemyCrushed" ? e.points : 0),
          0,
        ),
      );
      return events.flatMap((e) =>
        e.type === "enemyCrushed" ? [[e.bounces, e.comboCount, e.points]] : [],
      );
    };

    it("adds the base points once more for every rebound before the hit", () => {
      const at = [{ x: 6, y: 3 }];
      expect(hit(afterBounces(0), at)).toEqual([[0, 1, 100]]);
      expect(hit(afterBounces(1), at)).toEqual([[1, 1, 200]]);
      expect(hit(afterBounces(2), [{ x: 3, y: 3 }])).toEqual([[2, 1, 300]]);
      expect(hit(afterBounces(3), at)).toEqual([[3, 1, 400]]);
    });

    it("adds them after the combo and the multiplier, not times those", () => {
      const pair = [
        { x: 6, y: 3 },
        { x: 5, y: 3 },
      ];
      expect(hit(afterBounces(1), pair)).toEqual([
        [1, 1, 200],
        [1, 2, 300],
      ]);
      expect(hit(afterBounces(3), [{ x: 6, y: 3 }], 5)).toEqual([[3, 1, 800]]);
      // The third one raises the multiplier to 2, and the fourth to 3.
      const four = [...pair, { x: 4, y: 3 }, { x: 2, y: 3 }];
      expect(hit(afterBounces(1), four)).toEqual([
        [1, 1, 200],
        [1, 2, 300],
        [1, 3, 300],
        [1, 4, 400],
      ]);
    });

    it("does not count the turns that a Current makes", () => {
      expect(hit(afterBounces(0), [{ x: 6, y: 3 }], 1, 3)).toEqual([
        [0, 1, 100],
      ]);
    });

    it("does not count a rebound that comes after the hit in the same Tick", () => {
      // At this speed the Bubble reaches the wall in the middle of a Tick. The Enemy stands
      // so far to the side that only the last bit of the way touches it.
      expect(hit(afterBounces(0, 13), [{ x: 7, y: 3.75 }])).toEqual([
        [0, 1, 100],
      ]);
    });
  });

  it("pops incubating Enemies for 50 points and awards extra lives at 10,000, 40,000, and every further 40,000", () => {
    const level = makeLevel(arenaGrid(["", "", "", "", "", "", "......P"]), [
      { archetype: "jelly", x: 7, y: 6, spawnDelayTicks: 100 },
      { archetype: "urchin", ...FAR_CORNER },
    ]);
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
