import {
  commerceCommandInput,
  type CommerceAdminClient,
  type CommerceMediaLibraryV1,
  type CommerceProductMediaV1,
} from "@kiji-kinetics/commerce-client";

type Shop = Readonly<{ client: CommerceAdminClient; merchantId: string }>;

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
      replaced: readonly string[];
    }>
  | Readonly<{
      ok: false;
      code:
        | "photos_changed"
        | "photo_unknown"
        | "photos_refused"
        | "commerce_unavailable"
        | "commerce_unconfirmed";
      reason: string | null;
    }>;

function failed(
  code: Exclude<PhotoArrangement, { ok: true }>["code"],
  reason: string | null = null,
): PhotoArrangement {
  return { ok: false, code, reason };
}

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
