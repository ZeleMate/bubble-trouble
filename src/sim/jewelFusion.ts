import { CARDINAL_DIRS, coordKey, DIR_DELTA } from "./grid.js";
import { ARENA_HEIGHT, ARENA_WIDTH } from "./rules.js";
import type { GridCoord } from "./types.js";

/** Three Jewels that fuse, and what that is worth. */
export interface JewelFusion {
  readonly tiles: readonly GridCoord[];
  readonly pattern: "edge" | "interior_l" | "interior_line";
  readonly points: number;
  readonly priority: number;
}

function classifyFusionTriplet(
  tiles: readonly [GridCoord, GridCoord, GridCoord],
): JewelFusion {
  const touchesEdge = tiles.some(
    (t) =>
      t.x === 0 ||
      t.x === ARENA_WIDTH - 1 ||
      t.y === 0 ||
      t.y === ARENA_HEIGHT - 1,
  );
  if (touchesEdge) {
    return { tiles, pattern: "edge", points: 1_000, priority: 1 };
  }
  const sameX = tiles[0].x === tiles[1].x && tiles[1].x === tiles[2].x;
  const sameY = tiles[0].y === tiles[1].y && tiles[1].y === tiles[2].y;
  if (sameX || sameY) {
    return { tiles, pattern: "interior_line", points: 10_000, priority: 3 };
  }
  return { tiles, pattern: "interior_l", points: 5_000, priority: 2 };
}

function areOrthogonallyConnected(
  a: GridCoord,
  b: GridCoord,
  c: GridCoord,
): boolean {
  const isAdj = (u: GridCoord, v: GridCoord): boolean =>
    Math.abs(u.x - v.x) + Math.abs(u.y - v.y) === 1;
  const ab = isAdj(a, b);
  const bc = isAdj(b, c);
  const ac = isAdj(a, c);
  return (ab && bc) || (ab && ac) || (ac && bc);
}

/** The best fusion of a Jewel that rests on `start` with the Jewels it touches, if any. */
export function findJewelFusion(
  isJewelAt: (x: number, y: number) => boolean,
  start: GridCoord,
): JewelFusion | null {
  const visited = new Set<string>([coordKey(start.x, start.y)]);
  const component: GridCoord[] = [start];

  for (const current of component) {
    for (const dir of CARDINAL_DIRS) {
      const delta = DIR_DELTA[dir];
      const nx = current.x + delta.x;
      const ny = current.y + delta.y;
      const key = coordKey(nx, ny);
      if (!visited.has(key) && isJewelAt(nx, ny)) {
        visited.add(key);
        component.push({ x: nx, y: ny });
      }
    }
  }

  let best: JewelFusion | null = null;
  const others = component.slice(1);
  for (const [i, b] of others.entries()) {
    for (const c of others.slice(i + 1)) {
      if (!areOrthogonallyConnected(start, b, c)) {
        continue;
      }
      const candidate = classifyFusionTriplet([start, b, c]);
      if (best === null || candidate.priority > best.priority) {
        best = candidate;
      }
    }
  }
  return best;
}
