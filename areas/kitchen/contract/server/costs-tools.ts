import type {
  CostsSheetCell,
  CostsSheetCellChange,
} from "@kiji-kinetics/costs-sheet-crdt";
import type {
  ActualsWindowDays,
  BakeryCostCalculation,
  CalculatedSupplyUsage,
  CostForecastPlan,
  CostUnit,
  CostValuationBasis,
  CostsOverview,
  ForecastDemandCurve,
  ForecastSummary,
  ForecastSupplierTerms,
  MarketIndicatorCatalogResponse,
  MarketIndicatorCategory,
  MarketIndicatorQuote,
  OrganisationCostPlan,
  PlanVsActualStatusTone,
  PlanVsActualSummary,
  PlanVsActualVarianceDriver,
  ProductCostPlanEntry,
  SupplyCostBulkTier,
  SupplyCostItem,
  SupplyLotCost,
  WeekUnits,
  PriceSensitivity,
} from "@kiji-kinetics/kitchen-control-api";
import type { CatalogExecutionContext } from "@kiji-kinetics/agent-tools/catalog/execute";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";

// The requests and the reads of the Kitchen Costs & margins tools, as the
// Kitchen tool services name them. A part of the Kitchen contract.

type CostsReadTarget = Readonly<{
  targetId: string;
  unitsPerDay: number;
}>;

export type CostsReadForecastScenario = Readonly<{
  openingCashMinor?: number | null;
  demandCurve?: ForecastDemandCurve | null;
  supplierTerms?: ForecastSupplierTerms | null;
  extraShiftThresholdPct?: number | null;
  extraShiftWeeklyMinor?: number | null;
  capexMinor?: number | null;
}>;

export type CostsReadRequest = Readonly<{
  dailyTargets: readonly CostsReadTarget[] | null;
  bakeShelfWastePct: number | null;
  prepRejectPct: number | null;
  channelFeeBps: number | null;
  includedTaxBps: number | null;
  applyBulkTiers: boolean | null;
  lotCostBasis?: CostValuationBasis | null;
  actualsWindowDays?: ActualsWindowDays | null;
  forecast?: CostsReadForecastScenario | null;
  /** Plan 109: add the price test of each product. */
  priceTest?: boolean;
  /** Plan 140: include linked Japan market indicator fallbacks (default true for JPY). */
  useMarketIndicators?: boolean | null;
}>;

/** The price test of one product as costs_read gives it (Plan 109). */
export type CostsToolPriceTest = Readonly<{
  sensitivity: PriceSensitivity;
  bestPriceMinor: number;
  bestUnits: number;
  bestDailyProfitMinor: number;
  currentDailyProfitMinor: number;
  profitChangeMinor: number;
  goodLowMinor: number;
  goodHighMinor: number;
}>;

/** One option of a product as costs_read gives it, in the product drawer's terms. */
export type CostsToolOption = Readonly<{
  groupId: string;
  group: string;
  optionId: string;
  name: string;
  priceDeltaMinor: number;
  netPriceDeltaMinor: number;
  costDeltaMinor: number;
  contributionDeltaMinor: number;
  lines: readonly Readonly<{
    kind: "add" | "reduce";
    itemId: string;
    name: string;
    qty: number;
    unit: CostUnit;
    costMinor: number | null;
  }>[];
  missingCosts?: readonly string[];
}>;

