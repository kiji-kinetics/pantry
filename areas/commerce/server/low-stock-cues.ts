/**
 * The low-stock rule of COM-01 over the engine feed (Refactor 19 step 4). A
 * decrease movement that takes the available stock of an item at a location
 * from above the reorder point of an active `threshold` stock policy to the
 * point or below makes one `inventory_low_stock` cue fact. The movement and
 * the position after it come from the same feed delivery; the policies and
 * the item names come from the engine. A second fact needs the stock above
 * the point again first, so no second fact follows until the stock recovers.
 */
import type {
  CommerceAdminClient,
  CommerceDeliveryV1,
  CommerceInventoryItemV1,
  CommerceInventoryMovementV1,
  CommerceInventoryPositionV1,
  CommerceStockPolicyV1,
} from "@kiji-kinetics/commerce-client";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type { CommerceLowStockCueFact } from "./actors/commerce-projection";

type Quantity = Readonly<{ amount: number; scale: number; unit: string }>;

/** The shop's stock policies and items, as the engine has them now. */
export type LowStockRules = Readonly<{
  policies: readonly CommerceStockPolicyV1[];
  items: readonly CommerceInventoryItemV1[];
}>;

type Decrease = Readonly<{
  movement: CommerceInventoryMovementV1;
  quantity: Quantity;
}>;

/** The decrease movements of one delivery, in the order of the delivery. */
export function stockDecreases(
  delivery: CommerceDeliveryV1,
): readonly Decrease[] {
  const decreases: Decrease[] = [];
  for (const observation of delivery.observations) {
    if (
      observation.kind === "inventory_movement" &&
      observation.resource.change.kind === "decrease"
    )
      decreases.push({
        movement: observation.resource,
        quantity: observation.resource.change.quantity,
      });
  }
  return decreases;
}

/** Reads the rules of the shop: one read of each kind for a feed drain. */
export async function readLowStockRules(
  client: CommerceAdminClient,
  merchantId: string,
): Promise<LowStockRules | null> {
  const [foodService, catalog] = await Promise.all([
    client.readFoodServiceSnapshot(merchantId),
    client.readMerchantCatalog(merchantId),
  ]);
  return foodService.ok && catalog.ok
    ? {
        policies: foodService.value.resources.stockPolicies,
        items: catalog.value.resources.inventoryItems,
      }
    : null;
}

/** The low-stock facts of one feed delivery. Ids are Pantry's canonical ids. */
export function lowStockCueFacts(
  input: Readonly<{
    delivery: CommerceDeliveryV1;
    rules: LowStockRules;
    merchantId: string;
  }>,
): readonly CommerceLowStockCueFact[] {
  const decreases = stockDecreases(input.delivery);
  const positions = deliveryPositions(input.delivery);
  const canonical = commerceCanonicalResourceId.bind(null, input.merchantId);
  const facts: CommerceLowStockCueFact[] = [];
  for (const [index, decrease] of decreases.entries()) {
    const { movement } = decrease;
    const position = positions.find(
      (candidate) =>
        candidate.inventoryItemId === movement.inventoryItemId &&
        candidate.locationId === movement.locationId,
    );
    if (position === undefined) continue;
    // The position is the stock after the whole delivery: the later
    // decreases of the same item and location are added back.
    const resulting = laterDecreases(decreases, index).reduce<Quantity | null>(
      (sum, later) =>
        sum === null ? null : addQuantities(sum, later.quantity),
      position.balance.available,
    );
    if (resulting === null) continue;
    const previous = addQuantities(resulting, decrease.quantity);
    const item = input.rules.items.find(
      (candidate) => candidate.id === movement.inventoryItemId,
    );
    if (previous === null || item === undefined) continue;
    for (const policy of input.rules.policies) {
      if (
        policy.inventoryItemId !== movement.inventoryItemId ||
        policy.locationId !== movement.locationId ||
        policy.lifecycle !== "active" ||
        policy.replenishment.kind !== "threshold"
      )
        continue;
      const reorderPoint = policy.replenishment.reorderPoint;
      if (
        compareQuantities(previous, reorderPoint) !== 1 ||
        !isAtOrBelow(resulting, reorderPoint)
      )
        continue;
      facts.push({
        kind: "inventory_low_stock",
        stockPolicyId: canonical(policy.stockPolicyId),
        stockPolicyRevision: policy.revision,
        crossingMovementId: canonical(movement.id),
        inventoryPositionId: canonical(position.id),
        inventoryItemId: canonical(item.id),
        merchantCode: item.merchantCode,
        itemName: item.name,
        available: quantity(resulting),
        reorderPoint: quantity(reorderPoint),
        locationId: canonical(movement.locationId),
      });
    }
  }
  return facts;
}

function deliveryPositions(
  delivery: CommerceDeliveryV1,
): readonly CommerceInventoryPositionV1[] {
  const positions: CommerceInventoryPositionV1[] = [];
  for (const observation of delivery.observations)
    if (observation.kind === "inventory_position")
      positions.push(observation.resource);
  return positions;
}

function laterDecreases(
  decreases: readonly Decrease[],
  index: number,
): readonly Decrease[] {
  const decrease = decreases[index];
  return decrease === undefined
    ? []
    : decreases
        .slice(index + 1)
        .filter(
          (later) =>
            later.movement.inventoryItemId ===
              decrease.movement.inventoryItemId &&
            later.movement.locationId === decrease.movement.locationId,
        );
}

function quantity(value: Quantity): Quantity {
  return { amount: value.amount, scale: value.scale, unit: value.unit };
}

function addQuantities(left: Quantity, right: Quantity): Quantity | null {
  if (left.unit !== right.unit) return null;
  const scale = Math.max(left.scale, right.scale);
  const amount = Number(scaled(left, scale) + scaled(right, scale));
  return Number.isSafeInteger(amount)
    ? { amount, scale, unit: left.unit }
    : null;
}

function compareQuantities(left: Quantity, right: Quantity): number | null {
  if (left.unit !== right.unit) return null;
  const scale = Math.max(left.scale, right.scale);
  const difference = scaled(left, scale) - scaled(right, scale);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

function isAtOrBelow(left: Quantity, right: Quantity): boolean {
  const comparison = compareQuantities(left, right);
  return comparison !== null && comparison <= 0;
}

function scaled(value: Quantity, scale: number): bigint {
  return BigInt(value.amount) * 10n ** BigInt(scale - value.scale);
}
