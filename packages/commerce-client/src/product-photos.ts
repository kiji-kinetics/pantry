// The first photo of each product, from image files that the shop already
// has. A shop setup runs this after it makes the products: a product with no
// photo gets its file as one image for every variant, and a product that has
// a photo keeps it, so a second run changes nothing. The Portal's product
// page stays the place where staff add, reorder and remove photos.
import type { CommerceAdminClient } from "./admin-client.ts";
import type { CommerceClientResult } from "./mutations.ts";
import type { CommerceMediaContentType } from "./media.ts";

export type ProductPhotoFile = Readonly<{
  productId: string;
  /** The media record that keeps the image, such as `media_patisserie_<slug>`. */
  mediaId: string;
  altText: string;
  contentType: CommerceMediaContentType;
  bytes: Uint8Array;
}>;

type ProductPhotoSetup = Readonly<{
  /** Products that had no photo and now show their file. */
  attached: readonly string[];
  /** Products that already had a photo; nothing changed for them. */
  kept: readonly string[];
  /** Products that got no photo, each with the reason. */
  refused: readonly Readonly<{ productId: string; reason: string }>[];
}>;

/**
 * Gives each product of `photos` that has no photo its file. One product
 * that fails does not stop the others; `refused` names it.
 */
export async function attachFirstProductPhotos(
  client: CommerceAdminClient,
  merchantId: string,
  photos: readonly ProductPhotoFile[],
): Promise<CommerceClientResult<ProductPhotoSetup>> {
  const library = await client.listMedia(merchantId);
  if (!library.ok) return library;
  const shown = new Map(
    library.value.products.map((product) => [product.productId, product]),
  );
  const records = new Map(
    library.value.media.map((media) => [media.id, media.sha256]),
  );
  const attached: string[] = [];
  const kept: string[] = [];
  const refused: { productId: string; reason: string }[] = [];

  for (const photo of photos) {
    const current = shown.get(photo.productId);
    if (current !== undefined && current.media.length > 0) {
      kept.push(photo.productId);
      continue;
    }
    const reason = await attachOne(
      client,
      merchantId,
      photo,
      current?.revision ?? 0,
      records,
    );
    if (reason === null) attached.push(photo.productId);
    else refused.push({ productId: photo.productId, reason });
  }
  return { ok: true, value: { attached, kept, refused } };
}

/** Stores one image and shows it on its product; the answer is the refusal. */
async function attachOne(
  client: CommerceAdminClient,
  merchantId: string,
  photo: ProductPhotoFile,
  expectedRevision: number,
  records: Map<string, string>,
): Promise<string | null> {
  const upload = await client.uploadMedia(
    merchantId,
    photo.bytes,
    photo.contentType,
  );
  if (!upload.ok) return failureText(upload.error);
  const recorded = records.get(photo.mediaId);
  if (recorded !== undefined && recorded !== upload.value.sha256)
    return `${photo.mediaId} keeps a different image`;
  if (recorded === undefined) {
    const created = await client.createMedia({
      merchantId,
      idempotencyKey: `product_photo_setup:create:${photo.mediaId}`,
      mediaId: photo.mediaId,
      sha256: upload.value.sha256,
      altText: photo.altText,
    });
    if (!created.ok) return failureText(created.error);
    if (created.value.outcome === "rejected")
      return JSON.stringify(created.value.error);
    records.set(photo.mediaId, upload.value.sha256);
  }
  const set = await client.setProductMedia({
    merchantId,
    idempotencyKey: `product_photo_setup:set:${photo.productId}:${expectedRevision}`,
    productId: photo.productId,
    expectedRevision,
    media: [{ mediaId: photo.mediaId, variantIds: [] }],
  });
  if (!set.ok) return failureText(set.error);
  return set.value.outcome === "rejected"
    ? JSON.stringify(set.value.error)
    : null;
}

function failureText(error: Readonly<{ kind: string; message: string }>): string {
  return `${error.kind}: ${error.message}`;
}
