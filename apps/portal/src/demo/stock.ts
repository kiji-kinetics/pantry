import type {
  InventoryData,
  StockRow,
  StockStatus,
} from "@kiji-kinetics/commerce-contracts";

import { isRead, ok, type DemoArea } from "./answers";
import {
  ITEMS,
  STOCKED,
  SUPPLIES,
  type DemoItem,
  type DemoSupply,
} from "./catalogue";
import { DAY, HOUR, iso } from "./clock";
import { salesBetween } from "./sales";
import type { DemoShop } from "./shop";
import { ORGANISATION_ID } from "./workspace";

/* Stock, recipes, costs and production requests of the demo shop. */

const LOCATION = { id: "location_cafe", name: "Shop" } as const;

/** What the finished goods rows call an item that is below its level. */
function productStatus(item: DemoItem, counter: number): StockStatus {
  if (counter === 0) return "out";
  return counter <= Math.floor((item.level ?? 0) / 4) ? "low" : "healthy";
}

function productLink(item: DemoItem) {
  return {
    productId: item.productId,
    productTitle: item.title,
    productRevision: 1,
    deleteBlock: "on_menu" as const,
    variantId: item.variantId,
    variantTitle: "Default",
    variantRevision: 1,
    offerId: item.offerId,
    offerRevision: 1,
    price: { amountMinor: item.priceMinor, currency: "JPY" },
    description: item.item.description,
    image: item.image,
    photos: {
      revision: 1,
      items: [{ mediaId: `media_${item.slug}`, ...item.image }],
    },
  };
}

function productRow(shop: DemoShop, item: DemoItem): StockRow {
  const counter = shop.counter(item);
  const bake = shop.handRecords.find(
    (record) => record.inventoryItemId === item.inventoryItemId,
  );
  const bakedAt = bake?.recordedAt ?? shop.dayStart + 7 * HOUR;
  return {
    id: `stock_${item.slug}`,
    inventoryItemId: item.inventoryItemId,
    positionId: item.positionId,
    recipeCount: 1,
    locationId: LOCATION.id,
    name: item.title,
    location: LOCATION.name,
    onHand: pieces(counter),
    allocated: pieces(0),
    available: pieces(counter),
    reorderPoint: pieces(Math.floor((item.level ?? 0) / 4)),
    target: pieces(item.level ?? 0),
    status: productStatus(item, counter),
    lots: [
      {
        id: `lot_${item.slug}`,
        code: `B-${item.slug.slice(-5).toUpperCase()}`,
        remaining: pieces(counter),
        expiresAt: iso(shop.dayStart + 2 * DAY),
        status: "available",
      },
    ],
    movements: [
      {
        id: `movement_${item.slug}`,
        direction: "increase",
        quantity: pieces(bake?.goodPieces ?? item.level ?? 0),
        reason: "production_output",
        occurredAt: iso(bakedAt),
      },
    ],
    reservations: [],
    kind: "product",
    category: "finished_good",
    product: productLink(item),
  };
}

const UNIT_LABEL = { gram: "g", milliliter: "ml", each: "each" } as const;

/** A quantity with its unit, as the stock read of the server writes it. */
function amount(supply: DemoSupply, value: number): string {
  return `${value.toLocaleString("en-US")} ${UNIT_LABEL[supply.supply.unit]}`;
}

function pieces(count: number): string {
  return `${count.toLocaleString("en-US")} each`;
}

function supplyRow(entry: DemoSupply): StockRow {
  const { supply } = entry;
  const available = amount(entry, entry.available);
  return {
    id: `stock_${supply.inventoryItemId}`,
    inventoryItemId: supply.inventoryItemId,
    positionId: `position_${supply.inventoryItemId}`,
    recipeCount: usesOf(supply.inventoryItemId),
    locationId: LOCATION.id,
    name: supply.name,
    location: LOCATION.name,
    onHand: available,
    allocated: amount(entry, 0),
    available,
    reorderPoint: amount(entry, entry.reorderPoint),
    target: amount(entry, entry.target),
    status: entry.status,
    lots:
      entry.expiresInDays === null
        ? []
        : [
            {
              id: `lot_${supply.inventoryItemId}`,
              code: `L-${supply.merchantCode.slice(0, 6)}-1`,
              remaining: available,
              expiresAt: iso(Date.now() + entry.expiresInDays * DAY),
              status: "available",
            },
          ],
    movements: [
      {
        id: `movement_${supply.inventoryItemId}`,
        direction: "increase",
        quantity: amount(entry, entry.target),
        reason: "purchase_receipt",
        occurredAt: iso(Date.now() - 2 * DAY),
      },
    ],
    reservations: [],
    kind: "supply",
    category: supply.category,
    product: null,
  };
}

