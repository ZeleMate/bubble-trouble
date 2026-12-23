import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type LevelDefinition,
} from "../../sim/index.js";

export interface MapDot {
  readonly x: number;
  readonly y: number;
  /** In cells. */
  readonly radius: number;
  readonly color: string;
}

/** The colours of the pieces, by their letter in the grid of a Level. */
const PIECE_COLORS: Readonly<Record<string, string>> = {
  "#": "#7d8ea6",
  c: "#e2e6ff",
  "1": "#2c7eff",
  "2": "#f238a8",
  "3": "#ffbe2e",
  d: "#ff5a3c",
  D: "#ff2e9a",
  J: "#32f0a8",
  P: "#ff9a1f",
};
const ENEMY_COLOR = "#ff4fd0";

/** The Arena at the start of a Level, one dot for each piece. */
export function planLevelMap({
  grid,
  enemies,
}: Pick<LevelDefinition, "grid" | "enemies">): readonly MapDot[] {
  const pieces = grid.flatMap((row, y) =>
    Array.from(row).flatMap((piece, x): MapDot[] => {
      const color = PIECE_COLORS[piece];
      return color === undefined ? [] : [{ x, y, radius: 0.42, color }];
    }),
  );
  return [
    ...pieces,
    ...enemies.map(({ x, y }) => ({ x, y, radius: 0.3, color: ENEMY_COLOR })),
  ];
}

const CELL_PX = 10;

export function drawLevelMap(
  canvas: HTMLCanvasElement,
  dots: readonly MapDot[],
): void {
  canvas.width = ARENA_WIDTH * CELL_PX;
  canvas.height = ARENA_HEIGHT * CELL_PX;
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    return;
  }
  for (const { x, y, radius, color } of dots) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(
      (x + 0.5) * CELL_PX,
      (y + 0.5) * CELL_PX,
      radius * CELL_PX,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}
