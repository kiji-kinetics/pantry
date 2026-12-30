import { defineMessages } from "@kiji-kinetics/std/language";
import type {
  ArchivedProduct,
  InventoryData,
  StockRow,
  StockStatus,
} from "@kiji-kinetics/commerce-contracts";

import { isRead, ok, type DemoArea } from "./answers";
import {
  ARCHIVED,
  BACK_STOCK,
  ITEMS,
  LOCATIONS,
  NOT_COUNTED,
  NOT_LINKED,
  NOT_TRACKED,
  OPERATING_SUPPLIES,
  STOCKED,
  SUPPLIES,
  itemBy,
  type DemoItem,
  type DemoSupply,
  type OffMenuProduct,
} from "./catalogue";
import { DAY, HOUR, iso } from "./clock";
import { demoText } from "./language";
import {
  pieces,
  productHistory,
  quantity,
  supplyHistory,
} from "./generate/stock";
import { flavourOf } from "./flavours";
import { PARTS, type DemoPart } from "./parts";
import { recipeMethod } from "./recipe-methods";
import { salesBetween } from "./sales";
import type { DemoShop } from "./shop";
import { ORGANISATION_ID } from "./workspace";

const TEXT = demoText(
  defineMessages({
    en: { variant: "Default", bakes: "Baked goods", drinks: "Drinks" },
    ja: { variant: "標準", bakes: "焼き菓子", drinks: "ドリンク" },
  }),
);

const LOCATION = LOCATIONS.shop;
type Place = (typeof LOCATIONS)[keyof typeof LOCATIONS];
type ProductLink = InventoryData["untrackedProducts"][number];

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
    variantTitle: TEXT.variant,
    variantRevision: 1,
    offerId: item.offerId,
    offerRevision: 1,
    price: { amountMinor: item.priceMinor, currency: "JPY" },
    description: item.description,
    image: item.image,
    photos: {
      revision: 1,
      items: [{ mediaId: `media_${item.slug}`, ...item.image }],
    },
  };
}

function offMenuLink(product: OffMenuProduct) {
  return {
    productId: product.productId,
    productTitle: product.title,
    productRevision: 1,
    deleteBlock: product.deleteBlock,
    variantId: product.variantId,
    variantTitle: TEXT.variant,
    variantRevision: 1,
    offerId: product.offerId,
    offerRevision: 1,
    price: { amountMinor: product.priceMinor, currency: "JPY" },
    description: product.description,
    image: null,
    photos: { revision: 0, items: [] },
  };
}

function plainBalance(
  inventoryItemId: string,
  name: string,
  place: Place,
  count: number | null,
) {
  const counted = count === null ? null : pieces(count);
  return {
    id: `stock_${inventoryItemId}`,
    inventoryItemId,
    positionId: `position_${inventoryItemId}`,
    recipeCount: 0,
    locationId: place.id,
    name,
    location: place.name,
    onHand: counted,
    allocated: count === null ? null : pieces(0),
    available: counted,
    reorderPoint: null,
    target: null,
    status: count === null ? ("uncounted" as const) : ("unconfigured" as const),
    lots: [],
    movements: [],
    reservations: [],
  };
}

function productRow(shop: DemoShop, item: DemoItem): StockRow {
  const counter = shop.counter(item);
  const history = productHistory(shop, item);
  return {
    id: `stock_${item.slug}`,
    inventoryItemId: item.inventoryItemId,
    positionId: item.positionId,
    recipeCount: 1,
    locationId: LOCATION.id,
    name: item.title,
    location: LOCATION.name,
    onHand: pieces(counter + history.reserved),
    allocated: pieces(history.reserved),
    available: pieces(counter),
    reorderPoint: pieces(Math.floor((item.level ?? 0) / 4)),
    target: pieces(item.level ?? 0),
    status: productStatus(item, counter),
    lots: history.lots,
    movements: history.movements,
    reservations: history.reservations,
    kind: "product",
    category: "finished_good",
    product: productLink(item),
  };
}

function offMenuRows(shop: DemoShop): readonly StockRow[] {
  const packedAt = shop.dayStart - 9 * HOUR;
  return [
    {
      ...plainBalance(
        `inventory_demo_${NOT_COUNTED.slug}`,
        NOT_COUNTED.title,
        LOCATION,
        null,
      ),
      kind: "product",
      category: "finished_good",
      product: offMenuLink(NOT_COUNTED),
    },
    {
      ...plainBalance(
        NOT_LINKED.inventoryItemId,
        NOT_LINKED.name,
        LOCATIONS.storeRoom,
        NOT_LINKED.pieces,
      ),
      lots: [
        {
          id: `lot_${NOT_LINKED.inventoryItemId}`,
          code: "GB-1",
          remaining: pieces(NOT_LINKED.pieces),
          expiresAt: iso(shop.dayStart + 3 * DAY),
          status: "available",
        },
      ],
      movements: [
        {
          id: `movement_${NOT_LINKED.inventoryItemId}`,
          direction: "increase",
          quantity: pieces(NOT_LINKED.pieces),
          reason: "production",
          occurredAt: iso(packedAt),
        },
      ],
      kind: "unlinked_product",
      category: "finished_good",
      product: null,
    },
  ];
}

