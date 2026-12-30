import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const MARKETS_COMMAND_EVENTS = {
  create_market: "market.created",
  update_market: "market.updated",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
