import { describe, expect, it } from "vitest";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BONUS_MULTIPLIER_STEPS,
  DEFAULT_RULES_CONFIG,
  EXTRA_LIFE_FIRST_SCORE,
  EXTRA_LIFE_SECOND_SCORE,
  EXTRA_LIFE_STEP_SCORE,
  INITIAL_LIVES,
  PEARL_LETTERS,
  SIM_RULES_VERSION,
  SIM_TICK_RATE_HZ,
  createRulesConfig,
} from "../../src/sim/index.js";

describe("rules configuration", () => {
  it("locks all canonical 60 Hz constants and reconciled playerDyingTicks", () => {
    expect(SIM_TICK_RATE_HZ).toBe(60);
    expect(SIM_RULES_VERSION).toBe("0.1.0-m0");
    expect(ARENA_WIDTH).toBe(15);
    expect(ARENA_HEIGHT).toBe(13);
    expect(INITIAL_LIVES).toBe(3);
    expect(EXTRA_LIFE_FIRST_SCORE).toBe(10_000);
    expect(EXTRA_LIFE_SECOND_SCORE).toBe(40_000);
    expect(EXTRA_LIFE_STEP_SCORE).toBe(40_000);
    expect(BONUS_MULTIPLIER_STEPS).toEqual([1, 2, 3, 4, 5]);
    expect(PEARL_LETTERS).toEqual(["P", "E", "A", "R", "L"]);

    expect(Object.isFrozen(DEFAULT_RULES_CONFIG)).toBe(true);
    expect(DEFAULT_RULES_CONFIG).toEqual({
      tickRateHz: 60,
      pipSpeed: 5.0,
      bubbleSpeed: 12.0,
      urchinSpeed: 2.2,
      crabSpeed: 3.2,
      squidSpeed: 4.0,
      jellySpeed: 4.8,
      enemySpeedScale: 1.0,
      inkTrapSpeed: 6.0,
      drifterSpeed: 1.8,
      cornerSnapWindow: 0.35,
      cornerAssistMode: "smooth",
      pushBufferTicks: 6,
      pushCooldownTicks: 8,
      pushAlignTolerance: 0.38,
      launchGraceTicks: 6,
      actorHitRadius: 0.34,
      bubbleHitRadius: 0.42,
      readyTicks: 90,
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
    });
    expect(
      DEFAULT_RULES_CONFIG.actorHitRadius +
        DEFAULT_RULES_CONFIG.bubbleHitRadius,
    ).toBeLessThan(1.0);
  });

  it("returns DEFAULT_RULES_CONFIG when overrides are omitted", () => {
    expect(createRulesConfig()).toBe(DEFAULT_RULES_CONFIG);
  });

  it("applies partial overrides without mutating defaults and freezes output", () => {
    const overridden = createRulesConfig({
      drifterSpawnTicks: 600,
      enemySpeedScale: 1.25,
    });

    expect(Object.isFrozen(overridden)).toBe(true);
    expect(overridden.drifterSpawnTicks).toBe(600);
    expect(overridden.enemySpeedScale).toBe(1.25);
    expect(overridden.playerDyingTicks).toBe(60);
    expect(DEFAULT_RULES_CONFIG.drifterSpawnTicks).toBe(720);
  });

  it("falls back to defaults when override object is empty", () => {
    const overridden = createRulesConfig({});

    expect(overridden).toEqual(DEFAULT_RULES_CONFIG);
    expect(Object.isFrozen(overridden)).toBe(true);
  });
});
