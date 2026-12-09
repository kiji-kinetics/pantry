import type {
  CostsOverview,
  calculateBakeryCostsAndMargins,
} from "@kiji-kinetics/kitchen-control-api";
import type { ProjectedCostsSheet } from "./costs-sheet-draft";

/** The input of the cost model for the page's draft. */
export type CostsEngineInput = Parameters<
  typeof calculateBakeryCostsAndMargins
>[0];

/**
 * The input of the cost model for an overview with the draft's supply and lot
 * edits, and the projected draft cells: the same values for every sheet of
 * the page and for the price test (Plan 109).
 */
export function costsEngineInput(
  overview: CostsOverview,
  projected: ProjectedCostsSheet,
): CostsEngineInput {
  const spoilPctOverrides: Record<string, number> = {};
  for (const product of overview.products) {
    const spoilBps = projected.spoilBpsOverrides[product.productId];
    if (spoilBps !== undefined && spoilBps !== null) {
      spoilPctOverrides[product.productId] = spoilBps / 100;
    }
  }
  return {
    overview,
    dailyTargets: projected.dailyTargets,
    weeklyTargets: projected.weeklyTargets,
    productSpoilagePctOverrides: spoilPctOverrides,
    priceOverridesMinor: projected.priceOverridesMinor,
    cogsOverridesMinor: projected.cogsOverridesMinor,
    wasteOverridesMinor: projected.wasteOverridesMinor,
    productFormulas: projected.productFormulas,
    dailyLaborMinor: projected.dailyLaborMinor,
    dailyRentMinor: projected.dailyRentMinor,
    assumptions: projected.assumptions,
  };
}
