import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const STORED_VALUE_COMMAND_EVENTS = {
  issue_gift_card: "gift_card.created",
  credit_store_credit: "store_credit.credited",
  disable_stored_value_account: "stored_value_account.disabled",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
