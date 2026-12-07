/**
 * node:sqlite rows have a null prototype, which React's server→client
 * serialization rejects. Convert to plain JSON-safe objects at the boundary.
 */
export function plain<T>(value: T): T {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}
