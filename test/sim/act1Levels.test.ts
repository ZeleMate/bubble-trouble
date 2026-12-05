import { describe, expect, it } from "vitest";

import {
  ACT1_CLASSIC_LEVELS,
  CLASSIC_01,
  CLASSIC_02,
  CLASSIC_03,
  createInitialRunState,
  parseAndValidateLevel,
  stepSimulation,
  validateLevel,
  type ClassicLevelDefinition,
  type Intent,
  type RunState,
  type SimEvent,
} from "../../src/index.js";

const IDLE: Intent = { move: null, push: false };

function makeSimpleClassicLevel(
  overrides: Partial<ClassicLevelDefinition> = {},
): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 1,
    id: overrides.id ?? "test-level",
    order: overrides.order ?? 1,
    name: overrides.name ?? "Test Level",
    theme: "act1_shallows",
    musicTrack: "act1",
    width: 15,
    height: 13,
    grid: overrides.grid ?? [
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
    enemies: overrides.enemies ?? [{ archetype: "urchin", x: 11, y: 6 }],
    parSeconds: overrides.parSeconds ?? 60,
    parTimeBonus: overrides.parTimeBonus ?? 2000,
    ...(overrides.rulesOverrides !== undefined
      ? { rulesOverrides: overrides.rulesOverrides }
      : {}),
  };
}

function stepMany(
  initial: RunState,
  ticks: number,
  intentFn: (state: RunState, i: number) => Intent = () => IDLE,
): { readonly state: RunState; readonly events: SimEvent[] } {
  let state = initial;
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i += 1) {
    const res = stepSimulation(state, intentFn(state, i));
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

describe("Act 1 Classic Levels and headless run progression", () => {
  it("validates CLASSIC_01, CLASSIC_02, and CLASSIC_03 via Zod and validateLevel", () => {
    expect(ACT1_CLASSIC_LEVELS).toEqual([CLASSIC_01, CLASSIC_02, CLASSIC_03]);
    for (const level of ACT1_CLASSIC_LEVELS) {
      expect(validateLevel(level)).toEqual({ ok: true });
      expect(parseAndValidateLevel(level)).toEqual({ ok: true });
    }
  });

  it("steps all 3 Act 1 levels headlessly from ready into playing deterministically", () => {
    const script: readonly Intent[] = [
      ...Array.from({ length: 90 }, () => IDLE),
      ...Array.from({ length: 18 }, () => ({
        move: "left" as const,
        push: false,
      })),
      { move: "up", push: true },
      ...Array.from({ length: 40 }, () => ({
        move: "right" as const,
        push: false,
      })),
      { move: "right", push: true },
      ...Array.from({ length: 60 }, () => IDLE),
    ];

    for (let idx = 0; idx < ACT1_CLASSIC_LEVELS.length; idx += 1) {
      const runA = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 42,
        startLevelIndex: idx,
      });
      const runB = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 42,
        startLevelIndex: idx,
      });

      expect(runA.phase).toBe("ready");
      expect(runA.phaseTicksRemaining).toBe(90);

      let stateA = runA;
      let stateB = runB;
      const eventsA: SimEvent[] = [];
      const eventsB: SimEvent[] = [];

      for (const intent of script) {
        const resA = stepSimulation(stateA, intent);
        const resB = stepSimulation(stateB, intent);
        stateA = resA.state;
        stateB = resB.state;
        eventsA.push(...resA.events);
        eventsB.push(...resB.events);
      }

      expect(stateA).toEqual(stateB);
      expect(eventsA).toEqual(eventsB);
      expect(stateA.phase).toBe("playing");
      expect(stateA.tick).toBe(script.length);
    }
  });

  it("completes a multi-level campaign from level_clear through run_won preserving persistent state", () => {
    const level1 = makeSimpleClassicLevel({
      id: "camp-1",
      order: 1,
      grid: [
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
      enemies: [{ archetype: "urchin", x: 11, y: 6 }],
      parSeconds: 10,
      parTimeBonus: 1000,
    });

    const level2 = makeSimpleClassicLevel({
      id: "camp-2",
      order: 2,
      grid: [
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
      enemies: [{ archetype: "urchin", x: 10, y: 6 }],
      parSeconds: 10,
      parTimeBonus: 2000,
    });

    const initial = createInitialRunState([level1, level2], {
      mode: "classic",
      seed: 1,
      rulesOverrides: {
        readyTicks: 2,
        levelClearTicks: 3,
        enemySpeedScale: 0.001,
      },
    });

    // 2 ticks ready -> playing
    const readyOut = stepMany(initial, 2);
    expect(readyOut.state.phase).toBe("playing");

    // Push clear bubble right into urchin at (11,6) -> crushes at tick 17 (hitSum = 0.76)
    const pushRes = stepSimulation(readyOut.state, {
      move: "right",
      push: true,
    });
    expect(pushRes.events.some((e) => e.type === "bubblePushed")).toBe(true);

    const clearOut = stepMany(pushRes.state, 16);
    expect(clearOut.state.phase).toBe("level_clear");
    const clearedEvent = clearOut.events.find((e) => e.type === "levelCleared");
    expect(clearedEvent).toBeDefined();
    expect(clearOut.state.score).toBeGreaterThan(100);

    // Finish levelClearTicks (3 ticks) -> loads level 2 in ready phase
    const afterClear = stepMany(clearOut.state, 3);
    expect(afterClear.state.levelIndex).toBe(1);
    expect(afterClear.state.levelId).toBe("camp-2");
    expect(afterClear.state.phase).toBe("ready");
    expect(afterClear.state.score).toBe(clearOut.state.score);

    // Step through ready on level 2 -> playing, push bubble to clear level 2
    const ready2 = stepMany(afterClear.state, 2);
    expect(ready2.state.phase).toBe("playing");

    const push2 = stepSimulation(ready2.state, { move: "right", push: true });
    const clear2 = stepMany(push2.state, 12);
    expect(clear2.state.phase).toBe("level_clear");

    // Finish levelClearTicks -> run_won
    const wonOut = stepMany(clear2.state, 3);
    expect(wonOut.state.phase).toBe("run_won");
    expect(wonOut.events.some((e) => e.type === "runWon")).toBe(true);

    // Stepping after run_won stays in run_won without gameplay events
    const idleWon = stepSimulation(wonOut.state, { move: "left", push: true });
    expect(idleWon.state.phase).toBe("run_won");
    expect(idleWon.events).toEqual([]);
  });

  it("supports zero readyTicks and zero levelClearTicks immediate transitions", () => {
    const level1 = makeSimpleClassicLevel({
      id: "instant-1",
      enemies: [{ archetype: "urchin", x: 9, y: 6 }],
    });
    const initial = createInitialRunState([level1], {
      mode: "classic",
      seed: 9,
      rulesOverrides: {
        readyTicks: 0,
        levelClearTicks: 0,
        enemySpeedScale: 0.001,
      },
    });
    expect(initial.phase).toBe("playing");

    const pushed = stepSimulation(initial, { move: "right", push: true });
    const cleared = stepMany(pushed.state, 20);
    expect(cleared.state.phase).toBe("run_won");
    expect(cleared.events.some((e) => e.type === "levelCleared")).toBe(true);
    expect(cleared.events.some((e) => e.type === "runWon")).toBe(true);
  });
});
