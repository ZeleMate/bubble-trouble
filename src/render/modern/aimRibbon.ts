import { BufferAttribute, BufferGeometry, DynamicDrawUsage } from "three";
import { coordKey, type GridCoord } from "../../sim/index.js";
import { arenaTileToWorld } from "./cameraPlanner.js";
import type { PushPath } from "./pushPath.js";

/** Room for the longest way through a ring of Currents and back. */
const MAX_POINTS = 640;
const HALF_WIDTH = 0.17;
/** Height over the floor. */
const LIFT = 0.032;
/** How far from the middle of a tile a corner starts to turn. */
const CORNER = 0.34;
const CORNER_STEPS = 6;
/** The way back runs next to the way there. */
const SIDE_STEP = 0.36;
const TURN_STEPS = 8;
/** How bright the way back is where it starts and where it ends. */
const BACK_WEIGHT = [1, 0.35] as const;
/** Longer than any fade, for an end that doesn't fade. */
const NO_END = 9;

/** A point of the thread, in tiles, and its direction. */
interface ThreadPoint {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
}

/** Pieces of a way that don't run over an earlier piece in the same direction. */
function splitLaps(tiles: readonly GridCoord[]): GridCoord[][] {
  const seen = new Set<string>();
  const pieces: GridCoord[][] = [];
  let piece: GridCoord[] = [];
  let last: GridCoord | undefined;
  for (const tile of tiles) {
    if (last !== undefined) {
      const step = `${coordKey(last.x, last.y)} ${coordKey(tile.x, tile.y)}`;
      if (seen.has(step)) {
        piece = [];
      } else {
        seen.add(step);
        if (piece.length === 0) {
          piece.push(last);
          pieces.push(piece);
        }
        piece.push(tile);
      }
    }
    last = tile;
  }
  return pieces;
}

/** The direction and distance from one tile to the next. */
function legFrom(a: GridCoord | undefined, b: GridCoord | undefined) {
  if (a === undefined || b === undefined) {
    return null;
  }
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length, length };
}

/** The same way moved to its side, corners included. */
function shiftAside(tiles: readonly GridCoord[]): GridCoord[] {
  return tiles.map((tile, i) => {
    const into = legFrom(tiles[i - 1], tile);
    const away = legFrom(tile, tiles[i + 1]);
    const a = into ?? away;
    const b = away ?? into;
    if (a === null || b === null) {
      return tile;
    }
    const isStraight = a.x === b.x && a.y === b.y;
    const side = isStraight ? a : { x: a.x + b.x, y: a.y + b.y };
    return { x: tile.x - side.y * SIDE_STEP, y: tile.y + side.x * SIDE_STEP };
  });
}

/** The way through these points, with round corners. */
function threadThrough(way: readonly GridCoord[]): ThreadPoint[] {
  const points: ThreadPoint[] = [];
  for (const [i, { x, y }] of way.entries()) {
    const into = legFrom(way[i - 1], way[i]);
    const away = legFrom(way[i], way[i + 1]);
    const a = into ?? away;
    const b = away ?? into;
    if (a === null || b === null) {
      continue;
    }
    if (Math.abs(a.x * b.y - a.y * b.x) < 1e-6) {
      points.push({ x, y, dx: a.x, dy: a.y });
      continue;
    }
    // Two corners share the way between them.
    const corner = Math.min(CORNER, a.length / 2, b.length / 2);
    for (let step = 0; step <= CORNER_STEPS; step += 1) {
      const t = step / CORNER_STEPS;
      const before = corner * (1 - t) ** 2;
      const after = corner * t ** 2;
      const dx = a.x * (1 - t) + b.x * t;
      const dy = a.y * (1 - t) + b.y * t;
      const length = Math.hypot(dx, dy);
      points.push({
        x: x - a.x * before + b.x * after,
        y: y - a.y * before + b.y * after,
        dx: dx / length,
        dy: dy / length,
      });
    }
  }
  return points;
}

/** Half a circle at the wall, from the way there to the way back beside it. */
function turnRound(tiles: readonly GridCoord[]): ThreadPoint[] {
  const [first] = tiles;
  const leg = legFrom(first, tiles[1]);
  if (first === undefined || leg === null) {
    return [];
  }
  const radius = SIDE_STEP / 2;
  return Array.from({ length: TURN_STEPS }, (_, step) => {
    const angle = (Math.PI * step) / TURN_STEPS;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const across = radius * (1 - cos);
    const ahead = radius * sin;
    return {
      x: first.x - leg.y * across - leg.x * ahead,
      y: first.y + leg.x * across - leg.y * ahead,
      dx: -leg.x * cos - leg.y * sin,
      dy: -leg.y * cos + leg.x * sin,
    };
  });
}

