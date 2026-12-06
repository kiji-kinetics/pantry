// The one activity of a production session (Refactor 18, step 6). A busy
// activity holds a token: the action that applies its result names the
// token, so an older operation cannot apply or clear a newer one.

import type { StrictUnion } from "@kiji-kinetics/type-utils";

/**
 * `reading`: a file. `opening`: a saved definition or a shared run.
 * `saving`: a definition. `preparing`: a compile, a preview, a review or an
 * acceptance that the session prepares before it shows it.
 */
export type ProductionActivityKind =
  "reading" | "opening" | "saving" | "preparing";

export type ProductionActivity = StrictUnion<
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: ProductionActivityKind; token: string }>
>;

export const IDLE_ACTIVITY: ProductionActivity = { kind: "idle" };

/** The one answer to "the session is busy". */
export function productionBusy(
  session: Readonly<{ activity: ProductionActivity }>,
): boolean {
  return session.activity.kind !== "idle";
}

export function newActivityToken(): string {
  return crypto.randomUUID();
}
