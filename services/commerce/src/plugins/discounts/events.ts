import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const DISCOUNTS_COMMAND_EVENTS = {
  create_discount: "discount.created",
  deactivate_discount: "discount.updated",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