export type CostsToolRead = Readonly<{
  currency: string;
  merchantRevision: number;
  defaultIncludedTaxBps: number;
  includedTaxSource: CostsOverview["includedTaxSource"];
  measuredWaste: CostsOverview["measuredWaste"];
  costPlan: OrganisationCostPlan;
  assumptions: BakeryCostCalculation["assumptions"];
  summary: BakeryCostCalculation["summary"] &
    Readonly<{ reorderSupplyCount?: number }>;
  supplies: readonly Readonly<{
    id: string;
    name: string;
    category: SupplyCostItem["category"];
    baseUnit: CostUnit;
    expectedEntryRevision: number | null;
    packQty?: number | null;
    packUnit?: CostUnit | null;
    packPriceMinor?: number | null;
    bulkTier?: SupplyCostBulkTier;
    dailyQty: number;
    sevenDayQty: number;
    dailyCostMinor: number;
    daysOfSupply?: number;
    reorderSuggested?: true;
    usedInProductCount?: number;
    bulkUnlocked?: true;
    costSource?: CalculatedSupplyUsage["costSource"];
    marketIndicator?: MarketIndicatorQuote | null;
    activeLotCount?: number;
    pricedLotCount?: number;
    fifoEquivalentPackPriceMinor?: number | null;
    weightedEquivalentPackPriceMinor?: number | null;
    lotCostVariancePct?: number | null;
    weeklyLotVarianceImpactMinor?: number;
  }>[];
  lots?: readonly Readonly<{
    id: SupplyLotCost["id"];
    inventoryItemId: SupplyLotCost["inventoryItemId"];
    lotCode: SupplyLotCost["lotCode"];
    receivedAt: SupplyLotCost["receivedAt"];
    remainingQuantity: SupplyLotCost["remainingQuantity"];
    baseUnit: SupplyLotCost["baseUnit"];
    lifecycle: SupplyLotCost["lifecycle"];
    invoiceCost: Readonly<{
      revision: number;
      currency: string;
      invoicedQuantity: number;
      invoicedUnit: CostUnit;
      invoiceTotalMinor: number;
      invoiceReference: string | null;
      supplierId: string | null;
    }> | null;
  }>[];
  products: readonly Readonly<{
    productId: string;
    title: string;
    kind: "stocked" | "prepared";
    batchYield?: number;
    spoilPct?: number;
    weekUnits: WeekUnits;
    targetUnits: number;
    batchesPerDay?: number;
    producedUnits: number;
    priceMinor: number;
    bomUnitCostMinor?: number;
    unitCostMinor: number;
    marginPct: number;
    dailyMarginMinor: number;
    bomLines?: readonly Readonly<{
      itemId: string;
      qtyPerUnit: number;
      unit: CostUnit;
      unitCostMinor: number;
    }>[];
    missingCosts?: readonly string[];
    /** Plan 108 phase 3: the options that the live café menu sells with it. */
    options?: readonly CostsToolOption[];
    /** Plan 109: the price test, when the call asks for it. */
    priceTest?: CostsToolPriceTest;
  }>[];
  unlinkedRecipes: readonly Readonly<{
    recipeId: string;
    name: string;
    outputKind: "stocked" | "immediate";
    batchYield: number;
    totalBatchCostMinor: number;
    rawUnitCostMinor: number;
  }>[];
  actuals?: Readonly<{
    windowDays: ActualsWindowDays;
    summary: PlanVsActualSummary;
    drivers: readonly PlanVsActualVarianceDriver[];
    products: readonly Readonly<{
      productId: string;
      title: string;
      plannedUnits: number;
      actualUnitsSold: number;
      volumeDeltaUnits: number;
      theoreticalUnitCogsMinor: number;
      actualUnitCogsMinor: number;
      plannedWastePct: number;
      actualWastePct: number | null;
      plannedMarginPct: number;
      actualMarginPct: number | null;
      profitDeltaMinor: number;
      statusTone: PlanVsActualStatusTone;
      primaryNote: string;
    }>[];
  }>;
  forecast?: Readonly<{
    summary: ForecastSummary;
    weeks: readonly Readonly<{
      weekCode: string;
      demandIndexPct: number;
      grossSalesMinor: number;
      cogsMinor: number;
      laborMinor: number;
      extraShiftActive?: true;
      extraBulkTiersUnlocked?: number;
      operatingProfitMinor: number;
      lumpOutflowMinor: number;
      endingCashMinor: number;
    }>[];
  }>;
  /**
   * The cells of the shared draft; absent when the draft holds none.
   * `unavailable`: the draft did not answer, so nobody knows if it is empty.
   */
  draftCells?: readonly CostsSheetCell[] | "unavailable";
}>;

export type CostsReadTool = (
  request: CostsReadRequest,
) => Promise<CostsToolRead>;

export type MarketIndicatorsSearchRequest = Readonly<{
  query: string | null;
  category: MarketIndicatorCategory | null;
  unit: CostUnit | null;
}>;

export type MarketIndicatorsSearchTool = (
  request: MarketIndicatorsSearchRequest,
) => Promise<MarketIndicatorCatalogResponse>;

export type SupplyCostSaveRequest = Readonly<{
  inventoryItemId: string;
  expectedEntryRevision: number | null;
  currency: string;
  packQuantity: number;
  packUnit: CostUnit;
  packPriceMinor: number;
  supplierId: string | null;
  bulkTier: SupplyCostBulkTier | null;
  notes: string | null;
}>;

export type SupplyCostSaveTool = (
  request: SupplyCostSaveRequest,
  operationId: string,
) => Promise<PreparedEffect>;

export type LotCostSaveRequest = Readonly<{
  lotId: string;
  inventoryItemId: string;
  expectedRevision: number | null;
  currency: string;
  invoicedQuantity: number;
  invoicedUnit: CostUnit;
  invoiceTotalMinor: number;
  invoiceReference: string;
  supplierId: string | null;
}>;

export type LotCostSaveTool = (
  request: LotCostSaveRequest,
  operationId: string,
) => Promise<PreparedEffect>;

export type CostsPlanSaveRequest = Readonly<{
  expectedPlanRevision: number | null;
  dailyLaborMinor: number | null;
  dailyRentMinor: number | null;
  products: readonly ProductCostPlanEntry[] | null;
  forecast?: CostForecastPlan | null;
}>;

export type CostsPlanSaveTool = (
  request: CostsPlanSaveRequest,
  operationId: string,
) => Promise<PreparedEffect>;

export type CostsSheetEditRequest = Readonly<{
  changes: readonly CostsSheetCellChange[];
}>;

export type CostsSheetEditResult = Readonly<{
  documentId: "costs-sheet";
  revision: number;
  generation: number;
  cells: readonly CostsSheetCell[];
}>;

export type CostsSheetEditTool = (
  request: CostsSheetEditRequest,
  operationId: string,
  execution: CatalogExecutionContext,
) => Promise<PreparedEffect>;

/**
 * KIT-04: the agent pushes the saved model to the Google Sheet that a person
 * linked. A person creates, links and unlinks the Sheet on the page.
 */
export type CostsGoogleSheetPushTool = (
  operationId: string,
) => Promise<PreparedEffect>;

/** What a pull put into the shared draft. The cells are in `costs_read`. */
export type CostsGoogleSheetPullResult = Readonly<{
  changedCount: number;
  skippedCount: number;
  result: string;
}>;

/** KIT-04: the agent pulls the edited cells of the linked Sheet into the draft. */
export type CostsGoogleSheetPullTool = (
  operationId: string,
  execution: CatalogExecutionContext,
) => Promise<PreparedEffect>;
