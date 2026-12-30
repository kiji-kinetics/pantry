import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";

export const MEDIA_COMMAND_EVENTS = {
  create_media: "media.created",
  update_media: "media.updated",
  delete_media: "media.deleted",
  set_product_media: "product.media_updated",
} as const satisfies Partial<
  Record<CommerceMutationReceiptV1["commandKind"], string>
>;
