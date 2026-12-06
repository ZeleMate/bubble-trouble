import type { RulesConfig, RulesOverrides } from "./rules.js";
import type {
  ArenaState,
  BossState,
  DrifterState,
  EnemyState,
  ExplosionTile,
  InkTrapState,
  RestingBubble,
  RunState,
  SlidingBubble,
} from "./types.js";

const FNV64_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const FNV64_MASK = 0xffffffffffffffffn;

const TAG_NULL = 0x00;
const TAG_BOOL = 0x01;
const TAG_UNDEFINED = 0x02;
const TAG_NUMBER = 0x03;
const TAG_STRING = 0x04;

class Fnv1a64Hasher {
  private hash = FNV64_OFFSET_BASIS;
  private readonly buffer = new ArrayBuffer(8);
  private readonly view = new DataView(this.buffer);
  private readonly bytes = new Uint8Array(this.buffer);

  writeByte(byte: number): void {
    this.hash = ((this.hash ^ BigInt(byte & 0xff)) * FNV64_PRIME) & FNV64_MASK;
  }

  writeUint32(value: number): void {
    this.view.setUint32(0, value >>> 0, false);
    for (let i = 0; i < 4; i += 1) {
      this.writeByte(this.bytes[i] ?? 0);
    }
  }

  writeNull(): void {
    this.writeByte(TAG_NULL);
  }

  writeBool(value: boolean): void {
    this.writeByte(TAG_BOOL);
    this.writeByte(value ? 1 : 0);
  }

  writeUndefined(): void {
    this.writeByte(TAG_UNDEFINED);
  }

  writeNumber(value: number): void {
    this.writeByte(TAG_NUMBER);
    const normalized = Object.is(value, -0)
      ? 0
      : Number.isNaN(value)
        ? Number.NaN
        : value;
    this.view.setFloat64(0, normalized, false);
    for (let i = 0; i < 8; i += 1) {
      this.writeByte(this.bytes[i] ?? 0);
    }
  }

  writeString(value: string): void {
    this.writeByte(TAG_STRING);
    this.writeUint32(value.length);
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      this.writeByte(code & 0xff);
      this.writeByte((code >>> 8) & 0xff);
    }
  }

  writeOptionalNumber(value: number | undefined): void {
    if (value === undefined) {
      this.writeUndefined();
      return;
    }
    this.writeNumber(value);
  }

  writeOptionalString(value: string | undefined): void {
    if (value === undefined) {
      this.writeUndefined();
      return;
    }
    this.writeString(value);
  }

  digestHex(): string {
    return this.hash.toString(16).padStart(16, "0");
  }
}

function hashRulesConfig(hasher: Fnv1a64Hasher, rules: RulesConfig): void {
  hasher.writeNumber(rules.tickRateHz);
  hasher.writeNumber(rules.pipSpeed);
  hasher.writeNumber(rules.bubbleSpeed);
  hasher.writeNumber(rules.urchinSpeed);
  hasher.writeNumber(rules.crabSpeed);
  hasher.writeNumber(rules.squidSpeed);
  hasher.writeNumber(rules.jellySpeed);
  hasher.writeNumber(rules.enemySpeedScale);
  hasher.writeNumber(rules.inkTrapSpeed);
  hasher.writeNumber(rules.drifterSpeed);
  hasher.writeNumber(rules.cornerSnapWindow);
  hasher.writeString(rules.cornerAssistMode);
  hasher.writeNumber(rules.pushBufferTicks);
  hasher.writeNumber(rules.pushCooldownTicks);
  hasher.writeNumber(rules.pushAlignTolerance);
  hasher.writeNumber(rules.launchGraceTicks);
  hasher.writeNumber(rules.actorHitRadius);
  hasher.writeNumber(rules.bubbleHitRadius);
  hasher.writeNumber(rules.readyTicks);
  hasher.writeNumber(rules.playerDyingTicks);
  hasher.writeNumber(rules.levelClearTicks);
  hasher.writeNumber(rules.respawnInvulnTicks);
  hasher.writeNumber(rules.incubationTicks);
  hasher.writeNumber(rules.dynamiteFuseTicks);
  hasher.writeNumber(rules.dynamiteChainDelayTicks);
  hasher.writeNumber(rules.blastLethalTicks);
  hasher.writeNumber(rules.trappedTicks);
  hasher.writeNumber(rules.trappedWarningTicks);
  hasher.writeNumber(rules.invisTicks);
  hasher.writeNumber(rules.invisWarningTicks);
  hasher.writeNumber(rules.drifterSpawnTicks);
  hasher.writeNumber(rules.maxActiveDrifters);
  hasher.writeNumber(rules.currentDriftSpeed);
  hasher.writeNumber(rules.maxCurrentDeflections);
}

