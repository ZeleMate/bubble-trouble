import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  AgentPlanSchema,
  NEUTRAL_WAIT_PLAN,
  SHOWCASE_LEVELS,
  createInitialRunState,
  deserializeReplay,
  hashRunState,
  initialBouncesForKind,
  parseAgentPlan,
  recordReplay,
  serializeReplay,
  stepSimulation,
  validateLevel,
  type BubbleKind,
  type CardinalDir,
  type ClassicLevelDefinition,
  type EnemyArchetype,
  type Intent,
  type RulesConfig,
  type RunState,
  type SimEvent,
} from "../../src/index.js";
import { parseReplayArtifact } from "../../src/controllers/replay/artifact.js";
import { verifyReplay } from "../../src/controllers/replay/verify.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";
import { parseAndValidateLevel } from "../../src/sim/levels/validateLevel.js";
import { arenaGrid } from "../support/arena.js";

const DEFAULT_NUM_RUNS = 100;

function getNumRuns(): number {
  const raw = process.env.FC_NUM_RUNS;
  if (raw === undefined) {
    return DEFAULT_NUM_RUNS;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_NUM_RUNS;
}

const NUM_RUNS = getNumRuns();
const IDLE: Intent = { move: null, push: false };

const dirArb: fc.Arbitrary<CardinalDir | null> = fc.constantFrom(
  "up",
  "down",
  "left",
  "right",
  null,
);

const intentArb: fc.Arbitrary<Intent> = fc.record({
  move: dirArb,
  push: fc.boolean(),
});

const richClassicArena: ClassicLevelDefinition = {
  schemaVersion: 1,
  mode: "classic",
  act: 3,
  id: "prop-rich-arena",
  order: 1,
  name: "Property Rich Arena",
  theme: "act3_kelp",
  musicTrack: "act3",
  width: ARENA_WIDTH,
  height: ARENA_HEIGHT,
  grid: arenaGrid([
    ".#..1..d..2..#",
    "...J.......J",
    "..c..#...#..3",
    "....D.....1",
    "..2...c.c...D",
    ".....#...#",
    "..3...c.c...2",
    "....1..P..d",
    "..c..#...#..c",
    "...J.......3",
    ".#..2..d..1..#",
  ]),
  enemies: [
    { archetype: "urchin", x: 1, y: 1 },
    { archetype: "crab", x: 13, y: 1 },
    { archetype: "squid", x: 1, y: 9 },
    { archetype: "jelly", x: 13, y: 9 },
  ],
  parSeconds: 90,
  parTimeBonus: 3000,
  rulesOverrides: {
    readyTicks: 0,
  },
};

function assertAllNumbersFinite(value: unknown, path = "state"): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`Non-finite number ${String(value)} at ${path}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertAllNumbersFinite(value[i], `${path}[${String(i)}]`);
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      if (key === "levels") {
        continue;
      }
      assertAllNumbersFinite(entry, `${path}.${key}`);
    }
  }
}

function collectEntityIds(state: RunState): number[] {
  const ids: number[] = [];
  for (const row of state.arena.bubbles.resting) {
    for (const cell of row) {
      if (cell !== null) {
        ids.push(cell.entityId);
      }
    }
  }
  for (const sliding of state.arena.bubbles.sliding) {
    ids.push(sliding.entityId);
  }
  for (const enemy of state.arena.enemies) {
    ids.push(enemy.entityId);
  }
  for (const trap of state.arena.inkTraps) {
    ids.push(trap.entityId);
  }
  for (const drifter of state.arena.drifters) {
    ids.push(drifter.entityId);
  }
  return ids;
}

/**
 * Most Ticks one push can keep a Bubble sliding in an Arena without Currents.
 * It stays in its lane, so it makes one pass plus one per bounce, and no pass
 * is longer than the Arena's longest lane.
 */
function maxSlideTicks(kind: BubbleKind, rules: RulesConfig): number {
  const passes = initialBouncesForKind(kind) + 1;
  const longestPass = Math.max(ARENA_WIDTH, ARENA_HEIGHT) - 1;
  return Math.ceil(
    (passes * longestPass * rules.tickRateHz) / rules.bubbleSpeed,
  );
}

function countJewels(state: RunState): number {
  let count = 0;
  for (const row of state.arena.bubbles.resting) {
    for (const cell of row) {
      if (cell?.kind === "jewel") {
        count += 1;
      }
    }
  }
  for (const sliding of state.arena.bubbles.sliding) {
    if (sliding.kind === "jewel") {
      count += 1;
    }
  }
  return count;
}

function assertSpatialAndGridIntegrity(state: RunState): void {
  assertAllNumbersFinite(state);

  const { arena } = state;
  expect(arena.width).toBe(ARENA_WIDTH);
  expect(arena.height).toBe(ARENA_HEIGHT);
  expect(arena.walls.length).toBe(ARENA_HEIGHT);
  expect(arena.bubbles.resting.length).toBe(ARENA_HEIGHT);

  const pipX = arena.pip.x;
  const pipY = arena.pip.y;
  expect(pipX).toBeGreaterThanOrEqual(0);
  expect(pipX).toBeLessThanOrEqual(ARENA_WIDTH - 1);
  expect(pipY).toBeGreaterThanOrEqual(0);
  expect(pipY).toBeLessThanOrEqual(ARENA_HEIGHT - 1);
  expect(arena.walls[Math.round(pipY)]?.[Math.round(pipX)]).toBe(false);

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    const wallRow = arena.walls[y];
    const restRow = arena.bubbles.resting[y];
    expect(wallRow?.length).toBe(ARENA_WIDTH);
    expect(restRow?.length).toBe(ARENA_WIDTH);

    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const bubble = restRow?.[x] ?? null;
      if (bubble !== null) {
        expect(bubble.x).toBe(x);
        expect(bubble.y).toBe(y);
        expect(wallRow?.[x]).toBe(false);
      }
    }
  }

  for (const enemy of arena.enemies) {
    expect(enemy.x).toBeGreaterThanOrEqual(0);
    expect(enemy.x).toBeLessThanOrEqual(ARENA_WIDTH - 1);
    expect(enemy.y).toBeGreaterThanOrEqual(0);
    expect(enemy.y).toBeLessThanOrEqual(ARENA_HEIGHT - 1);
    expect(arena.walls[Math.round(enemy.y)]?.[Math.round(enemy.x)]).toBe(false);
  }

  for (const sliding of arena.bubbles.sliding) {
    expect(sliding.x).toBeGreaterThanOrEqual(0);
    expect(sliding.x).toBeLessThanOrEqual(ARENA_WIDTH - 1);
    expect(sliding.y).toBeGreaterThanOrEqual(0);
    expect(sliding.y).toBeLessThanOrEqual(ARENA_HEIGHT - 1);
  }

  for (const trap of arena.inkTraps) {
    expect(trap.x).toBeGreaterThanOrEqual(0);
    expect(trap.x).toBeLessThanOrEqual(ARENA_WIDTH - 1);
    expect(trap.y).toBeGreaterThanOrEqual(0);
    expect(trap.y).toBeLessThanOrEqual(ARENA_HEIGHT - 1);
  }

  for (const drifter of arena.drifters) {
    expect(drifter.x).toBeGreaterThanOrEqual(0);
    expect(drifter.x).toBeLessThanOrEqual(ARENA_WIDTH - 1);
    expect(drifter.y).toBeGreaterThanOrEqual(-0.5);
    expect(drifter.y).toBeLessThanOrEqual(ARENA_HEIGHT - 1);
  }
}

function buildGeneratedClassicLevelArb(): fc.Arbitrary<ClassicLevelDefinition> {
  return fc
    .record({
      seed: fc.integer({ min: 1, max: 1_000_000 }),
      act: fc.constantFrom<1 | 2 | 3 | 4>(1, 2, 3, 4),
      order: fc.constantFrom(1, 2, 3),
      wallPattern: fc.array(fc.boolean(), {
        minLength: ARENA_WIDTH * ARENA_HEIGHT,
        maxLength: ARENA_WIDTH * ARENA_HEIGHT,
      }),
      includeJewels: fc.boolean(),
      enemyCount: fc.integer({ min: 1, max: 3 }),
      archetypes: fc.array(
        fc.constantFrom<EnemyArchetype>("urchin", "crab", "squid", "jelly"),
        { minLength: 3, maxLength: 3 },
      ),
      bubbleChoices: fc.array(fc.constantFrom("c", "1", "2", "3", "d", "D"), {
        minLength: 24,
        maxLength: 24,
      }),
    })
    .map((cfg) => {
      const cells: string[][] = Array.from({ length: ARENA_HEIGHT }, (_, y) =>
        Array.from({ length: ARENA_WIDTH }, (__, x) => {
          const idx = y * ARENA_WIDTH + x;
          const isBorder =
            x === 0 ||
            x === ARENA_WIDTH - 1 ||
            y === 0 ||
            y === ARENA_HEIGHT - 1;
          if (isBorder) {
            return ".";
          }
          const nearPipCenter = Math.abs(x - 7) <= 1 && Math.abs(y - 10) <= 1;
          if (nearPipCenter) {
            return ".";
          }
          return cfg.wallPattern[idx] && (x + y) % 3 === 0 ? "#" : ".";
        }),
      );

      const pipX = 7;
      const pipY = 10;
      const pipRow = cells[pipY];
      if (pipRow !== undefined) {
        pipRow[pipX] = "P";
      }

      // Compute reachable floor cells from Pip
      const key = (x: number, y: number): string => `${String(x)},${String(y)}`;
      const reachable: { x: number; y: number }[] = [];
      const visited = new Set<string>([key(pipX, pipY)]);
      const queue: { x: number; y: number }[] = [{ x: pipX, y: pipY }];
      const deltas = [
        { x: 0, y: -1 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
        { x: -1, y: 0 },
      ];
      for (const cur of queue) {
        for (const d of deltas) {
          const nx = cur.x + d.x;
          const ny = cur.y + d.y;
          if (nx < 0 || nx >= ARENA_WIDTH || ny < 0 || ny >= ARENA_HEIGHT) {
            continue;
          }
          const k = key(nx, ny);
          if (visited.has(k) || cells[ny]?.[nx] === "#") {
            continue;
          }
          visited.add(k);
          const coord = { x: nx, y: ny };
          queue.push(coord);
          reachable.push(coord);
        }
      }

      // Pick deterministic enemy spawns far from Pip (>= 4 Manhattan, avoiding squid cardinal LOS)
      const enemies: { archetype: EnemyArchetype; x: number; y: number }[] = [];
      // Keep Pip's immediate neighborhood open so Pip has >= 2 open neighbors
      const used = new Set<string>([key(pipX, pipY)]);
      for (const d of deltas) {
        used.add(key(pipX + d.x, pipY + d.y));
      }
      const candidates = reachable.filter((c) => {
        const dist = Math.abs(c.x - pipX) + Math.abs(c.y - pipY);
        const onCardinalAxis = c.x === pipX || c.y === pipY;
        return dist >= 5 && !onCardinalAxis;
      });
      const step = Math.max(1, Math.floor(candidates.length / 4));
      for (
        let i = 0;
        i < cfg.enemyCount && i * step < candidates.length;
        i += 1
      ) {
        const spot =
          candidates[(i * step + (cfg.seed % step)) % candidates.length];
        if (spot === undefined) {
          continue;
        }
        const k = key(spot.x, spot.y);
        if (used.has(k)) {
          continue;
        }
        used.add(k);
        enemies.push({
          archetype: cfg.archetypes[i] ?? "urchin",
          x: spot.x,
          y: spot.y,
        });
      }
      if (enemies.length === 0) {
        enemies.push({ archetype: "urchin", x: 1, y: 1 });
        used.add(key(1, 1));
      }

      // Optionally place 3 non-contiguous pushable Jewels
      if (cfg.includeJewels) {
        const jewelSpots = reachable.filter((c) => {
          if (used.has(key(c.x, c.y))) {
            return false;
          }
          const horizOk =
            visited.has(key(c.x - 1, c.y)) && visited.has(key(c.x + 1, c.y));
          const vertOk =
            visited.has(key(c.x, c.y - 1)) && visited.has(key(c.x, c.y + 1));
          return horizOk || vertOk;
        });
        const pickedJewels: { x: number; y: number }[] = [];
        for (const spot of jewelSpots) {
          const adjacent = pickedJewels.some(
            (j) => Math.abs(j.x - spot.x) + Math.abs(j.y - spot.y) <= 1,
          );
          if (!adjacent) {
            pickedJewels.push(spot);
            if (pickedJewels.length === 3) {
              break;
            }
          }
        }
        if (pickedJewels.length === 3) {
          for (const j of pickedJewels) {
            const row = cells[j.y];
            if (row !== undefined) {
              row[j.x] = "J";
            }
            used.add(key(j.x, j.y));
          }
        }
      }

      // Place >= 3 * enemies.length bubbles including special ammo
      const requiredAmmo = Math.max(4, 3 * enemies.length);
      let placedAmmo = 0;
      const openSpots = reachable.filter((c) => !used.has(key(c.x, c.y)));
      for (
        let i = 0;
        i < openSpots.length && placedAmmo < requiredAmmo;
        i += 1
      ) {
        const spot = openSpots[i];
        if (spot === undefined) {
          continue;
        }
        const row = cells[spot.y];
        if (row === undefined) {
          continue;
        }
        const ch =
          placedAmmo === 0
            ? "1"
            : (cfg.bubbleChoices[i % cfg.bubbleChoices.length] ?? "c");
        row[spot.x] = ch;
        used.add(key(spot.x, spot.y));
        placedAmmo += 1;
      }

      const themes = [
        "act1_shallows",
        "act2_coral",
        "act3_kelp",
        "act4_abyss",
      ] as const;
      const tracks = ["act1", "act2", "act3", "act4"] as const;

      return {
        schemaVersion: 1,
        mode: "classic",
        act: cfg.act,
        id: `gen-classic-${String(cfg.seed)}`,
        order: cfg.order,
        name: "Generated Level",
        theme: themes[cfg.act - 1] ?? "act1_shallows",
        musicTrack: tracks[cfg.act - 1] ?? "act1",
        width: ARENA_WIDTH,
        height: ARENA_HEIGHT,
        grid: cells.map((row) => row.join("")),
        enemies,
        parSeconds: 60,
        parTimeBonus: 2000,
        rulesOverrides: {
          readyTicks: 0,
        },
      };
    });
}

// Level-owned, because a Replay carries no run-level rules overrides.
const INSTANT_START_ACT1_LEVELS = ACT1_CLASSIC_LEVELS.map((level) => ({
  ...level,
  rulesOverrides: { ...level.rulesOverrides, readyTicks: 0 },
}));

describe("fast-check property-based simulation and schema invariants", () => {
  it("Family 1: preserves bitwise determinism, event parity, and Replay round-trip hashes", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: ACT1_CLASSIC_LEVELS.length - 1 }),
        fc.integer({ min: -2_147_483_648, max: 2_147_483_647 }),
        fc.array(intentArb, { minLength: 5, maxLength: 140 }),
        (levelIdx, seed, intents) => {
          const level = ACT1_CLASSIC_LEVELS[levelIdx] ?? ACT1_CLASSIC_LEVELS[0];
          if (level === undefined) {
            throw new Error("Expected Act 1 level");
          }

          let stateA = createInitialRunState(INSTANT_START_ACT1_LEVELS, {
            mode: "classic",
            seed,
            startLevelIndex: levelIdx,
          });
          let stateB = createInitialRunState(INSTANT_START_ACT1_LEVELS, {
            mode: "classic",
            seed,
            startLevelIndex: levelIdx,
          });

          const eventsA: SimEvent[] = [];
          const eventsB: SimEvent[] = [];

          for (const intent of intents) {
            const stepA = stepSimulation(stateA, intent);
            const stepB = stepSimulation(stateB, intent);
            stateA = stepA.state;
            stateB = stepB.state;
            eventsA.push(...stepA.events);
            eventsB.push(...stepB.events);
          }

          expect(stateA).toEqual(stateB);
          expect(eventsA).toEqual(eventsB);
          expect(hashRunState(stateA)).toBe(hashRunState(stateB));

          const recorded = recordReplay(INSTANT_START_ACT1_LEVELS, {
            levelId: level.id,
            mode: "classic",
            seed,
            intents,
          });
          expect(hashRunState(recorded.finalState)).toBe(hashRunState(stateA));

          const deserialized = deserializeReplay(
            serializeReplay(recorded.replay),
          );
          expect(deserialized.ok).toBe(true);
          if (!deserialized.ok) {
            return;
          }

          const verified = verifyReplay(
            deserialized.replay,
            INSTANT_START_ACT1_LEVELS,
          );
          expect(verified.ok).toBe(true);
          if (verified.ok) {
            expect(hashRunState(verified.finalState)).toBe(
              hashRunState(stateA),
            );
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("Family 2: maintains spatial bounds, wall non-overlap, resting cell uniqueness, and finite numbers", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(intentArb, { minLength: 20, maxLength: 100 }),
        (seed, intents) => {
          let state = createInitialRunState([richClassicArena], {
            mode: "classic",
            seed,
            rulesOverrides: { readyTicks: 0 },
          });
          assertSpatialAndGridIntegrity(state);

          for (const intent of intents) {
            state = stepSimulation(state, intent).state;
            assertSpatialAndGridIntegrity(state);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("Family 3: guarantees sliding termination, bounce monotonicity, Jewel conservation, tick monotonicity, and unique entity IDs", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(intentArb, { minLength: 20, maxLength: 90 }),
        (seed, intents) => {
          let state = createInitialRunState([richClassicArena], {
            mode: "classic",
            seed,
            rulesOverrides: { readyTicks: 0 },
          });

          let prevTick = state.tick;
          let prevJewels = countJewels(state);
          const prevBounces = new Map<number, number>();
          // Ticks each sliding Bubble has moved since its own last push.
          const slideTicks = new Map<number, number>();

          const checkStepInvariants = (
            nextState: RunState,
            events: readonly SimEvent[],
            wasPlaying: boolean,
          ): void => {
            expect(nextState.tick).toBe(prevTick + 1);
            prevTick = nextState.tick;

            const ids = collectEntityIds(nextState);
            const uniqueIds = new Set(ids);
            expect(uniqueIds.size).toBe(ids.length);
            for (const id of ids) {
              expect(id).toBeGreaterThan(0);
              expect(id).toBeLessThan(nextState.arena.nextEntityId);
            }

            const nextBounces = new Map<number, number>();
            for (const sliding of nextState.arena.bubbles.sliding) {
              expect(sliding.remainingBounces).toBeGreaterThanOrEqual(0);
              expect(sliding.currentDeflections).toBeLessThanOrEqual(
                nextState.rules.maxCurrentDeflections,
              );
              const prior = prevBounces.get(sliding.entityId);
              if (prior !== undefined) {
                expect(sliding.remainingBounces).toBeLessThanOrEqual(prior);
              }
              nextBounces.set(sliding.entityId, sliding.remainingBounces);
            }
            prevBounces.clear();
            for (const [id, b] of nextBounces) {
              prevBounces.set(id, b);
            }

            for (const event of events) {
              if (event.type === "bubblePushed") {
                slideTicks.set(event.entityId, 0);
              }
            }
            for (const sliding of nextState.arena.bubbles.sliding) {
              const ticksBefore = slideTicks.get(sliding.entityId);
              if (ticksBefore === undefined) {
                throw new Error(
                  `Bubble ${String(sliding.entityId)} slides without a push`,
                );
              }
              // Slides freeze outside "playing", e.g. while Pip is dying.
              const ticks = ticksBefore + (wasPlaying ? 1 : 0);
              expect(ticks).toBeLessThanOrEqual(
                maxSlideTicks(sliding.kind, nextState.rules),
              );
              slideTicks.set(sliding.entityId, ticks);
            }

            const nextJewels = countJewels(nextState);
            const hasFusion = events.some((e) => e.type === "jewelFused");
            const hasDetonation = events.some(
              (e) => e.type === "dynamiteDetonated",
            );
            if (hasDetonation && !hasFusion) {
              expect(nextJewels).toBeGreaterThanOrEqual(prevJewels);
            }
            prevJewels = nextJewels;
          };

          const step = (intent: Intent): void => {
            const wasPlaying = state.phase === "playing";
            const res = stepSimulation(state, intent);
            state = res.state;
            checkStepInvariants(state, res.events, wasPlaying);
          };

          for (const intent of intents) {
            step(intent);
          }

          // Keep stepping so that every slide still active here runs into its
          // own limit if it never ends. Enemies keep pushing Bubbles meanwhile,
          // so the Arena itself may never be free of slides.
          const drainHorizon = 2 * maxSlideTicks("bounce3", state.rules);
          let drainTicks = 0;
          while (
            state.arena.bubbles.sliding.length > 0 &&
            state.phase === "playing" &&
            drainTicks < drainHorizon
          ) {
            step(IDLE);
            drainTicks += 1;
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  }, 30_000);

  it("Family 4: any LevelDefinition accepted by validateLevel() simulates cleanly and parseAndValidateLevel() never throws", async () => {
    const generatedLevelArb = buildGeneratedClassicLevelArb();

    await fc.assert(
      fc.property(
        generatedLevelArb,
        fc.array(intentArb, { minLength: 30, maxLength: 60 }),
        (level, intents) => {
          expect(validateLevel(level)).toEqual({ ok: true });
          expect(parseAndValidateLevel(level)).toEqual({ ok: true });

          let state = createInitialRunState([level], {
            mode: "classic",
            seed: 42,
          });
          assertSpatialAndGridIntegrity(state);

          for (const intent of intents) {
            state = stepSimulation(state, intent).state;
            assertSpatialAndGridIntegrity(state);
            const ids = collectEntityIds(state);
            expect(new Set(ids).size).toBe(ids.length);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );

    await fc.assert(
      fc.property(fc.anything(), (arbitraryInput) => {
        const res = parseAndValidateLevel(arbitraryInput);
        expect(typeof res.ok).toBe("boolean");
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("Family 5 (LLM10): AgentPlanSchema.safeParse, parseAgentPlan, and Replay parsers never throw on arbitrary untrusted inputs", async () => {
    await fc.assert(
      fc.property(
        fc.anything(),
        fc.string(),
        (arbitraryValue, arbitraryText) => {
          const zodRes = AgentPlanSchema.safeParse(arbitraryValue);
          expect(typeof zodRes.success).toBe("boolean");

          const planFromAny = parseAgentPlan(arbitraryValue);
          expect(planFromAny.plan.actions.length).toBeGreaterThanOrEqual(1);
          if (!planFromAny.ok) {
            expect(planFromAny.plan).toEqual(NEUTRAL_WAIT_PLAN);
          }

          const planFromText = parseAgentPlan(arbitraryText);
          if (!planFromText.ok) {
            expect(planFromText.plan).toEqual(NEUTRAL_WAIT_PLAN);
          }

          const replayFromAny = parseReplayArtifact(arbitraryValue);
          expect(typeof replayFromAny.ok).toBe("boolean");

          const replayFromText = deserializeReplay(arbitraryText);
          expect(typeof replayFromText.ok).toBe("boolean");
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("Family 6: Showcase blueprints (currents & Abyssal Kraken) maintain spatial integrity, uniqueness, deflection cap, and determinism", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: SHOWCASE_LEVELS.length - 1 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(intentArb, { minLength: 40, maxLength: 90 }),
        (levelIdx, seed, intents) => {
          const level = SHOWCASE_LEVELS[levelIdx];
          if (level === undefined) {
            throw new Error(
              `Missing showcase level at index ${String(levelIdx)}`,
            );
          }
          expect(validateLevel(level)).toEqual({ ok: true });
          expect(parseAndValidateLevel(level)).toEqual({ ok: true });

          let stateA = createInitialRunState(SHOWCASE_LEVELS, {
            mode: "showcase",
            seed,
            startLevelIndex: levelIdx,
            rulesOverrides: { readyTicks: 0 },
          });
          let stateB = createInitialRunState(SHOWCASE_LEVELS, {
            mode: "showcase",
            seed,
            startLevelIndex: levelIdx,
            rulesOverrides: { readyTicks: 0 },
          });

          const checkShowcaseInvariants = (state: RunState): void => {
            assertSpatialAndGridIntegrity(state);
            const ids = collectEntityIds(state);
            expect(new Set(ids).size).toBe(ids.length);

            for (const bubble of state.arena.bubbles.sliding) {
              expect(bubble.currentDeflections).toBeGreaterThanOrEqual(0);
              expect(bubble.currentDeflections).toBeLessThanOrEqual(
                state.rules.maxCurrentDeflections,
              );
            }

            const boss = state.arena.boss;
            if (boss !== undefined && boss.hp > 0) {
              const inFootprint = (x: number, y: number): boolean =>
                x >= boss.anchorX &&
                x < boss.anchorX + boss.width &&
                y >= boss.anchorY &&
                y < boss.anchorY + boss.height;

              if (state.arena.pip.alive) {
                expect(
                  inFootprint(
                    Math.round(state.arena.pip.x),
                    Math.round(state.arena.pip.y),
                  ),
                ).toBe(false);
              }
              for (const enemy of state.arena.enemies) {
                if (enemy.state !== "eliminated") {
                  expect(
                    inFootprint(Math.round(enemy.x), Math.round(enemy.y)),
                  ).toBe(false);
                }
              }
              for (
                let y = boss.anchorY;
                y < boss.anchorY + boss.height;
                y += 1
              ) {
                for (
                  let x = boss.anchorX;
                  x < boss.anchorX + boss.width;
                  x += 1
                ) {
                  expect(state.arena.bubbles.resting[y]?.[x]).toBeNull();
                }
              }
            }
          };

          checkShowcaseInvariants(stateA);
          for (const intent of intents) {
            stateA = stepSimulation(stateA, intent).state;
            stateB = stepSimulation(stateB, intent).state;
            expect(hashRunState(stateA)).toBe(hashRunState(stateB));
            checkShowcaseInvariants(stateA);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  }, 30_000);
});
