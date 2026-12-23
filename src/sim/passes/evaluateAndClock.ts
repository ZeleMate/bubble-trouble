import {
  buildArenaFromLevel,
  resolveEffectiveRules,
} from "../createRunState.js";
import type { LevelDefinition, RunPhase } from "../types.js";
import { bossConfigOf, emit, type TickContext } from "./context.js";
import { findSafeCell } from "./enemies.js";
import { addScore } from "./scoring.js";
import { thawArena } from "./workingArena.js";

function enterPhase(ctx: TickContext, phase: RunPhase, ticks = 0): void {
  ctx.phase = phase;
  ctx.phaseTicksRemaining = ticks;
}

function respawnOrEndRun(ctx: TickContext): void {
  const { levelId, score } = ctx;
  ctx.lives = Math.max(0, ctx.lives - 1);
  if (ctx.lives === 0) {
    enterPhase(ctx, "game_over");
    emit(ctx, { type: "gameOver", levelId, score });
    return;
  }

  const { x, y } = findSafeCell(ctx, ctx.pipSpawn);
  ctx.pip = {
    x,
    y,
    facing: "up",
    alive: true,
    invulnTicks: ctx.rules.respawnInvulnTicks,
    invisTicks: 0,
    pushCooldownTicks: 0,
    pushBufferTicks: 0,
    pushBufferedDir: null,
  };
  enterPhase(ctx, "playing");
  emit(ctx, { type: "pipRespawned", x, y, lives: ctx.lives });
}

function startLevel(
  ctx: TickContext,
  level: LevelDefinition,
  levelIndex: number,
): void {
  const rules = resolveEffectiveRules(level, ctx.runRulesOverrides);
  const { arena, rngState } = buildArenaFromLevel(level, rules, ctx.rngState);
  Object.assign(ctx, thawArena(arena));
  ctx.levelIndex = levelIndex;
  ctx.levelId = level.id;
  ctx.rules = rules;
  ctx.act = level.mode === "classic" ? level.act : undefined;
  ctx.bossConfig = bossConfigOf(level);
  ctx.rngState = rngState;
  enterPhase(ctx, rules.readyTicks > 0 ? "ready" : "playing", rules.readyTicks);
}

function startNextLevelOrWin(ctx: TickContext): void {
  const nextIndex = ctx.levelIndex + 1;
  const nextLevel = ctx.levels[nextIndex];
  if (nextLevel !== undefined) {
    startLevel(ctx, nextLevel, nextIndex);
    return;
  }
  const { levelId, score } = ctx;
  enterPhase(ctx, "run_won");
  emit(ctx, { type: "runWon", levelId, score });
}

function endLife(ctx: TickContext): void {
  const { pip, rules } = ctx;
  ctx.bonusMultiplier = 1;
  pip.invisTicks = 0;
  pip.pushCooldownTicks = 0;
  pip.pushBufferTicks = 0;
  pip.pushBufferedDir = null;
  if (rules.playerDyingTicks > 0) {
    enterPhase(ctx, "player_dying", rules.playerDyingTicks);
  } else {
    respawnOrEndRun(ctx);
  }
}

function clearLevel(ctx: TickContext): void {
  const { levelId, rules } = ctx;
  const timeLeft =
    ctx.parTicks > 0 ? Math.max(0, ctx.levelTicksRemaining) / ctx.parTicks : 0;
  const timeBonus =
    Math.floor(ctx.parTimeBonus * timeLeft) * ctx.bonusMultiplier;
  addScore(ctx, timeBonus);
  emit(ctx, { type: "levelCleared", levelId, timeBonus, score: ctx.score });
  if (rules.levelClearTicks > 0) {
    enterPhase(ctx, "level_clear", rules.levelClearTicks);
  } else {
    startNextLevelOrWin(ctx);
  }
}

/** Pass 8: Evaluate level clear, Pip death, campaign completion, and game over transitions. */
export function evaluateOutcome(ctx: TickContext): void {
  ctx.enemies = ctx.enemies.filter((enemy) => enemy.state !== "eliminated");
  if (ctx.phase !== "playing") {
    return;
  }
  const isLevelWon =
    ctx.boss === undefined ? ctx.enemies.length === 0 : ctx.boss.hp <= 0;
  if (!ctx.pip.alive) {
    endLife(ctx);
    ctx.enteredPhaseThisTick = true;
  } else if (isLevelWon) {
    clearLevel(ctx);
    ctx.enteredPhaseThisTick = true;
  }
}

function endPhase(ctx: TickContext): void {
  switch (ctx.phase) {
    case "ready":
      enterPhase(ctx, "playing");
      break;
    case "player_dying":
      respawnOrEndRun(ctx);
      break;
    case "level_clear":
      startNextLevelOrWin(ctx);
      break;
    default:
      break;
  }
}

/** Pass 9: Advance global tick counter, par clock, and timed phase countdowns. */
export function advanceClock(ctx: TickContext): void {
  ctx.tick += 1;
  if (ctx.phase === "playing") {
    ctx.levelTicksRemaining = Math.max(0, ctx.levelTicksRemaining - 1);
  }
  const isTimed =
    ctx.phase === "ready" ||
    ctx.phase === "player_dying" ||
    ctx.phase === "level_clear";
  if (isTimed && !ctx.enteredPhaseThisTick) {
    ctx.phaseTicksRemaining -= 1;
    if (ctx.phaseTicksRemaining <= 0) {
      endPhase(ctx);
    }
  }
}
