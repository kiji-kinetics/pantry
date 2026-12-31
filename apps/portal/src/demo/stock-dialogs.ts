import { stockQuantity } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";
import type {
  InventoryProductionContext,
  InventoryProductionRequest,
  InventoryReceiptContext,
} from "@kiji-kinetics/kitchen-control-api";

import { isRead, ok, operationInput, refused, type DemoArea } from "./answers";
import { LOCATIONS, STOCKED, supplyName } from "./catalogue";
import { localText } from "./language";
import { NEXT_PRODUCTION_STATUS } from "@kiji-kinetics/commerce-contracts/records/lifecycle-states";
import { quantity } from "./generate/stock";
import { openDeliveries } from "./purchasing";
import type { DemoShop } from "./shop";
import { inventory, recipeAmounts } from "./stock";

const UNITS = { g: "gram", ml: "milliliter", each: "each" } as const;
type Quantity = Readonly<{
  amount: number;
  scale: 0;
  unit: (typeof UNITS)[keyof typeof UNITS];
}>;

function wire(text: string | null): Quantity {
  const { value, unit } = stockQuantity(text);
  return {
    amount: value,
    scale: 0,
    unit: UNITS[unit as keyof typeof UNITS] ?? "each",
  };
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
      purchasing: true,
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
      shop.productionRequests.filter(
        (request) => request.itemId === item.inventoryItemId,
      ),
    ),
  };
}

function matchesRequest(
  id: unknown,
  request: InventoryProductionRequest,
): boolean {
  return request.id === id;
}

export const stockDialogsArea: DemoArea = (request) => {
  const update = operationInput(request, "production_request.advance");
  const { productionRequests } = request.shop;
  if (update !== null) {
    const index = productionRequests.findIndex(
      matchesRequest.bind(null, update.requestId),
    );
    const current = productionRequests[index];
    if (current === undefined || current.revision !== update.expectedRevision)
      return refused(
        "request_changed",
        localText("Refresh the request.", "依頼を再読み込みしてください。"),
      );
    const status = NEXT_PRODUCTION_STATUS[current.status];
    if (status === null || status !== update.status)
      return refused(
        "production_request_step",
        localText(
          "Check the request status.",
          "依頼の状態を確認してください。",
        ),
      );
    productionRequests[index] = {
      ...current,
      status,
      revision: current.revision + 1,
    };
    return ok({ outcome: { requestId: current.id, status, changed: true } });
  }
  if (!isRead(request)) return null;
  const position = request.query.get("position");
  switch (request.path) {
    case "/commerce/inventory/deliveries":
      return ok({
        deliveries: {
          kind: "ready",
          purchasing: true,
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
      if (position === null) {
        const id = request.query.get("request");
        const rows =
          id === null
            ? productionRequests
            : productionRequests.filter(matchesRequest.bind(null, id));
        return ok({ demand: demand(rows) });
      }
      const context = productionContext(request.shop, position);
      return context === null ? null : ok({ context });
    }
    default:
      return null;
  }
};