function supplyRow(shop: DemoShop, entry: DemoSupply): StockRow {
  const { supply } = entry;
  const amount = (value: number): string => quantity(value, supply.unit);
  const history = supplyHistory(shop, entry);
  return {
    id: `stock_${supply.inventoryItemId}`,
    inventoryItemId: supply.inventoryItemId,
    positionId: `position_${supply.inventoryItemId}`,
    recipeCount: usesOf(supply.inventoryItemId),
    locationId: LOCATION.id,
    name: entry.name,
    location: LOCATION.name,
    onHand: amount(entry.available),
    allocated: amount(0),
    available: amount(entry.available),
    reorderPoint: amount(entry.reorderPoint),
    target: amount(entry.target),
    status: entry.status,
    lots: history.lots,
    movements: history.movements,
    reservations: [],
    kind: "supply",
    category: supply.category,
    product: null,
  };
}

function backStockRows(shop: DemoShop): readonly StockRow[] {
  return SUPPLIES.flatMap((entry): StockRow[] => {
    const { supply } = entry;
    const days = BACK_STOCK[supply.inventoryItemId];
    if (days === undefined) return [];
    const amount = (value: number): string => quantity(value, supply.unit);
    const held = amount(supply.dailyReceipt * days);
    const place = LOCATIONS.storeRoom;
    return [
      {
        id: `stock_${supply.inventoryItemId}_${place.id}`,
        inventoryItemId: supply.inventoryItemId,
        positionId: `position_${supply.inventoryItemId}_${place.id}`,
        recipeCount: usesOf(supply.inventoryItemId),
        locationId: place.id,
        name: entry.name,
        location: place.name,
        onHand: held,
        allocated: amount(0),
        available: held,
        reorderPoint: amount(supply.dailyReceipt),
        target: amount(supply.dailyReceipt * (days + 2)),
        status: "healthy",
        lots: [
          {
            id: `lot_${supply.inventoryItemId}_${place.id}`,
            code: `L-${supply.merchantCode.split("-")[0] ?? "LOT"}-S`,
            remaining: held,
            expiresAt:
              entry.expiresInDays === null
                ? null
                : iso(shop.dayStart + entry.expiresInDays * DAY),
            status: "available",
          },
        ],
        movements: [
          {
            id: `movement_${supply.inventoryItemId}_${place.id}`,
            direction: "increase",
            quantity: amount(supply.dailyReceipt * (days + 2)),
            reason: "receipt",
            occurredAt: iso(shop.dayStart - 4 * DAY + 9 * HOUR),
          },
        ],
        reservations: [],
        kind: "supply",
        category: supply.category,
        product: null,
      },
    ];
  });
}

function operatingRows(): readonly StockRow[] {
  return OPERATING_SUPPLIES.map((supply) => ({
    ...plainBalance(
      supply.inventoryItemId,
      supply.name,
      LOCATION,
      supply.pieces,
    ),
    kind: "supply",
    category: "operating_supply",
    product: null,
  }));
}

function usesOf(inventoryItemId: string): number {
  return (
    ITEMS.filter(({ item }) =>
      item.supply.inputs.some(
        (input) => input.ingredient.inventoryItemId === inventoryItemId,
      ),
    ).length +
    PARTS.filter((part) => part.inputs[inventoryItemId] !== undefined).length
  );
}

function archived(product: OffMenuProduct): ArchivedProduct {
  return {
    productId: product.productId,
    title: product.title,
    revision: 2,
    deleteBlock: product.deleteBlock,
    image: null,
    photos: { revision: 0, items: [] },
  };
}

export function inventory(shop: DemoShop): InventoryData {
  const untracked = (
    link: Omit<ProductLink, "name" | "madeToOrder">,
    madeToOrder: boolean,
  ): ProductLink => ({ ...link, name: link.productTitle, madeToOrder });
  return {
    rows: [
      ...SUPPLIES.map((entry) => supplyRow(shop, entry)),
      ...backStockRows(shop),
      ...operatingRows(),
      ...STOCKED.map((item) => productRow(shop, item)),
      ...offMenuRows(shop),
    ],
    untrackedProducts: [
      ...ITEMS.filter((item) => !item.stocked).map((item) =>
        untracked(productLink(item), true),
      ),
      ...NOT_TRACKED.map((product) => untracked(offMenuLink(product), false)),
    ],
    archivedProducts: ARCHIVED.map(archived),
  };
}

function trayPieces(item: DemoItem): number {
  if (item.slug === "hotcake_financier") return 1;
  return item.slug.startsWith("financier_") ? 6 : 2;
}

type RecipeIngredient = Readonly<{
  inventoryItemId: string;
  name: string;
  unit: "gram" | "milliliter" | "each";
}>;

