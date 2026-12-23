import type { RulesConfig, RulesOverrides } from "./rules.js";
import type {
  ArenaState,
  BossState,
  DrifterState,
  EnemyState,
  ExplosionTile,
  GridCoord,
  InkTrapState,
  PipState,
  RestingBubble,
  RunState,
  SlidingBubble,
} from "./types.js";

type Scalar = number | string | boolean | null | undefined;

const TAG_NULL = 0x00;
const TAG_BOOL = 0x01;
const TAG_UNDEFINED = 0x02;
const TAG_NUMBER = 0x03;
const TAG_STRING = 0x04;

/** The 64-bit FNV prime is 2^40 + 0x1b3. */
const PRIME_LOW = 0x1b3;

/**
 * 64-bit FNV-1a over tagged values. The hash is kept in two 32-bit halves, because BigInt
 * is many times slower.
 */
class Fnv1a64Hasher {
  private high = 0xcbf29ce4 | 0;
  private low = 0x84222325 | 0;
  private readonly float = new DataView(new ArrayBuffer(8));

  write(...values: readonly Scalar[]): void {
    for (const value of values) {
      this.writeScalar(value);
    }
  }

  /** Write the length of a list, and then each item. */
  writeList<T>(items: readonly T[], writeItem: (item: T) => void): void {
    this.writeUint32(items.length);
    for (const item of items) {
      writeItem(item);
    }
  }

  digestHex(): string {
    return [this.high, this.low]
      .map((half) => (half >>> 0).toString(16).padStart(8, "0"))
      .join("");
  }

  private writeScalar(value: Scalar): void {
    if (value === null) {
      this.writeByte(TAG_NULL);
    } else if (value === undefined) {
      this.writeByte(TAG_UNDEFINED);
    } else if (typeof value === "boolean") {
      this.writeByte(TAG_BOOL);
      this.writeByte(value ? 1 : 0);
    } else if (typeof value === "number") {
      this.writeByte(TAG_NUMBER);
      // One zero and one NaN: adding 0 turns -0 into +0.
      this.float.setFloat64(0, Number.isNaN(value) ? Number.NaN : value + 0);
      this.writeUint32(this.float.getUint32(0));
      this.writeUint32(this.float.getUint32(4));
    } else {
      this.writeByte(TAG_STRING);
      this.writeUint32(value.length);
      for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        this.writeByte(code & 0xff);
        this.writeByte(code >>> 8);
      }
    }
  }

  private writeUint32(value: number): void {
    this.writeByte(value >>> 24);
    this.writeByte((value >>> 16) & 0xff);
    this.writeByte((value >>> 8) & 0xff);
    this.writeByte(value & 0xff);
  }

  private writeByte(byte: number): void {
    const low = this.low ^ byte;
    // The part of `low * PRIME_LOW` above 32 bits, from products that fit into 32 bits.
    const carry =
      ((low >>> 16) * PRIME_LOW + (((low & 0xffff) * PRIME_LOW) >>> 16)) >>> 16;
    this.low = Math.imul(low, PRIME_LOW);
    this.high = (Math.imul(this.high, PRIME_LOW) + carry + (low << 8)) | 0;
  }
}

/** Every rule, in the order in which Replays hash them. Add new rules at the end. */
const RULE_ORDER = [
  "tickRateHz",
  "pipSpeed",
  "bubbleSpeed",
  "urchinSpeed",
  "crabSpeed",
  "squidSpeed",
  "jellySpeed",
  "enemySpeedScale",
  "inkTrapSpeed",
  "drifterSpeed",
  "cornerSnapWindow",
  "cornerAssistMode",
  "pushBufferTicks",
  "pushCooldownTicks",
  "pushAlignTolerance",
  "launchGraceTicks",
  "actorHitRadius",
  "bubbleHitRadius",
  "readyTicks",
  "playerDyingTicks",
  "levelClearTicks",
  "respawnInvulnTicks",
  "incubationTicks",
  "dynamiteFuseTicks",
  "dynamiteChainDelayTicks",
  "blastLethalTicks",
  "trappedTicks",
  "trappedWarningTicks",
  "invisTicks",
  "invisWarningTicks",
  "drifterSpawnTicks",
  "maxActiveDrifters",
  "currentDriftSpeed",
  "maxCurrentDeflections",
] as const satisfies readonly (keyof RulesConfig)[];

function hashRules(hasher: Fnv1a64Hasher, rules: RulesOverrides): void {
  for (const rule of RULE_ORDER) {
    hasher.write(rules[rule]);
  }
}

function hashCoord(hasher: Fnv1a64Hasher, { x, y }: GridCoord): void {
  hasher.write(x, y);
}

function hashPip(hasher: Fnv1a64Hasher, pip: PipState): void {
  hashCoord(hasher, pip);
  hasher.write(
    pip.facing,
    pip.alive,
    pip.invulnTicks,
    pip.invisTicks,
    pip.pushCooldownTicks,
    pip.pushBufferTicks,
    pip.pushBufferedDir,
  );
}

function hashRestingBubble(
  hasher: Fnv1a64Hasher,
  bubble: RestingBubble | null,
): void {
  if (bubble === null) {
    hasher.write(null);
    return;
  }
  hasher.write(bubble.entityId, bubble.kind);
  hashCoord(hasher, bubble);
  hasher.write(bubble.fuseTicksRemaining);
}

function hashSlidingBubble(hasher: Fnv1a64Hasher, bubble: SlidingBubble): void {
  hasher.write(bubble.entityId, bubble.kind);
  hashCoord(hasher, bubble);
  hasher.write(
    bubble.dir,
    bubble.remainingBounces,
    bubble.launchGraceTicks,
    bubble.startMultiplier,
    bubble.slideKills,
    bubble.currentDeflections,
    bubble.fuseTicksRemaining,
  );
}

