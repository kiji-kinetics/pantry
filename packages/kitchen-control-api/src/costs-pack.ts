import type {
  CalculatedSupplyUsage,
  CostUnit,
  SupplyCostItem,
} from "./costs.ts";

/**
 * Resolves the active pack size and price shown for a BOM line, across
 * invoiced lots, bulk tiers, standing packs and Japan market indicators.
 */
export function resolveSupplyActivePack(
  item: SupplyCostItem | undefined,
  supplyRate: CalculatedSupplyUsage | undefined,
): Readonly<{
  activePackQuantity: number | null;
  activePackUnit: CostUnit | null;
  activePackPriceMinor: number | null;
}> {
  if (
    supplyRate === undefined ||
    supplyRate.effectiveCostPerBaseUnitMinor === null
  ) {
    return {
      activePackQuantity: null,
      activePackUnit: null,
      activePackPriceMinor: null,
    };
  }
  const terms = item?.costTerms ?? null;
  if (
    supplyRate.costSource === "fifo_lot" &&
    supplyRate.fifoEquivalentPackPriceMinor !== null
  ) {
    return terms !== null
      ? {
          activePackQuantity: terms.packQuantity,
          activePackUnit: terms.packUnit,
          activePackPriceMinor: supplyRate.fifoEquivalentPackPriceMinor,
        }
      : {
          activePackQuantity: 1,
          activePackUnit: supplyRate.baseUnit,
          activePackPriceMinor: Math.round(
            supplyRate.effectiveCostPerBaseUnitMinor,
          ),
        };
  }
  if (
    supplyRate.costSource === "weighted_lot" &&
    supplyRate.weightedEquivalentPackPriceMinor !== null
  ) {
    return terms !== null
      ? {
          activePackQuantity: terms.packQuantity,
          activePackUnit: terms.packUnit,
          activePackPriceMinor: supplyRate.weightedEquivalentPackPriceMinor,
        }
      : {
          activePackQuantity: 1,
          activePackUnit: supplyRate.baseUnit,
          activePackPriceMinor: Math.round(
            supplyRate.effectiveCostPerBaseUnitMinor,
          ),
        };
  }
  if (supplyRate.costSource === "bulk_tier" && terms?.bulkTier != null) {
    return {
      activePackQuantity: terms.bulkTier.packQuantity,
      activePackUnit: terms.packUnit,
      activePackPriceMinor: terms.bulkTier.packPriceMinor,
    };
  }
  if (
    supplyRate.costSource === "market_indicator" &&
    supplyRate.marketIndicator?.medianJpyPerDisplayUnit != null
  ) {
    return {
      activePackQuantity: 1,
      activePackUnit: supplyRate.marketIndicator.displayUnit,
      activePackPriceMinor: supplyRate.marketIndicator.medianJpyPerDisplayUnit,
    };
  }
  if (terms !== null) {
    return {
      activePackQuantity: terms.packQuantity,
      activePackUnit: terms.packUnit,
      activePackPriceMinor: terms.packPriceMinor,
    };
  }
  return {
    activePackQuantity: null,
    activePackUnit: null,
    activePackPriceMinor: null,
  };
}
