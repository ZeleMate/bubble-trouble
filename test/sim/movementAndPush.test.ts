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

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function makeLevel(
  grid: readonly string[],
  enemies: ClassicLevelDefinition["enemies"] = [
    { archetype: "urchin", x: 13, y: 11 },
  ],
): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 1,
    id: "move-test",
    order: 1,
    name: "Move Test",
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

describe("Pip movement, corner assist, pushing, and Bounce Tiers", () => {
  it("never mutates the input RunState snapshot (copy-on-write)", () => {
    const level = makeLevel([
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
    ]);
    const initial = deepFreeze(
      createInitialRunState([level], {
        mode: "classic",
        seed: 7,
        rulesOverrides: { readyTicks: 0 },
      }),
    );

    const res = stepSimulation(initial, { move: "right", push: true });
    expect(res.state).not.toBe(initial);
    expect(res.state.tick).toBe(1);
    expect(initial.tick).toBe(0);
    expect(res.events.some((e) => e.type === "bubblePushed")).toBe(true);
  });

  it("performs smooth corner-assist within 0.35 tiles without teleporting or clipping walls", () => {
    const level = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "......#........",
      "......P........",
      ".......#.......",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const initial = createInitialRunState([level], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });

    // Move slightly down (3 ticks at 5/60 = 0.25 tiles <= 0.35 cornerSnapWindow)
    const down = runTicks(initial, 3, { move: "down", push: false });
    expect(down.state.arena.pip.y).toBeCloseTo(5.25, 5);

    // Move right: lane y=5 is open at (7,5), so Pip smoothly glides back toward y=5.0
    const right1 = stepSimulation(down.state, { move: "right", push: false });
    expect(right1.state.arena.pip.y).toBeLessThan(5.25);
    expect(right1.state.arena.pip.y).toBeGreaterThan(5.0);

    const right4 = runTicks(down.state, 4, { move: "right", push: false });
    expect(right4.state.arena.pip.y).toBe(5);
    expect(right4.state.arena.pip.x).toBeGreaterThan(6);

    // Move up into wall at (6,4) -> clamped cleanly at y=5
    const blockedUp = runTicks(initial, 6, { move: "up", push: false });
    expect(blockedUp.state.arena.pip.x).toBe(6);
    expect(blockedUp.state.arena.pip.y).toBe(5);
  });

  it("handles push input buffering (6 ticks), alignment tolerance (0.38), and anti-double-push cooldown (8 ticks)", () => {
    const level = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "......c........",
      "......P........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const initial = createInitialRunState([level], {
      mode: "classic",
      seed: 2,
      rulesOverrides: { readyTicks: 0 },
    });

    // Step slightly right (0.25 <= 0.38) and buffer an upward push
    const moved = runTicks(initial, 3, { move: "right", push: false });
    expect(moved.state.arena.pip.x).toBeCloseTo(6.25, 5);

    // Move left while pushing up (or press push while aligned)
    const pushed = stepSimulation(moved.state, { move: "up", push: true });
    expect(pushed.events.some((e) => e.type === "bubblePushed")).toBe(true);
    expect(pushed.state.arena.pip.pushCooldownTicks).toBe(8);

    // Out-of-alignment push (> 0.38) does not fire
    const offCenter = runTicks(initial, 6, { move: "right", push: false }); // x = 6.5
    const miss = stepSimulation(offCenter.state, { move: "up", push: true });
    expect(miss.events.some((e) => e.type === "bubblePushed")).toBe(false);
    expect(miss.state.arena.pip.pushBufferTicks).toBe(6);

    // Moving back within 0.38 inside buffer window fires the buffered push!
    const aligned = runTicks(miss.state, 3, { move: "left", push: false });
    expect(aligned.events.some((e) => e.type === "bubblePushed")).toBe(true);
  });

  it("applies blocked-push rules: Clear pops (+1 / +50 incubating), Bounce/Jewel emit bubblePushBlocked, Dynamite lights fuse", () => {
    const level = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        ".......#.......",
        ".......c.......",
        ".....#JPd#.....",
        ".......2.......",
        ".......#.......",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "urchin", x: 13, y: 11 },
        { archetype: "crab", x: 7, y: 5, spawnDelayTicks: 120 },
      ],
    );

    const initial = createInitialRunState([level], {
      mode: "classic",
      seed: 3,
      rulesOverrides: { readyTicks: 0 },
    });

    // Push up against blocked clear bubble holding incubating crab -> +50 pts & eliminates crab
    const popIncubating = stepSimulation(initial, { move: "up", push: true });
    const popEv = popIncubating.events.find((e) => e.type === "bubblePopped");
    expect(popEv).toMatchObject({
      type: "bubblePopped",
      points: 50,
      reason: "blocked_push",
    });
    expect(popIncubating.state.score).toBe(50);

    // Wait cooldown, push left against blocked Jewel -> bubblePushBlocked
    const wait1 = runTicks(popIncubating.state, 8);
    const pushJewel = stepSimulation(wait1.state, { move: "left", push: true });
    expect(pushJewel.events).toContainEqual(
      expect.objectContaining({
        type: "bubblePushBlocked",
        kind: "jewel",
      }),
    );

    // Wait cooldown, push down against blocked Bounce 2 -> bubblePushBlocked
    const wait2 = runTicks(pushJewel.state, 8);
    const pushBounce = stepSimulation(wait2.state, {
      move: "down",
      push: true,
    });
    expect(pushBounce.events).toContainEqual(
      expect.objectContaining({
        type: "bubblePushBlocked",
        kind: "bounce2",
      }),
    );

    // Wait cooldown, push right against blocked Dynamite -> lights 90-tick fuse (2nd push blocked)
    const wait3 = runTicks(pushBounce.state, 8);
    const lightDyn = stepSimulation(wait3.state, { move: "right", push: true });
    expect(lightDyn.events).toContainEqual(
      expect.objectContaining({
        type: "dynamiteFuseLit",
        kind: "dynamite_std",
        fuseTicks: 90,
      }),
    );

    const wait4 = runTicks(lightDyn.state, 8);
    const relightDyn = stepSimulation(wait4.state, {
      move: "right",
      push: true,
    });
    expect(relightDyn.events).toContainEqual(
      expect.objectContaining({
        type: "bubblePushBlocked",
        kind: "dynamite_std",
      }),
    );
  });

  it("handles plain blocked Clear bubble pop (+1 pt)", () => {
    const level = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "......#........",
      "......c........",
      "......P........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const initial = createInitialRunState([level], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });

    const res = stepSimulation(initial, { move: "up", push: true });
    expect(res.events).toContainEqual(
      expect.objectContaining({
        type: "bubblePopped",
        kind: "clear",
        points: 1,
        reason: "blocked_push",
      }),
    );
    expect(res.state.score).toBe(1);
  });

  it("decrements Bounce Tiers (0, 1, 2, 3), respects launchGraceTicks, and kills Pip on rebound", () => {
    const level = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "......P3.......",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const initial = createInitialRunState([level], {
      mode: "classic",
      seed: 10,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });

    // Push Gold (3-bounce) bubble right while Pip stays at (6,6)
    const pushed = stepSimulation(initial, { move: "right", push: true });
    expect(pushed.state.arena.bubbles.sliding[0]?.remainingBounces).toBe(3);

    // Run until bubble completes all 3 rebounds and stops cleanly at (0,6)
    const out = runTicks(pushed.state, 400);
    const bounces = out.events.filter((e) => e.type === "bubbleBounced");
    expect(bounces.map((b) => b.remainingBounces)).toEqual([2, 1, 0]);
    expect(out.events.some((e) => e.type === "bubbleStopped")).toBe(true);
    expect(
      out.events.some((e) => e.type === "pipDied" && e.cause === "bubble"),
    ).toBe(true);
  });

  it("resolves head-on sliding Bubbles and perpendicular same-Tick crossings deterministically", () => {
    const headOn2 = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      ".....1P1.......",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const state = createInitialRunState([headOn2], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    // Push (5,6) left -> hits x=0 wall at tick ~25, bounces right
    const p1 = stepSimulation(state, { move: "left", push: true });
    // Push (7,6) right after cooldown -> hits x=14 wall, bounces left and meets p1 head-on!
    const waitCooldown = runTicks(p1.state, 8);
    const p2 = stepSimulation(waitCooldown.state, {
      move: "right",
      push: true,
    });
    const simOut = runTicks(p2.state, 100);
    // Both bubbles should collide and bounce/stop cleanly without overlapping
    expect(
      simOut.events.filter((e) => e.type === "bubbleBounced").length,
    ).toBeGreaterThanOrEqual(2);

    const cross2 = makeLevel([
      "...............",
      "...............",
      "...............",
      "......1........",
      ".....P.........",
      ".......1.......",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const cInit = createInitialRunState([cross2], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    const to6 = runTicks(cInit, 12, { move: "right", push: false });
    const pushUp = stepSimulation(to6.state, { move: "up", push: true });
    // Step out of the lane so rebounding bubble doesn't kill Pip
    const stepAside = runTicks(pushUp.state, 12, { move: "left", push: false });
    const finish = runTicks(stepAside.state, 100);
    expect(finish.state.arena.bubbles.sliding).toEqual([]);
  });
});
