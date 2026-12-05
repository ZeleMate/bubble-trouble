export const SIM_TICK_RATE_HZ = 60;
export const SIM_RULES_VERSION = "0.1.0-m0";

export const ARENA_WIDTH = 15;
export const ARENA_HEIGHT = 13;

export const INITIAL_LIVES = 3;
export const EXTRA_LIFE_FIRST_SCORE = 10_000;
export const EXTRA_LIFE_SECOND_SCORE = 40_000;
export const EXTRA_LIFE_STEP_SCORE = 40_000;

export const BONUS_MULTIPLIER_STEPS = [1, 2, 3, 4, 5] as const;
export const PEARL_LETTERS = ["P", "E", "A", "R", "L"] as const;

export type CornerAssistMode = "smooth";

/** Locked 60 Hz simulation constants and tunable rules overrides. */
export interface RulesConfig {
  readonly tickRateHz: number;
  readonly pipSpeed: number;
  readonly bubbleSpeed: number;
  readonly urchinSpeed: number;
  readonly crabSpeed: number;
  readonly squidSpeed: number;
  readonly jellySpeed: number;
  readonly enemySpeedScale: number;
  readonly inkTrapSpeed: number;
  readonly drifterSpeed: number;
  readonly cornerSnapWindow: number;
  readonly cornerAssistMode: CornerAssistMode;
  readonly pushBufferTicks: number;
  readonly pushCooldownTicks: number;
  readonly pushAlignTolerance: number;
  readonly launchGraceTicks: number;
  readonly actorHitRadius: number;
  readonly bubbleHitRadius: number;
  readonly readyTicks: number;
  readonly playerDyingTicks: number;
  readonly levelClearTicks: number;
  readonly respawnInvulnTicks: number;
  readonly incubationTicks: number;
  readonly dynamiteFuseTicks: number;
  readonly dynamiteChainDelayTicks: number;
  readonly blastLethalTicks: number;
  readonly trappedTicks: number;
  readonly trappedWarningTicks: number;
  readonly invisTicks: number;
  readonly invisWarningTicks: number;
  readonly drifterSpawnTicks: number;
  readonly maxActiveDrifters: number;
  readonly currentDriftSpeed: number;
  readonly maxCurrentDeflections: number;
}

export type RulesOverrides = Partial<RulesConfig>;

export const DEFAULT_RULES_CONFIG: RulesConfig = Object.freeze({
  tickRateHz: SIM_TICK_RATE_HZ,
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

/** Create a frozen RulesConfig by applying defined overrides to defaults. */
export function createRulesConfig(overrides?: RulesOverrides): RulesConfig {
  if (overrides === undefined) {
    return DEFAULT_RULES_CONFIG;
  }

  return Object.freeze({
    tickRateHz: overrides.tickRateHz ?? DEFAULT_RULES_CONFIG.tickRateHz,
    pipSpeed: overrides.pipSpeed ?? DEFAULT_RULES_CONFIG.pipSpeed,
    bubbleSpeed: overrides.bubbleSpeed ?? DEFAULT_RULES_CONFIG.bubbleSpeed,
    urchinSpeed: overrides.urchinSpeed ?? DEFAULT_RULES_CONFIG.urchinSpeed,
    crabSpeed: overrides.crabSpeed ?? DEFAULT_RULES_CONFIG.crabSpeed,
    squidSpeed: overrides.squidSpeed ?? DEFAULT_RULES_CONFIG.squidSpeed,
    jellySpeed: overrides.jellySpeed ?? DEFAULT_RULES_CONFIG.jellySpeed,
    enemySpeedScale:
      overrides.enemySpeedScale ?? DEFAULT_RULES_CONFIG.enemySpeedScale,
    inkTrapSpeed: overrides.inkTrapSpeed ?? DEFAULT_RULES_CONFIG.inkTrapSpeed,
    drifterSpeed: overrides.drifterSpeed ?? DEFAULT_RULES_CONFIG.drifterSpeed,
    cornerSnapWindow:
      overrides.cornerSnapWindow ?? DEFAULT_RULES_CONFIG.cornerSnapWindow,
    cornerAssistMode:
      overrides.cornerAssistMode ?? DEFAULT_RULES_CONFIG.cornerAssistMode,
    pushBufferTicks:
      overrides.pushBufferTicks ?? DEFAULT_RULES_CONFIG.pushBufferTicks,
    pushCooldownTicks:
      overrides.pushCooldownTicks ?? DEFAULT_RULES_CONFIG.pushCooldownTicks,
    pushAlignTolerance:
      overrides.pushAlignTolerance ?? DEFAULT_RULES_CONFIG.pushAlignTolerance,
    launchGraceTicks:
      overrides.launchGraceTicks ?? DEFAULT_RULES_CONFIG.launchGraceTicks,
    actorHitRadius:
      overrides.actorHitRadius ?? DEFAULT_RULES_CONFIG.actorHitRadius,
    bubbleHitRadius:
      overrides.bubbleHitRadius ?? DEFAULT_RULES_CONFIG.bubbleHitRadius,
    readyTicks: overrides.readyTicks ?? DEFAULT_RULES_CONFIG.readyTicks,
    playerDyingTicks:
      overrides.playerDyingTicks ?? DEFAULT_RULES_CONFIG.playerDyingTicks,
    levelClearTicks:
      overrides.levelClearTicks ?? DEFAULT_RULES_CONFIG.levelClearTicks,
    respawnInvulnTicks:
      overrides.respawnInvulnTicks ?? DEFAULT_RULES_CONFIG.respawnInvulnTicks,
    incubationTicks:
      overrides.incubationTicks ?? DEFAULT_RULES_CONFIG.incubationTicks,
    dynamiteFuseTicks:
      overrides.dynamiteFuseTicks ?? DEFAULT_RULES_CONFIG.dynamiteFuseTicks,
    dynamiteChainDelayTicks:
      overrides.dynamiteChainDelayTicks ??
      DEFAULT_RULES_CONFIG.dynamiteChainDelayTicks,
    blastLethalTicks:
      overrides.blastLethalTicks ?? DEFAULT_RULES_CONFIG.blastLethalTicks,
    trappedTicks: overrides.trappedTicks ?? DEFAULT_RULES_CONFIG.trappedTicks,
    trappedWarningTicks:
      overrides.trappedWarningTicks ?? DEFAULT_RULES_CONFIG.trappedWarningTicks,
    invisTicks: overrides.invisTicks ?? DEFAULT_RULES_CONFIG.invisTicks,
    invisWarningTicks:
      overrides.invisWarningTicks ?? DEFAULT_RULES_CONFIG.invisWarningTicks,
    drifterSpawnTicks:
      overrides.drifterSpawnTicks ?? DEFAULT_RULES_CONFIG.drifterSpawnTicks,
    maxActiveDrifters:
      overrides.maxActiveDrifters ?? DEFAULT_RULES_CONFIG.maxActiveDrifters,
    currentDriftSpeed:
      overrides.currentDriftSpeed ?? DEFAULT_RULES_CONFIG.currentDriftSpeed,
    maxCurrentDeflections:
      overrides.maxCurrentDeflections ??
      DEFAULT_RULES_CONFIG.maxCurrentDeflections,
  });
}
