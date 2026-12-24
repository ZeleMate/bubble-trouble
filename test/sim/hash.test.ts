import { describe, expect, it } from "vitest";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createInitialRunState,
  hashRunState,
  stepSimulation,
  type BossState,
} from "../../src/index.js";
import { ACT1_CLASSIC_LEVELS, CLASSIC_01 } from "../../src/sim/levels/act1.js";
import type {
  CurrentDir,
  ShowcaseLevelDefinition,
  ShowcaseRunState,
} from "../../src/sim/types.js";
import { arenaGrid } from "../support/arena.js";

function makeShowcaseState(): ShowcaseRunState {
  const grid = arenaGrid(["", "", "", "", "", "", ".......P"]);
  const currentDir: CurrentDir = "right";
  const currentRow: CurrentDir[] = Array.from(
    { length: ARENA_WIDTH },
    (_, x) => (x === 0 ? currentDir : null),
  );
  const currentGrid: CurrentDir[][] = Array.from(
    { length: ARENA_HEIGHT },
    () => [...currentRow],
  );
  const showcaseLevel: ShowcaseLevelDefinition = {
    schemaVersion: 1,
    mode: "showcase",
    id: "showcase-03",
    order: 3,
    name: "Kraken Trench",
    theme: "showcase_volcanic",
    musicTrack: "kraken",
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    grid,
    enemies: [],
    parSeconds: 120,
    parTimeBonus: 5000,
    currentGrid: arenaGrid(),
  };

  const base = createInitialRunState([showcaseLevel], {
    mode: "showcase",
    seed: 99,
    rulesOverrides: {
      pipSpeed: 6,
      bubbleSpeed: 10,
      urchinSpeed: 2,
      crabSpeed: 3,
      squidSpeed: 4,
      jellySpeed: 5,
      enemySpeedScale: 1,
      inkTrapSpeed: 6,
      drifterSpeed: 2,
      cornerSnapWindow: 0.35,
      cornerAssistMode: "smooth",
      pushBufferTicks: 6,
      pushCooldownTicks: 8,
      pushAlignTolerance: 0.38,
      launchGraceTicks: 6,
      actorHitRadius: 0.34,
      bubbleHitRadius: 0.42,
      readyTicks: 0,
      playerDyingTicks: 60,
      levelClearTicks: 120,
      respawnInvulnTicks: 120,
      incubationTicks: 120,
      dynamiteFuseTicks: 90,
      dynamiteChainDelayTicks: 10,
      blastLethalTicks: 12,
      trappedTicks: 360,
      trappedWarningTicks: 90,
      invisTicks: 480,
      invisWarningTicks: 90,
      drifterSpawnTicks: 720,
      maxActiveDrifters: 2,
      currentDriftSpeed: 1.2,
      maxCurrentDeflections: 8,
    },
  });

  if (base.mode !== "showcase") {
    throw new Error("Expected showcase mode.");
  }

  const boss: BossState = {
    kind: "abyssal_kraken",
    anchorX: 6,
    anchorY: 1,
    width: 3,
    height: 3,
    hp: 3,
    maxHp: 3,
    phase: 1,
    shieldTicks: 0,
    slamState: {
      status: "telegraphing",
      activeLanes: ["N", "S"],
      ticksRemaining: 30,
    },
    ammoSpawnTimerTicks: 120,
    nextAmmoSpawnerIndex: 0,
    nextAmmoPoolIndex: 1,
  };

  return {
    ...base,
    pearlProgress: ["P", "E"],
    arena: {
      ...base.arena,
      pip: {
        ...base.arena.pip,
        pushBufferedDir: "right",
      },
      bubbles: {
        resting: base.arena.bubbles.resting.map((row, y) =>
          row.map((cell, x) =>
            y === 2 && x === 2
              ? {
                  entityId: 101,
                  kind: "dynamite_std",
                  x: 2,
                  y: 2,
                  fuseTicksRemaining: 45,
                }
              : cell,
          ),
        ),
        sliding: [
          {
            entityId: 202,
            kind: "bounce2",
            x: 3.5,
            y: 4,
            dir: "right",
            remainingBounces: 2,
            launchGraceTicks: 3,
            startMultiplier: 2,
            slideKills: 1,
            currentDeflections: 0,
          },
          {
            entityId: 201,
            kind: "clear",
            x: 8,
            y: 5,
            dir: "left",
            remainingBounces: 0,
            launchGraceTicks: 0,
            startMultiplier: 1,
            slideKills: 0,
            currentDeflections: 0,
            fuseTicksRemaining: 12,
          },
        ],
      },
      enemies: [
        {
          entityId: 302,
          archetype: "crab",
          state: "active",
          x: 10,
          y: 2,
          dir: "down",
          stateTicks: 10,
          cooldownTicks: 5,
          telegraphKind: "push",
          telegraphTicksRemaining: 18,
          pushTarget: { x: 10, y: 3 },
        },
        {
          entityId: 301,
          archetype: "urchin",
          state: "active",
          x: 1,
          y: 1,
          dir: "left",
          stateTicks: 0,
          cooldownTicks: 0,
        },
      ],
      inkTraps: [
        {
          entityId: 402,
          x: 5,
          y: 7,
          dir: "up",
          hasBounced: true,
          ownerId: 302,
        },
        {
          entityId: 401,
          x: 2,
          y: 7,
          dir: "down",
          hasBounced: false,
          ownerId: 301,
        },
      ],
      drifters: [
        {
          entityId: 502,
          kind: "freeze",
          x: 4,
          y: 11,
          spawnTick: 10,
        },
        {
          entityId: 501,
          kind: "pearl",
          letter: "A",
          x: 9,
          y: 10,
          spawnTick: 5,
        },
      ],
      explosions: [
        { x: 4, y: 4, ticksRemaining: 8, isCore: false },
        { x: 3, y: 4, ticksRemaining: 12, isCore: true },
      ],
      currentGrid,
      boss,
    },
  };
}

