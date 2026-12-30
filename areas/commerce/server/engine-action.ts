import type { CommerceActionRequest } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import { GOVERNED_ACTION_KINDS } from "./governed-action-targets";

const ENGINE_ACTION_KINDS = [
  "publish_cafe_menu",
  "change_menu_price",
  "refund_order",
  "resolve_unplaced_capture",
  "change_checkout_payment_routes",
  "change_checkout_design",
  "stock_operation",
  ...GOVERNED_ACTION_KINDS,
] as const satisfies readonly CommerceActionRequest["kind"][];

export type EngineActionKind = (typeof ENGINE_ACTION_KINDS)[number];

export function isEngineAction<Action extends Readonly<{ kind: string }>>(
  action: Action,
): action is Extract<Action, Readonly<{ kind: EngineActionKind }>> {
  return (ENGINE_ACTION_KINDS as readonly string[]).includes(action.kind);
}
