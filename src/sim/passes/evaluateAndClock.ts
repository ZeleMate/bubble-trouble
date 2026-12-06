import {
  buildArenaFromLevel,
  resolveEffectiveRules,
} from "../createRunState.js";
import { findSafeRespawnBfs } from "../grid.js";
import {
  addScore,
  getOccupiedEnemyCoords,
  type TickContext,
} from "./context.js";

function performRespawnOrGameOver(ctx: TickContext): void {
  ctx.lives -= 1;
  if (ctx.lives <= 0) {
    ctx.lives = 0;
    ctx.phase = "game_over";
    ctx.phaseTicksRemaining = 0;
    ctx.events.push({
      type: "gameOver",
      tick: ctx.tick,
      levelId: ctx.levelId,
      score: ctx.score,
    });
    return;
  }

  const respawn = findSafeRespawnBfs(
    ctx.walls,
    ctx.resting,
    ctx.pipSpawn,
    getOccupiedEnemyCoords(ctx),
    ctx.boss,
  );
  ctx.pip.x = respawn.x;
  ctx.pip.y = respawn.y;
  ctx.pip.facing = "up";
  ctx.pip.alive = true;
  ctx.pip.invulnTicks = ctx.rules.respawnInvulnTicks;
  ctx.pip.invisTicks = 0;
  ctx.pip.pushCooldownTicks = 0;
  ctx.pip.pushBufferTicks = 0;
  ctx.pip.pushBufferedDir = null;
  ctx.phase = "playing";
  ctx.phaseTicksRemaining = 0;
  ctx.events.push({
    type: "pipRespawned",
    tick: ctx.tick,
    x: respawn.x,
    y: respawn.y,
    lives: ctx.lives,
  });
}

function advanceToNextLevelOrWin(ctx: TickContext): void {
  const nextIndex = ctx.levelIndex + 1;
  const nextLevel = ctx.levels[nextIndex];
  if (nextLevel === undefined) {
    ctx.phase = "run_won";
    ctx.phaseTicksRemaining = 0;
    ctx.events.push({
      type: "runWon",
      tick: ctx.tick,
      levelId: ctx.levelId,
      score: ctx.score,
    });
    return;
  }

  const nextRules = resolveEffectiveRules(nextLevel, ctx.runRulesOverrides);
  const built = buildArenaFromLevel(nextLevel, nextRules, ctx.rngState);

  ctx.levelIndex = nextIndex;
  ctx.levelId = nextLevel.id;
  ctx.rules = nextRules;
  ctx.act = nextLevel.mode === "classic" ? nextLevel.act : undefined;
  ctx.rngState = built.rngState;
  ctx.phase = nextRules.readyTicks > 0 ? "ready" : "playing";
  ctx.phaseTicksRemaining = nextRules.readyTicks;
  ctx.theme = built.arena.theme;
  ctx.musicTrack = built.arena.musicTrack;
  ctx.walls = built.arena.walls.map((row) => [...row]);
  ctx.pipSpawn = { ...built.arena.pipSpawn };
  ctx.pip = { ...built.arena.pip };
  ctx.resting = built.arena.bubbles.resting.map((row) =>
    row.map((b) =>
      b === null
        ? null
        : {
            entityId: b.entityId,
            kind: b.kind,
            x: b.x,
            y: b.y,
            fuseTicksRemaining: b.fuseTicksRemaining,
          },
    ),
  );
  ctx.sliding = [];
  ctx.enemies = built.arena.enemies.map((e) => ({
    entityId: e.entityId,
    archetype: e.archetype,
    state: e.state,
    x: e.x,
    y: e.y,
    dir: e.dir,
    stateTicks: e.stateTicks,
    cooldownTicks: e.cooldownTicks,
    telegraphKind: undefined,
    telegraphTicksRemaining: undefined,
    pushTarget: undefined,
  }));
  ctx.inkTraps = [];
  ctx.drifters = [];
  ctx.explosions = [];
  ctx.drifterSpawnTimerTicks = built.arena.drifterSpawnTimerTicks;
  ctx.levelTicksRemaining = built.arena.levelTicksRemaining;
  ctx.parTicks = built.arena.parTicks;
  ctx.parTimeBonus = built.arena.parTimeBonus;
  ctx.nextEntityId = built.arena.nextEntityId;
  ctx.currentGrid =
    built.arena.currentGrid !== undefined
      ? built.arena.currentGrid.map((row) => [...row])
      : undefined;
  ctx.boss =
    built.arena.boss !== undefined
      ? {
          ...built.arena.boss,
          slamState: {
            status: built.arena.boss.slamState.status,
            activeLanes: [...built.arena.boss.slamState.activeLanes],
            ticksRemaining: built.arena.boss.slamState.ticksRemaining,
          },
        }
      : undefined;
  ctx.bossConfig = nextLevel.mode === "showcase" ? nextLevel.boss : undefined;
}