export function recipeAmounts(item: DemoItem) {
  const { supply } = item.item;
  const batch = supply.kind === "stocked" ? supply.batchYield : 1;
  const makes =
    supply.kind === "stocked" ? Math.min(trayPieces(item), batch) : 1;
  const amount = (perBatch: number) => ({
    amount: Math.round((perBatch * 1_000 * makes) / batch),
    scale: 3,
  });
  const parts = PARTS.filter((part) => part.perPiece(item) > 0);
  const inParts = (inventoryItemId: string): number =>
    parts.reduce(
      (sum, part) =>
        sum +
        ((part.inputs[inventoryItemId] ?? 0) * part.perPiece(item) * batch) /
          part.batchYield,
      0,
    );
  const inputs: { ingredient: RecipeIngredient; quantity: Quantity }[] =
    parts.map((part) => ({
      ingredient: part,
      quantity: { ...amount(part.perPiece(item) * batch), unit: part.unit },
    }));
  for (const input of supply.inputs) {
    const left = input.amount - inParts(input.ingredient.inventoryItemId);
    if (left > 0)
      inputs.push({
        ingredient: input.ingredient,
        quantity: { ...amount(left), unit: input.ingredient.unit },
      });
  }
  return { makes, inputs };
}
type Quantity = Readonly<{
  amount: number;
  scale: number;
  unit: RecipeIngredient["unit"];
}>;

function recipeRevision(
  input: Readonly<{
    recipeId: string;
    name: string;
    inputs: readonly Readonly<{
      inventoryItemId: string;
      quantity: Quantity;
    }>[];
    output: object;
    methodOf: string;
    flavour?: object;
  }>,
): object {
  const observedAt = iso(Date.now() - 20 * DAY);
  return {
    provenance: {
      organisationId: ORGANISATION_ID,
      integrationAccountId: "intacc_commerce",
      source: "commerce",
      resourceType: "recipe_revision",
      resourceId: input.recipeId,
      revision: 1,
      occurredAt: observedAt,
      observedAt,
    },
    recipeId: input.recipeId,
    revision: 1,
    name: input.name,
    inputs: input.inputs,
    output: input.output,
    method: recipeMethod(
      input.methodOf,
      (slug) => itemBy("slug", slug)?.recipeId ?? slug,
    ),
    ...(input.flavour === undefined ? {} : { flavour: input.flavour }),
    lifecycle: { state: "active", activeAt: observedAt },
  };
}

function recipe(item: DemoItem): object {
  const { makes, inputs } = recipeAmounts(item);
  return recipeRevision({
    recipeId: item.recipeId,
    name: item.title,
    inputs: inputs.map(({ ingredient, quantity: used }) => ({
      inventoryItemId: ingredient.inventoryItemId,
      quantity: used,
    })),
    output:
      item.item.supply.kind === "stocked"
        ? {
            kind: "stocked",
            inventoryItemId: item.inventoryItemId,
            yieldQuantity: { amount: makes, scale: 0, unit: "each" },
          }
        : { kind: "immediate" },
    methodOf: item.slug,
    flavour: flavourOf(item),
  });
}

function partRecipe(part: DemoPart): object {
  return recipeRevision({
    recipeId: part.recipeId,
    name: part.name,
    inputs: SUPPLIES.flatMap(({ supply }) => {
      const used = part.inputs[supply.inventoryItemId];
      return used === undefined
        ? []
        : [
            {
              inventoryItemId: supply.inventoryItemId,
              quantity: { amount: used, scale: 0, unit: supply.unit },
            },
          ];
    }),
    output: {
      kind: "stocked",
      inventoryItemId: part.inventoryItemId,
      yieldQuantity: { amount: part.batchYield, scale: 0, unit: part.unit },
    },
    methodOf: part.slug,
  });
}

function recipes(): readonly object[] {
  return [...ITEMS.map(recipe), ...PARTS.map(partRecipe)];
}

function recipeCollection(): object {
  return {
    merchantRevision: 174,
    recipes: recipes(),
    items: [
      ...SUPPLIES.map(({ supply, name }) => ({
        id: supply.inventoryItemId,
        name,
        baseUnit: supply.unit,
        lifecycle: "active",
      })),
      ...PARTS.map((part) => ({
        id: part.inventoryItemId,
        name: part.name,
        baseUnit: part.unit,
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

function supplyCostItem({
  supply,
  name,
  notes,
  available,
  supplierId,
}: DemoSupply): object {
  return {
    id: supply.inventoryItemId,
    merchantCode: supply.merchantCode,
    name,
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
      notes,
    },
    onHandQuantity: available,
  };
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
    recipes: recipes(),
    items: [
      ...PARTS.map((part) => ({
        id: part.inventoryItemId,
        merchantCode: "",
        name: part.name,
        category: "ingredient",
        baseUnit: part.unit,
        lifecycle: "active",
        costTerms: null,
      })),
      ...SUPPLIES.map(supplyCostItem),
    ],
    products: ITEMS.map((item) => ({
      productId: item.productId,
      productTitle: item.title,
      productType: item.stocked ? TEXT.bakes : TEXT.drinks,
      variantId: item.variantId,
      variantTitle: TEXT.variant,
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

export const stockArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  switch (request.path) {
    case "/commerce/inventory":
      return ok(inventory(request.shop));
    case "/commerce/recipes":
      return ok(recipeCollection());
    case "/commerce/costs":
      return ok(costsOverview());
    default:
      return null;
  }
};
