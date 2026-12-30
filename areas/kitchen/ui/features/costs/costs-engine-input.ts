import type {
  CostsOverview,
  calculateBakeryCostsAndMargins,
} from "@kiji-kinetics/kitchen-control-api";
import type { ProjectedCostsSheet } from "./costs-sheet-draft";

export type CostsEngineInput = Parameters<
  typeof calculateBakeryCostsAndMargins
>[0];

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
