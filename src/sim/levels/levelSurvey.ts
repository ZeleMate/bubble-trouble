import { CARDINAL_DIRS, DIR_DELTA, coordKey } from "../grid.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../rules.js";
import type { BossConfig, GridCoord, LevelDefinition } from "../types.js";

export interface SurveyedTile extends GridCoord {
  readonly char: string;
}

export function isInArena({ x, y }: GridCoord): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    x < ARENA_WIDTH &&
    y >= 0 &&
    y < ARENA_HEIGHT
  );
}

export function neighborsOf({ x, y }: GridCoord): GridCoord[] {
  return CARDINAL_DIRS.map((dir) => ({
    x: x + DIR_DELTA[dir].x,
    y: y + DIR_DELTA[dir].y,
  }));
}

/** The keys of all cells that are connected to `start` through cells that pass the test. */
export function connectedCells(
  start: GridCoord,
  passes: (cell: GridCoord) => boolean,
): ReadonlySet<string> {
  const found = new Set([coordKey(start.x, start.y)]);
  const queue = [start];
  for (const cell of queue) {
    for (const neighbor of neighborsOf(cell)) {
      const key = coordKey(neighbor.x, neighbor.y);
      if (!found.has(key) && passes(neighbor)) {
        found.add(key);
        queue.push(neighbor);
      }
    }
  }
  return found;
}

/** The cells inside the Arena that the Kraken covers. Its size is untrusted and unbounded. */
function footprintOf(boss: BossConfig | undefined): GridCoord[] {
  const cells: GridCoord[] = [];
  if (boss !== undefined) {
    const endX = Math.min(ARENA_WIDTH, boss.anchorX + boss.width);
    const endY = Math.min(ARENA_HEIGHT, boss.anchorY + boss.height);
    for (let y = Math.max(0, boss.anchorY); y < endY; y += 1) {
      for (let x = Math.max(0, boss.anchorX); x < endX; x += 1) {
        cells.push({ x, y });
      }
    }
  }
  return cells;
}

/** What a Level looks like before its first Tick. The grid must have the size of the Arena. */
export class LevelSurvey {
  readonly level: LevelDefinition;
  readonly boss: BossConfig | undefined;
  readonly bossCells: readonly GridCoord[];
  /** Every tile, row by row. */
  readonly tiles: readonly SurveyedTile[];
  /** Where Pip starts, or null unless there is exactly one such tile. */
  readonly pipStart: GridCoord | null;

  private readonly bossKeys: ReadonlySet<string>;
  private readonly reachableKeys: ReadonlySet<string> | null;

  constructor(level: LevelDefinition) {
    this.level = level;
    this.boss = level.mode === "showcase" ? level.boss : undefined;
    this.bossCells = footprintOf(this.boss);
    this.bossKeys = new Set(this.bossCells.map(({ x, y }) => coordKey(x, y)));
    this.tiles = level.grid.flatMap((row, y) =>
      Array.from({ length: ARENA_WIDTH }, (_, x) => ({
        x,
        y,
        char: row[x] ?? "",
      })),
    );
    const starts = this.tilesOf("P");
    this.pipStart = starts.length === 1 ? (starts[0] ?? null) : null;
    this.reachableKeys =
      this.pipStart === null
        ? null
        : connectedCells(this.pipStart, (cell) => this.isPassable(cell));
  }

  /** The tiles with one of these grid characters. */
  tilesOf(chars: string): SurveyedTile[] {
    return this.tiles.filter(({ char }) => char !== "" && chars.includes(char));
  }

  isBossCell({ x, y }: GridCoord): boolean {
    return this.bossKeys.has(coordKey(x, y));
  }

  isWall({ x, y }: GridCoord): boolean {
    return this.level.grid[y]?.[x] === "#";
  }

  /** Open floor: no wall, Bubble or Pip. The Kraken may stand on it. */
  isFloor({ x, y }: GridCoord): boolean {
    return this.level.grid[y]?.[x] === ".";
  }

  isFreeFloor(cell: GridCoord): boolean {
    return isInArena(cell) && this.isFloor(cell) && !this.isBossCell(cell);
  }

  /** Whether Pip can get here, once Bubbles are out of the way. True if Pip's start is unknown. */
  isReachable({ x, y }: GridCoord): boolean {
    return this.reachableKeys?.has(coordKey(x, y)) ?? true;
  }

  /** No wall and no Kraken. Bubbles can be pushed away. */
  isPassable(cell: GridCoord): boolean {
    return isInArena(cell) && !this.isWall(cell) && !this.isBossCell(cell);
  }

  /** Whether only free floor lies between two cells in the same row or column. */
  hasLineOfSight(from: GridCoord, to: GridCoord): boolean {
    if (from.x !== to.x && from.y !== to.y) {
      return false;
    }
    const dx = Math.sign(to.x - from.x);
    const dy = Math.sign(to.y - from.y);
    const length = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
    for (let i = 1; i < length; i += 1) {
      if (!this.isFreeFloor({ x: from.x + dx * i, y: from.y + dy * i })) {
        return false;
      }
    }
    return true;
  }
}
