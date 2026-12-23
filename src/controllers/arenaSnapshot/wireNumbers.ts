import { z } from "zod";

/** Counts, Ticks, points and ids: whole and never negative. */
export const CountSchema = z.number().int().min(0);
/** A position in tiles, which may lie between two tiles. */
export const CoordSchema = z.number();

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

export function toCount(value: number): number {
  return Math.max(0, Math.round(finite(value)));
}

export function toCountOrNull(value: number | undefined): number | null {
  return value === undefined ? null : toCount(value);
}

/** Three decimals are plenty for a model, and keep the prompt short. */
export function toCoord(value: number): number {
  const rounded = Math.round(finite(value) * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

/** The nearest tile inside an Arena that is `size` tiles long. */
export function toTile(value: number, size: number): number {
  return Math.max(0, Math.min(size - 1, Math.round(finite(value))));
}
