import type { CostsOverview } from "@kiji-kinetics/kitchen-control-api";
import type { CostsSheetTab } from "@kiji-kinetics/costs-sheet-crdt";

type CostsAddressView =
  | Readonly<{ tab: "supplies"; selectedSupplyItemId: string; lotsOpen: true }>
  | Readonly<{ tab: "recipes"; recipesView: "one"; selectedProductId: string }>;

export function costsViewFromAddress(
  overview: CostsOverview,
  search: string,
): (CostsAddressView & Readonly<{ tab: CostsSheetTab }>) | null {
  const parameters = new URLSearchParams(search);
  const item = parameters.get("inventoryItem");
  if (
    item !== null &&
    overview.items.some(
      (supply) => supply.id === item && supply.category !== "finished_good",
    )
  )
    return { tab: "supplies", selectedSupplyItemId: item, lotsOpen: true };
  const recipe = parameters.get("recipe");
  const product =
    recipe === null
      ? undefined
      : overview.products.find((candidate) => candidate.recipeId === recipe);
  return product === undefined
    ? null
    : {
        tab: "recipes",
        recipesView: "one",
        selectedProductId: product.productId,
      };
}

export function recordHref(
  href: string,
  parameter: "inventoryItem" | "recipe",
  id: string | null | undefined,
): string {
  return id === null || id === undefined
    ? href
    : `${href}?${parameter}=${encodeURIComponent(id)}`;
}
