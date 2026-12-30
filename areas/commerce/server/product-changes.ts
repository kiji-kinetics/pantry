import {
  commerceCommandInput,
  type CommerceAdminClient,
  type CommerceClientResult,
  type CommerceMutationResultV1,
  type CommerceProductV1,
  type CommerceStockSnapshot,
  type CommerceVariantV1,
} from "@kiji-kinetics/commerce-client";

/**
 * The changes of one product that the Products page makes: its name and
 * description, its status and its delete. The page and the agent use these
 * functions through the operations `product.edit`, `product.status_set` and
 * `product.delete` (FND-12). The price has its own module (`product-price`).
 */

type Shop = Readonly<{ client: CommerceAdminClient; merchantId: string }>;

/** A product in the records of now, with the variants that carry its name. */
export type ShopProduct = Readonly<{
  product: CommerceProductV1;
  variants: readonly CommerceVariantV1[];
}>;

type ProductRead =
  | Readonly<{ ok: true; value: ShopProduct }>
  | Readonly<{ ok: false; code: "product_not_found" }>
  | Readonly<{ ok: false; code: "product_changed"; revision: number }>;

/** The product that a request names. `expectedRevision` is what a page read. */
export function readShopProduct(
  snapshot: CommerceStockSnapshot,
  productId: string,
  expectedRevision: number | null,
): ProductRead {
  const { products, variants } = snapshot.commerce.resources;
  const product = products.find((each) => each.id === productId);
  if (product === undefined) return { ok: false, code: "product_not_found" };
  if (expectedRevision !== null && expectedRevision !== product.revision)
    return { ok: false, code: "product_changed", revision: product.revision };
  return {
    ok: true,
    value: {
      product,
      variants: variants.filter((each) => each.productId === productId),
    },
  };
}

export type ProductChange =
  | Readonly<{ ok: true; changed: boolean }>
  | Readonly<{
      ok: false;
      code:
        | "product_changed"
        | "product_not_found"
        | "product_name_taken"
        | "product_refused"
        /** Commerce did not answer the write: it possibly happened. */
        | "commerce_unconfirmed";
      /** The reason of the engine, for a refused change. */
      reason: string | null;
    }>;

type ProductTexts = Readonly<{
  title: string | null;
  description: string | null;
}>;

/** The parts of an edit that differ from the product of now. */
function changedProductTexts(
  { product }: ShopProduct,
  edit: ProductTexts,
): ProductTexts {
  return {
    title: edit.title === product.title ? null : edit.title,
    description:
      edit.description === product.description ? null : edit.description,
  };
}

/**
 * Gives the product its new name and description. A product with one variant
 * shows the name of the variant as its own, so the variant that has the name
 * of the product gets the new name too. The variant comes first: a second run
 * after a lost answer then still finds it. A part that the product has
 * already gets no write.
 */
export async function editProduct(
  shop: Shop,
  current: ShopProduct,
  edit: ProductTexts,
  idempotencyKey: string,
): Promise<ProductChange> {
  const { product, variants } = current;
  const texts = changedProductTexts(current, edit);
  let changed = false;
  if (edit.title !== null) {
    const title = edit.title;
    const carriers = variants.filter(
      (variant) =>
        variant.title === product.title ||
        (variants.length === 1 && variant.title === title),
    );
    for (const variant of carriers) {
      if (variant.title === title) continue;
      const renamed = settle(
        shop,
        await shop.client.updateVariant(
          commerceCommandInput({
            merchantId: shop.merchantId,
            idempotencyKey: `${idempotencyKey}:variant:${variant.id}`,
            variantId: variant.id,
            expectedVariantRevision: variant.revision,
            changes: { title },
          }),
        ),
      );
      if (!renamed.ok) return renamed;
      changed = true;
    }
  }
  if (texts.title === null && texts.description === null)
    return { ok: true, changed };
  return settle(
    shop,
    await shop.client.updateProduct(
      commerceCommandInput({
        merchantId: shop.merchantId,
        idempotencyKey: `${idempotencyKey}:product`,
        productId: product.id,
        expectedProductRevision: product.revision,
        changes: {
          ...(texts.title === null ? {} : { title: texts.title }),
          ...(texts.description === null
            ? {}
            : { description: texts.description }),
        },
      }),
    ),
  );
}

/** Takes the product off sale, or puts it back. The same status writes nothing. */
export async function setProductStatus(
  shop: Shop,
  { product }: ShopProduct,
  status: CommerceProductV1["status"],
  idempotencyKey: string,
): Promise<ProductChange> {
  if (product.status === status) return { ok: true, changed: false };
  return settle(
    shop,
    await shop.client.updateProduct(
      commerceCommandInput({
        merchantId: shop.merchantId,
        idempotencyKey: `${idempotencyKey}:status`,
        productId: product.id,
        expectedProductRevision: product.revision,
        changes: { status },
      }),
    ),
  );
}

/** Deletes the product and its prices. Commerce refuses a product in use. */
export async function deleteProduct(
  shop: Shop,
  { product }: ShopProduct,
  idempotencyKey: string,
): Promise<ProductChange> {
  return settle(
    shop,
    await shop.client.deleteProduct(
      commerceCommandInput({
        merchantId: shop.merchantId,
        idempotencyKey: `${idempotencyKey}:delete`,
        productId: product.id,
        expectedProductRevision: product.revision,
      }),
    ),
  );
}

/** The answer of Commerce to one command, in the words of the operations. */
function settle(
  shop: Shop,
  answer: CommerceClientResult<CommerceMutationResultV1>,
): ProductChange {
  if (!answer.ok)
    return { ok: false, code: "commerce_unconfirmed", reason: null };
  if (answer.value.outcome !== "rejected") {
    if (answer.value.receipt.merchantId !== shop.merchantId)
      throw new Error("Commerce answered for another merchant");
    return { ok: true, changed: true };
  }
  const { error } = answer.value;
  switch (error.code) {
    case "stale_resource_revision":
    case "stale_merchant_revision":
      return { ok: false, code: "product_changed", reason: null };
    case "resource_not_found":
      return { ok: false, code: "product_not_found", reason: null };
    case "resource_already_exists":
      return { ok: false, code: "product_name_taken", reason: null };
    case "product_delete_refused":
      return { ok: false, code: "product_refused", reason: error.reason };
    default:
      return { ok: false, code: "product_refused", reason: error.code };
  }
}
