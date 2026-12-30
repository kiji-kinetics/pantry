import type { StrictUnion } from "@kiji-kinetics/type-utils";

export type ProductionActivityKind =
  "reading" | "opening" | "saving" | "preparing";

export type ProductionActivity = StrictUnion<
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: ProductionActivityKind; token: string }>
>;

export const IDLE_ACTIVITY: ProductionActivity = { kind: "idle" };

export function productionBusy(
  session: Readonly<{ activity: ProductionActivity }>,
): boolean {
  return session.activity.kind !== "idle";
}

export function newActivityToken(): string {
  return crypto.randomUUID();
}
