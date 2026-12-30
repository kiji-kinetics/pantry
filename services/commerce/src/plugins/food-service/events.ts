import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const FOOD_SERVICE_COMMAND_EVENTS = {
  close_shop_day: "shop_day.closed",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
