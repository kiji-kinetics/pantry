/**
 * Plan 78: the `{status, value}` or `{status, error}` value that a commerce
 * Wasm export writes. TypeScript ports return the same value, so a caller can
 * take either result and compare the two.
 */
export type CommerceBoundaryResponse =
  | Readonly<{ status: "ok"; value: unknown }>
  | Readonly<{ status: "error"; error: unknown }>;