function hashEnemy(hasher: Fnv1a64Hasher, enemy: EnemyState): void {
  hasher.write(enemy.entityId, enemy.archetype, enemy.state);
  hashCoord(hasher, enemy);
  hasher.write(
    enemy.dir,
    enemy.stateTicks,
    enemy.cooldownTicks,
    enemy.telegraphKind,
    enemy.telegraphTicksRemaining,
  );
  if (enemy.pushTarget === undefined) {
    hasher.write(undefined);
  } else {
    hashCoord(hasher, enemy.pushTarget);
  }
}

function hashInkTrap(hasher: Fnv1a64Hasher, trap: InkTrapState): void {
  hasher.write(trap.entityId);
  hashCoord(hasher, trap);
  hasher.write(trap.dir, trap.hasBounced, trap.ownerId);
}

function hashDrifter(hasher: Fnv1a64Hasher, drifter: DrifterState): void {
  hasher.write(drifter.entityId, drifter.kind);
  if (drifter.kind === "pearl") {
    hasher.write(drifter.letter);
  }
  hashCoord(hasher, drifter);
  hasher.write(drifter.spawnTick);
}

function hashExplosionTile(hasher: Fnv1a64Hasher, tile: ExplosionTile): void {
  hashCoord(hasher, tile);
  hasher.write(tile.ticksRemaining, tile.isCore);
}

function hashBoss(hasher: Fnv1a64Hasher, boss: BossState | undefined): void {
  if (boss === undefined) {
    hasher.write(undefined);
    return;
  }
  hasher.write(
    boss.kind,
    boss.anchorX,
    boss.anchorY,
    boss.width,
    boss.height,
    boss.hp,
    boss.maxHp,
    boss.phase,
    boss.shieldTicks,
    boss.slamState.status,
  );
  hasher.writeList(boss.slamState.activeLanes, (lane) => {
    hasher.write(lane);
  });
  hasher.write(
    boss.slamState.ticksRemaining,
    boss.ammoSpawnTimerTicks,
    boss.nextAmmoSpawnerIndex,
    boss.nextAmmoPoolIndex,
  );
}

function hashGrid<T>(
  hasher: Fnv1a64Hasher,
  grid: readonly (readonly T[])[],
  hashCell: (cell: T) => void,
): void {
  hasher.writeList(grid, (row) => {
    hasher.writeList(row, hashCell);
  });
}

function inEntityOrder<T extends { readonly entityId: number }>(
  entities: readonly T[],
): T[] {
  return [...entities].sort((a, b) => a.entityId - b.entityId);
}

function hashArena(hasher: Fnv1a64Hasher, arena: ArenaState): void {
  const { bubbles } = arena;
  hasher.write(arena.width, arena.height, arena.theme, arena.musicTrack);
  hashGrid(hasher, arena.walls, (isWall) => {
    hasher.write(isWall);
  });
  hashCoord(hasher, arena.pipSpawn);
  hashPip(hasher, arena.pip);
  hashGrid(hasher, bubbles.resting, (bubble) => {
    hashRestingBubble(hasher, bubble);
  });
  hasher.writeList(inEntityOrder(bubbles.sliding), (bubble) => {
    hashSlidingBubble(hasher, bubble);
  });
  hasher.writeList(inEntityOrder(arena.enemies), (enemy) => {
    hashEnemy(hasher, enemy);
  });
  hasher.writeList(inEntityOrder(arena.inkTraps), (trap) => {
    hashInkTrap(hasher, trap);
  });
  hasher.writeList(inEntityOrder(arena.drifters), (drifter) => {
    hashDrifter(hasher, drifter);
  });
  const explosions = [...arena.explosions].sort(
    (a, b) => a.y - b.y || a.x - b.x,
  );
  hasher.writeList(explosions, (tile) => {
    hashExplosionTile(hasher, tile);
  });
  hasher.write(
    arena.drifterSpawnTimerTicks,
    arena.levelTicksRemaining,
    arena.parTicks,
    arena.parTimeBonus,
    arena.nextEntityId,
  );
  if (arena.currentGrid === undefined) {
    hasher.write(undefined);
  } else {
    hashGrid(hasher, arena.currentGrid, (dir) => {
      hasher.write(dir);
    });
  }
  hashBoss(hasher, arena.boss);
}

/**
 * Hash a RunState, the same way on every platform. Levels count by id only, so a change to a
 * shipped Level needs new Replays. Replays store these hashes: any change in what is written,
 * or in which order, breaks all of them.
 */
export function hashRunState(state: Readonly<RunState>): string {
  const hasher = new Fnv1a64Hasher();
  hasher.write(state.mode);
  if (state.mode === "classic") {
    hasher.write(state.act);
  }
  hasher.write(state.phase, state.rulesVersion);
  hashRules(hasher, state.rules);
  hasher.writeList(state.levels, (level) => {
    hasher.write(level.id);
  });
  if (state.runRulesOverrides === undefined) {
    hasher.write(undefined);
  } else {
    hashRules(hasher, state.runRulesOverrides);
  }
  hasher.write(
    state.levelIndex,
    state.levelId,
    state.score,
    state.lives,
    state.nextExtraLifeScore,
    state.bonusMultiplier,
  );
  hasher.writeList(state.pearlProgress, (letter) => {
    hasher.write(letter);
  });
  hasher.write(state.rngState, state.tick, state.phaseTicksRemaining);
  hashArena(hasher, state.arena);
  return hasher.digestHex();
}
