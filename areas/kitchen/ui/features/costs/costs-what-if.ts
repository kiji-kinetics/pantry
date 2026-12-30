import {
  calculateBakeryCostsAndMargins,
  type BakeryCostCalculation,
  type CalculatedProductMargin,
  type CostsOverview,
} from "@kiji-kinetics/kitchen-control-api";
import type { CostsSheetCellChange } from "@kiji-kinetics/costs-sheet-crdt";
import { costsEngineInput, type CostsEngineInput } from "./costs-engine-input";
import { applyPreviewLotEdits } from "./costs-lots-drawer";
import {
  applyPreviewRecipeEdits,
  recipeEditsOf,
  type RecipeEdits,
} from "./costs-recipe-cells";
import {
  projectCostsSheetDraft,
  type ProjectedCostsSheet,
} from "./costs-sheet-draft";
import { applyPreviewSupplyEdits } from "./costs-sheet-grid";

export type SheetModel = Readonly<{
  projected: ProjectedCostsSheet;
  recipeEdits: RecipeEdits;
  effectiveOverview: CostsOverview;
  engine: CostsEngineInput;
  calculation: BakeryCostCalculation;
}>;

export function calculateSheet(
  overview: CostsOverview,
  cells: Readonly<Record<string, string>>,
  demandMode: "daily" | "weekly",
): SheetModel {
  const projected = projectCostsSheetDraft(overview, cells);
  const recipeEdits = recipeEditsOf(cells);
  const effectiveOverview = applyPreviewRecipeEdits(
    applyPreviewLotEdits(
      applyPreviewSupplyEdits(overview, projected.supplyEdits),
      projected.lotEdits,
    ),
    recipeEdits,
  );
  const engine = costsEngineInput(effectiveOverview, projected);
  const calculation = calculateBakeryCostsAndMargins({ ...engine, demandMode });
  return { projected, recipeEdits, effectiveOverview, engine, calculation };
}

export type WhatIfResult = Readonly<{
  shopGainMinor: number;
  productGainMinor: number;
  product: CalculatedProductMargin | null;
}>;

export function whatIfResult(
  now: BakeryCostCalculation,
  changed: BakeryCostCalculation,
  productId: string,
): WhatIfResult {
  const of = (
    calculation: BakeryCostCalculation,
  ): CalculatedProductMargin | null =>
    calculation.products.find((row) => row.productId === productId) ?? null;
  const product = of(changed);
  return {
    shopGainMinor:
      changed.summary.dailyOperatingProfitMinor -
      now.summary.dailyOperatingProfitMinor,
    productGainMinor:
      (product?.dailyNetContributionMinor ?? 0) -
      (of(now)?.dailyNetContributionMinor ?? 0),
    product,
  };
}

export function cellsWith(
  cells: Readonly<Record<string, string>>,
  changes: readonly CostsSheetCellChange[],
): Readonly<Record<string, string>> {
  const next: Record<string, string> = { ...cells };
  for (const change of changes) {
    if (change.value === null) delete next[change.cellKey];
    else next[change.cellKey] = change.value;
  }
  return next;
}
