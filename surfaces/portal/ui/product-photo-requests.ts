import { parseInventory } from "@kiji-kinetics/commerce-contracts";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import type {
  ProductPhotoIndex,
  ShopProduct,
} from "@kiji-kinetics/ui/product-photos";

function oneRecord(
  known: ShopProduct | undefined,
  product: ShopProduct,
): ShopProduct {
  return known === undefined
    ? product
    : {
        name: known.name,
        photo: known.photo ?? product.photo,
        inventoryItemId:
          known.inventoryItemId === product.inventoryItemId
            ? known.inventoryItemId
            : null,
      };
}

export async function readProductPhotos(
  organisationId: string,
): Promise<ProductPhotoIndex> {
  const data = parseInventory(
    await controlRead(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/inventory`,
    ),
  );
  const byRecord = new Map<string, ShopProduct>();
  const byName = new Map<string, string>();
  const add = (product: ShopProduct, ids: readonly string[]): void => {
    for (const id of ids)
      byRecord.set(id, oneRecord(byRecord.get(id), product));
    if (product.photo !== null)
      byName.set(product.name.toLowerCase(), product.photo);
  };
  for (const product of data.untrackedProducts)
    add(
      {
        name: product.name,
        photo: product.image?.url ?? null,
        inventoryItemId: null,
      },
      [product.productId, product.variantId],
    );
  for (const { kind, name, inventoryItemId, product } of data.rows) {
    if (kind === "supply") continue;
    add({ name, photo: product?.image?.url ?? null, inventoryItemId }, [
      inventoryItemId,
      ...(product === null ? [] : [product.productId, product.variantId]),
    ]);
  }
  return { byRecord, byName };
}
