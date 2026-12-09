import { ARENA_HEIGHT, ARENA_WIDTH } from "../../src/index.js";

function fitRow(row: string, y: number): string {
  if (row.length > ARENA_WIDTH) {
    throw new Error(
      `layout row ${String(y)} has ${String(row.length)} cells, Arena has ${String(ARENA_WIDTH)}`,
    );
  }
  return row.padEnd(ARENA_WIDTH, ".");
}

/**
 * Pads a small layout with floor ('.') on the right and at the bottom so it
 * fills the Arena. Works for Level grids and Current grids alike. `bottom`
 * rows go on the last rows of the Arena, for tests about the bottom edge.
 * Rows and columns that don't fit throw, so a test notices when the Arena shrinks.
 */
export function arenaGrid(
  layout: readonly string[] = [],
  bottom: readonly string[] = [],
): string[] {
  if (layout.length + bottom.length > ARENA_HEIGHT) {
    throw new Error(
      `layout has ${String(layout.length + bottom.length)} rows, Arena has ${String(ARENA_HEIGHT)}`,
    );
  }
  const bottomStart = ARENA_HEIGHT - bottom.length;
  return Array.from({ length: ARENA_HEIGHT }, (_, y) =>
    fitRow((y >= bottomStart ? bottom[y - bottomStart] : layout[y]) ?? "", y),
  );
}

/** A full-width row of walls with one open cell at `gapX`. */
export function wallRowWithGap(gapX: number): string {
  return "#".repeat(gapX) + "." + "#".repeat(ARENA_WIDTH - gapX - 1);
}

/** A cell one step in from the bottom-right corner, for an Enemy kept out of the way. */
export const FAR_CORNER = Object.freeze({
  x: ARENA_WIDTH - 2,
  y: ARENA_HEIGHT - 2,
});
