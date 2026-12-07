import {
  calculateBakeryCostsAndMargins,
  type BakeryCostCalculation,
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

/**
 * The workbook computed from a set of draft cells: the projection of the
 * cells, the overview with the draft pack prices, lot costs and recipe
 * quantities, and the cost model. The page computes it once a render; a
 * lever of the Recipes stage (Plan 109) computes it again with one more cell.
 */
export type SheetModel = Readonly<{
  projected: ProjectedCostsSheet;
  recipeEdits: RecipeEdits;
  effectiveOverview: CostsOverview;
  /** The input of the cost model, without the demand mode. */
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

/** The cells with some changes on top, as the draft would hold them. */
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
