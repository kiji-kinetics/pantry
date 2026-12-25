import { saleOffers } from "@kiji-kinetics/area-kitchen-contract/server/inventory-overview";
import {
  commerceCommandInput,
  type CommerceAdminClient,
  type CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";

/**
 * The price that buyers pay for one product, as the Products page shows and
 * changes it. The page and the agent use these two functions through the
 * operation `product_price.change` (FND-12).
 */

type ProductPriceRequest = Readonly<{
  productId: string;
  /** Null: the product has one variant on sale. */
  variantId: string | null;
  amountMinor: number;
  /** The revision that a page read. Null: the price of now. */
  expectedOfferRevision: number | null;
}>;

/** One variant of a product with the offer that a storefront shows. */
export type ProductSale = Readonly<{
  productId: string;
  productTitle: string;
  variantId: string;
  variantTitle: string;
  offerId: string;
  offerRevision: number;
  price: Readonly<{ amountMinor: number; currency: string }>;
}>;

type ProductSaleRead =
  | Readonly<{ ok: true; value: ProductSale }>
  | Readonly<{ ok: false; code: "product_not_found" }>
  | Readonly<{
      ok: false;
      code: "product_variant_needed";
      /** Each variant on sale, as `<variantId>: <title>`. */
      variants: readonly string[];
    }>
  | Readonly<{ ok: false; code: "price_changed"; offerRevision: number }>;

/** The variant and the offer that a request names, in the records of now. */
export function readProductSale(
  snapshot: CommerceStockSnapshot,
  request: Omit<ProductPriceRequest, "amountMinor">,
): ProductSaleRead {
  const { resources } = snapshot.commerce;
  const offers = saleOffers(resources);
  const product = resources.products.find(
    (each) => each.id === request.productId && each.status === "active",
  );
  const variants = resources.variants.filter(
    (each) => each.productId === request.productId && offers.has(each.id),
  );
  if (product === undefined || variants.length === 0)
    return { ok: false, code: "product_not_found" };
  const variant =
    request.variantId === null && variants.length === 1
      ? variants[0]
      : variants.find((each) => each.id === request.variantId);
  const offer = variant === undefined ? undefined : offers.get(variant.id);
  if (variant === undefined || offer === undefined)
    return {
      ok: false,
      code: "product_variant_needed",
      variants: variants.map((each) => `${each.id}: ${each.title}`),
    };
  if (
    request.expectedOfferRevision !== null &&
    request.expectedOfferRevision !== offer.revision
  )
    return { ok: false, code: "price_changed", offerRevision: offer.revision };
  return {
    ok: true,
    value: {
      productId: product.id,
      productTitle: product.title,
      variantId: variant.id,
      variantTitle: variant.title,
      offerId: offer.id,
      offerRevision: offer.revision,
      price: {
        amountMinor: Number(offer.price.amountMinor),
        currency: offer.price.currency,
      },
    },
  };
}

type ProductPriceChange =
  | Readonly<{ ok: true; changed: boolean }>
  | Readonly<{
      ok: false;
      code:
        | "price_changed"
        | "price_refused"
        /** Commerce did not answer the write: it possibly happened. */
        | "commerce_unconfirmed";
      /** The reason of the engine, for a refused price. */
      reason: string | null;
    }>;

/**
 * Gives the offer its new price. An offer that has the price already gets no
 * write, so a repeated call changes nothing.
 */
export async function changeProductPrice(
  shop: Readonly<{ client: CommerceAdminClient; merchantId: string }>,
  sale: ProductSale,
  amountMinor: number,
  idempotencyKey: string,
): Promise<ProductPriceChange> {
  if (sale.price.amountMinor === amountMinor)
    return { ok: true, changed: false };
  const updated = await shop.client.updateOffer(
    commerceCommandInput({
      merchantId: shop.merchantId,
      idempotencyKey,
      offerId: sale.offerId,
      expectedOfferRevision: sale.offerRevision,
      changes: {
        price: { amountMinor, currency: sale.price.currency },
      },
    }),
  );
  if (!updated.ok)
    return { ok: false, code: "commerce_unconfirmed", reason: null };
  if (updated.value.outcome !== "rejected") {
    if (updated.value.receipt.merchantId !== shop.merchantId)
      throw new Error("Commerce answered for another merchant");
    return { ok: true, changed: true };
  }
  const { code } = updated.value.error;
  return code === "stale_resource_revision" ||
    code === "stale_merchant_revision" ||
    code === "resource_not_found"
    ? { ok: false, code: "price_changed", reason: null }
    : { ok: false, code: "price_refused", reason: code };
}