function usesOf(inventoryItemId: string): number {
  return ITEMS.filter(({ item }) =>
    item.supply.inputs.some(
      (input) => input.ingredient.inventoryItemId === inventoryItemId,
    ),
  ).length;
}

function inventory(shop: DemoShop): InventoryData {
  return {
    rows: [
      ...SUPPLIES.map(supplyRow),
      ...STOCKED.map((i) => productRow(shop, i)),
    ],
    untrackedProducts: ITEMS.filter((item) => !item.stocked).map((item) => ({
      ...productLink(item),
      name: item.title,
      madeToOrder: true,
    })),
    archivedProducts: [],
  };
}

/** The shop bakes small trays, so that little of a day's bake stays unsold. */
function trayPieces(item: DemoItem): number {
  if (item.slug === "hotcake_financier") return 1;
  return item.slug.startsWith("financier_") ? 6 : 2;
}

function recipe(item: DemoItem): object {
  const { supply } = item.item;
  const batch = supply.kind === "stocked" ? supply.batchYield : 1;
  const makes =
    supply.kind === "stocked" ? Math.min(trayPieces(item), batch) : 1;
  const observedAt = iso(Date.now() - 20 * DAY);
  return {
    provenance: {
      organisationId: ORGANISATION_ID,
      integrationAccountId: "intacc_commerce",
      source: "commerce",
      resourceType: "recipe_revision",
      resourceId: item.recipeId,
      revision: 1,
      occurredAt: observedAt,
      observedAt,
    },
    recipeId: item.recipeId,
    revision: 1,
    name: item.title,
    inputs: item.item.supply.inputs.map((input) => ({
      inventoryItemId: input.ingredient.inventoryItemId,
      quantity: {
        amount: Math.round((input.amount * 1_000 * makes) / batch),
        scale: 3,
        unit: input.ingredient.unit,
      },
    })),
    output:
      item.item.supply.kind === "stocked"
        ? {
            kind: "stocked",
            inventoryItemId: item.inventoryItemId,
            yieldQuantity: { amount: makes, scale: 0, unit: "each" },
          }
        : { kind: "immediate" },
    lifecycle: { state: "active", activeAt: observedAt },
  };
}

function recipeCollection(): object {
  return {
    merchantRevision: 174,
    recipes: ITEMS.map(recipe),
    items: [
      ...SUPPLIES.map(({ supply }) => ({
        id: supply.inventoryItemId,
        name: supply.name,
        baseUnit: supply.unit,
        lifecycle: "active",
      })),
      ...STOCKED.map((item) => ({
        id: item.inventoryItemId,
        name: item.title,
        baseUnit: "each",
        lifecycle: "active",
      })),
    ],
  };
}

/** The pieces of each item that the shop sold on each of the last 28 days. */
function unitsByWeekday(): ReadonlyMap<string, readonly number[]> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = today.getTime();
  const units = new Map<string, number[]>();
  for (const sale of salesBetween(end - 28 * DAY, end, [])) {
    const weekday = (new Date(sale.at).getDay() + 6) % 7;
    for (const line of sale.lines) {
      const week = units.get(line.item.slug) ?? [0, 0, 0, 0, 0, 0, 0];
      week[weekday] = (week[weekday] ?? 0) + line.quantity / 4;
      units.set(line.item.slug, week);
    }
  }
  return units;
}

