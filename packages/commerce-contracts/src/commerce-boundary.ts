export type CommerceBoundaryResponse =
  | Readonly<{ status: "ok"; value: unknown }>
  | Readonly<{ status: "error"; error: unknown }>;