function hashRulesOverrides(
  hasher: Fnv1a64Hasher,
  overrides: RulesOverrides | undefined,
): void {
  if (overrides === undefined) {
    hasher.writeUndefined();
    return;
  }

  hasher.writeOptionalNumber(overrides.tickRateHz);
  hasher.writeOptionalNumber(overrides.pipSpeed);
  hasher.writeOptionalNumber(overrides.bubbleSpeed);
  hasher.writeOptionalNumber(overrides.urchinSpeed);
  hasher.writeOptionalNumber(overrides.crabSpeed);
  hasher.writeOptionalNumber(overrides.squidSpeed);
  hasher.writeOptionalNumber(overrides.jellySpeed);
  hasher.writeOptionalNumber(overrides.enemySpeedScale);
  hasher.writeOptionalNumber(overrides.inkTrapSpeed);
  hasher.writeOptionalNumber(overrides.drifterSpeed);
  hasher.writeOptionalNumber(overrides.cornerSnapWindow);
  hasher.writeOptionalString(overrides.cornerAssistMode);
  hasher.writeOptionalNumber(overrides.pushBufferTicks);
  hasher.writeOptionalNumber(overrides.pushCooldownTicks);
  hasher.writeOptionalNumber(overrides.pushAlignTolerance);
  hasher.writeOptionalNumber(overrides.launchGraceTicks);
  hasher.writeOptionalNumber(overrides.actorHitRadius);
  hasher.writeOptionalNumber(overrides.bubbleHitRadius);
  hasher.writeOptionalNumber(overrides.readyTicks);
  hasher.writeOptionalNumber(overrides.playerDyingTicks);
  hasher.writeOptionalNumber(overrides.levelClearTicks);
  hasher.writeOptionalNumber(overrides.respawnInvulnTicks);
  hasher.writeOptionalNumber(overrides.incubationTicks);
  hasher.writeOptionalNumber(overrides.dynamiteFuseTicks);
  hasher.writeOptionalNumber(overrides.dynamiteChainDelayTicks);
  hasher.writeOptionalNumber(overrides.blastLethalTicks);
  hasher.writeOptionalNumber(overrides.trappedTicks);
  hasher.writeOptionalNumber(overrides.trappedWarningTicks);
  hasher.writeOptionalNumber(overrides.invisTicks);
  hasher.writeOptionalNumber(overrides.invisWarningTicks);
  hasher.writeOptionalNumber(overrides.drifterSpawnTicks);
  hasher.writeOptionalNumber(overrides.maxActiveDrifters);
  hasher.writeOptionalNumber(overrides.currentDriftSpeed);
  hasher.writeOptionalNumber(overrides.maxCurrentDeflections);
}

function hashRestingBubble(
  hasher: Fnv1a64Hasher,
  bubble: RestingBubble | null,
): void {
  if (bubble === null) {
    hasher.writeNull();
    return;
  }

  hasher.writeNumber(bubble.entityId);
  hasher.writeString(bubble.kind);
  hasher.writeNumber(bubble.x);
  hasher.writeNumber(bubble.y);
  hasher.writeOptionalNumber(bubble.fuseTicksRemaining);
}

function hashSlidingBubble(hasher: Fnv1a64Hasher, bubble: SlidingBubble): void {
  hasher.writeNumber(bubble.entityId);
  hasher.writeString(bubble.kind);
  hasher.writeNumber(bubble.x);
  hasher.writeNumber(bubble.y);
  hasher.writeString(bubble.dir);
  hasher.writeNumber(bubble.remainingBounces);
  hasher.writeNumber(bubble.launchGraceTicks);
  hasher.writeNumber(bubble.startMultiplier);
  hasher.writeNumber(bubble.slideKills);
  hasher.writeNumber(bubble.currentDeflections);
  hasher.writeOptionalNumber(bubble.fuseTicksRemaining);
}

