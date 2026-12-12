// This built-in plugin's events: the kind that each of its commands gives in
// the event feed, which takes them from the plugin's index.ts. The other
// kitchen commands are not in the feed.
import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const FOOD_SERVICE_COMMAND_EVENTS = {
  close_shop_day: "shop_day.closed",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
