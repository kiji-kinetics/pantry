import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const CUSTOMERS_COMMAND_EVENTS = {
  create_customer: "customer.created",
  update_customer: "customer.updated",
  erase_customer: "customer.erased",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
