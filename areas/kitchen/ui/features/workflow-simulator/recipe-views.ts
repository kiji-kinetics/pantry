import type { CafeShiftRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/cafe-shift/model";
import type { FinancierBakeRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import type { FinancierBatterRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/financier-batter/model";
import type { FinancierPackRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/financier-pack/model";
import type { LatteRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/latte/model";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import type { PastryBenchRecipeConfig } from "../production-run/pastry-bench/pastry-bench-recipe";
import type { SpannerLaunchRequest } from "../production-run/spanner-oven-cobot";

export type CatalogSection =
  | "active-production"
  | "rehearsal-production"
  | "overhead-exchange"
  | "ceiling-gantry"
  | "spanner-oven-cobot"
  | "two-arm-bake"
  | "loose-tin"
  | "cafe-shift"
  | "espresso"
  | "latte"
  | "financier-batter"
  | "financier-bake"
  | "financier-pack"
  | "pastry-bench"
  | "apple-pastry"
  | "pear-pastry"
  | "nectarine-pastry"
  | "pour-over"
  | "shared-runs";

type RecipeSources = Readonly<{
  oven: OvenRunSource;
  latte: LatteRecipeConfig;
  financierBatter: FinancierBatterRecipeConfig;
  financierBake: FinancierBakeRecipeConfig;
  financierPack: FinancierPackRecipeConfig;
  pastryBench: PastryBenchRecipeConfig;
  cafeShift: CafeShiftRecipeConfig;
  spanner: SpannerLaunchRequest;
}>;

export type PreparedRecipe = {
  [Kind in keyof RecipeSources]: Readonly<{
    kind: Kind;
    value: RecipeSources[Kind];
  }>;
}[keyof RecipeSources];
