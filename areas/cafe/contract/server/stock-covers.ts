import type {
  CommerceMerchantCatalogV1,
  CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import { selectInventoryConsumptionPlan } from "@kiji-kinetics/commerce-contracts";

/** The counted stock of a shop, from its catalogue or its stock snapshot. */
type CountedStock = Pick<
  CommerceStockSnapshot,
  "consumptionPlans" | "usable"
> & {
  readonly resources: Pick<
    CommerceMerchantCatalogV1["resources"],
    "inventoryPositions"
  >;
};

/**
 * A product with counted stock (a direct plan) is on sale while the usable
 * count of each of its items covers one piece, as the engine's menu checks it.
 * Without this the key of a tray that ran out stays on sale, and the sale
 * fails only at checkout. A recipe product counts no stock here.
 */
export function stockCovers(
  stock: CountedStock,
  variantId: string,
  locationId: string,
): boolean {
  const plan = selectInventoryConsumptionPlan(
    stock.consumptionPlans,
    variantId,
    locationId,
  );
  if (plan?.mode.kind !== "direct") return true;
  return plan.mode.components.every((component) => {
    const position = stock.resources.inventoryPositions.find(
      (candidate) =>
        candidate.inventoryItemId === component.inventoryItemId &&
        candidate.locationId === locationId,
    );
    if (position?.balance.kind !== "accounted") return false;
    const usable =
      stock.usable.find((entry) => entry.positionId === position.id)
        ?.quantity ?? position.balance.available;
    return (
      usable.amount * 10 ** component.quantity.scale >=
      component.quantity.amount * 10 ** usable.scale
    );
  });
}