function costsOverview(): object {
  const units = unitsByWeekday();
  const week = (item: DemoItem): readonly number[] =>
    (units.get(item.slug) ?? [1, 1, 1, 1, 1, 1, 1]).map((count) =>
      Math.max(1, Math.round(count)),
    );
  const daily = (item: DemoItem): number =>
    Math.round(week(item).reduce((sum, count) => sum + count, 0) / 7);
  const produced = STOCKED.reduce((sum, item) => sum + daily(item) * 30, 0);
  return {
    merchantRevision: 174,
    currency: "JPY",
    canEditPrices: true,
    defaultIncludedTaxBps: 800,
    includedTaxSource: "checkout_profile",
    recipes: ITEMS.map(recipe),
    items: SUPPLIES.map(({ supply, available, supplierId }) => ({
      id: supply.inventoryItemId,
      merchantCode: supply.merchantCode,
      name: supply.name,
      category: supply.category,
      baseUnit: supply.unit,
      lifecycle: "active",
      costTerms: {
        entryId: `cost_${supply.inventoryItemId}`,
        entryRevision: 1,
        currency: supply.costTerms.currency,
        packQuantity: supply.costTerms.packQuantity,
        packUnit: supply.costTerms.packUnit,
        packPriceMinor: supply.costTerms.packPriceMinor,
        supplierId,
        bulkTier: supply.costTerms.bulkTier,
        notes: supply.costTerms.notes,
      },
      onHandQuantity: available,
    })),
    products: ITEMS.map((item) => ({
      productId: item.productId,
      productTitle: item.title,
      productType: item.stocked ? "Baked goods" : "Drinks",
      variantId: item.variantId,
      variantTitle: "Default",
      offerId: item.offerId,
      offerRevision: 1,
      priceMinor: item.priceMinor,
      currency: "JPY",
      fulfillmentKind: item.stocked ? "stocked" : "prepared",
      recipeId: item.recipeId,
      finishedGoodItemId: item.stocked ? item.inventoryItemId : null,
      directPackagingInputs: [],
      defaultDailyUnits: daily(item),
      imageUrl: item.image.url,
    })),
    measuredWaste: {
      windowDays: 30,
      stockedUnitsProduced: produced,
      stockedUnitsWasted: Math.round(produced * 0.035),
      measuredShelfWastePct: 3.5,
      plannedBatchUnits: produced,
      actualBatchUnits: Math.round(produced * 0.985),
      measuredBatchRejectPct: 1.5,
      supplyLossMovementsCount: 4,
    },
    costPlan: {
      revision: 4,
      dailyLaborMinor: 32_000,
      dailyRentMinor: 9_000,
      products: ITEMS.map((item) => ({
        productId: item.productId,
        weekUnits: week(item),
        spoilBps: item.stocked ? 350 : 0,
      })),
    },
    lots: [],
  };
}

function productionDemand(): object {
  const requests = (
    [
      ["hotcake_financier", 12, "requested"],
      ["pie_steak_pepper", 24, "accepted"],
      ["financier_maple", 96, "scheduled"],
    ] as const
  ).flatMap(([slug, quantity, status]) => {
    const item = STOCKED.find((found) => found.slug === slug);
    return item === undefined
      ? []
      : [
          {
            id: `production_request_${slug}`,
            revision: 1,
            itemId: item.inventoryItemId,
            name: item.title,
            locationId: LOCATION.id,
            locationName: LOCATION.name,
            recipeId: item.recipeId,
            recipeRevision: 1,
            quantity: { amount: quantity, scale: 0, unit: "each" },
            neededBy: iso(Date.now() + DAY),
            status,
            batches: [],
          },
        ];
  });
  return {
    demand: {
      kind: "ready",
      listRevision: 3,
      merchantRevision: 174,
      requests,
      invalidRequests: [],
      nextCursor: null,
    },
  };
}

export const stockArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  switch (request.path) {
    case "/commerce/inventory":
      return ok(inventory(request.shop));
    case "/commerce/inventory/production-requests":
      return request.query.get("position") === null
        ? ok(productionDemand())
        : null;
    case "/commerce/recipes":
      return ok(recipeCollection());
    case "/commerce/costs":
      return ok(costsOverview());
    default:
      return null;
  }
};