describe("hashRunState canonical 64-bit FNV-1a hashing", () => {
  it("produces deterministic 16-char hex hashes for identical RunStates", () => {
    const stateA = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 42,
    });
    const stateB = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 42,
    });

    const hashA = hashRunState(stateA);
    const hashB = hashRunState(stateB);

    expect(hashA).toMatch(/^[0-9a-f]{16}$/);
    expect(hashA).toBe(hashB);
  });

  it("normalizes -0 to +0 identically in IEEE-754 float hashing", () => {
    const base = createInitialRunState([CLASSIC_01], {
      mode: "classic",
      seed: 7,
    });

    const posZeroState = {
      ...base,
      arena: {
        ...base.arena,
        pip: { ...base.arena.pip, x: 0, y: 0 },
      },
    };
    const negZeroState = {
      ...base,
      arena: {
        ...base.arena,
        pip: { ...base.arena.pip, x: -0, y: -0 },
      },
    };

    expect(hashRunState(posZeroState)).toBe(hashRunState(negZeroState));
  });

  it("distinguishes tiny IEEE-754 float bit differences and canonicalizes NaN", () => {
    const base = createInitialRunState([CLASSIC_01], {
      mode: "classic",
      seed: 7,
    });

    const a = {
      ...base,
      arena: {
        ...base.arena,
        pip: { ...base.arena.pip, x: 1.0 },
      },
    };
    const b = {
      ...base,
      arena: {
        ...base.arena,
        pip: { ...base.arena.pip, x: 1.0 + Number.EPSILON },
      },
    };
    const nanA = {
      ...base,
      arena: {
        ...base.arena,
        pip: { ...base.arena.pip, x: Number.NaN },
      },
    };
    const nanB = {
      ...base,
      arena: {
        ...base.arena,
        pip: { ...base.arena.pip, x: 0 / 0 },
      },
    };

    expect(hashRunState(a)).not.toBe(hashRunState(b));
    expect(hashRunState(nanA)).toBe(hashRunState(nanB));
  });

  it("canonicalizes entity array ordering across sliding bubbles, enemies, inkTraps, drifters, and explosions", () => {
    const showcase = makeShowcaseState();
    const reversed: ShowcaseRunState = {
      ...showcase,
      arena: {
        ...showcase.arena,
        bubbles: {
          ...showcase.arena.bubbles,
          sliding: [...showcase.arena.bubbles.sliding].reverse(),
        },
        enemies: [...showcase.arena.enemies].reverse(),
        inkTraps: [...showcase.arena.inkTraps].reverse(),
        drifters: [...showcase.arena.drifters].reverse(),
        explosions: [...showcase.arena.explosions].reverse(),
      },
    };

    expect(hashRunState(showcase)).toBe(hashRunState(reversed));
  });

  it("detects mutations across classic simulation ticks and showcase fields", () => {
    const initial = createInitialRunState([CLASSIC_01], {
      mode: "classic",
      seed: 1,
    });
    const stepped = stepSimulation(initial, {
      move: "right",
      push: false,
    }).state;
    expect(hashRunState(initial)).not.toBe(hashRunState(stepped));

    const showcase = makeShowcaseState();
    const originalBoss = showcase.arena.boss;
    if (originalBoss === undefined) {
      throw new Error("Expected boss in showcase state.");
    }
    const mutatedBoss: ShowcaseRunState = {
      ...showcase,
      arena: {
        ...showcase.arena,
        boss: {
          ...originalBoss,
          hp: 2,
        },
      },
    };
    expect(hashRunState(showcase)).not.toBe(hashRunState(mutatedBoss));
  });

  it("hashes every rule and every rule override", () => {
    const state = createInitialRunState([CLASSIC_01], {
      mode: "classic",
      seed: 1,
      rulesOverrides: {},
    });
    const original = hashRunState(state);

    for (const [rule, value] of Object.entries(state.rules)) {
      const changed = {
        [rule]: typeof value === "number" ? value + 1 : `${String(value)}!`,
      };
      const rules = { ...state.rules, ...changed };
      expect(hashRunState({ ...state, rules }), rule).not.toBe(original);
      expect(
        hashRunState({ ...state, runRulesOverrides: changed }),
        rule,
      ).not.toBe(original);
    }
  });
});
