// What Costs & margins shows of the shop, for one set of assumptions: the
// saved plan and the defaults, or the "what if" of the caller. It reads
// nothing and it saves nothing.
import type { CostsSheetCell } from "@kiji-kinetics/costs-sheet-crdt";
import {
  calculateBakery12WeekForecast,
  calculateBakeryCostsAndMargins,
  calculateBakeryPlanVsActuals,
  calculateProductPriceTest,
  defaultCostAssumptions,
  priceSensitivityOrDefault,
  type CostsOverview,
} from "@kiji-kinetics/kitchen-control-api";
import { costReadOptions } from "./cost-options";
import type {
  CostsPriceTest,
  CostsRequest,
  CostsView,
} from "./reads/costs-view";

const round2 = (value: number): number => Math.round(value * 100) / 100;

export function costsViewOf({
  overview,
  draftCells,
  request,
}: Readonly<{
  overview: CostsOverview;
  /** The cells of the shared draft, or null when the draft did not answer. */
  draftCells: readonly CostsSheetCell[] | null;
  request: CostsRequest;
}>): CostsView {
  const { actualsWindowDays } = request;
  const defaults = defaultCostAssumptions(overview);
  const dailyTargets = Object.fromEntries(
    (request.dailyTargets ?? []).map(({ targetId, unitsPerDay }) => [
      targetId,
      unitsPerDay,
    ]),
  );
  const hasExplicitDailyTargets = request.dailyTargets !== null;
  const engineInput = {
    overview,
    ...(hasExplicitDailyTargets ? { dailyTargets } : {}),
    assumptions: {
      bakeShelfWastePct:
        request.bakeShelfWastePct ?? defaults.bakeShelfWastePct,
      prepRejectPct: request.prepRejectPct ?? defaults.prepRejectPct,
      channelFeeBps: request.channelFeeBps ?? defaults.channelFeeBps,
      includedTaxBps: request.includedTaxBps ?? defaults.includedTaxBps,
      applyBulkTiers: request.applyBulkTiers ?? defaults.applyBulkTiers,
      lotCostBasis: request.lotCostBasis ?? defaults.lotCostBasis,
      useMarketIndicators:
        request.useMarketIndicators ?? defaults.useMarketIndicators,
    },
  };
  const calculation = calculateBakeryCostsAndMargins(engineInput);
  const savedSensitivity = new Map(
    overview.costPlan.products.map((entry) => [
      entry.productId,
      priceSensitivityOrDefault(entry.priceSensitivity),
    ]),
  );
  const priceTestOf = (
    productId: string,
  ): Readonly<{ priceTest?: CostsPriceTest }> => {
    if (request.priceTest !== true) return {};
    const test = calculateProductPriceTest({
      engine: engineInput,
      base: calculation,
      productId,
      sensitivity: savedSensitivity.get(productId) ?? "normal",
      detail: "best",
    });
    return test === null
      ? {}
      : {
          priceTest: {
            sensitivity: test.sensitivity,
            bestPriceMinor: test.best.priceMinor,
            bestUnits: test.best.dailyUnits,
            bestDailyProfitMinor: Math.round(test.best.profitMinor),
            currentDailyProfitMinor: Math.round(test.current.profitMinor),
            profitChangeMinor: Math.round(test.profitChangeMinor),
            goodLowMinor: test.goodLowMinor,
            goodHighMinor: test.goodHighMinor,
          },
        };
  };

  const usageByItemId = new Map(
    calculation.supplies.map((usage) => [usage.inventoryItemId, usage]),
  );
  const reorderSupplyCount = calculation.supplies.filter(
    (usage) => usage.reorderSuggested,
  ).length;
  const includeTargetedBom =
    request.dailyTargets !== null &&
    request.dailyTargets.length > 0 &&
    request.dailyTargets.length <= 8;
  const isTargetedProduct = (
    product: (typeof calculation.products)[number],
  ): boolean =>
    Object.hasOwn(dailyTargets, product.productId) ||
    (product.recipeId !== null &&
      Object.hasOwn(dailyTargets, product.recipeId));
  const summary: CostsView["summary"] = {
    ...calculation.summary,
    ...(reorderSupplyCount > 0 ? { reorderSupplyCount } : {}),
    dailyIngredientSpendMinor: round2(
      calculation.summary.dailyIngredientSpendMinor,
    ),
    dailyPackagingSpendMinor: round2(
      calculation.summary.dailyPackagingSpendMinor,
    ),
    dailyWasteSpendMinor: round2(calculation.summary.dailyWasteSpendMinor),
    dailyChannelFeeMinor: round2(calculation.summary.dailyChannelFeeMinor),
    dailyTierSavingsMinor: round2(calculation.summary.dailyTierSavingsMinor),
    dailyNetContributionMinor: round2(
      calculation.summary.dailyNetContributionMinor,
    ),
    netMarginPct: round2(calculation.summary.netMarginPct),
    netMarginExTaxPct: round2(calculation.summary.netMarginExTaxPct),
    dailyOperatingProfitMinor: round2(
      calculation.summary.dailyOperatingProfitMinor,
    ),
    operatingMarginPct: round2(calculation.summary.operatingMarginPct),
    monthlyGrossRevenueMinor: round2(
      calculation.summary.monthlyGrossRevenueMinor,
    ),
    monthlyNetContributionMinor: round2(
      calculation.summary.monthlyNetContributionMinor,
    ),
    monthlyOperatingProfitMinor: round2(
      calculation.summary.monthlyOperatingProfitMinor,
    ),
  };

  const linkedRecipeIds = new Set(
    calculation.products
      .map((product) => product.recipeId)
      .filter((id): id is string => id !== null),
  );

  const allLots = overview.lots ?? [];
  const itemsWithPricedLots = new Set(
    allLots
      .filter((lot) => lot.invoiceCost !== null)
      .map((lot) => lot.inventoryItemId),
  );
  const lots = allLots
    .filter(
      (lot) =>
        lot.invoiceCost !== null ||
        itemsWithPricedLots.has(lot.inventoryItemId),
    )
    .map((lot) => ({
      id: lot.id,
      inventoryItemId: lot.inventoryItemId,
      lotCode: lot.lotCode,
      receivedAt: lot.receivedAt,
      remainingQuantity: round2(lot.remainingQuantity),
      baseUnit: lot.baseUnit,
      lifecycle: lot.lifecycle,
      invoiceCost:
        lot.invoiceCost === null
          ? null
          : {
              revision: lot.invoiceCost.revision,
              currency: lot.invoiceCost.currency,
              invoicedQuantity: lot.invoiceCost.invoicedQuantity,
              invoicedUnit: lot.invoiceCost.invoicedUnit,
              invoiceTotalMinor: lot.invoiceCost.invoiceTotalMinor,
              invoiceReference: lot.invoiceCost.invoiceReference,
              supplierId: lot.invoiceCost.supplierId,
            },
    }));
  const actualsResult =
    actualsWindowDays !== null
      ? calculateBakeryPlanVsActuals({
          overview,
          windowDays: actualsWindowDays,
          assumptions: calculation.assumptions,
        })
      : null;
  const actualsProducts =
    actualsResult !== null
      ? [...actualsResult.products]
          .filter(
            (row) =>
              row.actualUnitsSold > 0 ||
              row.stockedUnitsWasted > 0 ||
              row.batchCount > 0 ||
              Math.abs(row.profitDeltaMinor) >= 1,
          )
          .sort(
            (left, right) =>
              Math.abs(right.profitDeltaMinor) -
                Math.abs(left.profitDeltaMinor) ||
              left.productId.localeCompare(right.productId),
          )
          .slice(0, 16)
      : [];
  const selectedActualsProducts =
    actualsResult !== null
      ? (actualsProducts.length > 0
          ? actualsProducts
          : actualsResult.products.slice(0, 12)
        ).map((row) => ({
          productId: row.productId,
          title: row.productTitle,
          plannedUnits: row.plannedUnits,
          actualUnitsSold: row.actualUnitsSold,
          volumeDeltaUnits: row.volumeDeltaUnits,
          theoreticalUnitCogsMinor: row.theoreticalUnitCogsMinor,
          actualUnitCogsMinor: row.actualUnitCogsMinor,
          plannedWastePct: row.plannedWastePct,
          actualWastePct: row.actualWastePct,
          plannedMarginPct: row.plannedMarginPct,
          actualMarginPct: row.actualMarginPct,
          profitDeltaMinor: row.profitDeltaMinor,
          statusTone: row.statusTone,
          primaryNote: row.primaryNote,
        }))
      : [];

  // A field that the caller leaves null keeps the value of the saved plan.
  const forecastResult =
    request.forecast === null
      ? null
      : calculateBakery12WeekForecast({
          overview: {
            ...overview,
            ...(actualsWindowDays === null ? { actuals: undefined } : {}),
          },
          forecastPlan: givenFields(request.forecast),
          assumptions: calculation.assumptions,
        });

  return {
    currency: overview.currency,
    merchantRevision: overview.merchantRevision,
    defaultIncludedTaxBps: overview.defaultIncludedTaxBps,
    includedTaxSource: overview.includedTaxSource,
    measuredWaste: overview.measuredWaste,
    costPlan: {
      ...overview.costPlan,
      products: [...overview.costPlan.products],
      more: false,
    },
    assumptions: calculation.assumptions,
    summary,
    supplies: overview.items
      .filter((item) => item.category !== "finished_good")
      .map((item) => {
        const usage = usageByItemId.get(item.id);
        return {
          id: item.id,
          name: item.name,
          category: item.category,
          baseUnit: item.baseUnit,
          expectedEntryRevision: item.costTerms?.entryRevision ?? null,
          ...(item.costTerms !== null
            ? {
                packQty: item.costTerms.packQuantity,
                packUnit: item.costTerms.packUnit,
                packPriceMinor: item.costTerms.packPriceMinor,
              }
            : {}),
          ...(item.costTerms?.bulkTier !== null &&
          item.costTerms?.bulkTier !== undefined
            ? { bulkTier: item.costTerms.bulkTier }
            : {}),
          dailyQty: round2(usage?.dailyBaseUsage ?? 0),
          sevenDayQty: round2(usage?.sevenDayBaseUsage ?? 0),
          dailyCostMinor: Math.round(usage?.dailySpendMinor ?? 0),
          ...(includeTargetedBom && usage?.daysOfSupply != null
            ? { daysOfSupply: Math.round(usage.daysOfSupply * 10) / 10 }
            : {}),
          ...(includeTargetedBom && usage?.reorderSuggested === true
            ? { reorderSuggested: true as const }
            : {}),
          ...(includeTargetedBom &&
          (usage?.usedInProductCount ?? 0) > 0 &&
          usage !== undefined
            ? { usedInProductCount: usage.usedInProductCount }
            : {}),
          ...(usage?.bulkUnlocked === true
            ? { bulkUnlocked: true as const }
            : {}),
          ...(usage !== undefined &&
          (usage.costSource === "market_indicator" ||
            usage.marketIndicator != null)
            ? {
                costSource: usage.costSource,
                marketIndicator: usage.marketIndicator ?? null,
              }
            : {}),
          ...(usage !== undefined && usage.pricedLotCount > 0
            ? {
                costSource: usage.costSource,
                activeLotCount: usage.activeLotCount,
                pricedLotCount: usage.pricedLotCount,
                fifoEquivalentPackPriceMinor:
                  usage.fifoEquivalentPackPriceMinor === null
                    ? null
                    : round2(usage.fifoEquivalentPackPriceMinor),
                weightedEquivalentPackPriceMinor:
                  usage.weightedEquivalentPackPriceMinor === null
                    ? null
                    : round2(usage.weightedEquivalentPackPriceMinor),
                lotCostVariancePct:
                  usage.lotCostVariancePct === null
                    ? null
                    : round2(usage.lotCostVariancePct),
                ...(usage.weeklyLotVarianceImpactMinor !== null &&
                Math.round(usage.weeklyLotVarianceImpactMinor) !== 0
                  ? {
                      weeklyLotVarianceImpactMinor: Math.round(
                        usage.weeklyLotVarianceImpactMinor,
                      ),
                    }
                  : {}),
              }
            : {}),
        };
      }),
    ...(lots.length > 0 ? { lots } : {}),
    products: ((actualsResult !== null || forecastResult !== null) &&
    !hasExplicitDailyTargets
      ? []
      : includeTargetedBom
        ? calculation.products.filter(isTargetedProduct)
        : calculation.products
    ).map((product) => ({
      productId: product.productId,
      title: product.productTitle,
      kind: product.fulfillmentKind,
      ...(product.fulfillmentKind === "stocked"
        ? {
            batchYield: round2(product.batchYield),
            spoilPct: round2(product.effectiveSpoilagePct),
          }
        : {}),
      weekUnits: product.weekUnits,
      targetUnits: product.dailyTargetUnits,
      ...(product.fulfillmentKind === "stocked"
        ? { batchesPerDay: product.batchesPerDay }
        : {}),
      producedUnits: round2(product.producedUnits),
      priceMinor: product.grossPriceMinor,
      ...(includeTargetedBom
        ? { bomUnitCostMinor: round2(product.bomUnitCostMinor) }
        : {}),
      unitCostMinor: round2(product.allInUnitCostMinor),
      marginPct: round2(product.netMarginPct),
      dailyMarginMinor: Math.round(product.dailyNetContributionMinor),
      ...(includeTargetedBom && product.bomLines.length > 0
        ? {
            bomLines: product.bomLines.map((line) => ({
              itemId: line.inventoryItemId,
              qtyPerUnit: round2(line.quantityPerUnit),
              unit: line.unit,
              unitCostMinor: round2(line.costPerUnitMinor),
            })),
          }
        : {}),
      ...(product.missingCostItemIds.length > 0
        ? { missingCosts: [...product.missingCostItemIds] }
        : {}),
      ...costReadOptions(overview.options, product.productId, calculation),
      ...priceTestOf(product.productId),
    })),
    unlinkedRecipes: calculation.recipes
      .filter((recipe) => !linkedRecipeIds.has(recipe.recipeId))
      .map((recipe) => ({
        recipeId: recipe.recipeId,
        name: recipe.name,
        outputKind: recipe.outputKind,
        batchYield: round2(recipe.batchYield),
        totalBatchCostMinor: round2(recipe.totalBatchCostMinor),
        rawUnitCostMinor: round2(recipe.rawUnitCostMinor),
      })),
    ...(actualsResult !== null
      ? {
          actuals: {
            windowDays: actualsResult.windowDays,
            summary: actualsResult.summary,
            drivers: [...actualsResult.drivers],
            products: selectedActualsProducts,
          },
        }
      : {}),
    ...(forecastResult !== null
      ? {
          forecast: {
            summary: forecastResult.summary,
            weeks: forecastResult.weeks.map((w) => ({
              weekCode: w.weekCode,
              demandIndexPct: w.demandIndexPct,
              grossSalesMinor: w.grossSalesMinor,
              cogsMinor: w.cogsMinor,
              laborMinor: w.laborMinor,
              ...(w.extraShiftActive
                ? { extraShiftActive: true as const }
                : {}),
              ...(w.extraBulkTiersUnlocked > 0
                ? { extraBulkTiersUnlocked: w.extraBulkTiersUnlocked }
                : {}),
              operatingProfitMinor: w.operatingProfitMinor,
              lumpOutflowMinor: w.lumpOutflowMinor,
              endingCashMinor: w.endingCashMinor,
            })),
          },
        }
      : {}),
    ...(draftCells === null
      ? { draftCells: "unavailable" as const }
      : draftCells.length > 0
        ? { draftCells: [...draftCells] }
        : {}),
    more: false,
  };
}

type Given<Fields> = { [Key in keyof Fields]?: NonNullable<Fields[Key]> };

/** The fields that the caller gave a value. */
function givenFields<Fields extends object>(fields: Fields): Given<Fields> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== null),
  ) as Given<Fields>;
}
