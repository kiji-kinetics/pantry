import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type {
  CommercePickupQueueV2,
  CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import { selectInventoryConsumptionPlan } from "@kiji-kinetics/commerce-contracts";
import { localDate } from "@kiji-kinetics/contract-schema/time-zone";

export function orderedPiecesOn(
  day: Readonly<{ date: string; timeZone: string }>,
  queue: Pick<CommercePickupQueueV2, "merchantId" | "entries">,
  { consumptionPlans }: Pick<CommerceStockSnapshot, "consumptionPlans">,
): ReadonlyMap<string, number> {
  const pieces = new Map<string, number>();
  for (const order of queue.entries) {
    if (
      order.expectedBy === null ||
      localDate(Date.parse(order.expectedBy), day.timeZone) !== day.date
    )
      continue;
    for (const line of order.lines) {
      if (line.variantId === undefined) continue;
      const plan = selectInventoryConsumptionPlan(
        consumptionPlans,
        line.variantId,
        order.locationId,
      );
      if (plan?.mode.kind !== "direct") continue;
      for (const { inventoryItemId, quantity } of plan.mode.components) {
        const id = commerceCanonicalResourceId(
          queue.merchantId,
          inventoryItemId,
        );
        pieces.set(
          id,
          (pieces.get(id) ?? 0) +
            (line.quantity * quantity.amount) / 10 ** quantity.scale,
        );
      }
    }
  }
  return new Map([...pieces].map(([id, count]) => [id, Math.ceil(count)]));
}
