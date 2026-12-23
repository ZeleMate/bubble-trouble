import { computeBlastTiles, coordKey, isDynamiteKind } from "../grid.js";
import type { ExplosionTile, GridCoord } from "../types.js";
import {
  lightFuse,
  placeResting,
  removeResting,
  reportPop,
} from "./bubbles.js";
import {
  cellOf,
  emit,
  type PendingDetonation,
  type TickContext,
} from "./context.js";
import { crushEnemy, enemiesInOrder } from "./enemies.js";
import { damageKraken, tickSlams } from "./kraken.js";
import { canPipDie, killPip } from "./pip.js";

/** Burning tiles by cell, in the order in which they caught fire. */
type Blasts = Map<string, ExplosionTile>;

function keyOf(thing: GridCoord): string {
  const { x, y } = cellOf(thing);
  return coordKey(x, y);
}

/** Blasts from earlier Ticks that still burn. */
function burnDown({ explosions }: TickContext): Blasts {
  return new Map(
    explosions
      .filter((tile) => tile.ticksRemaining > 1)
      .map((tile) => [
        coordKey(tile.x, tile.y),
        { ...tile, ticksRemaining: tile.ticksRemaining - 1 },
      ]),
  );
}

/** Burn every fuse down by a Tick, and take out the Dynamite whose time is up. */
function burnFuses(ctx: TickContext): PendingDetonation[] {
  const due: PendingDetonation[] = [];
  for (const row of ctx.resting) {
    for (const bubble of row) {
      if (
        bubble?.fuseTicksRemaining === undefined ||
        !isDynamiteKind(bubble.kind)
      ) {
        continue;
      }
      const { entityId, kind, x, y } = bubble;
      const fuseTicksRemaining = bubble.fuseTicksRemaining - 1;
      if (fuseTicksRemaining <= 0) {
        removeResting(ctx, x, y);
        due.push({ entityId, kind, x, y });
      } else {
        placeResting(ctx, { ...bubble, fuseTicksRemaining });
      }
    }
  }
  ctx.sliding = ctx.sliding.filter((bubble) => {
    const { entityId, kind } = bubble;
    if (bubble.fuseTicksRemaining === undefined || !isDynamiteKind(kind)) {
      return true;
    }
    bubble.fuseTicksRemaining -= 1;
    const isDue = bubble.fuseTicksRemaining <= 0;
    if (isDue) {
      due.push({ entityId, kind, ...cellOf(bubble) });
    }
    return !isDue;
  });
  return due;
}

function setAlight(
  blasts: Blasts,
  { x, y }: GridCoord,
  isCore: boolean,
  ticksRemaining: number,
): void {
  const key = coordKey(x, y);
  const wasCore = blasts.get(key)?.isCore ?? false;
  blasts.set(key, { x, y, ticksRemaining, isCore: isCore || wasCore });
}

/** Pop the resting Bubble in a burning cell. Dynamite joins the cascade, Jewels are spared. */
function blastResting(
  ctx: TickContext,
  { x, y }: GridCoord,
  cascade: PendingDetonation[],
): void {
  const bubble = ctx.resting[y]?.[x] ?? null;
  if (bubble === null || bubble.kind === "jewel") {
    return;
  }
  const { entityId, kind, fuseTicksRemaining } = bubble;
  const delay = ctx.rules.dynamiteChainDelayTicks;
  if (!isDynamiteKind(kind)) {
    removeResting(ctx, x, y);
    reportPop(ctx, bubble, 0, "blast");
  } else if (delay === 0) {
    removeResting(ctx, x, y);
    cascade.push({ entityId, kind, x, y });
  } else if (fuseTicksRemaining === undefined) {
    lightFuse(ctx, bubble, kind, delay);
  } else if (fuseTicksRemaining > delay) {
    placeResting(ctx, { ...bubble, fuseTicksRemaining: delay });
  }
}

/** The same for the Bubbles that slide through the blast. */
function blastSliding(
  ctx: TickContext,
  burningCells: ReadonlySet<string>,
  cascade: PendingDetonation[],
): void {
  const delay = ctx.rules.dynamiteChainDelayTicks;
  ctx.sliding = ctx.sliding.filter((bubble) => {
    const { entityId, kind } = bubble;
    if (kind === "jewel" || !burningCells.has(keyOf(bubble))) {
      return true;
    }
    const cell = cellOf(bubble);
    if (!isDynamiteKind(kind)) {
      reportPop(ctx, { entityId, kind, ...cell }, 0, "blast");
      return false;
    }
    if (delay === 0) {
      cascade.push({ entityId, kind, ...cell });
      return false;
    }
    bubble.fuseTicksRemaining = Math.min(
      bubble.fuseTicksRemaining ?? delay,
      delay,
    );
    return true;
  });
}

/** Blow up Dynamite, wave after wave, until a blast sets nothing else off. */
function detonate(
  ctx: TickContext,
  due: readonly PendingDetonation[],
  blasts: Blasts,
): void {
  const detonatedIds = new Set<number>();
  let wave = due;
  while (wave.length > 0) {
    const cascade: PendingDetonation[] = [];
    for (const dynamite of [...wave].sort((a, b) => a.entityId - b.entityId)) {
      const { entityId, kind, x, y } = dynamite;
      if (detonatedIds.has(entityId)) {
        continue;
      }
      detonatedIds.add(entityId);
      const blastTiles = computeBlastTiles(ctx.walls, x, y, kind);
      emit(ctx, {
        type: "dynamiteDetonated",
        entityId,
        kind,
        x,
        y,
        blastTiles,
      });
      for (const tile of blastTiles) {
        const isCore = tile.x === x && tile.y === y;
        setAlight(blasts, tile, isCore, ctx.rules.blastLethalTicks);
        blastResting(ctx, tile, cascade);
      }
      blastSliding(ctx, new Set(blastTiles.map(keyOf)), cascade);
    }
    wave = cascade;
  }
}

function findKrakenHit(
  { boss }: TickContext,
  blasts: Blasts,
): GridCoord | null {
  if (boss === undefined) {
    return null;
  }
  for (let y = boss.anchorY; y < boss.anchorY + boss.height; y += 1) {
    for (let x = boss.anchorX; x < boss.anchorX + boss.width; x += 1) {
      if (blasts.has(coordKey(x, y))) {
        return { x, y };
      }
    }
  }
  return null;
}

/** Hurt everyone who stands in the fire. */
function burnActors(ctx: TickContext, blasts: Blasts): void {
  for (const enemy of enemiesInOrder(ctx)) {
    if (
      (enemy.state === "active" || enemy.state === "trapped") &&
      blasts.has(keyOf(enemy))
    ) {
      crushEnemy(ctx, enemy);
    }
  }
  if (canPipDie(ctx) && blasts.has(keyOf(ctx.pip))) {
    killPip(ctx, "blast");
  }
  const krakenHit = findKrakenHit(ctx, blasts);
  if (krakenHit !== null) {
    damageKraken(ctx, "dynamite_blast", krakenHit);
  }
}

/** Pass 6: Tick lit Dynamite fuses, resolve staggered cascades (sparing Jewels), and apply blast damage. */
export function tickFusesAndExplosions(ctx: TickContext): void {
  const blasts = burnDown(ctx);
  const due = [...ctx.immediateDetonations, ...burnFuses(ctx)];
  detonate(ctx, due, blasts);
  ctx.explosions = [...blasts.values()];
  if (blasts.size > 0) {
    burnActors(ctx, blasts);
  }
  tickSlams(ctx);
}
