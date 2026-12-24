import { COSTS_SHEET_CELL_LIMIT } from "@kiji-kinetics/costs-sheet-crdt";
import {
  COST_FORMULA_COLUMNS,
  COST_SCENARIO_LIMITS,
  MARKET_INDICATOR_CATEGORIES,
  PRICE_SENSITIVITIES,
} from "@kiji-kinetics/kitchen-control-api";
import {
  boundedList,
  CODE_WORD,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
} from "@kiji-kinetics/operations/read";
import { Type, type Static, type TNumber } from "typebox";

/** Products, supplies, recipes or lots. A demo shop has about 40 of each. */
const ROWS = 500;
/** The ingredients of a product, or the options of one. */
const PARTS = 100;

const NAME = writtenText("member", 300);
const COUNT = Type.Integer();
const UNIT = oneOf(["each", "gram", "kilogram", "milliliter", "liter"]);
const KIND = oneOf(["stocked", "prepared"]);
const LOT_COST_BASIS = oneOf(["standing", "fifo_lot", "weighted_lot"]);
const DEMAND_CURVE = oneOf([
  "steady",
  "seasonal_holiday",
  "growth_ramp",
  "winter_dip",
  "custom",
]);
const SUPPLIER_TERMS = oneOf(["cod", "net_15", "net_30"]);
const ITEM_IDS = Type.Array(RECORD_ID, { maxItems: PARTS });
const WINDOW_DAYS = Type.Unsafe<7 | 30>({ type: "integer", enum: [7, 30] });

/**
 * A list of records inside a record says `more` only when it was cut, so
 * that a long answer stays short.
 */
const MORE_WHEN_CUT = { more: Type.Optional(Type.Boolean()) };

/** Figures that need no other word than their name. */
function figures<const Names extends readonly string[]>(...names: Names) {
  return Object.fromEntries(
    names.map((name) => [name, Type.Number()]),
  ) as Record<Names[number], TNumber>;
}

/* What a caller asks for. */

const MINOR = orNull(Type.Integer({ minimum: 0, maximum: 10_000_000_000 }));
const scenario = (most: number) => ({ minimum: 0, maximum: most });

