/** Limit to 0..1. NaN counts as 0. */
export function clamp01(value: number): number {
  return value > 0 ? Math.min(1, value) : 0;
}

/** Round to a whole colour channel value, 0..255. */
export function clampByte(value: number): number {
  return value > 0 ? Math.min(255, Math.round(value)) : 0;
}

/** Hermite step from 0 at `a` to 1 at `b`; `a` may be greater than `b`. */
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
