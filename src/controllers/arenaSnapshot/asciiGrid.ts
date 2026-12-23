import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type ArenaState,
  type BubbleKind,
  type CardinalDir,
  type EnemyArchetype,
  type EnemyState,
} from "../../sim/index.js";
import { toTile } from "./wireNumbers.js";

const FLOOR = ".";
const WALL = "#";
const PIP = "P";
const KRAKEN = "K";
const TRAPPED_ENEMY = "t";
const INCUBATING_ENEMY = "i";
const SLIDING_BUBBLE = "@";
const INK_TRAP = "!";
const DRIFTER = "+";
const EXPLOSION = "*";

const CURRENT: Readonly<Record<CardinalDir, string>> = {
  up: "^",
  down: "v",
  left: "<",
  right: ">",
};

const RESTING_BUBBLE: Readonly<Record<BubbleKind, string>> = {
  clear: "c",
  bounce1: "1",
  bounce2: "2",
  bounce3: "3",
  dynamite_std: "d",
  dynamite_super: "D",
  jewel: "J",
};

const ACTIVE_ENEMY: Readonly<Record<EnemyArchetype, string>> = {
  urchin: "U",
  crab: "C",
  squid: "S",
  jelly: "V",
};

const OPEN_FLOOR: ReadonlySet<string> = new Set([
  FLOOR,
  ...Object.values(CURRENT),
]);
/** What an explosion must not hide, because it is still there afterwards. */
const SOLID: ReadonlySet<string> = new Set([
  WALL,
  KRAKEN,
  ...Object.values(RESTING_BUBBLE),
]);

export const SNAPSHOT_ASCII_ROW_REGEX = new RegExp(
  `^[.#^v<>c123dDJPUCSVtiK*!@+]{${String(ARENA_WIDTH)}}$`,
);

function enemyChar(enemy: EnemyState): string {
  switch (enemy.state) {
    case "trapped":
      return TRAPPED_ENEMY;
    case "incubating":
      return INCUBATING_ENEMY;
    default:
      return ACTIVE_ENEMY[enemy.archetype];
  }
}

export function byEntityId(
  a: { readonly entityId: number },
  b: { readonly entityId: number },
): number {
  return a.entityId - b.entityId;
}

/**
 * Draw the Arena as rows of characters, one per tile. Later layers cover earlier ones, so
 * what matters most to Pip is drawn last. The legend is in the system prompt.
 */
export function drawAsciiGrid(arena: ArenaState): string[] {
  const grid = Array.from({ length: ARENA_HEIGHT }, (_, y) =>
    Array.from({ length: ARENA_WIDTH }, (__, x) => {
      if (arena.walls[y]?.[x] === true) return WALL;
      const current = arena.currentGrid?.[y]?.[x] ?? null;
      return current === null ? FLOOR : CURRENT[current];
    }),
  );

  const draw = (
    at: { readonly x: number; readonly y: number },
    char: string,
    mayCover: (char: string) => boolean = () => true,
  ): void => {
    const row = grid[toTile(at.y, ARENA_HEIGHT)];
    const x = toTile(at.x, ARENA_WIDTH);
    if (row !== undefined && mayCover(row[x] ?? FLOOR)) row[x] = char;
  };

  const { boss } = arena;
  if (boss !== undefined) {
    for (let dy = 0; dy < boss.height; dy += 1) {
      for (let dx = 0; dx < boss.width; dx += 1) {
        draw({ x: boss.anchorX + dx, y: boss.anchorY + dy }, KRAKEN);
      }
    }
  }
  arena.bubbles.resting.forEach((row, y) => {
    row.forEach((bubble, x) => {
      if (bubble !== null) draw({ x, y }, RESTING_BUBBLE[bubble.kind]);
    });
  });
  for (const drifter of arena.drifters) {
    draw(drifter, DRIFTER, (char) => OPEN_FLOOR.has(char));
  }
  const enemies = arena.enemies
    .filter((enemy) => enemy.state !== "eliminated")
    .sort(byEntityId);
  for (const enemy of enemies) {
    if (enemy.state !== "active") draw(enemy, enemyChar(enemy));
  }
  for (const enemy of enemies) {
    if (enemy.state === "active") draw(enemy, enemyChar(enemy));
  }
  for (const bubble of arena.bubbles.sliding) draw(bubble, SLIDING_BUBBLE);
  for (const trap of arena.inkTraps) draw(trap, INK_TRAP);
  for (const explosion of arena.explosions) {
    draw(explosion, EXPLOSION, (char) => !SOLID.has(char));
  }
  if (arena.pip.alive) draw(arena.pip, PIP);

  return grid.map((row) => row.join(""));
}
