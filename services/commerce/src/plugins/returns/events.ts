import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const RETURNS_COMMAND_EVENTS = {
  request_return: "return.requested",
  authorize_return: "return.authorized",
  receive_return: "return.received",
  close_return: "return.closed",
  exchange_order_lines: "order.exchanged",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
