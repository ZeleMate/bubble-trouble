/** A setting that must be a whole number above zero, or the fallback when it is not one. */
export function positiveIntOr(
  value: number | undefined,
  fallback: number,
): number {
  return value === undefined || !Number.isFinite(value) || value <= 0
    ? fallback
    : Math.max(1, Math.round(value));
}
