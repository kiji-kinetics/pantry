// The settings of a pastry bench recipe. They are data only, so that the
// Simulator page state can name a prepared recipe without the browser worker
// of pastry-bench-model.ts.

import type { PieType } from "@kiji-kinetics/production-simulation/recipes/bakery/pie";

export type PastryBenchFaultCheck = "none" | "unfloured-bench";

export type PastryBenchRecipeConfig = Readonly<{
  pieType: PieType;
  targetThicknessMm: 2.5 | 3.0 | 3.5;
  crimpForceN: 36 | 42 | 52;
  faultCheck: PastryBenchFaultCheck;
}>;

export const DEFAULT_PASTRY_BENCH_RECIPE: PastryBenchRecipeConfig = {
  pieType: "steak-and-pepper",
  targetThicknessMm: 3.0,
  crimpForceN: 42,
  faultCheck: "none",
};