function hashEnemy(hasher: Fnv1a64Hasher, enemy: EnemyState): void {
  hasher.writeNumber(enemy.entityId);
  hasher.writeString(enemy.archetype);
  hasher.writeString(enemy.state);
  hasher.writeNumber(enemy.x);
  hasher.writeNumber(enemy.y);
  hasher.writeString(enemy.dir);
  hasher.writeNumber(enemy.stateTicks);
  hasher.writeNumber(enemy.cooldownTicks);
  hasher.writeOptionalString(enemy.telegraphKind);
  hasher.writeOptionalNumber(enemy.telegraphTicksRemaining);
  if (enemy.pushTarget === undefined) {
    hasher.writeUndefined();
  } else {
    hasher.writeNumber(enemy.pushTarget.x);
    hasher.writeNumber(enemy.pushTarget.y);
  }
}

function hashInkTrap(hasher: Fnv1a64Hasher, trap: InkTrapState): void {
  hasher.writeNumber(trap.entityId);
  hasher.writeNumber(trap.x);
  hasher.writeNumber(trap.y);
  hasher.writeString(trap.dir);
  hasher.writeBool(trap.hasBounced);
  hasher.writeNumber(trap.ownerId);
}

function hashDrifter(hasher: Fnv1a64Hasher, drifter: DrifterState): void {
  hasher.writeNumber(drifter.entityId);
  hasher.writeString(drifter.kind);
  if (drifter.kind === "pearl") {
    hasher.writeString(drifter.letter);
  }
  hasher.writeNumber(drifter.x);
  hasher.writeNumber(drifter.y);
  hasher.writeNumber(drifter.spawnTick);
}

function hashExplosionTile(hasher: Fnv1a64Hasher, tile: ExplosionTile): void {
  hasher.writeNumber(tile.x);
  hasher.writeNumber(tile.y);
  hasher.writeNumber(tile.ticksRemaining);
  hasher.writeBool(tile.isCore);
}

function hashBossState(
  hasher: Fnv1a64Hasher,
  boss: BossState | undefined,
): void {
  if (boss === undefined) {
    hasher.writeUndefined();
    return;
  }

  hasher.writeString(boss.kind);
  hasher.writeNumber(boss.anchorX);
  hasher.writeNumber(boss.anchorY);
  hasher.writeNumber(boss.width);
  hasher.writeNumber(boss.height);
  hasher.writeNumber(boss.hp);
  hasher.writeNumber(boss.maxHp);
  hasher.writeNumber(boss.phase);
  hasher.writeNumber(boss.shieldTicks);
  hasher.writeString(boss.slamState.status);
  hasher.writeUint32(boss.slamState.activeLanes.length);
  for (const lane of boss.slamState.activeLanes) {
    hasher.writeString(lane);
  }
  hasher.writeNumber(boss.slamState.ticksRemaining);
  hasher.writeNumber(boss.ammoSpawnTimerTicks);
  hasher.writeNumber(boss.nextAmmoSpawnerIndex);
  hasher.writeNumber(boss.nextAmmoPoolIndex);
}

