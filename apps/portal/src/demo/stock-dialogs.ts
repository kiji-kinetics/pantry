import { stockQuantity } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";
import type {
  InventoryProductionContext,
  InventoryProductionRequest,
  InventoryReceiptContext,
} from "@kiji-kinetics/kitchen-control-api";

import { isRead, notSaved, ok, type DemoArea } from "./answers";
import { LOCATIONS, STOCKED, supplyName } from "./catalogue";
import { DAY, iso } from "./clock";
import { quantity } from "./generate/stock";
import { openDeliveries } from "./purchasing";
import type { DemoShop } from "./shop";
import { inventory, recipeAmounts } from "./stock";

/*
 * What the stock drawer and its dialogs read of one position: the receipt,
 * the count and the production request. The Stock timeline and the
 * Production requests tab read the lists of this file too.
 */
const UNITS = { g: "gram", ml: "milliliter", each: "each" } as const;
type Quantity = Readonly<{
  amount: number;
  scale: 0;
  unit: (typeof UNITS)[keyof typeof UNITS];
}>;

/** The quantity that a stock row shows as text, as the server sends it. */
function wire(text: string | null): Quantity {
  const { value, unit } = stockQuantity(text);
  return {
    amount: value,
    scale: 0,
    unit: UNITS[unit as keyof typeof UNITS] ?? "each",
  };
}

/** The requests that the kitchen has for tomorrow. */
function productionRequests(): readonly InventoryProductionRequest[] {
  return (
    [
      ["hotcake_financier", 12, "requested"],
      ["pie_steak_pepper", 24, "accepted"],
      ["financier_maple", 96, "scheduled"],
    ] as const
  ).flatMap(([slug, pieces, status]) => {
    const item = STOCKED.find((found) => found.slug === slug);
    return item === undefined
      ? []
      : [
          {
            id: `production_request_${slug}`,
            revision: 1,
            itemId: item.inventoryItemId,
            name: item.title,
            locationId: LOCATIONS.shop.id,
            locationName: LOCATIONS.shop.name,
            recipeId: item.recipeId,
            recipeRevision: 1,
            quantity: { amount: pieces, scale: 0, unit: "each" },
            neededBy: iso(Date.now() + DAY),
            status,
            batches: [],
          },
        ];
  });
}

function demand(
  requests: readonly InventoryProductionRequest[],
): InventoryProductionContext["demand"] {
  return {
    kind: "ready",
    listRevision: 3,
    merchantRevision: 174,
    requests,
    invalidRequests: [],
    nextCursor: null,
  };
}

/** A receipt is for a supply; a count is for each position. */
function positionContext(
  shop: DemoShop,
  positionId: string | null,
  purpose: "receipt" | "count",
): InventoryReceiptContext | null {
  const row = inventory(shop).rows.find(
    (found) =>
      found.positionId === positionId &&
      (purpose === "count" || found.kind === "supply"),
  );
  if (row === undefined || row.positionId === null || row.locationId === null)
    return null;
  const onHand = wire(row.onHand ?? row.target);
  return {
    merchantRevision: 174,
    inventoryItemId: row.inventoryItemId,
    inventoryItemRevision: 1,
    inventoryPositionId: row.positionId,
    inventoryPositionRevision: 1,
    locationId: row.locationId,
    itemName: row.name,
    locationName: row.location,
    unit: onHand.unit,
    tracking:
      row.lots.length === 0
        ? { kind: "aggregate" }
        : { kind: "lot_tracked", expiry: "optional" },
    onHand: row.onHand,
    available: row.available ?? quantity(0, onHand.unit),
    allocated: row.allocated,
    onHandQuantity: row.onHand === null ? null : onHand,
    lots: row.lots
      .filter((lot) => lot.status === "available")
      .map((lot) => ({
        id: lot.id,
        revision: 1,
        code: lot.code,
        quantity: { ...wire(lot.remaining), unit: onHand.unit },
      })),
    purchases: {
      kind: "ready",
      entries: openDeliveries()
        .filter(
          (delivery) =>
            delivery.inventoryItemId === row.inventoryItemId &&
            delivery.locationId === row.locationId,
        )
        .map(({ id, supplier, required, received }) => ({
          id,
          revision: 1,
          supplier,
          required,
          received,
        })),
    },
  };
}

/** The recipe of a product, with what the shop holds of each ingredient. */
function productionContext(
  shop: DemoShop,
  positionId: string | null,
): InventoryProductionContext | null {
  const item = STOCKED.find((found) => found.positionId === positionId);
  if (item === undefined) return null;
  const { rows } = inventory(shop);
  const { makes, inputs } = recipeAmounts(item);
  const recipe = {
    id: item.recipeId,
    revision: 1,
    name: item.title,
    yield: { amount: makes, scale: 0, unit: "each" as const },
    inputs: inputs.map(({ ingredient, quantity: used }) => {
      const held = rows.find(
        (row) =>
          row.inventoryItemId === ingredient.inventoryItemId &&
          row.locationId === LOCATIONS.shop.id,
      )?.available;
      return {
        name: supplyName(ingredient),
        // A request counts a box or a bag in whole units.
        quantity:
          used.unit === "each"
            ? {
                amount: Math.max(1, Math.round(used.amount / 1_000)),
                scale: 0,
                unit: used.unit,
              }
            : used,
        available: held === undefined || held === null ? null : wire(held),
      };
    }),
  };
  return {
    merchantRevision: 174,
    inventoryItemId: item.inventoryItemId,
    inventoryPositionId: item.positionId,
    inventoryPositionRevision: 1,
    locationId: LOCATIONS.shop.id,
    itemName: item.title,
    recipes: [recipe],
    linkableRecipes: [],
    demand: demand(
      productionRequests().filter(
        (request) => request.itemId === item.inventoryItemId,
      ),
    ),
  };
}

/**
 * The refusal of a stock count or a delivery. The dialog keeps a change that
 * has no engine result as "unknown", so the demo gives a refused command.
 */
const STOCK_NOT_SAVED = notSaved({
  result: {
    outcome: "rejected",
    error: { code: "invalid_command", field: "demo" },
  },
});

export const stockDialogsArea: DemoArea = (request) => {
  if (!isRead(request))
    return request.path === "/commerce/inventory/reconciliations" ||
      request.path === "/commerce/inventory/receipts"
      ? STOCK_NOT_SAVED
      : null;
  const position = request.query.get("position");
  switch (request.path) {
    case "/commerce/inventory/deliveries":
      return ok({
        deliveries: {
          kind: "ready",
          entries: openDeliveries(),
          truncated: false,
        },
      });
    case "/commerce/inventory/receipts":
    case "/commerce/inventory/reconciliations": {
      const context = positionContext(
        request.shop,
        position,
        request.path.endsWith("/receipts") ? "receipt" : "count",
      );
      return context === null ? null : ok({ context });
    }
    case "/commerce/inventory/production-requests": {
      if (position === null)
        return ok({ demand: demand(productionRequests()) });
      const context = productionContext(request.shop, position);
      return context === null ? null : ok({ context });
    }
    default:
      return null;
  }
};
