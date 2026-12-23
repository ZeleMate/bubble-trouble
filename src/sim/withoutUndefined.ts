/** `T`, where an optional field is either there or not, but never `undefined`. */
export type WithoutUndefined<T> = T extends object
  ? { [K in keyof T]: WithoutUndefined<Exclude<T[K], undefined>> }
  : T;

/**
 * Copy plain data without the fields that are `undefined`. Zod keeps such fields, but our
 * types do not allow them. Only for parsed data: it goes as deep as the data does.
 */
export function withoutUndefined<T>(data: T): WithoutUndefined<T> {
  const copy = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(copy);
    }
    if (typeof value !== "object" || value === null) {
      return value;
    }
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, field]) => field !== undefined)
        .map(([key, field]) => [key, copy(field)]),
    );
  };
  return copy(data) as WithoutUndefined<T>;
}
