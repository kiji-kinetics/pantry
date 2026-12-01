// The governed actions on a record that only the built-in engine keeps: a
// plugin, a menu, a refund, a checkout profile, a webhook and the like. Such
// an action has no commerce projection: the commerce system is its authority,
// and the engine checks the revision that the approval signed.
import type { CommerceActionRequest } from "@kiji-kinetics/area-commerce-contract/server/action-requests";

const ENGINE_ACTION_KINDS = [
  "install_merchant_plugin",
  "publish_cafe_menu",
  "change_menu_price",
  "refund_order",
  "resolve_unplaced_capture",
  "change_checkout_payment_routes",
  "change_webhook_subscription",
  "change_storefront_site_origins",
  "stock_operation",
] as const satisfies readonly CommerceActionRequest["kind"][];

export type EngineActionKind = (typeof ENGINE_ACTION_KINDS)[number];

export function isEngineAction<Action extends Readonly<{ kind: string }>>(
  action: Action,
): action is Extract<Action, Readonly<{ kind: EngineActionKind }>> {
  return (ENGINE_ACTION_KINDS as readonly string[]).includes(action.kind);
}
