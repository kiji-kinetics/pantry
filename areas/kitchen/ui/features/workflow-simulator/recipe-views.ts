// The views that the Simulator page opens: a Workflow catalog section and a
// prepared recipe. They are types only, so that the page state
// (simulator-state.ts, page-view.ts) does not import a component file.

import type { BlackSesameCobotRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/black-sesame/model";
import type { CafeShiftRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/cafe-shift/model";
import type { FinancierBakeRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import type { FinancierBatterRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/financier-batter/model";
import type { FinancierPackRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/financier-pack/model";
import type { GingerTeaCobotRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/ginger-tea/model";
import type { LatteRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/latte/model";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import type { PastryBenchRecipeConfig } from "../production-run/pastry-bench/pastry-bench-recipe";

/** A view that the Workflow catalog opens in the production workspace. */
export type CatalogSection =
  | "active-production"
  | "rehearsal-production"
  | "ceiling-gantry"
  | "spanner-oven-cobot"
  | "two-arm-bake"
  | "loose-tin"
  | "cafe-shift"
  | "espresso"
  | "latte"
  | "matcha-latte"
  | "houjicha-latte"
  | "black-sesame"
  | "ginger-tea"
  | "financier-batter"
  | "financier-bake"
  | "financier-pack"
  | "pastry-bench"
  | "apple-pastry"
  | "pear-pastry"
  | "nectarine-pastry"
  | "pour-over"
  | "appliance-rehearsals"
  | "shared-runs";

/** What each recipe view runs: the result of a setup form or of a file. */
type RecipeSources = Readonly<{
  oven: OvenRunSource;
  latte: LatteRecipeConfig;
  blackSesame: BlackSesameCobotRecipeConfig;
  gingerTea: GingerTeaCobotRecipeConfig;
  financierBatter: FinancierBatterRecipeConfig;
  financierBake: FinancierBakeRecipeConfig;
  financierPack: FinancierPackRecipeConfig;
  pastryBench: PastryBenchRecipeConfig;
  cafeShift: CafeShiftRecipeConfig;
}>;

/** A prepared recipe: the one recipe view that the Simulator shows. */
export type PreparedRecipe = {
  [Kind in keyof RecipeSources]: Readonly<{
    kind: Kind;
    value: RecipeSources[Kind];
  }>;
}[keyof RecipeSources];