/**
 * The thread of light along the way of a pushed Bubble, as one flat band. `uv.x` goes across
 * it. `aimReach` holds the tiles from its start, the tiles to its end, and its brightness, which
 * is negative on the way back.
 */
export class AimRibbon {
  readonly geometry = new BufferGeometry();
  private readonly positions = new Float32Array(MAX_POINTS * 2 * 3);
  private readonly reach = new Float32Array(MAX_POINTS * 2 * 3);
  private readonly indices = new Uint16Array(MAX_POINTS * 6);
  private readonly dynamic: readonly BufferAttribute[];
  private pointCount = 0;
  private indexCount = 0;
  private shown = "";

  constructor() {
    const across = new Float32Array(MAX_POINTS * 2 * 2);
    for (let i = 0; i < MAX_POINTS; i += 1) {
      across[i * 4 + 2] = 1;
    }
    const position = new BufferAttribute(this.positions, 3);
    const aimReach = new BufferAttribute(this.reach, 3);
    const index = new BufferAttribute(this.indices, 1);
    this.dynamic = [position, aimReach, index];
    for (const attribute of this.dynamic) {
      attribute.setUsage(DynamicDrawUsage);
    }
    this.geometry.setAttribute("position", position);
    this.geometry.setAttribute("uv", new BufferAttribute(across, 2));
    this.geometry.setAttribute("aimReach", aimReach);
    this.geometry.setIndex(index);
    // One empty quad, so that the warm-up can build its shader.
    this.geometry.setDrawRange(0, 6);
  }

  /** Lay the thread along `path`. It costs nothing while the path stays the same. */
  lay({ out, back }: PushPath): void {
    const key = [...out, ...back].map(({ x, y }) => coordKey(x, y)).join(" ");
    if (key === this.shown) {
      return;
    }
    this.shown = key;
    this.pointCount = 0;
    this.indexCount = 0;
    const turns = back.length > 0;
    this.addWay(splitLaps(out).map(threadThrough), !turns, [1, 1]);
    this.addWay(
      splitLaps(back).map((piece, i) => [
        ...(i === 0 ? turnRound(piece) : []),
        ...threadThrough(shiftAside(piece)),
      ]),
      true,
      BACK_WEIGHT,
      true,
    );
    this.geometry.setDrawRange(0, this.indexCount);
    for (const attribute of this.dynamic) {
      attribute.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geometry.dispose();
  }

  private addWay(
    pieces: readonly (readonly ThreadPoint[])[],
    fades: boolean,
    [brightStart, brightEnd]: readonly [number, number],
    isBack = false,
  ): void {
    const lengths = pieces.map((piece) => {
      let length = 0;
      return piece.map((point, i) => {
        const last = piece[i - 1];
        length +=
          last === undefined
            ? 0
            : Math.hypot(point.x - last.x, point.y - last.y);
        return length;
      });
    });
    const total = lengths.reduce((sum, piece) => sum + (piece.at(-1) ?? 0), 0);
    let before = 0;
    for (const [p, piece] of pieces.entries()) {
      const along = lengths[p] ?? [];
      for (const [i, point] of piece.entries()) {
        if (this.pointCount >= MAX_POINTS) {
          return;
        }
        const at = before + (along[i] ?? 0);
        const share = total > 0 ? at / total : 0;
        this.addPoint(
          point,
          isBack ? NO_END + at : at,
          fades ? total - at : NO_END,
          (brightStart + (brightEnd - brightStart) * share) * (isBack ? -1 : 1),
          i > 0,
        );
      }
      before += along.at(-1) ?? 0;
    }
  }

  private addPoint(
    { x, y, dx, dy }: ThreadPoint,
    along: number,
    left: number,
    weight: number,
    joins: boolean,
  ): void {
    const vertex = this.pointCount * 2;
    for (const [i, side] of [-HALF_WIDTH, HALF_WIDTH].entries()) {
      const world = arenaTileToWorld(x - dy * side, y + dx * side, LIFT);
      const offset = (vertex + i) * 3;
      this.positions.set([world.x, world.y, world.z], offset);
      this.reach.set([along, left, weight], offset);
    }
    if (joins) {
      const a = vertex - 2;
      this.indices.set(
        [a, a + 1, vertex, vertex, a + 1, vertex + 1],
        this.indexCount,
      );
      this.indexCount += 6;
    }
    this.pointCount += 1;
  }
}
