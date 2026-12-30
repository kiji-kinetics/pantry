import {
  commerceCommandInput,
  type CommerceAdminClient,
  type CommerceClientResult,
  type CommerceMutationResultV1,
  type CommerceProductV1,
  type CommerceStockSnapshot,
  type CommerceVariantV1,
} from "@kiji-kinetics/commerce-client";

type Shop = Readonly<{ client: CommerceAdminClient; merchantId: string }>;

export type ShopProduct = Readonly<{
  product: CommerceProductV1;
  variants: readonly CommerceVariantV1[];
}>;

type ProductRead =
  | Readonly<{ ok: true; value: ShopProduct }>
  | Readonly<{ ok: false; code: "product_not_found" }>
  | Readonly<{ ok: false; code: "product_changed"; revision: number }>;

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
        | "commerce_unconfirmed";
      reason: string | null;
    }>;

type ProductTexts = Readonly<{
  title: string | null;
  description: string | null;
}>;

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
