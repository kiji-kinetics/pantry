import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const COLLECTIONS_COMMAND_EVENTS = {
  create_collection: "collection.created",
  update_collection: "collection.updated",
  delete_collection: "collection.deleted",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