/** Pass 8: Evaluate level clear, Pip death, campaign completion, and game over transitions. */
export function evaluateOutcome(ctx: TickContext): void {
  ctx.enemies = ctx.enemies.filter((e) => e.state !== "eliminated");

  if (ctx.phase !== "playing") {
    return;
  }

  if (ctx.pipDiedThisTick || !ctx.pip.alive) {
    ctx.bonusMultiplier = 1;
    ctx.pip.invisTicks = 0;
    ctx.pip.pushCooldownTicks = 0;
    ctx.pip.pushBufferTicks = 0;
    ctx.pip.pushBufferedDir = null;

    if (ctx.rules.playerDyingTicks > 0) {
      ctx.phase = "player_dying";
      ctx.phaseTicksRemaining = ctx.rules.playerDyingTicks;
      ctx.enteredPhaseThisTick = true;
    } else {
      performRespawnOrGameOver(ctx);
      ctx.enteredPhaseThisTick = true;
    }
    return;
  }

  const levelWon =
    ctx.boss !== undefined ? ctx.boss.hp <= 0 : ctx.enemies.length === 0;
  if (levelWon) {
    const ratio =
      ctx.parTicks > 0
        ? Math.max(0, ctx.levelTicksRemaining) / ctx.parTicks
        : 0;
    const timeBonus =
      Math.floor(ctx.parTimeBonus * ratio) * ctx.bonusMultiplier;
    addScore(ctx, timeBonus);
    ctx.events.push({
      type: "levelCleared",
      tick: ctx.tick,
      levelId: ctx.levelId,
      timeBonus,
      score: ctx.score,
    });

    if (ctx.rules.levelClearTicks > 0) {
      ctx.phase = "level_clear";
      ctx.phaseTicksRemaining = ctx.rules.levelClearTicks;
      ctx.enteredPhaseThisTick = true;
    } else {
      advanceToNextLevelOrWin(ctx);
      ctx.enteredPhaseThisTick = true;
    }
  }
}

/** Pass 9: Advance global tick counter, par clock, and timed phase countdowns. */
export function advanceClock(ctx: TickContext): void {
  ctx.tick += 1;

  if (ctx.phase === "playing" && ctx.levelTicksRemaining > 0) {
    ctx.levelTicksRemaining -= 1;
  }

  if (ctx.enteredPhaseThisTick) {
    return;
  }

  if (ctx.phase === "ready") {
    ctx.phaseTicksRemaining -= 1;
    if (ctx.phaseTicksRemaining <= 0) {
      ctx.phase = "playing";
      ctx.phaseTicksRemaining = 0;
    }
    return;
  }

  if (ctx.phase === "player_dying") {
    ctx.phaseTicksRemaining -= 1;
    if (ctx.phaseTicksRemaining <= 0) {
      performRespawnOrGameOver(ctx);
    }
    return;
  }

  if (ctx.phase === "level_clear") {
    ctx.phaseTicksRemaining -= 1;
    if (ctx.phaseTicksRemaining <= 0) {
      advanceToNextLevelOrWin(ctx);
    }
  }
}
