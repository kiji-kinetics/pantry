import type {
  CommerceMerchantCatalogV1,
  CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import { selectInventoryConsumptionPlan } from "@kiji-kinetics/commerce-contracts";

type CountedStock = Pick<
  CommerceStockSnapshot,
  "consumptionPlans" | "usable"
> & {
  readonly resources: Pick<
    CommerceMerchantCatalogV1["resources"],
    "inventoryPositions"
  >;
};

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
