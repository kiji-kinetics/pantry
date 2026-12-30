import {
  commerceCommandInput,
  type CommerceAdminClient,
  type CommerceMediaLibraryV1,
  type CommerceProductMediaV1,
} from "@kiji-kinetics/commerce-client";

/**
 * The photos of one product in the order that buyers see: the first one is
 * the picture of the product in the shop. The product page and the agent use
 * these functions through the read `product_photos.read` and the operation
 * `product_photos.arrange` (FND-12).
 */

type Shop = Readonly<{ client: CommerceAdminClient; merchantId: string }>;

/** The photos of a product in the library. A product with none has revision 0. */
export function productPhotos(
  library: CommerceMediaLibraryV1,
  productId: string,
): CommerceProductMediaV1 {
  return (
    library.products.find((product) => product.productId === productId) ?? {
      productId,
      revision: 0,
      media: [],
    }
  );
}

type PhotoArrangement =
  | Readonly<{
      ok: true;
      changed: boolean;
      /** The photos before the change, in their order. */
      replaced: readonly string[];
    }>
  | Readonly<{
      ok: false;
      code:
        | "photos_changed"
        | "photo_unknown"
        | "photos_refused"
        /** Commerce did not answer the read: nothing changed. */
        | "commerce_unavailable"
        /** Commerce did not answer the write: it possibly happened. */
        | "commerce_unconfirmed";
      /** The reason of the engine, for a refused change. */
      reason: string | null;
    }>;

function failed(
  code: Exclude<PhotoArrangement, { ok: true }>["code"],
  reason: string | null = null,
): PhotoArrangement {
  return { ok: false, code, reason };
}

/**
 * Gives the photos of a product a new order. A photo that the list leaves
 * out is no longer a photo of the product; it stays in the library. A photo
 * of the library that the list adds shows for each variant, and a photo of
 * the product keeps its variants. `expectedRevision` is what a page read.
 * An order that the product has already gets no write.
 */
export async function arrangeProductPhotos(
  shop: Shop,
  input: Readonly<{
    productId: string;
    mediaIds: readonly string[];
    expectedRevision: number | null;
  }>,
  idempotencyKey: string,
): Promise<PhotoArrangement> {
  const library = await shop.client.listMedia(shop.merchantId);
  if (!library.ok) return failed("commerce_unavailable");
  const current = productPhotos(library.value, input.productId);
  const replaced = current.media.map((item) => item.mediaId);
  if (
    replaced.length === input.mediaIds.length &&
    replaced.every((mediaId, index) => mediaId === input.mediaIds[index])
  )
    return { ok: true, changed: false, replaced };
  if (
    input.expectedRevision !== null &&
    input.expectedRevision !== current.revision
  )
    return failed("photos_changed");
  const items = new Map(current.media.map((item) => [item.mediaId, item]));
  const known = new Set(library.value.media.map((item) => item.id));
  const media = [];
  for (const mediaId of input.mediaIds) {
    const item =
      items.get(mediaId) ??
      (known.has(mediaId) ? { mediaId, variantIds: [] } : undefined);
    if (item === undefined) return failed("photo_unknown");
    media.push(item);
  }
  const set = await shop.client.setProductMedia(
    commerceCommandInput({
      merchantId: shop.merchantId,
      idempotencyKey: `${idempotencyKey}:product`,
      productId: input.productId,
      expectedRevision: current.revision,
      media,
    }),
  );
  if (!set.ok)
    return set.error.kind === "rejected"
      ? failed("photos_refused", set.error.error.code)
      : failed("commerce_unconfirmed");
  if (set.value.outcome === "rejected")
    return failed("photos_refused", set.value.error.code);
  if (set.value.receipt.merchantId !== shop.merchantId)
    return failed("commerce_unconfirmed");
  return { ok: true, changed: true, replaced };
}