export const COSTS_INPUT = Type.Object(
  {
    dailyTargets: orNull(
      Type.Array(
        Type.Object(
          {
            targetId: Type.String({ pattern: "^[A-Za-z0-9_:-]{1,128}$" }),
            unitsPerDay: Type.Integer({ minimum: 0, maximum: 100_000 }),
          },
          { additionalProperties: false },
        ),
        { maxItems: 200 },
      ),
    ),
    bakeShelfWastePct: orNull(
      Type.Number(scenario(COST_SCENARIO_LIMITS.bakeShelfWastePct)),
    ),
    prepRejectPct: orNull(
      Type.Number(scenario(COST_SCENARIO_LIMITS.prepRejectPct)),
    ),
    channelFeeBps: orNull(
      Type.Integer(scenario(COST_SCENARIO_LIMITS.channelFeeBps)),
    ),
    includedTaxBps: orNull(
      Type.Integer(scenario(COST_SCENARIO_LIMITS.includedTaxBps)),
    ),
    applyBulkTiers: orNull(Type.Boolean()),
    lotCostBasis: orNull(LOT_COST_BASIS),
    actualsWindowDays: orNull(WINDOW_DAYS),
    /** Plan 109: the price test of each product. */
    priceTest: orNull(Type.Boolean()),
    /** Plan 140: the linked Japan market indicators; on when null, for yen. */
    useMarketIndicators: orNull(Type.Boolean()),
    forecast: orNull(
      Type.Object(
        {
          openingCashMinor: MINOR,
          demandCurve: orNull(DEMAND_CURVE),
          supplierTerms: orNull(SUPPLIER_TERMS),
          extraShiftThresholdPct: orNull(
            Type.Integer({ minimum: 101, maximum: 400 }),
          ),
          extraShiftWeeklyMinor: MINOR,
          capexMinor: MINOR,
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type CostsRequest = Static<typeof COSTS_INPUT>;

/** The saved cost plan, with no "what if", comparison or forecast. */
export const SAVED_COSTS = {
  dailyTargets: null,
  bakeShelfWastePct: null,
  prepRejectPct: null,
  channelFeeBps: null,
  includedTaxBps: null,
  applyBulkTiers: null,
  lotCostBasis: null,
  actualsWindowDays: null,
  priceTest: null,
  useMarketIndicators: null,
  forecast: null,
} as const satisfies CostsRequest;

/* What the read answers. */

const FORECAST_PLAN = {
  openingCashMinor: COUNT,
  demandCurve: DEMAND_CURVE,
  supplierTerms: SUPPLIER_TERMS,
  extraShiftThresholdPct: COUNT,
  extraShiftWeeklyMinor: COUNT,
  capexMinor: COUNT,
};

/** A formula of the sheet, by its column. */
const FORMULAS = Type.Object(
  Object.fromEntries(
    COST_FORMULA_COLUMNS.map((column) => [
      column,
      Type.Optional(writtenText("member", 160)),
    ]),
  ),
);

const COST_PLAN = Type.Object({
  revision: orNull(COUNT),
  dailyLaborMinor: COUNT,
  dailyRentMinor: COUNT,
  ...boundedList(
    "products",
    Type.Object({
      productId: RECORD_ID,
      weekUnits: Type.Array(COUNT, { maxItems: 7 }),
      spoilBps: orNull(COUNT),
      cogsOverrideMinor: Type.Optional(orNull(COUNT)),
      wasteOverrideMinor: Type.Optional(orNull(COUNT)),
      formulas: Type.Optional(FORMULAS),
      priceSensitivity: Type.Optional(orNull(oneOf(PRICE_SENSITIVITIES))),
    }),
    ROWS,
  ),
  forecast: Type.Optional(
    Type.Object({
      ...FORECAST_PLAN,
      weekDemandPct: Type.Array(COUNT, { maxItems: 12 }),
    }),
  ),
});

const SUMMARY = Type.Object({
  currency: CODE_WORD,
  ...figures(
    "dailyUnitsSold",
    "dailyGrossRevenueMinor",
    "dailyIncludedTaxMinor",
    "dailyNetExTaxRevenueMinor",
    "dailyIngredientSpendMinor",
    "dailyPackagingSpendMinor",
    "dailyWasteSpendMinor",
    "dailyChannelFeeMinor",
    "dailyTierSavingsMinor",
    "unlockedBulkTierCount",
    "missingSupplyCostCount",
    "indicatorSupplyCostCount",
    "dailyNetContributionMinor",
    "netMarginPct",
    "netMarginExTaxPct",
    "dailyLaborMinor",
    "dailyRentMinor",
    "dailyFixedCostMinor",
    "dailyOperatingProfitMinor",
    "operatingMarginPct",
    "monthlyGrossRevenueMinor",
    "monthlyNetContributionMinor",
    "monthlyFixedCostMinor",
    "monthlyOperatingProfitMinor",
  ),
  breakEvenUnitsPerDay: orNull(Type.Number()),
  reorderSupplyCount: Type.Optional(COUNT),
});

const MARKET_INDICATOR = Type.Object({
  indicatorId: RECORD_ID,
  nameJa: writtenText("pantry", 120),
  nameEn: writtenText("pantry", 120),
  category: oneOf(MARKET_INDICATOR_CATEGORIES),
  displayUnit: oneOf(["kilogram", "liter", "each"]),
  currency: CODE_WORD,
  medianJpyPerDisplayUnit: orNull(COUNT),
  p25JpyPerDisplayUnit: orNull(COUNT),
  p75JpyPerDisplayUnit: orNull(COUNT),
  sampleCount: COUNT,
  sourceCount: COUNT,
  change30dBps: orNull(COUNT),
  asOfAt: orNull(COUNT),
  stale: Type.Boolean(),
});

const SUPPLY = Type.Object({
  id: RECORD_ID,
  name: NAME,
  category: oneOf([
    "ingredient",
    "packaging",
    "finished_good",
    "operating_supply",
  ]),
  baseUnit: UNIT,
  /** What `supply_cost_save` needs; null before the first price. */
  expectedEntryRevision: orNull(COUNT),
  packQty: Type.Optional(Type.Number()),
  packUnit: Type.Optional(UNIT),
  packPriceMinor: Type.Optional(COUNT),
  bulkTier: Type.Optional(
    Type.Object({
      min7dQuantity: Type.Number(),
      packQuantity: Type.Number(),
      packPriceMinor: COUNT,
    }),
  ),
  ...figures("dailyQty", "sevenDayQty", "dailyCostMinor"),
  daysOfSupply: Type.Optional(Type.Number()),
  reorderSuggested: Type.Optional(Type.Literal(true)),
  usedInProductCount: Type.Optional(COUNT),
  bulkUnlocked: Type.Optional(Type.Literal(true)),
  costSource: Type.Optional(CODE_WORD),
  marketIndicator: Type.Optional(orNull(MARKET_INDICATOR)),
  activeLotCount: Type.Optional(COUNT),
  pricedLotCount: Type.Optional(COUNT),
  fifoEquivalentPackPriceMinor: Type.Optional(orNull(Type.Number())),
  weightedEquivalentPackPriceMinor: Type.Optional(orNull(Type.Number())),
  lotCostVariancePct: Type.Optional(orNull(Type.Number())),
  weeklyLotVarianceImpactMinor: Type.Optional(Type.Number()),
});

const LOT = Type.Object({
  id: RECORD_ID,
  inventoryItemId: RECORD_ID,
  lotCode: writtenText("member", 200),
  receivedAt: CODE_WORD,
  remainingQuantity: Type.Number(),
  baseUnit: UNIT,
  lifecycle: oneOf(["active", "depleted", "expired"]),
  invoiceCost: orNull(
    Type.Object({
      revision: COUNT,
      currency: CODE_WORD,
      invoicedQuantity: Type.Number(),
      invoicedUnit: UNIT,
      invoiceTotalMinor: COUNT,
      invoiceReference: orNull(writtenText("member", 200)),
      supplierId: orNull(RECORD_ID),
    }),
  ),
});

/** An option of a product that the live café menu sells (Plan 108). */
const OPTION = Type.Object({
  groupId: RECORD_ID,
  group: NAME,
  optionId: RECORD_ID,
  name: NAME,
  ...figures(
    "priceDeltaMinor",
    "netPriceDeltaMinor",
    "costDeltaMinor",
    "contributionDeltaMinor",
  ),
  lines: Type.Array(
    Type.Object({
      kind: oneOf(["add", "reduce"]),
      itemId: RECORD_ID,
      name: NAME,
      qty: Type.Number(),
      unit: UNIT,
      costMinor: orNull(Type.Number()),
    }),
    { maxItems: PARTS },
  ),
  missingCosts: Type.Optional(ITEM_IDS),
  ...MORE_WHEN_CUT,
});
export type CostsOption = Static<typeof OPTION>;

const PRICE_TEST = Type.Object({
  sensitivity: oneOf(PRICE_SENSITIVITIES),
  ...figures(
    "bestPriceMinor",
    "bestUnits",
    "bestDailyProfitMinor",
    "currentDailyProfitMinor",
    "profitChangeMinor",
    "goodLowMinor",
    "goodHighMinor",
  ),
});
export type CostsPriceTest = Static<typeof PRICE_TEST>;

const PRODUCT = Type.Object({
  productId: RECORD_ID,
  title: NAME,
  kind: KIND,
  batchYield: Type.Optional(Type.Number()),
  spoilPct: Type.Optional(Type.Number()),
  weekUnits: Type.Array(COUNT, { maxItems: 7 }),
  batchesPerDay: Type.Optional(Type.Number()),
  ...figures(
    "targetUnits",
    "producedUnits",
    "priceMinor",
    "unitCostMinor",
    "marginPct",
    "dailyMarginMinor",
  ),
  bomUnitCostMinor: Type.Optional(Type.Number()),
  bomLines: Type.Optional(
    Type.Array(
      Type.Object({
        itemId: RECORD_ID,
        qtyPerUnit: Type.Number(),
        unit: UNIT,
        unitCostMinor: Type.Number(),
      }),
      { maxItems: PARTS },
    ),
  ),
  missingCosts: Type.Optional(ITEM_IDS),
  options: Type.Optional(Type.Array(OPTION, { maxItems: PARTS })),
  priceTest: Type.Optional(PRICE_TEST),
  ...MORE_WHEN_CUT,
});

/** Plan vs actuals. The words of a driver and of a note name the product. */
const ACTUALS = Type.Object({
  windowDays: WINDOW_DAYS,
  summary: Type.Object({
    currency: CODE_WORD,
    windowDays: WINDOW_DAYS,
    windowStartAt: orNull(CODE_WORD),
    windowEndAt: orNull(CODE_WORD),
    comparisonMode: oneOf(["orders_and_costs", "costs_and_waste_only"]),
    ...figures(
      "orderCount",
      "posOrderCount",
      "onlineOrderCount",
      "plannedUnitsSold",
      "actualUnitsSold",
      "volumeDeltaUnits",
      "plannedGrossSalesMinor",
      "actualGrossSalesMinor",
      "actualRefundsMinor",
      "actualNetSalesMinor",
      "salesDeltaMinor",
      "plannedCogsMinor",
      "actualCogsMinor",
      "cogsDeltaMinor",
      "plannedCogsPctOfSales",
      "plannedWasteMinor",
      "actualWasteMinor",
      "wasteDeltaMinor",
      "plannedWastePctOfSales",
      "supplyLossMinor",
      "plannedChannelFeeMinor",
      "actualChannelFeeMinor",
      "plannedFixedCostMinor",
      "actualFixedCostMinor",
      "settledPayablesMinor",
      "openPayablesMinor",
      "payableCount",
      "plannedContributionMinor",
      "actualContributionMinor",
      "plannedOperatingProfitMinor",
      "actualOperatingProfitMinor",
      "operatingProfitDeltaMinor",
      "plannedOperatingMarginPct",
    ),
    salesDeltaPct: orNull(Type.Number()),
    actualCogsPctOfSales: orNull(Type.Number()),
    actualWastePctOfSales: orNull(Type.Number()),
    actualOperatingMarginPct: orNull(Type.Number()),
  }),
  drivers: Type.Array(
    Type.Object({
      id: RECORD_ID,
      kind: oneOf([
        "lot_invoice",
        "product_waste",
        "supply_loss",
        "volume_mix",
      ]),
      label: writtenText("member", 400),
      detail: writtenText("member", 600),
      profitImpactMinor: Type.Number(),
      productId: orNull(RECORD_ID),
      inventoryItemId: orNull(RECORD_ID),
    }),
    { maxItems: PARTS },
  ),
  products: Type.Array(
    Type.Object({
      productId: RECORD_ID,
      title: NAME,
      ...figures(
        "plannedUnits",
        "actualUnitsSold",
        "volumeDeltaUnits",
        "theoreticalUnitCogsMinor",
        "actualUnitCogsMinor",
        "plannedWastePct",
        "plannedMarginPct",
        "profitDeltaMinor",
      ),
      actualWastePct: orNull(Type.Number()),
      actualMarginPct: orNull(Type.Number()),
      statusTone: oneOf(["leak", "watch", "surplus", "on_plan", "no_activity"]),
      primaryNote: writtenText("member", 600),
    }),
    { maxItems: 16 },
  ),
  ...MORE_WHEN_CUT,
});

/** The 12 weeks of the P&L and the cash. */
const FORECAST = Type.Object({
  summary: Type.Object({
    currency: CODE_WORD,
    ...FORECAST_PLAN,
    ...figures(
      "horizonWeeks",
      "openPayablesIncludedMinor",
      "averageDemandIndexPct",
      "peakDemandIndexPct",
      "totalPlannedUnits",
      "totalGrossSalesMinor",
      "totalCogsMinor",
      "totalWasteTaxFeeMinor",
      "totalGrossContributionMinor",
      "totalLaborMinor",
      "extraShiftWeeksCount",
      "totalAccrualRentMinor",
      "totalOperatingProfitMinor",
      "operatingMarginPct",
      "totalBulkTierSavingsMinor",
      "peakExtraBulkTiersUnlocked",
      "lowestCashMinor",
      "lowestCashWeekIndex",
      "endingCashMinor",
      "netCashBuildMinor",
      "endingPayablesBalanceMinor",
    ),
    peakDemandWeekCode: CODE_WORD,
    lowestCashWeekCode: CODE_WORD,
    lowestCashReason: writtenText("pantry", 400),
    hasCashShortfall: Type.Boolean(),
    weeklyBreakEvenUnits: orNull(Type.Number()),
    capexPaybackWeeks: orNull(Type.Number()),
  }),
  weeks: Type.Array(
    Type.Object({
      weekCode: CODE_WORD,
      ...figures(
        "demandIndexPct",
        "grossSalesMinor",
        "cogsMinor",
        "laborMinor",
        "operatingProfitMinor",
        "lumpOutflowMinor",
        "endingCashMinor",
      ),
      extraShiftActive: Type.Optional(Type.Literal(true)),
      extraBulkTiersUnlocked: Type.Optional(COUNT),
    }),
    { maxItems: 12 },
  ),
  ...MORE_WHEN_CUT,
});

export const COSTS_VIEW = Type.Object({
  currency: CODE_WORD,
  merchantRevision: COUNT,
  defaultIncludedTaxBps: COUNT,
  includedTaxSource: oneOf([
    "checkout_profile",
    "orders",
    "jpy_food_default",
    "none",
  ]),
  measuredWaste: Type.Object({
    ...figures(
      "windowDays",
      "stockedUnitsProduced",
      "stockedUnitsWasted",
      "plannedBatchUnits",
      "actualBatchUnits",
      "supplyLossMovementsCount",
    ),
    measuredShelfWastePct: orNull(Type.Number()),
    measuredBatchRejectPct: orNull(Type.Number()),
  }),
  costPlan: COST_PLAN,
  assumptions: Type.Object({
    ...figures(
      "bakeShelfWastePct",
      "prepRejectPct",
      "channelFeeBps",
      "includedTaxBps",
      "operatingDaysPerMonth",
    ),
    applyBulkTiers: Type.Boolean(),
    lotCostBasis: LOT_COST_BASIS,
    useMarketIndicators: Type.Optional(Type.Boolean()),
  }),
  summary: SUMMARY,
  supplies: Type.Array(SUPPLY, { maxItems: ROWS }),
  /** The lots of the items that have an invoice price. */
  lots: Type.Optional(Type.Array(LOT, { maxItems: ROWS })),
  products: Type.Array(PRODUCT, { maxItems: ROWS }),
  unlinkedRecipes: Type.Array(
    Type.Object({
      recipeId: RECORD_ID,
      name: NAME,
      outputKind: oneOf(["stocked", "immediate"]),
      ...figures("batchYield", "totalBatchCostMinor", "rawUnitCostMinor"),
    }),
    { maxItems: ROWS },
  ),
  actuals: Type.Optional(ACTUALS),
  forecast: Type.Optional(FORECAST),
  /**
   * The cells of the shared draft; absent when the draft holds none.
   * `unavailable`: the draft did not answer, so nobody knows if it is empty.
   */
  draftCells: Type.Optional(
    Type.Union([
      Type.Array(
        Type.Object({ cellKey: RECORD_ID, value: writtenText("member", 400) }),
        { maxItems: COSTS_SHEET_CELL_LIMIT },
      ),
      Type.Literal("unavailable"),
    ]),
  ),
  more: Type.Boolean(),
});
export type CostsView = Static<typeof COSTS_VIEW>;
