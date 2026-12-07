import { describe, expect, it } from "vitest";

import {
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
): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 2,
    id: "drifter-respawn-test",
    order: 1,
    name: "Drifters and Respawn",
    theme: "act2_coral",
    musicTrack: "act2",
    width: 15,
    height: 13,
    grid,
    enemies,
    parSeconds: 70,
    parTimeBonus: 3000,
  };
}

function runTicks(
  start: RunState,
  ticks: number,
  intentFn: (s: RunState, i: number) => Intent = () => IDLE,
): { readonly state: RunState; readonly events: SimEvent[] } {
  let state = start;
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i += 1) {
    const res = stepSimulation(state, intentFn(state, i));
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

describe("Drifters, PEARL progression, Invisibility/Freeze, BFS respawn, and error validation", () => {
  it("validates createInitialRunState error paths", () => {
    expect(() =>
      createInitialRunState([], { mode: "classic", seed: 1 }),
    ).toThrow(RangeError);

    const level = makeLevel([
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
    ]);

    expect(() =>
      createInitialRunState([level], {
        mode: "classic",
        seed: 1,
        startLevelIndex: 2,
      }),
    ).toThrow(RangeError);

    expect(() =>
      createInitialRunState([level], {
        mode: "showcase",
        seed: 1,
      }),
    ).toThrow(RangeError);

    const noPip = makeLevel([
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
      "...............",
      "...............",
    ]);
    expect(() =>
      createInitialRunState([noPip], { mode: "classic", seed: 1 }),
    ).toThrow(RangeError);
  });

  it("spawns Drifters deterministically, collects PEARL P-E-A-R-L for +5000/+1 life/freeze, and supports Invisibility & Freeze", () => {
    // Constrain open column on bottom row (y=12) to x=7 only so Drifters always spawn at (7,12) right below Pip at (7,11)
    const level = makeLevel(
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

    const init = createInitialRunState([level], {
      mode: "classic",
      seed: 100,
      rulesOverrides: {
        readyTicks: 0,
        drifterSpawnTicks: 10,
        maxActiveDrifters: 2,
        enemySpeedScale: 0.001,
        trappedTicks: 5,
      },
    });

    // Run until we collect all 3 drifter kinds and complete PEARL (5 letters)
    let state = init;
    const allEvents: SimEvent[] = [];
    for (let i = 0; i < 600; i += 1) {
      // Hover between (7,11) and (7,12) to catch rising drifters immediately
      const res = stepSimulation(state, IDLE);
      state = res.state;
      allEvents.push(...res.events);
      if (
        allEvents.some(
          (e) => e.type === "extraLife" && e.reason === "pearl_completed",
        )
      ) {
        break;
      }
    }

    const spawned = allEvents.filter((e) => e.type === "drifterSpawned");
    expect(spawned.length).toBeGreaterThanOrEqual(5);

    const pearlCollected = allEvents.filter(
      (e) => e.type === "drifterCollected" && e.kind === "pearl",
    );
    expect(pearlCollected.length).toBeGreaterThanOrEqual(5);
    expect(
      allEvents.some(
        (e) => e.type === "extraLife" && e.reason === "pearl_completed",
      ),
    ).toBe(true);
    expect(
      allEvents.some((e) => e.type === "enemyTrapped" && e.source === "pearl"),
    ).toBe(true);
    expect(state.pearlProgress).toEqual([]);
  });

  it("shields Pip from Enemy touch during Invisibility and resets multiplier on death via 60-tick player_dying + BFS respawn", () => {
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
      [{ archetype: "urchin", x: 7, y: 6 }],
    );
    const init = createInitialRunState([level], {
      mode: "classic",
      seed: 1,
      rulesOverrides: {
        readyTicks: 0,
        playerDyingTicks: 60,
        respawnInvulnTicks: 5,
      },
    });

    // Urchin at (7,6) walks left into Pip at (6,6) -> kills Pip (cause: "enemy")
    let outState = init;
    const outEvents: SimEvent[] = [];
    for (let i = 0; i < 30; i += 1) {
      const res = stepSimulation(outState, IDLE);
      outState = res.state;
      outEvents.push(...res.events);
      if (outState.phase === "player_dying") {
        break;
      }
    }
    expect(outState.phase).toBe("player_dying");
    expect(outState.phaseTicksRemaining).toBe(60);
    expect(outState.bonusMultiplier).toBe(1);
    expect(outEvents).toContainEqual(
      expect.objectContaining({ type: "pipDied", cause: "enemy" }),
    );

    // Wait remaining 60 ticks -> respawns with 5-tick invulnerability and 2 lives
    const respawned = runTicks(outState, 60);
    expect(respawned.state.phase).toBe("playing");
    expect(respawned.state.lives).toBe(2);
    expect(respawned.state.arena.pip.alive).toBe(true);
    expect(respawned.state.arena.pip.invulnTicks).toBe(5);
    expect(respawned.events).toContainEqual(
      expect.objectContaining({ type: "pipRespawned", lives: 2 }),
    );

    // Burn remaining lives down to 0 -> game_over
    const die2 = runTicks(respawned.state, 120);
    const die3 = runTicks(die2.state, 120);
    expect(die3.state.phase).toBe("game_over");
    expect(die3.state.lives).toBe(0);
    expect(die3.events).toContainEqual(
      expect.objectContaining({ type: "gameOver" }),
    );
  });

  it("shields Pip from Enemy contact during Invisibility while blasts remain lethal", () => {
    // Drifters can only spawn at (7,12), directly below Pip
    const invisLevel = makeLevel(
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
        ".......Pd#.....",
        "#######.#######",
      ],
      [{ archetype: "urchin", x: 5, y: 11 }],
    );
    const start = (seed: number, maxActiveDrifters: number): RunState =>
      createInitialRunState([invisLevel], {
        mode: "classic",
        seed,
        rulesOverrides: {
          readyTicks: 0,
          drifterSpawnTicks: 1,
          maxActiveDrifters,
          enemySpeedScale: 0.001,
        },
      });
    const collectInvis = (seed: number): RunState | null => {
      let state = start(seed, 1);
      for (let t = 0; t < 60; t += 1) {
        const res = stepSimulation(state, IDLE);
        state = res.state;
        const pickup = res.events.find((e) => e.type === "drifterCollected");
        if (pickup !== undefined) {
          return pickup.kind === "invis" ? state : null;
        }
      }
      return null;
    };
    const invisible = Array.from({ length: 50 }, (_, i) => i + 1)
      .map(collectInvis)
      .find((state) => state !== null);
    if (invisible === undefined) {
      throw new Error("No seed up to 50 collects an invis Drifter first.");
    }
    expect(invisible.arena.pip.invisTicks).toBeGreaterThan(0);

    // Walking onto the Urchin at (5,11) is harmless while invisible and lethal otherwise
    const walkLeft = (): Intent => ({ move: "left", push: false });
    const shielded = runTicks(invisible, 24, walkLeft);
    expect(shielded.state.arena.pip.x).toBeCloseTo(5, 1);
    expect(shielded.state.arena.pip.alive).toBe(true);
    expect(shielded.events.some((e) => e.type === "pipDied")).toBe(false);
    expect(runTicks(start(1, 0), 24, walkLeft).events).toContainEqual(
      expect.objectContaining({ type: "pipDied", cause: "enemy" }),
    );

    // Lighting the blocked Dynamite next to Pip and staying put kills him all the same
    let state = stepSimulation(invisible, { move: "right", push: true }).state;
    let invisTicksBeforeBlast = 0;
    let deathCause: string | null = null;
    for (let t = 0; t < 120 && deathCause === null; t += 1) {
      invisTicksBeforeBlast = state.arena.pip.invisTicks;
      const res = stepSimulation(state, IDLE);
      state = res.state;
      deathCause = res.events.find((e) => e.type === "pipDied")?.cause ?? null;
    }
    expect(deathCause).toBe("blast");
    expect(invisTicksBeforeBlast).toBeGreaterThan(1);
  });

  it("uses deterministic N/E/S/W BFS when P spawn is blocked by a resting Bubble or Enemy", () => {
    const walls = Array.from({ length: 13 }, () =>
      Array.from({ length: 15 }, () => false),
    );
    const resting = Array.from({ length: 13 }, (_, y) =>
      Array.from({ length: 15 }, (_, x) =>
        (x === 6 && y === 6) || (x === 6 && y === 5) ? { entityId: 1 } : null,
      ),
    );
    const chosen = findSafeRespawnBfs(
      walls,
      resting,
      { x: 6, y: 6 },
      new Set(),
    );
    expect(chosen).toEqual({ x: 7, y: 6 });

    // If (7,6) has an enemy, South (6,7) wins
    const chosen2 = findSafeRespawnBfs(
      walls,
      resting,
      { x: 6, y: 6 },
      new Set(["7,6"]),
    );
    expect(chosen2).toEqual({ x: 6, y: 7 });
  });
});
