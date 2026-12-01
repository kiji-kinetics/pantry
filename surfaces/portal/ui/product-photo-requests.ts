import { parseInventory } from "@kiji-kinetics/commerce-contracts";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import type { ProductPhotoIndex } from "@kiji-kinetics/ui/product-photos";

/** Reads the first photo of each product from the Products read. */
export async function readProductPhotos(
  organisationId: string,
): Promise<ProductPhotoIndex> {
  const data = parseInventory(
    await controlRead(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/inventory`,
    ),
  );
  const byProduct = new Map<string, string>();
  const byInventoryItem = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const product of data.untrackedProducts)
    if (product.image !== null) {
      byProduct.set(product.productId, product.image.url);
      byName.set(product.name.toLowerCase(), product.image.url);
    }
  for (const row of data.rows) {
    if (row.kind !== "product" || row.product.image === null) continue;
    byProduct.set(row.product.productId, row.product.image.url);
    byInventoryItem.set(row.inventoryItemId, row.product.image.url);
    byName.set(row.name.toLowerCase(), row.product.image.url);
  }
  return { byProduct, byInventoryItem, byName };
}
