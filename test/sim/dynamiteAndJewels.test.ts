import { describe, expect, it } from "vitest";

import {
  computeBlastTiles,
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
  enemies: ClassicLevelDefinition["enemies"] = [
    { archetype: "urchin", x: 13, y: 11 },
  ],
): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 3,
    id: "dyn-jewel-test",
    order: 1,
    name: "Dynamite and Jewels",
    theme: "act3_kelp",
    musicTrack: "act3",
    width: 15,
    height: 13,
    grid,
    enemies,
    parSeconds: 75,
    parTimeBonus: 4000,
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

describe("Dynamite chains and Jewel Fusion mechanics", () => {
  it("computes 3x3 Standard and 13-tile Super blast footprints clipped by walls", () => {
    const walls = Array.from({ length: 13 }, (_, y) =>
      Array.from({ length: 15 }, (_, x) => x === 6 && y === 5),
    );

    const stdTiles = computeBlastTiles(walls, 5, 5, "dynamite_std");
    expect(stdTiles).toHaveLength(8); // 9 minus wall at (6,5)

    const superTiles = computeBlastTiles(walls, 5, 5, "dynamite_super");
    expect(superTiles).toHaveLength(12); // 13-tile star minus wall at (6,5)
  });

  it("detonates sliding Dynamite on impact, cascades 10-tick chains, and always spares Jewels", () => {
    const level2 = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "..........dJ...",
        "......Pd...#...",
        "...........c...",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "urchin", x: 11, y: 4 },
        { archetype: "urchin", x: 13, y: 11 },
      ],
    );

    const initial = createInitialRunState([level2], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });

    // Push dynamite_std at (7,6) right -> hits wall # at (11,6) and detonates at (10,6)!
    const pushed = stepSimulation(initial, { move: "right", push: true });
    const sim1 = runTicks(pushed.state, 35);

    const detAt10 = sim1.events.find(
      (e) => e.type === "dynamiteDetonated" && e.x === 10 && e.y === 6,
    );
    expect(detAt10).toBeDefined();

    // (10,5) is inside (10,6) 3x3 blast -> lit with 10-tick chain fuse!
    const chainLit = sim1.events.find(
      (e) => e.type === "dynamiteFuseLit" && e.x === 10 && e.y === 5,
    );
    expect(chainLit).toMatchObject({ fuseTicks: 10 });

    // 10 ticks later, (10,5) detonates -> (11,5) Jewel is SPARED! Wait: test J at (11,5) & c at (11,6) -> put c at (11,4)
    const chainDet = sim1.events.find(
      (e) => e.type === "dynamiteDetonated" && e.x === 10 && e.y === 5,
    );
    expect(chainDet).toBeDefined();
    expect(
      sim1.events.some(
        (e) =>
          e.type === "bubblePopped" &&
          e.x === 11 &&
          e.y === 7 &&
          e.reason === "blast",
      ),
    ).toBe(true);
    expect(
      sim1.events.some(
        (e) => e.type === "enemyCrushed" && e.archetype === "urchin",
      ),
    ).toBe(true);
    // Jewel at (11,5) MUST remain intact!
    expect(sim1.state.arena.bubbles.resting[5]?.[11]?.kind).toBe("jewel");
  });

  it("detonates resting Dynamite after 90-tick fuse or on sliding Bubble impact", () => {
    const fuseLevel = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      ".....1.PD#.....",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const initial = createInitialRunState([fuseLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });

    // Light blocked Super Dynamite at (8,6)
    const lit = stepSimulation(initial, { move: "right", push: true });
    expect(lit.events).toContainEqual(
      expect.objectContaining({
        type: "dynamiteFuseLit",
        kind: "dynamite_super",
        fuseTicks: 90,
      }),
    );

    // Move Pip safely away and wait 90 ticks
    const away = runTicks(lit.state, 30, { move: "up", push: false });
    const det = runTicks(away.state, 65);
    expect(det.events).toContainEqual(
      expect.objectContaining({
        type: "dynamiteDetonated",
        kind: "dynamite_super",
        x: 8,
        y: 6,
      }),
    );

    // Sliding bubble hitting resting dynamite triggers immediate detonation
    const impactLevel = makeLevel([
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      ".....Pc...d....",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ]);
    const impInit = createInitialRunState([impactLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0 },
    });
    const impPush = stepSimulation(impInit, { move: "right", push: true });
    const impOut = runTicks(impPush.state, 25);
    expect(impOut.events).toContainEqual(
      expect.objectContaining({
        type: "dynamiteDetonated",
        x: 10,
        y: 6,
      }),
    );
  });

  it("triggers Jewel Fusion for edge (1000), interior L (5000), and interior line (10000), traps enemies, and escalates Volt Jelly when <= 1 enemy remains", () => {
    // 1. Interior straight line (10,000 pts) + 1 enemy remaining -> spawns incubating Volt Jelly
    const lineFixed = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        ".......J.......",
        ".......J.......",
        ".....PJ.#......",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [{ archetype: "urchin", x: 12, y: 10 }],
    );
    const lineInit = createInitialRunState([lineFixed], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });
    const linePush = stepSimulation(lineInit, { move: "right", push: true });
    const lineOut = runTicks(linePush.state, 15);

    expect(lineOut.events).toContainEqual(
      expect.objectContaining({
        type: "jewelFused",
        pattern: "interior_line",
        points: 10_000,
      }),
    );
    expect(lineOut.events).toContainEqual(
      expect.objectContaining({
        type: "enemyTrapped",
        source: "jewel_fusion",
      }),
    );
    expect(lineOut.events).toContainEqual(
      expect.objectContaining({
        type: "extraLife",
        reason: "score_threshold",
      }),
    );
    expect(
      lineOut.state.arena.enemies.some(
        (e) => e.archetype === "jelly" && e.state === "incubating",
      ),
    ).toBe(true);

    // 2. Interior L-cluster (5,000 pts) + 2 enemies -> NO Volt Jelly escalation
    const lLevel = makeLevel(
      [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......JJ......",
        ".....PJ.#......",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "urchin", x: 12, y: 10 },
        { archetype: "urchin", x: 2, y: 10 },
      ],
    );
    const lInit = createInitialRunState([lLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });
    const lPush = stepSimulation(lInit, { move: "right", push: true });
    const lOut = runTicks(lPush.state, 15);
    expect(lOut.events).toContainEqual(
      expect.objectContaining({
        type: "jewelFused",
        pattern: "interior_l",
        points: 5_000,
      }),
    );
    expect(lOut.state.arena.enemies.some((e) => e.archetype === "jelly")).toBe(
      false,
    );

    // 3. Edge cluster (1,000 pts) when fused tile touches outer border (y=0)
    const edgeLevel = makeLevel(
      [
        "......JJ.......",
        "...............",
        "...............",
        "...............",
        "......J........",
        "......P........",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      [
        { archetype: "urchin", x: 12, y: 10 },
        { archetype: "urchin", x: 2, y: 10 },
      ],
    );
    const edgeInit = createInitialRunState([edgeLevel], {
      mode: "classic",
      seed: 1,
      rulesOverrides: { readyTicks: 0, enemySpeedScale: 0.001 },
    });
    const edgePush = stepSimulation(edgeInit, { move: "up", push: true });
    const edgeOut = runTicks(edgePush.state, 25);
    expect(edgeOut.events).toContainEqual(
      expect.objectContaining({
        type: "jewelFused",
        pattern: "edge",
        points: 1_000,
      }),
    );
  });
});