function hashArena(hasher: Fnv1a64Hasher, arena: ArenaState): void {
  hasher.writeNumber(arena.width);
  hasher.writeNumber(arena.height);
  hasher.writeString(arena.theme);
  hasher.writeString(arena.musicTrack);

  hasher.writeUint32(arena.walls.length);
  for (const row of arena.walls) {
    hasher.writeUint32(row.length);
    for (const wall of row) {
      hasher.writeBool(wall);
    }
  }

  hasher.writeNumber(arena.pipSpawn.x);
  hasher.writeNumber(arena.pipSpawn.y);

  hasher.writeNumber(arena.pip.x);
  hasher.writeNumber(arena.pip.y);
  hasher.writeString(arena.pip.facing);
  hasher.writeBool(arena.pip.alive);
  hasher.writeNumber(arena.pip.invulnTicks);
  hasher.writeNumber(arena.pip.invisTicks);
  hasher.writeNumber(arena.pip.pushCooldownTicks);
  hasher.writeNumber(arena.pip.pushBufferTicks);
  if (arena.pip.pushBufferedDir === null) {
    hasher.writeNull();
  } else {
    hasher.writeString(arena.pip.pushBufferedDir);
  }

  hasher.writeUint32(arena.bubbles.resting.length);
  for (const row of arena.bubbles.resting) {
    hasher.writeUint32(row.length);
    for (const cell of row) {
      hashRestingBubble(hasher, cell);
    }
  }

  const sortedSliding = [...arena.bubbles.sliding].sort(
    (a, b) => a.entityId - b.entityId,
  );
  hasher.writeUint32(sortedSliding.length);
  for (const bubble of sortedSliding) {
    hashSlidingBubble(hasher, bubble);
  }

  const sortedEnemies = [...arena.enemies].sort(
    (a, b) => a.entityId - b.entityId,
  );
  hasher.writeUint32(sortedEnemies.length);
  for (const enemy of sortedEnemies) {
    hashEnemy(hasher, enemy);
  }

  const sortedTraps = [...arena.inkTraps].sort(
    (a, b) => a.entityId - b.entityId,
  );
  hasher.writeUint32(sortedTraps.length);
  for (const trap of sortedTraps) {
    hashInkTrap(hasher, trap);
  }

  const sortedDrifters = [...arena.drifters].sort(
    (a, b) => a.entityId - b.entityId,
  );
  hasher.writeUint32(sortedDrifters.length);
  for (const drifter of sortedDrifters) {
    hashDrifter(hasher, drifter);
  }

  const sortedExplosions = [...arena.explosions].sort(
    (a, b) => a.y - b.y || a.x - b.x,
  );
  hasher.writeUint32(sortedExplosions.length);
  for (const tile of sortedExplosions) {
    hashExplosionTile(hasher, tile);
  }

  hasher.writeNumber(arena.drifterSpawnTimerTicks);
  hasher.writeNumber(arena.levelTicksRemaining);
  hasher.writeNumber(arena.parTicks);
  hasher.writeNumber(arena.parTimeBonus);
  hasher.writeNumber(arena.nextEntityId);

  if (arena.currentGrid === undefined) {
    hasher.writeUndefined();
  } else {
    hasher.writeUint32(arena.currentGrid.length);
    for (const row of arena.currentGrid) {
      hasher.writeUint32(row.length);
      for (const dir of row) {
        if (dir === null) {
          hasher.writeNull();
        } else {
          hasher.writeString(dir);
        }
      }
    }
  }

  hashBossState(hasher, arena.boss);
}

/**
 * Compute a synchronous, deterministic 64-bit FNV-1a canonical hash over RunState.
 * Normalizes -0 to +0 and reads IEEE-754 float64 bits without Node or Web Crypto APIs.
 */
export function hashRunState(state: Readonly<RunState>): string {
  const hasher = new Fnv1a64Hasher();

  hasher.writeString(state.mode);
  if (state.mode === "classic") {
    hasher.writeNumber(state.act);
  }

  hasher.writeString(state.phase);
  hasher.writeString(state.rulesVersion);
  hashRulesConfig(hasher, state.rules);

  hasher.writeUint32(state.levels.length);
  for (const level of state.levels) {
    hasher.writeString(level.id);
  }

  hashRulesOverrides(hasher, state.runRulesOverrides);
  hasher.writeNumber(state.levelIndex);
  hasher.writeString(state.levelId);
  hasher.writeNumber(state.score);
  hasher.writeNumber(state.lives);
  hasher.writeNumber(state.nextExtraLifeScore);
  hasher.writeNumber(state.bonusMultiplier);

  hasher.writeUint32(state.pearlProgress.length);
  for (const letter of state.pearlProgress) {
    hasher.writeString(letter);
  }

  hasher.writeNumber(state.rngState);
  hasher.writeNumber(state.tick);
  hasher.writeNumber(state.phaseTicksRemaining);

  hashArena(hasher, state.arena);

  return hasher.digestHex();
}
